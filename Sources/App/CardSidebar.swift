import SwiftUI
import AppKit

enum SidebarSelection: Hashable {
    case all, recent, favorites, unprinted, pdfs
    case tags([String])
    case folder(String)
    /// A stack (in a folder, or a manuscript section's): its cards in the stack's order.
    case stack(board: UUID, pile: UUID)
    /// Every Exposition manuscript.
    case manuscripts
}

enum NoteListSort: String, CaseIterable {
    case manual, modified, id, title
    var title: String {
        switch self {
        case .manual: return "Manual (drag to reorder)"
        case .modified: return "Date Modified"
        case .id: return "Card ID"
        case .title: return "Title"
        }
    }
}

/// One soft, quick motion for the sidebar's folding, hovering and reordering, so every part of it
/// moves the same way. Off when the Mac is set to reduce motion.
enum KasterMotion {
    static var reduce: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    static var fold: Animation? { reduce ? nil : .spring(response: 0.28, dampingFraction: 0.9) }
    static var hover: Animation? { reduce ? nil : .easeOut(duration: 0.12) }
    static var list: Animation? { reduce ? nil : .easeInOut(duration: 0.22) }
    /// Panes opening, closing and folding: quick to start, soft to settle.
    static var pane: Animation? { reduce ? nil : .timingCurve(0, 0.55, 0.45, 1, duration: 0.16) }
}

// Kaster's two left columns: the Library (smart lists and folders) and the
// note list for the current selection. The sidebar never writes files itself;
// every change goes through the editor's guarded handlers.
struct CardSidebar: View {
    @Environment(\.interfaceScale) private var scale
    @ObservedObject var store: LibraryStore
    @State private var listCache = DerivedCache<[LibraryCard]>()
    @State private var favoriteCache = DerivedCache<Set<String>>()
    /// Built once per library change, not once per row while the list scrolls.
    @State private var branchCache = DerivedCache<[String: Int]>()
    @State private var folderCache = DerivedCache<[String]>()
    @State private var pdfCache = DerivedCache<(paths: [String], highlights: [String: Int])>()
    @State private var rowCache = DerivedCache<(ids: [String], cards: [String: LibraryCard])>()
    @State private var tagsExpanded = false
    let currentURL: URL?
    let openURLs: [URL]
    let draftTitle: String
    let draftID: String?
    let notesFolder: String
    let saveFolder: String
    let refreshToken: UUID
    let onOpen: (URL) -> Bool
    let onOpenParallel: (URL) -> Void
    let onReveal: (URL) -> Void
    let onDuplicate: (URL) -> Void
    let onRename: (URL) -> Void
    let onTrash: (URL) -> Void
    let onCopyPath: (URL) -> Void
    let onMove: (URL, URL) -> Void
    /// Files dragged in from Finder (outside the notes folder), and the folder they were dropped on.
    var onImport: ([URL], URL) -> Void = { _, _ in }
    let onNew: () -> Void
    let onChooseFolder: () -> Void
    let onSettings: () -> Void
    let onPrint: ([URL], String) -> Void
    let lastPrint: Date
    let onNewFolder: (String) -> Void
    let onRenameFolder: (String) -> Void
    let onNewCardIn: (String) -> Void
    let onNewFolderInFinder: (String) -> Void
    let onReorder: ([URL]) -> Void
    let onOpenFolderBoard: (String) -> Void
    /// Opens the boards, showing the given board when there is one.
    let onOpenBoards: (UUID?) -> Void
    var onOpenRegister: (() -> Void)? = nil
    var onOpenBibliography: (() -> Void)? = nil
    var onAddToRegister: ((URL) -> Void)? = nil
    /// Opens a PDF or EPUB in the vault in the Reader.
    var onOpenPDF: ((URL) -> Void)? = nil
    /// Inserts a link to a PDF or EPUB into the open card.
    var onLinkPDF: ((URL) -> Void)? = nil
    /// Renames a PDF or EPUB (links follow).
    var onRenamePDF: ((URL) -> Void)? = nil
    /// Copies PDFs or EPUBs from anywhere into Attachments.
    var onAddPDF: (() -> Void)? = nil
    /// The folder shown in the card list (nil = not a folder), so ⌘N makes the card there.
    var onFolderChange: ((String?) -> Void)? = nil
    /// The list shown first (tests and snapshots).
    var initialSelection: SidebarSelection? = nil
    var showLibrary = true
    var showList = true
    /// Cards dropped on a theme or tag take that tag (as their theme).
    var onTag: (([URL], String) -> Void)? = nil
    /// Sets (or clears, with nil) the cards' colour label.
    var onSetColor: (([URL], CardLabel?) -> Void)? = nil
    /// Sidebar sections folded by clicking their heading, remembered between launches.
    @AppStorage("kasterCollapsedSections") private var collapsedSections = ""

    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue
    @AppStorage("kasterFavorites") private var favorites = ""
    @AppStorage("kasterRecents") private var recents = ""
    @AppStorage("kasterNoteSort") private var storedSort = NoteListSort.modified.rawValue
    @AppStorage("kasterLibraryWidth") private var libraryWidth = 196.0
    @AppStorage("kasterNoteListWidth") private var listWidth = 238.0
    @State private var selection: SidebarSelection = .all
    /// Pane widths while a divider is being dragged; saved to the stored widths only when the drag
    /// ends, so the window's layout (which reads the stored widths) isn't rebuilt on every frame.
    @State private var liveLibraryWidth: Double?
    @State private var liveListWidth: Double?
    /// The folder ("" = top level) a drag is hovering over, drawn highlighted.
    @State private var dropTarget: String?
    @State private var query = ""
    /// Search runs off the main thread, a moment after typing pauses, so the search field never
    /// stutters in a large vault (scanning 10,000 cards takes about 0.1 s).
    @State private var searchResults: [LibraryCard] = []
    @State private var searchVersion = 0
    @State private var searching = false
    @FocusState private var searchFocused: Bool
    @State private var expandedFolders: Set<String> = []
    /// The height of the folders and tags at the top of the card list pane (remembered).
    @AppStorage("kasterFolderBrowserHeight") private var browserHeight = 230.0
    @State private var liveBrowserHeight: Double?
    @State private var stackBoards: [NamedBoard] = [] { didSet { if stackBoards != oldValue { stackVersion += 1 } } }
    @State private var stackVersion = 0
    @State private var selectedPaths: Set<String> = []

    private var folder: String { notesFolder.isEmpty ? saveFolder : notesFolder }
    private var accent: Color { Color.accentColor }
    @AppStorage(AppearancePreference.accentKey) private var accentHex = ""
    private var selectionFill: Color { Color.accentColor.opacity(0.20) }
    private var sort: NoteListSort { NoteListSort(rawValue: storedSort) ?? .modified }
    /// One surface for both left panes, so the library and the card list read as one sidebar.
    private var paneFill: Color {
        guard let palette = AppearancePreference.palette(for: appearance) else { return Color.primary.opacity(0.035) }
        if let sidebar = palette.sidebar { return sidebar }
        return palette.scheme == .dark ? Color.white.opacity(0.03) : Color.black.opacity(0.025)
    }

