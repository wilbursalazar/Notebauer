import SwiftUI
import UniformTypeIdentifiers

/// What the sidebar shows: a smart list, a folder, a tag, or a workspace.
enum PadPlace: Hashable {
    case all, recent, favorites, unprinted, pdfs
    case tag(String)
    case folder(String)
    /// A stack (in a folder, or a manuscript section's): its cards in the stack's order.
    case stack(board: UUID, pile: UUID)
    case exposition
    case boards

    var isCardList: Bool {
        switch self {
        case .exposition, .boards, .pdfs: return false
        default: return true
        }
    }
}

// MARK: The sidebar

/// The Library: smart lists, workspaces, folders (as a tree) and tags, as on the Mac. Cards
/// dragged onto a folder move there; files from the Files app are added to it.
struct PadSidebar: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    @Binding var place: PadPlace?
    let settings: () -> Void
    @AppStorage("kasterPadExpandedFolders") private var expandedStore = ""
    @AppStorage("kasterPadSidebarFolded") private var foldedStore = ""
    @State private var prompt: PadNamePrompt?
    @State private var target: String?

    private var expanded: Set<String> { Set(KasterPathList.decode(expandedStore)) }

    var body: some View {
        List(selection: $place) {
            Section("Library") {
                smart("All Cards", "square.stack", .all, count: library.snapshot.cards.count)
                smart("Recent", "clock", .recent)
                smart("Favorites", "star", .favorites)
                smart("Unprinted", "printer", .unprinted, count: workspace.unprintedCards.count)
                smart("PDFs", "doc.richtext", .pdfs)
            }
            Section("Workspaces") {
                Label("Exposition", systemImage: "text.alignleft").tag(PadPlace.exposition)
                    // Cards (or folders) dropped here become manuscripts, after a question.
                    .onDrop(of: [.text], isTargeted: nil) { providers in
                        PadDrag.load(providers) { paths in
                            guard let root = workspace.root else { return }
                            let urls = paths.compactMap { path -> URL? in
                                if let folder = PadDrag.folder(from: path) { return root.appendingPathComponent(folder, isDirectory: true) }
                                return library.index.card(path: path)?.url
                            }
                            workspace.requestConversion(urls)
                        }
                    }
                Label("Boards", systemImage: "rectangle.3.group").tag(PadPlace.boards)
            }
            Section(isExpanded: sectionBinding("folders")) {
                ForEach(children(of: ""), id: \.self) { path in FolderNode(path: path, sidebar: self) }
            } header: {
                Text("Folders")
                    .contextMenu { Button { askNewFolder(inside: "") } label: { Label("New Folder…", systemImage: "folder.badge.plus") } }
            }
            if !library.index.tags.isEmpty {
                Section("Tags", isExpanded: sectionBinding("tags")) {
                    ForEach(library.index.tags, id: \.name) { tag in
                        HStack {
                            Label(tag.name, systemImage: "number")
                            Spacer()
                            Text("\(tag.count)").foregroundStyle(.secondary).font(.caption)
                        }.tag(PadPlace.tag(tag.name))
                    }
                }
            }
        }
        .listStyle(.sidebar)
        .navigationTitle("Kaster")
        .toolbar {
            ToolbarItem { Button(action: settings) { Image(systemName: "gearshape") }.help("Settings (⌘,)") }
            ToolbarItem { Button { askNewFolder(inside: selectedFolder ?? "") } label: { Image(systemName: "folder.badge.plus") }.help("New Folder") }
        }
        .namePrompt($prompt)
    }

    private var selectedFolder: String? { if case .folder(let path) = place { return path }; return nil }

    private func smart(_ title: String, _ symbol: String, _ value: PadPlace, count: Int? = nil) -> some View {
        HStack {
            Label(title, systemImage: symbol)
            Spacer()
            if let count, count > 0 { Text("\(count)").foregroundStyle(.secondary).font(.caption) }
        }
        .tag(value)
        .onDrop(of: [.text], isTargeted: nil) { providers in
            guard value == .favorites else { return false }
            return PadDrag.load(providers) { paths in workspace.toggleFavorite(paths.compactMap { library.index.card(path: $0) }.filter { !workspace.isFavorite($0) }) }
        }
    }

    private func sectionBinding(_ name: String) -> Binding<Bool> {
        Binding(get: { !SidebarSections.collapsed(foldedStore).contains(name) },
                set: { _ in foldedStore = SidebarSections.toggling(name, in: foldedStore) })
    }

    // MARK: Folders

    /// Folders shown in the tree: not Exposition's (it's a workspace), not hidden ones.
    fileprivate func children(of parent: String) -> [String] {
        library.folderPaths
            .filter { path in
                let up = (path as NSString).deletingLastPathComponent
                guard up == parent else { return false }
                if path == Exposition.directory || path.hasPrefix(Exposition.directory + "/") { return false }
                if path == "Workspaces" && library.index.count(inFolder: path) == 0
                    && !library.folderPaths.contains(where: { $0.hasPrefix("Workspaces/") && !$0.hasPrefix(Exposition.directory) }) { return false }
                return true
            }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    fileprivate func isExpanded(_ path: String) -> Binding<Bool> {
        Binding(get: { expanded.contains(path) }, set: { open in
            var set = expanded
            if open { set.insert(path) } else { set.remove(path) }
            expandedStore = KasterPathList.encode(set.sorted())
        })
    }

    fileprivate func folderLabel(_ path: String) -> some View {
        HStack {
            Label((path as NSString).lastPathComponent, systemImage: target == path ? "folder.fill" : "folder")
            Spacer()
            let count = library.index.count(inFolder: path)
            if count > 0 { Text("\(count)").foregroundStyle(.secondary).font(.caption) }
        }
        .tag(PadPlace.folder(path))
        .listRowBackground(target == path ? Color.accentColor.opacity(0.18) : nil)
        .draggable(PadDrag.folderText(path))
        .onDrop(of: [.text, .item], isTargeted: Binding(get: { target == path }, set: { target = $0 ? path : (target == path ? nil : target) })) { providers in
            drop(providers, into: path)
        }
        .contextMenu {
            Button { workspace.newCard(inFolder: path) } label: { Label("New Card Here", systemImage: "square.and.pencil") }
            Button { askNewFolder(inside: path) } label: { Label("New Folder Inside…", systemImage: "folder.badge.plus") }
            Divider()
            Button { askRename(path) } label: { Label("Rename Folder…", systemImage: "pencil") }
            Button { workspace.openFolderAsBoard(path) } label: { Label("Open Folder as Board", systemImage: "rectangle.3.group") }
            Button { if let root = workspace.root { workspace.convertToManuscripts([root.appendingPathComponent(path, isDirectory: true)]) } } label: {
                Label("Convert Folder to Exposition", systemImage: "doc.text")
            }
            Button { workspace.printCards(library.snapshot.cards.filter { $0.path.hasPrefix(path + "/") }, label: "in \((path as NSString).lastPathComponent)") } label: {
                Label("Print Folder", systemImage: "printer")
            }
        }
    }

    /// A drop on a folder: Kaster cards or folders move into it; files from elsewhere are added.
    private func drop(_ providers: [NSItemProvider], into path: String) -> Bool {
        if PadDrag.load(providers, done: { paths in
            let folders = paths.compactMap(PadDrag.folder(from:))
            let cards = paths.filter { PadDrag.folder(from: $0) == nil }.compactMap { library.index.card(path: $0) }
            if !cards.isEmpty { workspace.move(cards, toFolder: path) }
            if let root = workspace.root {
                for folder in folders where folder != path {
                    let old = root.appendingPathComponent(folder, isDirectory: true)
                    workspace.moveFolder(old, to: root.appendingPathComponent(path, isDirectory: true).appendingPathComponent(old.lastPathComponent, isDirectory: true))
                }
            }
        }) { return true }
        workspace.importDropped(providers, into: path)
        return true
    }

    private func askNewFolder(inside parent: String) {
        prompt = PadNamePrompt(title: "New Folder", message: parent.isEmpty ? "A folder in your notes folder." : "A folder inside \(parent).", action: "Create") { name in
            workspace.newFolder(named: name, inside: parent)
            if !parent.isEmpty { isExpanded(parent).wrappedValue = true }
        }
    }

    private func askRename(_ path: String) {
        prompt = PadNamePrompt(title: "Rename Folder", message: "Cards inside keep their names; links that use the folder path are updated.",
                               initial: (path as NSString).lastPathComponent, action: "Rename") { name in
            workspace.renameFolder(path, to: name)
            if case .folder(let current) = place, current == path {
                place = .folder(((path as NSString).deletingLastPathComponent as NSString).appendingPathComponent(KasterVault.cleanTitle(name)))
            }
        }
    }
}

