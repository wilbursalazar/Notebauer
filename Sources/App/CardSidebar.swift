import SwiftUI
import AppKit

enum SidebarSelection: Hashable {
    case all, recent, favorites, unprinted, pdfs
    case theme(String)
    case tags([String])
    case folder(String)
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
    let onOpenBoards: () -> Void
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
    /// The list shown first (tests and snapshots).
    var initialSelection: SidebarSelection? = nil
    var showLibrary = true
    var showList = true
    /// Sidebar sections folded by clicking their heading, remembered between launches.
    @AppStorage("kasterCollapsedSections") private var collapsedSections = ""

    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue
    @AppStorage("kasterFavorites") private var favorites = ""
    @AppStorage("kasterRecents") private var recents = ""
    @AppStorage("kasterNoteSort") private var storedSort = NoteListSort.modified.rawValue
    @AppStorage("kasterThemes") private var themesEnabled = false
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
    @State private var selectedPaths: Set<String> = []

    private var folder: String { notesFolder.isEmpty ? saveFolder : notesFolder }
    private var accent: Color { Color.accentColor }
    @AppStorage(AppearancePreference.accentKey) private var accentHex = ""
    private var selectionFill: Color { Color.accentColor.opacity(0.20) }
    private var sort: NoteListSort { NoteListSort(rawValue: storedSort) ?? .modified }
    /// One surface for both left panes, so the library and the card list read as one sidebar.
    private var paneFill: Color {
        guard let palette = AppearancePreference.palette(for: appearance) else { return Color.primary.opacity(0.035) }
        return palette.scheme == .dark ? Color.white.opacity(0.03) : Color.black.opacity(0.025)
    }