    var body: some View {
        HStack(spacing: 0) {
            if showLibrary {
                iconRail
                    .frame(width: 46 * scale)
                    .background(paneFill)
                Divider()
            }
            if showList {
                noteListColumn
                    .frame(width: (liveListWidth ?? listWidth) * scale)
                    .background(paneFill)
                PaneResizeHandle(width: $listWidth, live: $liveListWidth, range: 180...460)
            }
        }
        .frame(maxHeight: .infinity)
        .onAppear(perform: scan)
        .onChange(of: folder) { _ in selection = .all; selectedPaths = []; scan() }
        .onChange(of: selection) { _ in onFolderChange?(selection == .manuscripts ? Exposition.directory : selectedFolderPath) }
        .onAppear { if let initialSelection { selection = initialSelection } }
        .onChange(of: selection) { _ in selectedPaths = [] }
        .onChange(of: refreshToken) { _ in scan() }
        .onReceive(NotificationCenter.default.publisher(for: .kasterSearchCards)) { _ in if showList { startSearch() } }
        .onChange(of: currentURL) { url in
            revealCurrentCard()
            if let url, store.card(for: url) != nil { recents = KasterPathList.pushRecent(url, into: recents) }
        }
    }

    // MARK: Library column

    /// Lists and places as icons, one click each; the current one is highlighted.
    private var iconRail: some View {
        VStack(spacing: 4 * scale) {
            ForEach(railNodes, id: \.id) { node in
                let current = selectedLibraryID == node.id
                Button { selectLibraryRow(node.id, command: false) } label: {
                    Image(systemName: node.symbol ?? "circle")
                        .font(.system(size: 15 * scale, weight: current ? .semibold : .regular))
                        .foregroundStyle(current ? Color.accentColor : .secondary)
                        .frame(width: 34 * scale, height: 30 * scale)
                        .background(RoundedRectangle(cornerRadius: 7).fill(current ? Color.accentColor.opacity(0.16) : .clear))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(node.title + (node.count.map { " (\($0))" } ?? "") + (node.detail.map { "  \($0)" } ?? ""))
                .accessibilityLabel(node.title + (node.count.map { ", \($0)" } ?? ""))
            }
            Spacer(minLength: 8)
            Button(action: scan) { Image(systemName: "arrow.clockwise").frame(width: 34 * scale, height: 28 * scale) }
                .buttonStyle(.plain).foregroundStyle(.secondary).help("Refresh Notes").disabled(folder.isEmpty || store.loading)
            Button(action: onSettings) { Image(systemName: "gearshape").frame(width: 34 * scale, height: 28 * scale) }
                .buttonStyle(.plain).foregroundStyle(.secondary).help("Settings")
        }
        .padding(.vertical, 10 * scale)
        .frame(maxHeight: .infinity, alignment: .top)
    }

    /// Folders and tags, at the top of the card list pane, scrolling on their own.
    private var folderBrowser: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Native (AppKit source list), as in Bear.
            NativeLibraryList(nodes: libraryNodes, selectedID: selectedLibraryID,
                              collapsedSections: SidebarSections.collapsed(collapsedSections), expandedFolders: expandedFolders, scale: scale,
                              onSelect: selectLibraryRow,
                              onSectionFolded: { title, open in
                                  if open == isCollapsed(title) { collapsedSections = SidebarSections.toggling(title, in: collapsedSections) }
                              },
                              onFolderExpanded: { path, open in if open { expandedFolders.insert(path) } else { expandedFolders.remove(path) } },
                              menu: libraryMenu,
                              dragURL: { id in
                                  if id.hasPrefix("folder:") { return folderURL(String(id.dropFirst(7))) }
                                  // A stack drags as a link Exposition (and boards) understand.
                                  if let (board, pile) = stackParts(id) { return StackDrops.link(board: board, stack: pile) }
                                  return nil
                              },
                              onDrop: { urls, path in dropURLs(urls, into: path) },
                              onDropOnStack: dropOnStack)
                .onAppear(perform: loadStackBoards)
                .onChange(of: store.generation) { _ in loadStackBoards() }
                .onChange(of: folder) { _ in loadStackBoards() }
        }
    }

    // MARK: The native Library's rows

    /// The vault's boards (for the stacks shown in folders), read when the library changes.
    private func loadStackBoards() {
        guard !folder.isEmpty else { stackBoards = []; return }
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        let next = (try? BoardFiles.read(BoardFiles.url(root))) ?? []
        if next != stackBoards { stackBoards = next }
    }

    /// Changes the boards file (stacks), then shows the result.
    private func changeStacks(_ change: (inout [NamedBoard]) -> Void) -> Bool {
        guard !folder.isEmpty else { return false }
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        let url = BoardFiles.url(root)
        do {
            let previous = try BoardFiles.read(url)
            var next = previous
            change(&next)
            if next != previous { try BoardFiles.save(next, replacing: previous, at: url) }
            stackBoards = next
            return true
        } catch {
            store.message = "Couldn't change the stack: \(error.localizedDescription)"
            return false
        }
    }

    private func stackParts(_ id: String) -> (board: UUID, pile: UUID)? {
        let parts = id.split(separator: ":")
        guard parts.count == 3, parts[0] == "stack", let board = UUID(uuidString: String(parts[1])), let pile = UUID(uuidString: String(parts[2])) else { return nil }
        return (board, pile)
    }

    private func stackTitle(board: UUID, pile: UUID) -> String {
        stackBoards.first { $0.id == board }?.piles.first { $0.id == pile }?.title ?? "Stack"
    }

    /// Cards dropped on a stack in the sidebar join it; on a theme or tag, they take that tag.
    private func dropOnStack(_ urls: [URL], _ id: String) -> Bool {
        if id.hasPrefix("theme:") || id.hasPrefix("tag:"), let onTag {
            let name = id.hasPrefix("theme:") ? String(id.dropFirst(6)) : String(id.dropFirst(4))
            let cards = urls.filter { store.index.card(for: $0) != nil }
            guard !cards.isEmpty else { return false }
            onTag(cards, name)
            return true
        }
        guard let (board, pile) = stackParts(id) else { return false }
        let cards = urls.compactMap { store.index.card(for: $0) }
        guard !cards.isEmpty else { return false }
        var added = 0
        guard changeStacks({ added = BoardStacks.add(cards, to: pile, onBoard: board, in: &$0) }) else { return false }
        let name = stackTitle(board: board, pile: pile)
        store.message = added > 0 ? "Added \(added == 1 ? "“\(cards[0].title)”" : "\(added) cards") to \(name)."
            : "Only cards in this stack's folder can join it."
        return added > 0
    }

    private func promptForStackName(_ title: String, initial: String = "") -> String? {
        let alert = NSAlert()
        alert.messageText = title
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        field.stringValue = initial
        field.placeholderString = "Stack name"
        alert.accessoryView = field
        alert.addButton(withTitle: "OK"); alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        let name = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? nil : name
    }

    /// The icon strip on the left: the lists and places (names and counts show on hover).
    private var railNodes: [LibraryNode] {
        var library: [LibraryNode] = [
            LibraryNode(id: "nav:all", kind: .nav, title: "All Cards", symbol: "square.stack", count: store.snapshot.cards.count),
            LibraryNode(id: "nav:recent", kind: .nav, title: "Recent", symbol: "clock", count: recentCards.count),
            LibraryNode(id: "nav:favorites", kind: .nav, title: "Favorites", symbol: "star", count: favoriteCards.count),
            LibraryNode(id: "nav:unprinted", kind: .nav, title: "Unprinted", symbol: "printer", count: unprintedCards.count),
        ]
        if onOpenPDF != nil { library.append(LibraryNode(id: "nav:pdfs", kind: .nav, title: "Media", symbol: "books.vertical", count: vaultPDFs.paths.count)) }
        library.append(LibraryNode(id: "action:search", kind: .action, title: "Search", symbol: "magnifyingglass", detail: "⌥⌘F"))
        library.append(LibraryNode(id: "action:boards", kind: .action, title: "Boards", symbol: "rectangle.grid.2x2"))
        if onOpenRegister != nil { library.append(LibraryNode(id: "action:index", kind: .action, title: "Index", symbol: "character.book.closed")) }
        if onOpenBibliography != nil { library.append(LibraryNode(id: "action:bibliography", kind: .action, title: "Bibliography", symbol: "text.book.closed")) }
        return library
    }

    /// Folders, with the stacks that live in them: the top of the card list pane.
    private var libraryNodes: [LibraryNode] {
        var nodes: [LibraryNode] = []
        // Tags aren't listed: search for them (#heresy).
        // Folders: the vault's folder tree.
        let stacksByFolder = BoardStacks.byFolder(stackBoards)
        func children(of parent: String) -> [LibraryNode] {
            let prefix = parent.isEmpty ? "" : parent + "/"
            // A folder's stacks come first, then its folders.
            let stacks = (stacksByFolder[parent] ?? []).map { stack in
                LibraryNode(id: "stack:\(stack.board.uuidString):\(stack.pile.uuidString)", kind: .nav, title: stack.title,
                            symbol: "square.stack.3d.up", count: stack.count)
            }
            return stacks + sortedFolders.filter { $0.hasPrefix(prefix) && !$0.dropFirst(prefix.count).contains("/") && $0 != parent && !hiddenFolder($0) }.map { path in
                let selected = selection == .folder(path) && !searching
                return LibraryNode(id: "folder:" + path, kind: .folder, title: (path as NSString).lastPathComponent,
                                   symbol: selected ? "folder.fill" : "folder", children: children(of: path))
            }
        }
        // Exposition's manuscripts, first: open one to write in Exposition. Its folders (a book's
        // parts, say) sit inside it like any folder: drag manuscripts onto them to file them.
        func manuscriptFolders(in parent: String) -> [LibraryNode] {
            let prefix = parent.isEmpty ? "" : parent + "/"
            return store.manuscriptFolders.filter { $0.hasPrefix(prefix) && !$0.dropFirst(prefix.count).contains("/") }.map { inside in
                let path = Exposition.directory + "/" + inside
                let selected = selection == .folder(path) && !searching
                return LibraryNode(id: "folder:" + path, kind: .folder, title: (inside as NSString).lastPathComponent,
                                   symbol: selected ? "folder.fill" : "folder", count: manuscripts(in: path).count, children: manuscriptFolders(in: inside))
            }
        }
        let exposition = LibraryNode(id: "nav:manuscripts", kind: .nav, title: "Exposition", symbol: "doc.text", count: manuscriptCards.count,
                                     children: manuscriptFolders(in: ""))
        let folders = folder.isEmpty ? [LibraryNode(id: "note:choose", kind: .note, title: "Choose a folder of Markdown notes, such as an Obsidian vault. Click here.")] : [exposition] + children(of: "")
        nodes.append(LibraryNode(id: "section:Folders", kind: .group, title: "Folders", children: folders))
        return nodes
    }

    private var selectedLibraryID: String? {
        if searching { return "action:search" }
        switch selection {
        case .all: return "nav:all"
        case .recent: return "nav:recent"
        case .favorites: return "nav:favorites"
        case .unprinted: return "nav:unprinted"
        case .pdfs: return "nav:pdfs"
        case .tags(let names): return names.first.map { "tag:" + $0 }
        case .folder(let path): return "folder:" + path
        case .stack(let board, let pile): return "stack:\(board.uuidString):\(pile.uuidString)"
        case .manuscripts: return "nav:manuscripts"
        }
    }

    private func selectLibraryRow(_ id: String, command: Bool) {
        func show(_ target: SidebarSelection) { selection = target; searching = false; query = "" }
        switch id {
        case "nav:all": show(.all)
        case "nav:recent": show(.recent)
        case "nav:favorites": show(.favorites)
        case "nav:unprinted": show(.unprinted)
        case "nav:pdfs": show(.pdfs)
        case "nav:manuscripts": show(.manuscripts)
        case "action:search": startSearch()
        case "action:boards": onOpenBoards(nil)
        case "action:index": onOpenRegister?()
        case "action:bibliography": onOpenBibliography?()
        case "action:moreTags": withAnimation(KasterMotion.fold) { tagsExpanded.toggle() }
        case "note:choose": onChooseFolder()
        default:
            if id.hasPrefix("folder:") { show(.folder(String(id.dropFirst(7)))) }
            else if id.hasPrefix("stack:"), let (board, pile) = stackParts(id) { show(.stack(board: board, pile: pile)) }
            else if id.hasPrefix("tag:") {
                let name = String(id.dropFirst(4))
                let chosen: [String] = { if case .tags(let names) = selection { return names } else { return [] } }()
                let isChosen = chosen.contains { $0.caseInsensitiveCompare(name) == .orderedSame }
                searching = false; query = ""
                if command {
                    // ⌘-click combines tags: cards carrying all of them.
                    var names = chosen.filter { $0.caseInsensitiveCompare(name) != .orderedSame }
                    if !isChosen { names.append(name) }
                    selection = names.isEmpty ? .all : .tags(names)
                } else {
                    selection = isChosen && chosen.count == 1 ? .all : .tags([name])
                }
            }
        }
    }

    private func libraryMenu(_ id: String?) -> [MenuEntry] {
        if let id, let (board, pile) = stackParts(id) {
            let manuscript = stackBoards.first { $0.id == board }?.manuscript != nil
            var entries: [MenuEntry] = [
                .item("Open on Board", "rectangle.grid.2x2") { onOpenBoards(board) },
            ]
            if !manuscript {
                entries.append(.item("Rename Stack…", "pencil") {
                    if let name = promptForStackName("Rename Stack", initial: stackTitle(board: board, pile: pile)) {
                        _ = changeStacks { boards in
                            guard let b = boards.firstIndex(where: { $0.id == board }), let p = boards[b].piles.firstIndex(where: { $0.id == pile }) else { return }
                            boards[b].piles[p].title = name
                        }
                    }
                })
                entries.append(.separator)
                entries.append(.item("Delete Stack (Cards Stay)", "trash") {
                    _ = changeStacks { boards in
                        guard let b = boards.firstIndex(where: { $0.id == board }) else { return }
                        for pin in boards[b].members(of: pile) { boards[b].put(pin.id, in: nil) }
                        boards[b].piles.removeAll { $0.id == pile }
                    }
                    if case .stack(_, let shown) = selection, shown == pile { selection = .all }
                })
            }
            return entries
        }
        if let id, id == "nav:manuscripts" || (id.hasPrefix("folder:") && isManuscriptFolder(String(id.dropFirst(7)))) {
            let path = id == "nav:manuscripts" ? Exposition.directory : String(id.dropFirst(7))
            let name = id == "nav:manuscripts" ? "Exposition" : (path as NSString).lastPathComponent
            var entries: [MenuEntry] = [
                .item("New Manuscript in \(name)", "square.and.pencil") { onNewCardIn(path) },
                .item("New Folder Inside \(name)…", "folder.badge.plus") { onNewFolder(path) },
            ]
            if id != "nav:manuscripts" { entries.append(.item("Rename Folder…", "pencil") { onRenameFolder(path) }) }
            entries.append(.item("Show in Finder", "folder") { if let url = folderURL(path) { NSWorkspace.shared.activateFileViewerSelecting([url]) } })
            return entries
        }
        if let id, id.hasPrefix("folder:") {
            let path = String(id.dropFirst(7))
            let name = (path as NSString).lastPathComponent
            let count = store.index.count(inFolder: path)
            return [
                .item("Print All Cards in \(name) (\(count))", "printer", enabled: count > 0) {
                    let cards = store.snapshot.cards.filter { $0.path.hasPrefix(path + "/") }
                        .sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
                    onPrint(cards.map(\.url), "in \(name)")
                },
                .separator,
                .item("New Stack in \(name)…", "square.stack.3d.up.badge.automatic") {
                    guard let title = promptForStackName("New Stack in \(name)") else { return }
                    var made: (board: UUID, pile: UUID)?
                    if changeStacks({ made = BoardStacks.newStack(title, inFolder: path, in: &$0) }), let made {
                        expandedFolders.insert(path)
                        selection = .stack(board: made.board, pile: made.pile)
                        store.message = "New stack “\(title)”. Drag cards from \(name) onto it."
                    }
                },
                .item("Open Folder as Board", "rectangle.grid.2x2") { onOpenFolderBoard(path) },
                .item("New Card Here", "square.and.pencil") { onNewCardIn(path) },
                .item("New Folder Inside", "folder.badge.plus") { onNewFolder(path) },
                .item("Rename Folder…", "pencil") { onRenameFolder(path) },
                .submenu("Make Stack on Board", "square.stack.3d.up", folderStackTargets(path)),
                .item("Show in Finder", "folder") { if let url = folderURL(path) { NSWorkspace.shared.activateFileViewerSelecting([url]) } },
                .separator,
            ]
        }
        if id == "section:Tags", case .tags = selection { return [.item("Clear Tag Filter", "xmark.circle") { selection = .all }] }
        guard !folder.isEmpty else { return [] }
        var entries: [MenuEntry] = [.item("New Folder…", "folder.badge.plus") { onNewFolder("") }]
        if let path = selectedFolderPath {
            entries.append(.item("New Folder Inside \((path as NSString).lastPathComponent)…", "folder.badge.plus") { onNewFolder(path) })
            entries.append(.item("Open \((path as NSString).lastPathComponent) as Board", "rectangle.grid.2x2") { onOpenFolderBoard(path) })
        }
        entries.append(.item("Make or Pick a Folder in Finder…", "folder") { onNewFolderInFinder(selectedFolderPath ?? "") })
        return entries
    }

    /// The boards a folder can become a stack on, plus a new board named after it.
    private func folderStackTargets(_ path: String) -> [MenuEntry] {
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        let boards = (try? BoardFiles.read(BoardFiles.url(root))).map { BoardFiles.available($0, in: root) } ?? []
        var entries: [MenuEntry] = boards.filter { $0.manuscript == nil && $0.sourceFolder == nil }.map { board in
            .item(board.name, nil) { makeFolderStack(path, onto: board.id) }
        }
        if !entries.isEmpty { entries.append(.separator) }
        entries.append(.item("New Board “\((path as NSString).lastPathComponent)”", "plus") { makeFolderStack(path, onto: nil) })
        return entries
    }

    /// The folder's cards as a stack on a board (a snapshot), then the board opens.
    private func makeFolderStack(_ path: String, onto board: UUID?) {
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        let url = BoardFiles.url(root)
        do {
            let previous = try BoardFiles.read(url)
            var next = previous
            let made = BoardStacks.folderStack(path, cards: store.snapshot.cards, onto: board, in: &next)
            try BoardFiles.save(next, replacing: previous, at: url)
            onOpenBoards(made)
        } catch {
            store.message = "Couldn't make the stack: \(error.localizedDescription)"
        }
    }

    /// Cards and folders dropped on a folder move there; files from Finder are brought in.
    private func dropURLs(_ urls: [URL], into path: String) -> Bool {
        guard !folder.isEmpty, let destination = folderURL(path) else { return false }
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        let outside = urls.filter { !VaultImport.isInside($0, root) }
        for url in urls where VaultImport.isInside(url, root) { onMove(url, destination) }
        if !outside.isEmpty { onImport(outside, destination) }
        return true
    }

    private func isCollapsed(_ section: String) -> Bool { SidebarSections.collapsed(collapsedSections).contains(section) }

    private var selectedFolderPath: String? {
        if case .folder(let path) = selection { return path }
        return nil
    }

    private func folderURL(_ path: String) -> URL? {
        guard !folder.isEmpty else { return nil }
        return URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent(path, isDirectory: true)
    }

    // MARK: Note list column

    private var listTitle: String {
        if searching { return "Search" }
        switch selection {
        case .all: return "All Cards"
        case .recent: return "Recent"
        case .favorites: return "Favorites"
        case .unprinted: return "Unprinted"
        case .pdfs: return "Media"
        case .tags(let names): return names.map { "#" + $0 }.joined(separator: " ")
        case .folder(let path): return (path as NSString).lastPathComponent
        case .stack(let board, let pile): return stackTitle(board: board, pile: pile)
        case .manuscripts: return "Exposition"
        }
    }

    /// Exposition's manuscripts (they open in Exposition).
    private var manuscriptCards: [LibraryCard] { store.manuscripts }

    /// The manuscripts in one of Exposition's folders (and the folders inside it).
    private func manuscripts(in path: String) -> [LibraryCard] {
        store.manuscripts.filter { $0.path.hasPrefix(path + "/") }
    }

    /// "Workspaces" holding nothing but Exposition's folder (shown as Exposition) isn't listed.
    private func hiddenFolder(_ path: String) -> Bool {
        path == "Workspaces" && store.index.count(inFolder: path) == 0 && !sortedFolders.contains { $0.hasPrefix("Workspaces/") }
    }

    private func isManuscriptFolder(_ path: String) -> Bool { path == Exposition.directory || path.hasPrefix(Exposition.directory + "/") }

    private var unprintedCards: [LibraryCard] {
        store.snapshot.cards.filter { (store.modified[$0.path] ?? .distantPast) > lastPrint }
    }

    private var recentCards: [LibraryCard] {
        KasterPathList.decode(recents).compactMap { store.index.card(for: URL(fileURLWithPath: $0)) }
    }
    private var favoriteCards: [LibraryCard] {
        let keys = Set(KasterPathList.decode(favorites).compactMap { store.index.card(for: URL(fileURLWithPath: $0))?.path })
        return store.snapshot.cards.filter { keys.contains($0.path) }
    }

    private var listedCards: [LibraryCard] {
        let key = "\(store.generation)|\(store.manuscripts.map(\.path).joined(separator: "|").hashValue)|\(selection)|\(sort)|\(searching)|\(searchVersion)|\(recents)|\(favorites)|\(lastPrint.timeIntervalSince1970)|\(stackVersion)"
        return listCache.value(for: key) { computeListedCards() }
    }

    private func computeListedCards() -> [LibraryCard] {
        let base: [LibraryCard]
        if searching {
            base = searchResults
        } else {
            switch selection {
            case .all: base = store.snapshot.cards
            case .recent: return recentCards
            case .favorites: base = favoriteCards
            case .unprinted: base = unprintedCards
            case .pdfs: return []
            case .tags(let names): base = store.index.cards(taggedWithAll: names)
            case .folder(let path): base = isManuscriptFolder(path) ? manuscripts(in: path) : store.snapshot.cards.filter { $0.path.hasPrefix(path + "/") }
            case .manuscripts: base = manuscriptCards
            case .stack(let board, let pile):
                // A stack is its order: shown as stacked, whatever the sort.
                guard let found = stackBoards.first(where: { $0.id == board }) else { return [] }
                return found.members(of: pile).compactMap { $0.card(in: store.index) }
            }
        }
        switch sort {
        case .manual:
            // Manual position comes from each card's `order:` frontmatter, read once per scan.
            return store.index.sortedByOrder(base)
        case .modified:
            return base.sorted { (store.modified[$0.path] ?? .distantPast) > (store.modified[$1.path] ?? .distantPast) }
        case .id:
            return base.sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
        case .title:
            return base.sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        }
    }

    private var noteListColumn: some View {
        noteListContent
            .task(id: "\(searching)|\(query)|\(store.generation)") {
                guard searching else { return }
                if !query.isEmpty { do { try await Task.sleep(nanoseconds: 120_000_000) } catch { return } }
                let index = store.index, text = query
                // "#heresy" (or "#heresy #quote"): exactly the cards with those tags.
                let words = text.split(separator: " ").map(String.init)
                let tagSearch = !words.isEmpty && words.allSatisfy { $0.count > 1 && $0.hasPrefix("#") }
                let found = await Task.detached(priority: .userInitiated) {
                    tagSearch ? index.cards(taggedWithAll: words.map { String($0.dropFirst()) }) : index.search(text)
                }.value
                guard !Task.isCancelled else { return }
                searchResults = found
                searchVersion &+= 1
            }
    }

    private var noteListContent: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: searching ? "magnifyingglass" : selectionIcon).foregroundStyle(.secondary)
                Text(listTitle).font(.system(size: 13 * scale, weight: .semibold)).lineLimit(1)
                    .foregroundColor(AppearancePreference.foreground(for: appearance))
                Spacer(minLength: 0)
                Button(action: onNew) { Image(systemName: "plus") }.help("New Card")
                Button { onPrint(listedCards.map(\.url), "from \(listTitle)") } label: { Image(systemName: "printer") }
                    .help("Print every card in this list").disabled(listedCards.isEmpty)
                Menu {
                    Picker("Sort By", selection: $storedSort) {
                        ForEach(NoteListSort.allCases, id: \.rawValue) { Text($0.title).tag($0.rawValue) }
                    }.pickerStyle(.inline)
                } label: { Image(systemName: "arrow.up.arrow.down") }
                    .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Sort cards")
            }
            .buttonStyle(.borderless)
            .padding(.horizontal, 12 * scale).padding(.vertical, 10 * scale)
            if !searching {
                folderBrowser
                    .frame(height: (liveBrowserHeight ?? browserHeight) * scale)
                BrowserResizeHandle(height: $browserHeight, live: $liveBrowserHeight, range: 80...600)
            }
            if searching {
                HStack(spacing: 6) {
                    TextField("Search titles, IDs, text, or #tags", text: $query)
                        .textFieldStyle(.roundedBorder).focused($searchFocused)
                        .onExitCommand { endSearch() }
                    Button { endSearch() } label: { Image(systemName: "xmark.circle.fill") }
                        .buttonStyle(.borderless).foregroundStyle(.secondary).help("End search")
                }
                .padding(.horizontal, 10 * scale).padding(.bottom, 8 * scale)
            }
            Divider()
            if store.loading && store.snapshot.cards.isEmpty {
                HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Loading notes") }
                    .font(.system(size: 10 * scale)).foregroundStyle(.secondary).padding(12)
            }
            if !store.message.isEmpty && !folder.isEmpty {
                Text(store.message).font(.system(size: 10 * scale)).foregroundStyle(.secondary).padding(12)
            }
            if selection == .pdfs, !searching, let onAddPDF {
                Button(action: onAddPDF) {
                    Label("Add PDF or EPUB…", systemImage: "plus.circle").font(.system(size: 12 * scale, weight: .medium))
                        .padding(.horizontal, 16 * scale).padding(.vertical, 7 * scale)
                        .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain).foregroundStyle(accent)
                .help("Copy PDFs or EPUBs from anywhere (Desktop, Apple Books, Calibre) into Attachments; the originals stay put")
            }
            // The list itself is native (AppKit), as in Bear: smooth scrolling and selection with
            // thousands of cards.
            let rows = listRows
            NativeNoteList(ids: rows.ids, version: listVersion, row: { rowModel(rows.ids[$0]) },
                           currentID: currentURL == nil ? "draft" : currentPath, printSelection: selectedPaths, scale: scale,
                           onActivate: activateRow, onPrintSelection: { selectedPaths = $0 },
                           menu: menuEntries, onDrop: dropOnList)
                .overlay {
                    if rows.ids.isEmpty && !store.loading && !folder.isEmpty {
                        Text(emptyMessage).font(.system(size: 11 * scale)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                            .padding(20).frame(maxHeight: .infinity, alignment: .top).allowsHitTesting(false)
                    }
                }
            if !selectedPaths.isEmpty {
                Divider()
                HStack(spacing: 8) {
                    Text("\(selectedPaths.count) selected").font(.system(size: 12 * scale, weight: .medium))
                    Spacer()
                    Button { onPrint(selectedCards.map(\.url), "selected") } label: { Label("Print", systemImage: "printer") }
                        .controlSize(.small)
                    Button { selectedPaths = [] } label: { Image(systemName: "xmark.circle.fill") }
                        .buttonStyle(.borderless).foregroundStyle(.secondary).help("Clear selection")
                }
                .padding(.horizontal, 12 * scale).padding(.vertical, 8 * scale)
            }
        }
    }

    // MARK: PDFs

    /// The vault's PDFs (and their highlight counts), listed again when the library changes.
    private var vaultPDFs: (paths: [String], highlights: [String: Int]) {
        guard onOpenPDF != nil, !folder.isEmpty else { return ([], [:]) }
        let root = URL(fileURLWithPath: folder, isDirectory: true)
        return pdfCache.value(for: "\(folder)|\(store.generation)") { (VaultPDFs.list(in: root), VaultPDFs.highlightCounts(in: root)) }
    }

    /// PDFs shown in the list: all of them under PDFs, or those inside the selected folder.
    private var listedPDFs: [String] {
        guard !searching else { return [] }
        switch selection {
        case .pdfs: return vaultPDFs.paths
        case .folder(let path): return vaultPDFs.paths.filter { $0.hasPrefix(path + "/") }
        default: return []
        }
    }

    // MARK: The native list's rows

    /// The list's row identities (cards, then PDFs), and a lookup for the cards.
    private var listRows: (ids: [String], cards: [String: LibraryCard]) {
        let key = "\(store.generation)|\(selection)|\(sort)|\(searching)|\(searchVersion)|\(recents)|\(favorites)|\(lastPrint.timeIntervalSince1970)|\(currentURL == nil)|\(folder)|\(stackVersion)"
        return rowCache.value(for: key) {
            let cards = listedCards
            var ids: [String] = currentURL == nil ? ["draft"] : []
            ids += cards.map(\.path)
            let pdfs = listedPDFs
            if !pdfs.isEmpty {
                if !cards.isEmpty { ids.append("header:Media") }
                ids += pdfs.map { "pdf:" + $0 }
            }
            return (ids, Dictionary(cards.map { ($0.path, $0) }, uniquingKeysWith: { a, _ in a }))
        }
    }

    /// Changes when something shown in a row may have changed (the open card's title as you type,
    /// favourites, dates), so only rows on screen are drawn again.
    private var listVersion: String {
        "\(store.generation)|\(draftTitle)|\(draftID ?? "")|\(favorites)|\(currentPath ?? "-")|\(appearance)|\(scale)"
    }

    private func rowModel(_ id: String) -> NoteRow {
        if id == "draft" {
            return NoteRow(kind: .draft, title: draftTitle, preview: "", meta: draftID.map { "\($0) · Draft" } ?? "Unsaved draft", symbol: "square.and.pencil")
        }
        if id.hasPrefix("header:") { return NoteRow(kind: .header, title: String(id.dropFirst(7))) }
        if id.hasPrefix("pdf:") {
            let path = String(id.dropFirst(4))
            let url = URL(fileURLWithPath: folder, isDirectory: true).appendingPathComponent(path)
            let count = vaultPDFs.highlights[path] ?? 0
            let place = (path as NSString).deletingLastPathComponent
            return NoteRow(kind: .pdf, title: ((path as NSString).lastPathComponent as NSString).deletingPathExtension,
                           meta: [place.isEmpty ? nil : place, count > 0 ? "\(count) highlight\(count == 1 ? "" : "s")" : nil].compactMap { $0 }.joined(separator: " · "),
                           symbol: ReaderLinks.isBook(path) ? "book.closed" : "doc.richtext", url: url)
        }
        guard let card = listRows.cards[id] else { return NoteRow(kind: .card, title: (id as NSString).lastPathComponent) }
        let current = isCurrent(card)
        return NoteRow(kind: .card, title: current ? draftTitle : card.title, preview: NotePreview.text(card.content),
                       meta: subtitle(for: card), symbol: card.path.hasPrefix(Exposition.directory + "/") ? "doc.text" : cardType(card)?.systemImage,
                       favorite: isFavorite(card), url: card.url, color: CardLabel.of(card.content))
    }

    private func activateRow(_ id: String) {
        if id.hasPrefix("pdf:") {
            onOpenPDF?(URL(fileURLWithPath: folder, isDirectory: true).appendingPathComponent(String(id.dropFirst(4))))
        } else if let card = listRows.cards[id] {
            open(card)
        }
    }

    /// Dropping on a card places a dragged card just before it (manual order), and files from
    /// Finder land in that card's folder; at the end of the list, files go into the folder shown.
    private func dropOnList(_ urls: [URL], target: String?) -> Bool {
        guard !folder.isEmpty else { return false }
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        // A folder from Finder becomes a folder of its own at the top of Folders, contents and all
        // (drop it on a folder row to put it inside that folder instead).
        let folders = urls.filter { !VaultImport.isInside($0, root) && VaultImport.kind(of: $0) == .folder }
        if !folders.isEmpty, let top = folderURL("") {
            onImport(folders, top)
            for folder in folders { expandedFolders.insert(folder.lastPathComponent) }
            if let first = folders.first, urls.count == folders.count {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { selection = .folder(first.lastPathComponent) }
                return true
            }
        }
        let outside = urls.filter { !VaultImport.isInside($0, root) && VaultImport.kind(of: $0) != .folder }
        if let target, let card = listRows.cards[target] {
            if let dragged = urls.first(where: { VaultImport.isInside($0, root) }) { reorder(dragged, before: card) }
            if !outside.isEmpty { onImport(outside, card.url.deletingLastPathComponent()) }
            return true
        }
        guard !outside.isEmpty, let destination = folderURL(selectedFolderPath ?? "") else { return false }
        onImport(outside, destination)
        return true
    }

    /// The right-click menu for a row (or the list's empty space).
    private func menuEntries(_ id: String?) -> [MenuEntry] {
        let here = selectedFolderPath ?? ""
        guard let id, id != "draft", !id.hasPrefix("header:") else {
            return [.item("New Card Here", "square.and.pencil") { onNewCardIn(here) },
                    .item("New Folder Here", "folder.badge.plus") { onNewFolder(here) }]
        }
        if id.hasPrefix("pdf:") {
            let url = URL(fileURLWithPath: folder, isDirectory: true).appendingPathComponent(String(id.dropFirst(4)))
            var entries: [MenuEntry] = [.item("Open in Reader", "book") { onOpenPDF?(url) }]
            if let onLinkPDF { entries.append(.item("Insert Link in Card", "link") { onLinkPDF(url) }) }
            if let onRenamePDF { entries.append(.item("Rename…", "pencil") { onRenamePDF(url) }) }
            entries += [.separator, .item("Show in Finder", "folder") { onReveal(url) }]
            return entries
        }
        guard let card = listRows.cards[id] else { return [] }
        let current = isCurrent(card), selected = selectedPaths.contains(card.path)
        let inFolder = (card.path as NSString).deletingLastPathComponent
        var moves: [MenuEntry] = [.item("Notes Folder (top level)", nil) { if let root = folderURL("") { onMove(card.url, root) } }]
        moves += sortedFolders.map { path in .item(path, nil, enabled: inFolder != path) { if let url = folderURL(path) { onMove(card.url, url) } } }
        var entries: [MenuEntry] = [
            .item("Open", "doc.text", enabled: !current) { open(card) },
            .item("New Card Here", "square.and.pencil") { onNewCardIn(inFolder) },
            .item("New Folder Here", "folder.badge.plus") { onNewFolder(inFolder) },
            .submenu("Move to", "folder", moves),
            .separator,
            .item("Open Beside Current Card", "rectangle.split.2x1") { perform(onOpenParallel, for: card) },
            .separator,
            .item("Print Card", "printer") { onPrint([card.url], "") },
        ]
        if let onAddToRegister { entries.append(.item("Add to Index…", "character.book.closed") { onAddToRegister(card.url) }) }
        if let cardID = card.cardID {
            entries.append(.item("Print Card and Its Branch (\(branchSizes[cardID.lowercased()] ?? 1))", "arrow.triangle.branch") {
                onPrint(KasterSequence.branch(of: card, in: store.snapshot.cards).map(\.url), "in the \(cardID) branch")
            })
        }
        // The cards this acts on: the selection when this card is part of it, else this card.
        let targets = selectedPaths.count > 1 && selected ? selectedCards : [card]
        if selectedPaths.count > 1 && selected {
            entries.append(.item("Print \(selectedPaths.count) Selected Cards", "printer.dotmatrix") { onPrint(selectedCards.map(\.url), "selected") })
            var groupMoves: [MenuEntry] = [.item("New Folder…", "folder.badge.plus") { moveToNewFolder(selectedCards) }, .separator]
            groupMoves += sortedFolders.map { path in .item(path, nil) { if let url = folderURL(path) { for c in selectedCards { onMove(c.url, url) } } } }
            entries.append(.submenu("Move \(selectedPaths.count) Cards to", "folder", groupMoves))
        } else {
            entries.append(.item("Move to New Folder…", "folder.badge.plus") { moveToNewFolder([card]) })
        }
        if let onSetColor {
            let now = CardLabel.of(card.content)
            var colours: [MenuEntry] = CardLabel.allCases.map { label in
                .item(label.rawValue.capitalized, now == label ? "checkmark" : "circle.fill") { onSetColor(targets.map(\.url), label) }
            }
            colours += [.separator, .item("No Colour", nil, enabled: targets.contains { CardLabel.of($0.content) != nil }) { onSetColor(targets.map(\.url), nil) }]
            entries.append(.submenu("Colour", "paintpalette", colours))
        }
        let favorite = isFavorite(card)
        entries += [
            .separator,
            .item(favorite ? "Remove from Favorites" : "Add to Favorites", favorite ? "star.slash" : "star") { favorites = KasterPathList.toggle(card.url, in: favorites) },
            .separator,
            .item("Show in Finder", "folder") { perform(onReveal, for: card) },
            .item("Copy Path", "doc.on.doc") { perform(onCopyPath, for: card) },
            .separator,
            .item("Duplicate", "plus.square.on.square") { perform(onDuplicate, for: card) },
            .item("Rename File…", "pencil", enabled: !(isOpen(card) && !current)) { perform(onRename, for: card) },
            .item("Move to Trash", "trash", enabled: !(isOpen(card) && !current)) { perform(onTrash, for: card) },
        ]
        return entries
    }

    /// Makes a folder (asking its name) at the top of the vault and moves the cards into it.
    private func moveToNewFolder(_ cards: [LibraryCard]) {
        guard !cards.isEmpty, let root = folderURL(""), let name = promptForStackName("Move \(cards.count == 1 ? "“\(cards[0].title)”" : "\(cards.count) Cards") to a New Folder") else { return }
        let clean = name.replacingOccurrences(of: "/", with: "-")
        let destination = root.appendingPathComponent(clean, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
            for card in cards { onMove(card.url, destination) }
            selectedPaths = []
            store.message = "Moved \(cards.count) card\(cards.count == 1 ? "" : "s") to \(clean)."
        } catch { store.message = "Couldn't make the folder: \(error.localizedDescription)" }
    }

    // Selected cards print in the order they appear in the list.
    private var selectedCards: [LibraryCard] { listedCards.filter { selectedPaths.contains($0.path) } }

    private var selectionIcon: String {
        switch selection {
        case .all: return "square.stack"
        case .recent: return "clock"
        case .favorites: return "star"
        case .unprinted: return "printer"
        case .pdfs: return "books.vertical"
        case .tags: return "number"
        case .folder: return "folder"
        case .stack: return "square.stack.3d.up"
        case .manuscripts: return "doc.text"
        }
    }

    private var emptyMessage: String {
        if searching { return query.trimmingCharacters(in: .whitespaces).isEmpty ? "Type to search every card." : "No matching cards." }
        switch selection {
        case .favorites: return "Right-click a card and choose Add to Favorites."
        case .recent: return "Cards you open appear here."
        case .unprinted: return "Every card has been printed since it last changed."
        case .manuscripts: return "No manuscripts yet. Press ⌘N, or right-click Exposition for a new manuscript or folder."
        case .folder(let path) where isManuscriptFolder(path): return "No manuscripts here yet. Press ⌘N to start one in this folder."
        case .pdfs: return "No media yet: PDFs and EPUBs in your notes folder appear here. Click Add PDF or EPUB…, or drag one from Finder onto the sidebar."
        default: return "No Markdown cards here yet."
        }
    }

    private func subtitle(for card: LibraryCard) -> String {
        let date = KasterDates.relative(store.modified[card.path])
        let id = card.cardID ?? ""
        if id.isEmpty { return date }
        return date.isEmpty ? id : "\(id) · \(date)"
    }

    private func cardType(_ card: LibraryCard) -> KasterMode? {
        guard let first = card.path.split(separator: "/").first, card.path.contains("/") else { return nil }
        return KasterMode.allCases.first { $0.folder.caseInsensitiveCompare(String(first)) == .orderedSame }
    }

    // Rows draw while scrolling: compare cached path strings, never ask the file system.
    private var favoritePaths: Set<String> {
        favoriteCache.value(for: "\(store.generation)|\(favorites)") {
            Set(KasterPathList.decode(favorites).compactMap { store.index.card(for: URL(fileURLWithPath: $0))?.path })
        }
    }
    private var currentPath: String? { currentURL.flatMap { store.index.card(for: $0)?.path } }
    private var openPaths: Set<String> { Set(openURLs.compactMap { store.index.card(for: $0)?.path }) }
    private func isFavorite(_ card: LibraryCard) -> Bool { favoritePaths.contains(card.path) }
    private var branchSizes: [String: Int] {
        branchCache.value(for: "\(store.generation)") { KasterSequence.branchSizes(store.snapshot.cards) }
    }
    private var sortedFolders: [String] {
        folderCache.value(for: "\(store.generation)") { store.folderPaths.sorted { $0.localizedStandardCompare($1) == .orderedAscending } }
    }

    // MARK: Actions

    /// Moves `dragged` just before `target` in the visible list and saves the new manual order.
    private func reorder(_ dragged: URL, before target: LibraryCard) {
        let key = KasterPathList.key(dragged)
        guard key != KasterPathList.key(target.url) else { return }
        var urls = listedCards.map(\.url)
        let fromAnotherFolder = !urls.contains { KasterPathList.key($0) == key }
        if fromAnotherFolder {
            // A card from elsewhere first moves into this card's folder, then takes its place.
            onMove(dragged, target.url.deletingLastPathComponent())
            return
        }
        urls.removeAll { KasterPathList.key($0) == key }
        let index = urls.firstIndex { KasterPathList.key($0) == KasterPathList.key(target.url) } ?? urls.count
        urls.insert(dragged, at: index)
        storedSort = NoteListSort.manual.rawValue
        onReorder(urls)
    }

    private func startSearch() {
        searching = true
        DispatchQueue.main.async { searchFocused = true }
    }
    private func endSearch() { searching = false; query = ""; searchFocused = false }

    private func revealCurrentCard() {
        guard let card = store.card(for: currentURL) else { return }
        expandedFolders.formUnion(SidebarFolders.ancestors(of: card.path))
    }

    private func isCurrent(_ card: LibraryCard) -> Bool { currentPath == card.path }

    private func isOpen(_ card: LibraryCard) -> Bool { openPaths.contains(card.path) }

    private func open(_ card: LibraryCard) {
        guard !folder.isEmpty, !isCurrent(card) else { return }
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        guard CardGraph.canOpen(card.url, in: root) else {
            store.message = "This note is no longer available. Refresh and try again."
            return
        }
        _ = onOpen(card.url)
    }

    // The library is an asynchronous snapshot. Recheck its root and target
    // before dispatching any context action on a potentially stale row.
    private func perform(_ action: (URL) -> Void, for card: LibraryCard) {
        guard !folder.isEmpty else { return }
        let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        guard CardGraph.canOpen(card.url, in: root) else {
            store.message = "This note is no longer available. Refresh and try again."
            return
        }
        action(card.url)
    }

    private func scan() {
        store.watch(folder: folder)
        store.scan(folder: folder) { rootChanged in
            if rootChanged { expandedFolders = [] }
            revealCurrentCard()
            // Expand top-level folders on first load so the tree isn't empty-looking.
            if expandedFolders.isEmpty { expandedFolders = Set(store.folderPaths.filter { !$0.contains("/") }) }
        }
    }
}