/// One folder in the tree, with its subfolders folded inside.
private struct FolderNode: View {
    let path: String
    let sidebar: PadSidebar
    var body: some View {
        let inner = sidebar.children(of: path)
        if inner.isEmpty {
            sidebar.folderLabel(path)
        } else {
            DisclosureGroup(isExpanded: sidebar.isExpanded(path)) {
                ForEach(inner, id: \.self) { child in FolderNode(path: child, sidebar: sidebar) }
            } label: { sidebar.folderLabel(path) }
        }
    }
}

extension PadDrag {
    static let folderPrefix = "kaster-card:folder//"
    static func folderText(_ path: String) -> String { folderPrefix + path }
    /// A dragged folder's path ("folder//" marks it), or nil for a card.
    static func folder(from dragged: String) -> String? {
        dragged.hasPrefix("folder//") ? String(dragged.dropFirst("folder//".count)) : nil
    }
}

// MARK: The card list

enum PadSort: String, CaseIterable {
    case manual, modified, id, title
    var title: String {
        switch self {
        case .manual: return "Manual"
        case .modified: return "Date Modified"
        case .id: return "Card ID"
        case .title: return "Title"
        }
    }
}

/// The cards in the chosen list: search, sort, colour labels, favourites, and every card action
/// (long-press, swipe, or Select for several at once). In Manual order, Select lets you drag
/// cards into place; the order is saved in the cards, as on the Mac.
struct PadCardList: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    let place: PadPlace
    @AppStorage("kasterNoteSort") private var storedSort = PadSort.modified.rawValue
    @State private var query = ""
    @State private var chosen: Set<String> = []
    @State private var editMode = EditMode.inactive
    @State private var trashing: [LibraryCard] = []
    @State private var moving: [LibraryCard] = []
    @State private var prompt: PadNamePrompt?
    @Environment(\.horizontalSizeClass) private var sizeClass
    private let cache = DerivedCache<[LibraryCard]>()

    private var sort: PadSort { PadSort(rawValue: storedSort) ?? .modified }
    private var editing: Bool { editMode.isEditing }
    private var selectedCards: [LibraryCard] { cards.filter { chosen.contains($0.path) } }

    var body: some View {
        List(selection: $chosen) {
            ForEach(cards) { card in
                row(card)
            }
            .onMove(perform: sort == .manual && query.isEmpty && !isStack ? reorder : nil)
        }
        .listStyle(.plain)
        .environment(\.editMode, $editMode)
        .searchable(text: $query, prompt: "Search cards or #tags")
        .navigationTitle(title)
        .overlay {
            if library.loading && cards.isEmpty { ProgressView("Reading cards…") }
            else if cards.isEmpty { ContentUnavailableView(query.isEmpty ? "No Cards" : "No Matches", systemImage: "rectangle.stack",
                                                          description: Text(query.isEmpty ? emptyHint : "Try other words.")) }
        }
        .toolbar { toolbar }
        .onChange(of: chosen) { _, value in
            guard !editing, value.count == 1, let path = value.first, path != workspace.openPath else { return }
            workspace.openPath = path
        }
        .onChange(of: workspace.openPath) { _, path in if !editing { chosen = path.map { [$0] } ?? [] } }
        .onChange(of: editMode) { _, mode in if !mode.isEditing { chosen = workspace.openPath.map { [$0] } ?? [] } }
        .onAppear { chosen = workspace.openPath.map { [$0] } ?? [] }
        .onDrop(of: [.text, .item], isTargeted: nil) { providers in
            let folder = folderPath ?? ""
            if PadDrag.load(providers, done: { paths in
                let cards = paths.compactMap { library.index.card(path: $0) }
                if case .stack(let board, let pile) = place { workspace.addToStack(cards, board: board, pile: pile) }
                else if folderPath != nil { workspace.move(cards, toFolder: folder) }
            }) { return true }
            workspace.importDropped(providers, into: folder)
            return true
        }
        .confirmationDialog(trashing.count == 1 ? "Move “\(trashing.first?.title ?? "")” to the Trash?" : "Move \(trashing.count) cards to the Trash?",
                            isPresented: Binding(get: { !trashing.isEmpty }, set: { if !$0 { trashing = [] } }), titleVisibility: .visible) {
            Button("Move to Trash", role: .destructive) { workspace.trash(trashing); trashing = []; editMode = .inactive }
        } message: { Text("Links to \(trashing.count == 1 ? "this card" : "these cards") may no longer work. You can get them back from Recently Deleted in Files.") }
        .sheet(isPresented: Binding(get: { !moving.isEmpty }, set: { if !$0 { moving = [] } })) {
            PadFolderPicker(library: library, title: moving.count == 1 ? "Move “\(moving[0].title)”" : "Move \(moving.count) Cards") { folder in
                workspace.move(moving, toFolder: folder); moving = []; editMode = .inactive
            }
        }
        .namePrompt($prompt)
    }

    // MARK: Which cards

    private var folderPath: String? { if case .folder(let path) = place { return path }; return nil }
    private var isStack: Bool { if case .stack = place { return true }; return false }

    private var title: String {
        switch place {
        case .all: return "All Cards"
        case .recent: return "Recent"
        case .favorites: return "Favorites"
        case .unprinted: return "Unprinted"
        case .tag(let name): return "#" + name
        case .folder(let path): return (path as NSString).lastPathComponent
        case .stack(let board, let pile): return workspace.stackTitle(board: board, pile: pile) ?? "Stack"
        default: return "Cards"
        }
    }

    private var emptyHint: String {
        switch place {
        case .favorites: return "Long-press a card and choose Favorite, or drag cards here."
        case .unprinted: return "Every card has been printed since it last changed."
        case .folder: return "Press ⌘N for a new card here, or drop cards and files on this folder."
        default: return "Press ⌘N for a new card."
        }
    }

    var cards: [LibraryCard] {
        let key = "\(library.generation)|\(place)|\(sort)|\(query)|\(workspace.listVersion)|\(workspace.boardsVersion)"
        return cache.value(for: key) { compute() }
    }

    private func compute() -> [LibraryCard] {
        let base: [LibraryCard]
        let q = query.trimmingCharacters(in: .whitespaces)
        switch place {
        case .all: base = library.snapshot.cards
        case .recent: return filter(workspace.recentCards, q)
        case .favorites: base = workspace.favoriteCards
        case .unprinted: base = workspace.unprintedCards
        case .tag(let name): base = library.index.cards(taggedWithAll: [name])
        case .folder(let path): base = library.snapshot.cards.filter { $0.path.hasPrefix(path + "/") }
        case .stack(let board, let pile): return filter(workspace.stackCards(board: board, pile: pile), q)
        default: base = []
        }
        let found = filter(base, q)
        switch sort {
        case .manual: return library.index.sortedByOrder(found)
        case .modified: return found.sorted { (library.modified[$0.path] ?? .distantPast) > (library.modified[$1.path] ?? .distantPast) }
        case .id: return found.sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
        case .title: return found.sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        }
    }

    private func filter(_ list: [LibraryCard], _ q: String) -> [LibraryCard] {
        guard !q.isEmpty else { return list }
        let matching = Set(library.index.search(q).map(\.path))
        return list.filter { matching.contains($0.path) }
    }

    // MARK: Rows

    private func row(_ card: LibraryCard) -> some View {
        PadCardRow(card: card, favorite: workspace.isFavorite(card), label: CardLabel.of(card.content),
                   modified: library.modified[card.path], showFolder: folderPath == nil)
            .tag(card.path)
            .draggable(PadDrag.text(chosen.contains(card.path) && editing ? Array(chosen) : [card.path]))
            .contextMenu { menu(for: [card]) } preview: { PadCardPreview(card: card) }
            .swipeActions(edge: .leading) {
                Button { workspace.toggleFavorite([card]) } label: { Label("Favorite", systemImage: workspace.isFavorite(card) ? "star.slash" : "star") }.tint(.yellow)
            }
            .swipeActions(edge: .trailing) {
                Button(role: .destructive) { trashing = [card] } label: { Label("Trash", systemImage: "trash") }
                Button { moving = [card] } label: { Label("Move", systemImage: "folder") }.tint(.indigo)
            }
    }

    @ViewBuilder private func menu(for cards: [LibraryCard]) -> some View {
        if cards.count == 1, let card = cards.first {
            Button { workspace.openPath = card.path } label: { Label("Open", systemImage: "doc.text") }
            if sizeClass != .compact {
                Button { workspace.besidePath = card.path } label: { Label("Open Beside", systemImage: "rectangle.split.2x1") }
            }
            Divider()
            Button { askRename(card) } label: { Label("Rename…", systemImage: "pencil") }
            Button { workspace.duplicate(card) } label: { Label("Duplicate", systemImage: "plus.square.on.square") }
        }
        Button { moving = cards } label: { Label("Move to…", systemImage: "folder") }
        Button { workspace.convertToManuscripts(cards.map(\.url)); editMode = .inactive } label: {
            Label(cards.count > 1 ? "Convert \(cards.count) Cards to Exposition" : "Convert to Exposition", systemImage: "doc.text")
        }
        Menu {
            ForEach(CardLabel.allCases) { label in
                Button { workspace.setColor(label, on: cards) } label: { Label(label.title, systemImage: "circle.fill") }.tint(label.color)
            }
            Divider()
            Button { workspace.setColor(nil, on: cards) } label: { Label("No Colour", systemImage: "circle.slash") }
        } label: { Label("Colour", systemImage: "paintpalette") }
        Button { workspace.toggleFavorite(cards) } label: {
            cards.allSatisfy(workspace.isFavorite) ? Label("Remove from Favorites", systemImage: "star.slash") : Label("Favorite", systemImage: "star")
        }
        if case .stack(let board, let pile) = place {
            Button { workspace.removeFromStack(cards, board: board, pile: pile) } label: { Label("Remove from Stack", systemImage: "minus.square") }
        }
        Menu {
            ForEach(workspace.stackListings, id: \.pile) { listing in
                Button("\(listing.title) (\(listing.board))") { workspace.addToStack(cards, board: listing.boardID, pile: listing.pile) }
            }
        } label: { Label("Add to Stack", systemImage: "square.stack.3d.up") }
        Divider()
        Button { workspace.printCards(cards, label: "") } label: { Label(cards.count == 1 ? "Print" : "Print \(cards.count) Cards", systemImage: "printer") }
        if cards.count == 1, let card = cards.first, card.cardID.map(LuhmannIDs.isLuhmann) == true {
            Button { workspace.printBranch(of: card) } label: { Label("Print Branch", systemImage: "arrow.triangle.branch") }
        }
        if cards.count == 1, let card = cards.first {
            ShareLink(item: card.url) { Label("Share…", systemImage: "square.and.arrow.up") }
        }
        Divider()
        Button(role: .destructive) { trashing = cards } label: { Label("Move to Trash", systemImage: "trash") }
    }

    private func askRename(_ card: LibraryCard) {
        prompt = PadNamePrompt(title: "Rename Card", message: "The title and filename change together, and links to the card follow.",
                               initial: card.title, action: "Rename") { name in workspace.rename(card, to: name) }
    }

    private func reorder(_ from: IndexSet, _ to: Int) {
        var list = cards
        list.move(fromOffsets: from, toOffset: to)
        workspace.saveManualOrder(list)
    }

    // MARK: Toolbar

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if editing {
            ToolbarItemGroup(placement: .bottomBar) {
                let some = !chosen.isEmpty
                Button { moving = selectedCards } label: { Label("Move", systemImage: "folder") }.disabled(!some)
                Menu {
                    ForEach(CardLabel.allCases) { label in Button(label.title) { workspace.setColor(label, on: selectedCards) } }
                    Button("No Colour") { workspace.setColor(nil, on: selectedCards) }
                } label: { Label("Colour", systemImage: "paintpalette") }.disabled(!some)
                Button { workspace.toggleFavorite(selectedCards) } label: { Label("Favorite", systemImage: "star") }.disabled(!some)
                Button { workspace.printCards(selectedCards, label: "") } label: { Label("Print", systemImage: "printer") }.disabled(!some)
                Spacer()
                Button(role: .destructive) { trashing = selectedCards } label: { Label("Trash", systemImage: "trash") }.disabled(!some)
            }
        }
        ToolbarItemGroup(placement: .primaryAction) {
            Menu {
                Picker("Sort", selection: $storedSort) { ForEach(PadSort.allCases, id: \.rawValue) { Text($0.title).tag($0.rawValue) } }
                Divider()
                Button { workspace.printCards(cards, label: "from \(title)") } label: { Label("Print Every Card Here", systemImage: "printer") }.disabled(cards.isEmpty)
                Button { workspace.printCards(workspace.unprintedCards, label: "changed since your last print") } label: {
                    Label("Print What's New Since Last Print (\(workspace.unprintedCards.count))", systemImage: "printer.dotmatrix")
                }.disabled(workspace.unprintedCards.isEmpty)
            } label: { Image(systemName: "arrow.up.arrow.down") }.help("Sort and print")
            Button(editing ? "Done" : "Select") { withAnimation { editMode = editing ? .inactive : .active } }
            Menu {
                ForEach([KasterMode.zettel, .research, .quick], id: \.self) { mode in
                    Button { workspace.newCard(mode, folder: folderPath) } label: { Label("New \(mode.title) Card", systemImage: mode.padSymbol) }
                }
                Divider()
                Button { workspace.clipping = PadClipDraft() } label: { Label("Clip a Web Page…", systemImage: "globe") }
            } label: { Image(systemName: "square.and.pencil") } primaryAction: {
                if let folderPath { workspace.newCard(inFolder: folderPath) } else { workspace.newCard(workspace.preferredNewCardType) }
            }
            .help("New Card (⌘N)")
        }
    }
}