    var body: some View {
        HStack(spacing: 0) {
            if showLibrary {
                libraryColumn
                    .frame(width: (liveLibraryWidth ?? libraryWidth) * scale)
                    .background(paneFill)
                PaneResizeHandle(width: $libraryWidth, live: $liveLibraryWidth, range: 150...340)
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
        .onAppear { if let initialSelection { selection = initialSelection } }
        .onChange(of: selection) { _ in selectedPaths = [] }
        .onChange(of: refreshToken) { _ in scan() }
        .onChange(of: currentURL) { url in
            revealCurrentCard()
            if let url, store.card(for: url) != nil { recents = KasterPathList.pushRecent(url, into: recents) }
        }
    }

    // MARK: Library column

    private var libraryColumn: some View {
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { viewport in
                ScrollView {
                    VStack(alignment: .leading, spacing: 1) {
                        sectionHeader("Library", systemImage: "books.vertical.fill", highlighted: true)
                        navRow("All Cards", systemImage: "square.stack", count: store.snapshot.cards.count, target: .all)
                        navRow("Recent", systemImage: "clock", count: recentCards.count, target: .recent)
                        navRow("Favorites", systemImage: "star", count: favoriteCards.count, target: .favorites)
                        navRow("Unprinted", systemImage: "printer", count: unprintedCards.count, target: .unprinted)
                            .help("Cards created or changed since your last print — keep the paper box in step")
                        if onOpenPDF != nil {
                            navRow("Books & PDFs", systemImage: "books.vertical", count: vaultPDFs.paths.count, target: .pdfs)
                                .help("The PDFs and EPUBs in your notes folder: click one to read, highlight and make cards")
                        }
                        actionRow("Search", systemImage: "magnifyingglass", shortcut: "⌘F") { startSearch() }
                            .keyboardShortcut("f", modifiers: .command)
                        actionRow("Boards", systemImage: "rectangle.grid.2x2", action: onOpenBoards)
                        if let onOpenRegister { actionRow("Index", systemImage: "character.book.closed", action: onOpenRegister) }
                        if let onOpenBibliography {
                            actionRow("Bibliography", systemImage: "text.book.closed", action: onOpenBibliography)
                                .help("Every source cited in your cards' footnotes, with the cards that cite it")
                        }
                        if themesEnabled {
                            sectionHeading("Themes")
                                .padding(.horizontal, 10 * scale).padding(.top, 16 * scale).padding(.bottom, 4 * scale)
                            let themes = isCollapsed("Themes") ? [] : store.themes.keys.sorted()
                            if themes.isEmpty && !isCollapsed("Themes") {
                                Text("Add a #tag to a card; its first tag is its theme.").font(.system(size: 10 * scale)).foregroundStyle(.secondary).padding(.horizontal, 10 * scale)
                            }
                            ForEach(themes, id: \.self) { theme in
                                navRow("#" + theme, systemImage: "tag", count: store.themes[theme]?.count ?? 0, target: .theme(theme))
                            }
                        }
                        tagsSection
                        HStack {
                            sectionHeading("Folders")
                            Spacer()
                            if let path = selectedFolderPath {
                                Button { onOpenFolderBoard(path) } label: { Image(systemName: "rectangle.grid.2x2") }
                                    .buttonStyle(.borderless).help("Open Folder as Board").accessibilityLabel("Open Folder as Board")
                            }
                            Button { onNewFolderInFinder(selectedFolderPath ?? "") } label: { Image(systemName: "folder.badge.plus").font(.system(size: 11 * scale)) }
                                .buttonStyle(.borderless).help("Open a Finder panel to make or pick a folder" + (selectedFolderPath.map { " inside \(($0 as NSString).lastPathComponent)" } ?? ""))
                                .disabled(folder.isEmpty)
                        }
                        .padding(.horizontal, 10 * scale).padding(.top, 16 * scale).padding(.bottom, 4 * scale)
                        .contentShape(Rectangle())
                        .background(dropHighlight(""), in: RoundedRectangle(cornerRadius: 7))
                        .onDrop(of: [.fileURL], isTargeted: dropTargeting("")) { providers in
                            // Dropping on "Folders" moves a card or folder to the top of the vault.
                            dropItems(providers, into: "")
                        }
                        .help("Drop cards, folders or notes from Finder here to put them at the top of your notes folder")
                        .contextMenu { if !folder.isEmpty { paneFolderMenu } }
                        if folder.isEmpty {
                            VStack(alignment: .leading, spacing: 8) {
                                Text("Choose a folder of Markdown notes, such as an Obsidian vault.")
                                    .font(.system(size: 10 * scale)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                                Button("Choose Notes Folder", action: onChooseFolder)
                            }.padding(.horizontal, 10 * scale)
                        } else if !isCollapsed("Folders") {
                            ForEach(folderRows) { row in folderRow(row) }
                        }
                    }
                    .padding(.horizontal, 8 * scale).padding(.top, 10 * scale)
                    // Fill the pane so a right-click on its empty space reaches this menu.
                    // Rows with their own menu (folders, tags) keep theirs.
                    .frame(maxWidth: .infinity, minHeight: viewport.size.height, alignment: .topLeading)
                    .contentShape(Rectangle())
                    .contextMenu { if !folder.isEmpty { paneFolderMenu } }
                }
            }
            Divider()
            HStack(spacing: 14) {
                Button(action: onNew) { Image(systemName: "plus") }.help("New Card")
                Spacer()
                Button(action: scan) { Image(systemName: "arrow.clockwise") }.help("Refresh Notes").disabled(folder.isEmpty || store.loading)
                Button(action: onSettings) { Image(systemName: "gearshape") }.help("Settings")
            }
            .buttonStyle(.borderless).foregroundStyle(.secondary)
            .padding(.horizontal, 14 * scale).padding(.vertical, 9 * scale)
        }
    }

    /// Right-click on the library pane's empty space or the Folders heading.
    @ViewBuilder private var paneFolderMenu: some View {
        Button { onNewFolder("") } label: { Label("New Folder…", systemImage: "folder.badge.plus") }
        if let path = selectedFolderPath {
            Button { onNewFolder(path) } label: { Label("New Folder Inside \((path as NSString).lastPathComponent)…", systemImage: "folder.badge.plus") }
        }
    }

    private func sectionHeader(_ title: String, systemImage: String, highlighted: Bool) -> some View {
        Button { selection = .all } label: {
            HStack(spacing: 8) {
                Image(systemName: systemImage).foregroundStyle(accent).frame(width: 18 * scale)
                Text(title).font(.system(size: 13 * scale, weight: .semibold))
                Spacer()
            }
            .padding(.horizontal, 8 * scale).padding(.vertical, 6 * scale)
            .background(highlighted ? selectionFill : .clear, in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain).padding(.bottom, 4 * scale)
    }

    /// Every #tag with its count. Click to list a tag's cards; ⌘-click to add or remove tags,
    /// narrowing to cards that carry all of the chosen ones.
    @ViewBuilder private var tagsSection: some View {
        let tags = store.index.tags
        if !tags.isEmpty {
            HStack {
                sectionHeading("Tags")
                Spacer()
                if case .tags = selection { Button("Clear") { selection = .all }.font(.system(size: 11 * scale)).buttonStyle(.borderless) }
            }
            .padding(.horizontal, 10 * scale).padding(.top, 16 * scale).padding(.bottom, 4 * scale)
            if !isCollapsed("Tags") {
            let chosen: [String] = { if case .tags(let names) = selection { return names } else { return [] } }()
            ForEach(tags.prefix(tagsExpanded ? tags.count : 12), id: \.name) { tag in
                let isChosen = chosen.contains { $0.caseInsensitiveCompare(tag.name) == .orderedSame }
                Button {
                    searching = false; query = ""
                    if NSEvent.modifierFlags.contains(.command) {
                        var names = chosen.filter { $0.caseInsensitiveCompare(tag.name) != .orderedSame }
                        if !isChosen { names.append(tag.name) }
                        selection = names.isEmpty ? .all : .tags(names)
                    } else {
                        selection = isChosen && chosen.count == 1 ? .all : .tags([tag.name])
                    }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "number").foregroundStyle(isChosen ? accent : .secondary).frame(width: 18 * scale)
                        Text(tag.name).font(.system(size: 13 * scale)).lineLimit(1)
                        Spacer()
                        Text("\(tag.count)").font(.system(size: 11 * scale, weight: .medium)).monospacedDigit().foregroundStyle(.secondary)
                            .padding(.horizontal, 6 * scale).padding(.vertical, 1 * scale)
                            .background(Color.secondary.opacity(0.12), in: Capsule())
                    }
                    .padding(.horizontal, 8 * scale).padding(.vertical, 4 * scale)
                    .background(isChosen && !searching ? selectionFill : .clear, in: RoundedRectangle(cornerRadius: 7))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("Show cards tagged #\(tag.name). ⌘-click to combine tags.")
            }
            if tags.count > 12 {
                Button(tagsExpanded ? "Show Fewer" : "Show All \(tags.count) Tags") { withAnimation(KasterMotion.fold) { tagsExpanded.toggle() } }
                    .font(.system(size: 11 * scale)).buttonStyle(.borderless).padding(.horizontal, 10 * scale)
            }
            }
        }
    }

    private func isCollapsed(_ section: String) -> Bool { SidebarSections.collapsed(collapsedSections).contains(section) }

    /// A section title that folds its section when clicked.
    private func sectionHeading(_ title: String) -> some View {
        Button { withAnimation(KasterMotion.fold) { collapsedSections = SidebarSections.toggling(title, in: collapsedSections) } } label: {
            HStack(spacing: 4) {
                Image(systemName: "chevron.right").font(.system(size: 8 * scale, weight: .bold))
                    .rotationEffect(.degrees(isCollapsed(title) ? 0 : 90))
                Text(title).font(.system(size: 11 * scale, weight: .semibold))
            }
            .foregroundStyle(.secondary).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(isCollapsed(title) ? "Show \(title)" : "Hide \(title)")
        .accessibilityLabel("\(title), \(isCollapsed(title) ? "collapsed" : "expanded")")
    }

    private func navRow(_ title: String, systemImage: String, count: Int, target: SidebarSelection) -> some View {
        Button { selection = target; searching = false; query = "" } label: {
            HStack(spacing: 8) {
                Image(systemName: systemImage).foregroundStyle(.secondary).frame(width: 18 * scale)
                Text(title).font(.system(size: 13 * scale))
                Spacer()
                Text("\(count)").font(.system(size: 11 * scale, weight: .medium)).monospacedDigit().foregroundStyle(.secondary)
                    .padding(.horizontal, 6 * scale).padding(.vertical, 1 * scale)
                    .background(Color.secondary.opacity(0.12), in: Capsule())
            }
            .padding(.horizontal, 8 * scale).padding(.vertical, 5 * scale)
            .background(selection == target && !searching ? selectionFill : .clear, in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func actionRow(_ title: String, systemImage: String, shortcut: String? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: systemImage).foregroundStyle(.secondary).frame(width: 18 * scale)
                Text(title).font(.system(size: 13 * scale))
                Spacer()
                if let shortcut { Text(shortcut).font(.system(size: 11 * scale)).foregroundStyle(.tertiary) }
            }
            .padding(.horizontal, 8 * scale).padding(.vertical, 5 * scale)
            .background(title == "Search" && searching ? selectionFill : .clear, in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var folderRows: [SidebarFolders.Row] {
        SidebarFolders.rows(folders: store.folderPaths, cards: [], expanded: expandedFolders, query: "")
    }

    private func hasSubfolders(_ path: String) -> Bool {
        store.folderPaths.contains { ($0 as NSString).deletingLastPathComponent == path }
    }

    private var selectedFolderPath: String? {
        if case .folder(let path) = selection { return path }
        return nil
    }

    /// Every dropped item: cards and folders already in the vault move to `path`; files from
    /// Finder are handed to `onImport` together, as one change.
    private func dropItems(_ providers: [NSItemProvider], into path: String, movingVaultItems: Bool = true) -> Bool {
        guard !providers.isEmpty, !folder.isEmpty else { return false }
        Self.loadURLs(providers) { urls in
            guard !folder.isEmpty, let destination = folderURL(path) else { return }
            let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
            let outside = urls.filter { !VaultImport.isInside($0, root) }
            if movingVaultItems { for url in urls where VaultImport.isInside(url, root) { onMove(url, destination) } }
            if !outside.isEmpty { onImport(outside, destination) }
        }
        return true
    }

    /// The file URLs of dropped items, in order, delivered on the main thread.
    static func loadURLs(_ providers: [NSItemProvider], _ done: @escaping ([URL]) -> Void) {
        var urls = [URL?](repeating: nil, count: providers.count)
        let group = DispatchGroup()
        for (index, provider) in providers.enumerated() {
            group.enter()
            _ = provider.loadObject(ofClass: NSURL.self) { object, _ in
                DispatchQueue.main.async { urls[index] = object as? URL; group.leave() }
            }
        }
        group.notify(queue: .main) { done(urls.compactMap { $0 }) }
    }

    private func dropTargeting(_ path: String) -> Binding<Bool> {
        Binding(get: { dropTarget == path }, set: { hovering in
            withAnimation(.easeOut(duration: 0.12)) {
                if hovering { dropTarget = path } else if dropTarget == path { dropTarget = nil }
            }
        })
    }
    private func dropHighlight(_ path: String) -> Color { dropTarget == path ? accent.opacity(0.22) : .clear }

    private func folderURL(_ path: String) -> URL? {
        guard !folder.isEmpty else { return nil }
        return URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent(path, isDirectory: true)
    }

    private func folderRow(_ row: SidebarFolders.Row) -> some View {
        let selected = selection == .folder(row.path) && !searching
        return HStack(spacing: 4) {
            Button {
                withAnimation(KasterMotion.fold) {
                    if expandedFolders.contains(row.path) { expandedFolders.remove(row.path) } else { expandedFolders.insert(row.path) }
                }
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 9 * scale, weight: .semibold)).foregroundStyle(.secondary)
                    .rotationEffect(.degrees(row.expanded ? 90 : 0))
                    .frame(width: 12 * scale, height: 16 * scale).contentShape(Rectangle())
                    .opacity(hasSubfolders(row.path) ? 1 : 0)
            }
            .buttonStyle(.plain).disabled(!hasSubfolders(row.path))
            Button { selection = .folder(row.path); searching = false; query = "" } label: {
                HStack(spacing: 6) {
                    Image(systemName: selected ? "folder.fill" : "folder").foregroundStyle(selected ? accent : .secondary)
                    Text(row.name).font(.system(size: 13 * scale)).lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 6 * scale).padding(.vertical, 4 * scale)
        .padding(.leading, CGFloat(min(row.depth, 12)) * 12)
        .modifier(FileRowBackground(selection: selected ? selectionFill : nil, radius: 7))
        .background(dropHighlight(row.path), in: RoundedRectangle(cornerRadius: 7))
        .overlay(RoundedRectangle(cornerRadius: 7).stroke(accent.opacity(dropTarget == row.path ? 0.7 : 0), lineWidth: 1.5))
        .onDrop(of: [.fileURL], isTargeted: dropTargeting(row.path)) { providers in dropItems(providers, into: row.path) }
        .onDrag { NSItemProvider(object: (folderURL(row.path) ?? URL(fileURLWithPath: "/")) as NSURL) }
        .help(row.path)
        .contextMenu {
            Button { onOpenFolderBoard(row.path) } label: { Label("Open Folder as Board", systemImage: "rectangle.grid.2x2") }
            Button { onNewCardIn(row.path) } label: { Label("New Card Here", systemImage: "square.and.pencil") }
            Button { onNewFolder(row.path) } label: { Label("New Folder Inside", systemImage: "folder.badge.plus") }
            Button { onRenameFolder(row.path) } label: { Label("Rename Folder…", systemImage: "pencil") }
            Button { if let url = folderURL(row.path) { NSWorkspace.shared.activateFileViewerSelecting([url]) } } label: { Label("Show in Finder", systemImage: "folder") }
            Divider()
            // Counted from the index; the sorted list is built only when the button is used.
            let count = store.index.count(inFolder: row.path)
            Button {
                let cards = store.snapshot.cards.filter { $0.path.hasPrefix(row.path + "/") }
                    .sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
                onPrint(cards.map(\.url), "in \(row.name)")
            } label: { Label("Print All Cards in \(row.name) (\(count))", systemImage: "printer") }
                .disabled(count == 0)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Folder \(row.name)")
    }

    // MARK: Note list column

    private var listTitle: String {
        if searching { return "Search" }
        switch selection {
        case .all: return "All Cards"
        case .recent: return "Recent"
        case .favorites: return "Favorites"
        case .unprinted: return "Unprinted"
        case .pdfs: return "Books & PDFs"
        case .theme(let theme): return "#" + theme
        case .tags(let names): return names.map { "#" + $0 }.joined(separator: " ")
        case .folder(let path): return (path as NSString).lastPathComponent
        }
    }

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
        let key = "\(store.generation)|\(selection)|\(sort)|\(searching)|\(searchVersion)|\(recents)|\(favorites)|\(lastPrint.timeIntervalSince1970)"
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
            case .theme(let theme):
                let paths = Set(store.themes[theme] ?? [])
                base = store.snapshot.cards.filter { paths.contains($0.path) }
            case .tags(let names): base = store.index.cards(taggedWithAll: names)
            case .folder(let path): base = store.snapshot.cards.filter { $0.path.hasPrefix(path + "/") }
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
                let found = await Task.detached(priority: .userInitiated) { index.search(text) }.value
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
            if searching {
                HStack(spacing: 6) {
                    TextField("Search titles, IDs, and text", text: $query)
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

    private func pdfRow(_ path: String) -> some View {
        let url = URL(fileURLWithPath: folder, isDirectory: true).appendingPathComponent(path)
        let count = vaultPDFs.highlights[path] ?? 0
        let place = (path as NSString).deletingLastPathComponent
        let isBook = ReaderLinks.isBook(path)
        return Button { onOpenPDF?(url) } label: {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: isBook ? "book.closed" : "doc.richtext").font(.system(size: 13 * scale)).foregroundStyle(accent.opacity(0.85)).padding(.top, 1)
                VStack(alignment: .leading, spacing: 3) {
                    Text(((path as NSString).lastPathComponent as NSString).deletingPathExtension).font(.system(size: 13 * scale, weight: .medium)).lineLimit(2)
                    Text([place.isEmpty ? nil : place, count > 0 ? "\(count) highlight\(count == 1 ? "" : "s")" : nil].compactMap { $0 }.joined(separator: " · "))
                        .font(.system(size: 11 * scale)).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            .padding(.horizontal, 10 * scale).padding(.vertical, 8 * scale)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help("Open in the Reader. Drag onto a card to link it.")
        .onDrag { NSItemProvider(object: url as NSURL) }
        .contextMenu {
            Button { onOpenPDF?(url) } label: { Label("Open in Reader", systemImage: "book") }
            if let onLinkPDF { Button { onLinkPDF(url) } label: { Label("Insert Link in Card", systemImage: "link") } }
            if let onRenamePDF { Button { onRenamePDF(url) } label: { Label("Rename…", systemImage: "pencil") } }
            Divider()
            Button { onReveal(url) } label: { Label("Show in Finder", systemImage: "folder") }
        }
    }

    // MARK: The native list's rows

    /// The list's row identities (cards, then PDFs), and a lookup for the cards.
    private var listRows: (ids: [String], cards: [String: LibraryCard]) {
        let key = "\(store.generation)|\(selection)|\(sort)|\(searching)|\(searchVersion)|\(recents)|\(favorites)|\(lastPrint.timeIntervalSince1970)|\(currentURL == nil)|\(folder)"
        return rowCache.value(for: key) {
            let cards = listedCards
            var ids: [String] = currentURL == nil ? ["draft"] : []
            ids += cards.map(\.path)
            let pdfs = listedPDFs
            if !pdfs.isEmpty {
                if !cards.isEmpty { ids.append("header:Books & PDFs") }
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
                       meta: subtitle(for: card), symbol: cardType(card)?.systemImage, favorite: isFavorite(card), url: card.url)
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
        let outside = urls.filter { !VaultImport.isInside($0, root) }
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
        if selectedPaths.count > 1 && selected {
            entries.append(.item("Print \(selectedPaths.count) Selected Cards", "printer.dotmatrix") { onPrint(selectedCards.map(\.url), "selected") })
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

    // Selected cards print in the order they appear in the list.
    private var selectedCards: [LibraryCard] { listedCards.filter { selectedPaths.contains($0.path) } }

    private var selectionIcon: String {
        switch selection {
        case .all: return "square.stack"
        case .recent: return "clock"
        case .favorites: return "star"
        case .unprinted: return "printer"
        case .pdfs: return "books.vertical"
        case .theme: return "tag"
        case .tags: return "number"
        case .folder: return "folder"
        }
    }

    private var emptyMessage: String {
        if searching { return query.trimmingCharacters(in: .whitespaces).isEmpty ? "Type to search every card." : "No matching cards." }
        switch selection {
        case .favorites: return "Right-click a card and choose Add to Favorites."
        case .recent: return "Cards you open appear here."
        case .unprinted: return "Every card has been printed since it last changed."
        case .pdfs: return "No PDFs or EPUBs in your notes folder yet. Click Add PDF or EPUB…, or drag one from Finder onto the sidebar."
        default: return "No Markdown cards here yet."
        }
    }

    private var draftRow: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(draftTitle).font(.system(size: 13 * scale, weight: .semibold)).lineLimit(2)
            Text(draftID.map { "\($0) · Draft" } ?? "Unsaved draft").font(.system(size: 11 * scale)).foregroundStyle(.secondary).lineLimit(1)
        }
        .padding(.horizontal, 10 * scale).padding(.vertical, 8 * scale)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(selectionFill, in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(accent.opacity(0.35)))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Current unsaved draft, \(draftTitle)")
        .accessibilityAddTraits(.isSelected)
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

    private func noteRow(_ card: LibraryCard) -> some View {
        let current = isCurrent(card)
        let selected = selectedPaths.contains(card.path)
        return Button {
            // ⌘-click builds a selection for batch printing; a plain click opens the card.
            if NSEvent.modifierFlags.contains(.command) {
                if selected { selectedPaths.remove(card.path) } else { selectedPaths.insert(card.path) }
            } else {
                selectedPaths = []
                open(card)
            }
        } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 4) {
                    Text(current ? draftTitle : card.title).font(.system(size: 13 * scale, weight: current ? .semibold : .medium)).lineLimit(2)
                    if isFavorite(card) { Image(systemName: "star.fill").font(.system(size: 9 * scale)).foregroundStyle(accent) }
                }
                HStack(spacing: 4) {
                    if let mode = cardType(card) { Image(systemName: mode.systemImage).font(.system(size: 9 * scale, weight: .semibold)).foregroundStyle(accent.opacity(0.8)).help(mode.title) }
                    Text(subtitle(for: card)).font(.system(size: 11 * scale)).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            .padding(.horizontal, 10 * scale).padding(.vertical, 8 * scale)
            .frame(maxWidth: .infinity, alignment: .leading)
            .modifier(FileRowBackground(selection: current ? selectionFill : nil, radius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(accent, lineWidth: selected ? 1.5 : 0))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onDrop(of: [.fileURL], isTargeted: nil) { providers in
            // Dropping a card onto another card places it just before that card (manual order);
            // notes from Finder land in that card's folder.
            guard !providers.isEmpty else { return false }
            Self.loadURLs(providers) { urls in
                let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
                let outside = urls.filter { !VaultImport.isInside($0, root) }
                if let dragged = urls.first(where: { VaultImport.isInside($0, root) }) { reorder(dragged, before: card) }
                if !outside.isEmpty { onImport(outside, card.url.deletingLastPathComponent()) }
            }
            return true
        }
        .contextMenu {
            Button { open(card) } label: { Label("Open", systemImage: "doc.text") }.disabled(current)
            Button { onNewCardIn((card.path as NSString).deletingLastPathComponent) } label: { Label("New Card Here", systemImage: "square.and.pencil") }
            Button { onNewFolder((card.path as NSString).deletingLastPathComponent) } label: { Label("New Folder Here", systemImage: "folder.badge.plus") }
            Menu {
                Button("Notes Folder (top level)") { if let root = folderURL("") { onMove(card.url, root) } }
                ForEach(sortedFolders, id: \.self) { path in
                    Button(path) { if let url = folderURL(path) { onMove(card.url, url) } }
                        .disabled((card.path as NSString).deletingLastPathComponent == path)
                }
            } label: { Label("Move to", systemImage: "folder") }
            Divider()
            Button { perform(onOpenParallel, for: card) } label: { Label("Open Beside Current Card", systemImage: "rectangle.split.2x1") }
            Divider()
            Button { onPrint([card.url], "") } label: { Label("Print Card", systemImage: "printer") }
            if let onAddToRegister { Button { onAddToRegister(card.url) } label: { Label("Add to Index…", systemImage: "character.book.closed") } }
            if let id = card.cardID {
                // The branch itself is gathered only when the menu item is chosen.
                Button { onPrint(KasterSequence.branch(of: card, in: store.snapshot.cards).map(\.url), "in the \(id) branch") } label: {
                    Label("Print Card and Its Branch (\(branchSizes[id.lowercased()] ?? 1))", systemImage: "arrow.triangle.branch")
                }
            }
            if selectedPaths.count > 1 && selected {
                Button { onPrint(selectedCards.map(\.url), "selected") } label: { Label("Print \(selectedPaths.count) Selected Cards", systemImage: "printer.dotmatrix") }
            }
            Divider()
            Button { favorites = KasterPathList.toggle(card.url, in: favorites) } label: {
                Label(isFavorite(card) ? "Remove from Favorites" : "Add to Favorites", systemImage: isFavorite(card) ? "star.slash" : "star")
            }
            Divider()
            Button { perform(onReveal, for: card) } label: { Label("Show in Finder", systemImage: "folder") }
            Button { perform(onCopyPath, for: card) } label: { Label("Copy Path", systemImage: "doc.on.doc") }
            Divider()
            Button { perform(onDuplicate, for: card) } label: { Label("Duplicate", systemImage: "plus.square.on.square") }
            Button { perform(onRename, for: card) } label: { Label("Rename File…", systemImage: "pencil") }
                .disabled(isOpen(card) && !current)
                .help(isOpen(card) && !current ? "This file is open in another workspace." : "Change the filename, not the note heading.")
            Button(role: .destructive) { perform(onTrash, for: card) } label: { Label("Move to Trash", systemImage: "trash") }
                .disabled(isOpen(card) && !current)
                .help(isOpen(card) && !current ? "This file is open in another workspace." : "Move this file to Trash.")
        }
        .help(card.path)
        .onDrag { NSItemProvider(object: card.url as NSURL) }
        .accessibilityLabel(card.cardID.map { "\(card.title), ID \($0)" } ?? card.title)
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