private struct FileRowBackground: ViewModifier {
    let selection: Color?
    let radius: CGFloat
    @State private var hovering = false

    func body(content: Content) -> some View {
        content
            .background(selection ?? (hovering ? Color.primary.opacity(0.08) : .clear), in: RoundedRectangle(cornerRadius: radius))
            .animation(KasterMotion.hover, value: hovering)
            .animation(KasterMotion.hover, value: selection != nil)
            .contentShape(Rectangle())
            .onHover { hovering = $0 }
    }
}

/// A thin divider you can drag to resize the pane on its left. Double-click resets nothing;
/// widths are remembered between launches.
struct PaneResizeHandle: View {
    @Environment(\.interfaceScale) private var scale
    /// The remembered width, written once when a drag ends.
    @Binding var width: Double
    /// The width during a drag (nil otherwise).
    @Binding var live: Double?
    let range: ClosedRange<Double>
    @State private var start: Double?
    @State private var hovering = false
    var body: some View {
        let active = hovering || start != nil
        Rectangle().fill(active ? Color.accentColor.opacity(0.55) : Color(nsColor: .separatorColor).opacity(0.55))
            .frame(width: active ? 2 : 1)
            .animation(.easeOut(duration: 0.15), value: active)
            .frame(width: 1)
            .overlay(Color.clear.frame(width: 10).contentShape(Rectangle())
                .onHover { inside in
                    hovering = inside
                    if inside { NSCursor.resizeLeftRight.push() } else if start == nil { NSCursor.pop() }
                }
                .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                    .onChanged { value in
                        let base = start ?? width
                        if start == nil { start = width }
                        var transaction = Transaction(); transaction.disablesAnimations = true
                        withTransaction(transaction) {
                            live = min(max(base + value.translation.width / scale, range.lowerBound), range.upperBound)
                        }
                    }
                    .onEnded { _ in
                        if let live { width = live }
                        live = nil; start = nil
                        if !hovering { NSCursor.pop() }
                    }))
            .accessibilityLabel("Resize pane")
    }
}



/// The divider between the folders and the cards: drag to give either more room.
struct BrowserResizeHandle: View {
    @Environment(\.interfaceScale) private var scale
    @Binding var height: Double
    @Binding var live: Double?
    let range: ClosedRange<Double>
    @State private var start: Double?
    @State private var hovering = false
    var body: some View {
        Rectangle().fill(hovering || start != nil ? Color.accentColor.opacity(0.5) : Color(nsColor: .separatorColor))
            .frame(height: hovering || start != nil ? 2 : 1)
            .frame(maxWidth: .infinity)
            .overlay(Color.clear.frame(height: 9).contentShape(Rectangle())
                .onHover { inside in
                    hovering = inside
                    if inside { NSCursor.resizeUpDown.push() } else if start == nil { NSCursor.pop() }
                }
                .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                    .onChanged { value in
                        if start == nil { start = height }
                        live = min(range.upperBound, max(range.lowerBound, (start ?? height) + value.translation.height / scale))
                    }
                    .onEnded { _ in
                        if let live { height = live }
                        live = nil; start = nil
                        if !hovering { NSCursor.pop() }
                    }))
            .help("Drag to give the folders or the cards more room")
            .accessibilityLabel("Resize folders and cards")
    }
}