/// One card in the list: colour label, title, opening words, then ID, folder and date.
struct PadCardRow: View {
    let card: LibraryCard
    let favorite: Bool
    let label: CardLabel?
    let modified: Date?
    var showFolder = true

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Capsule().fill(label?.color ?? .clear).frame(width: 4).padding(.vertical, 2)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(card.title).font(.body.weight(.semibold)).lineLimit(1)
                    if favorite { Image(systemName: "star.fill").font(.caption2).foregroundStyle(.yellow) }
                }
                let preview = NotePreview.text(PadCardRow.readableLinks(card.content))
                if !preview.isEmpty { Text(preview).font(.subheadline).foregroundStyle(.secondary).lineLimit(2) }
                HStack(spacing: 6) {
                    if let id = card.cardID { Text(id).monospacedDigit().fontWeight(.medium) }
                    if showFolder { Text((card.path as NSString).deletingLastPathComponent) }
                    if let modified { Text(KasterDates.relative(modified)) }
                }
                .font(.caption).foregroundStyle(.tertiary).lineLimit(1)
            }
        }
        .padding(.vertical, 4)
    }
}

extension PadCardRow {
    /// [[target|label]] and [[folder/name]] read as their label or name in previews.
    static func readableLinks(_ text: String) -> String {
        text.replacingOccurrences(of: "\\[\\[(?:[^\\]|\\n]*\\|)?(?:[^\\]\\n]*/)?([^\\]\\n|]+)\\]\\]", with: "$1", options: .regularExpression)
    }
}

/// A long-press preview: the card's text as it reads.
struct PadCardPreview: View {
    let card: LibraryCard
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(card.title).font(.headline)
            Text(NotePreview.text(PadCardRow.readableLinks(card.content))).font(.body).foregroundStyle(.secondary)
        }
        .padding(20).frame(width: 360, alignment: .leading)
    }
}

/// Chooses a folder of the vault (Move to…), with a search field.
struct PadFolderPicker: View {
    @ObservedObject var library: LibraryStore
    let title: String
    let choose: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List {
                if query.isEmpty {
                    Button { choose("") } label: { Label("Notes folder (top)", systemImage: "externaldrive") }
                }
                ForEach(folders, id: \.self) { path in
                    Button { choose(path) } label: {
                        Label((path as NSString).lastPathComponent, systemImage: "folder")
                            .padding(.leading, query.isEmpty ? CGFloat(path.split(separator: "/").count - 1) * 16 : 0)
                    }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find a folder")
            .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }

    private var folders: [String] {
        let all = library.folderPaths.filter { path in
            !path.hasPrefix(Exposition.directory)
                && !(path == "Workspaces" && !library.folderPaths.contains { $0.hasPrefix("Workspaces/") && !$0.hasPrefix(Exposition.directory) })
        }.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        let q = query.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? all : all.filter { $0.localizedCaseInsensitiveContains(q) }
    }
}

/// The vault's PDFs, to read in the Reader.
struct PadPDFList: View {
    @ObservedObject var workspace: PadWorkspace
    @State private var pdfs: [String] = []
    @State private var query = ""
    var body: some View {
        List(pdfs.filter { query.isEmpty || $0.localizedCaseInsensitiveContains(query) }, id: \.self) { path in
            Button {
                if let root = workspace.root { workspace.openVaultPDF(root.appendingPathComponent(path)) }
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Label((path as NSString).lastPathComponent, systemImage: "doc.richtext")
                    Text((path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .listStyle(.plain)
        .searchable(text: $query, prompt: "Find a PDF")
        .overlay { if pdfs.isEmpty { ContentUnavailableView("No PDFs", systemImage: "doc.richtext", description: Text("Drop PDFs from Files on a folder to add them.")) } }
        .navigationTitle("PDFs")
        .toolbar { ToolbarItem(placement: .primaryAction) { Button { workspace.showPDFPicker = true } label: { Image(systemName: "plus") }.help("Read a PDF from Files") } }
        .task { pdfs = workspace.vaultPDFs() }
    }
}
