import SwiftUI
import AppKit
import UniformTypeIdentifiers

// MARK: Each manuscript's section stacks (piles on its board)

/// The manuscript's board and its section piles, read from and saved to the vault's boards file
/// (the same file the Board uses, so stacks show there too).
/// A stack anywhere: on a manuscript's board (a section) or on any other board.
struct StackRef: Hashable {
    let board: UUID
    let stack: UUID
}

@MainActor
final class ExpositionStacks: ObservableObject {
    @Published private(set) var board: NamedBoard?
    /// Every board in the vault (to pull up any stack beside the manuscript).
    @Published private(set) var boards: [NamedBoard] = []
    @Published private(set) var piles: [String: UUID] = [:]
    @Published var problem = ""
    private var root: URL?
    private var manuscriptPath: String?
    private var title = ""
    private var sections: [ManuscriptSection] = []
    /// The library, for keeping linked folders' stacks in step.
    var libraryCards: [LibraryCard] = []
    var libraryIndex: LibraryIndex?

    /// Finds (or makes) the manuscript's board and its piles for these sections.
    func sync(root: URL, manuscript: URL?, title: String, sections: [ManuscriptSection]) {
        self.root = root
        self.title = title
        self.sections = sections
        guard let manuscript, let path = KasterVault.relativePath(of: manuscript, in: root) else {
            board = nil; piles = [:]; manuscriptPath = nil; return
        }
        manuscriptPath = path
        mutate { _ in }
    }

    /// The cards in a section's stack, in the pile's order.
    func cards(for key: String?, index: LibraryIndex) -> [LibraryCard] {
        guard let key, let pile = piles[key], let board else { return [] }
        return board.members(of: pile).compactMap { $0.card(in: index) }
    }

    func attach(_ cards: [LibraryCard], to key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            for card in cards { _ = ManuscriptBoards.attach(card, to: pile, in: &boards[i]) }
        }
    }

    /// A card file just written (the library hasn't read it yet) joins a section's stack.
    func attachNew(path: String, uid: String? = nil, to key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            _ = ManuscriptBoards.attach(path: path, uid: uid, to: pile, in: &boards[i])
        }
    }

    /// The stack's order is yours: puts cards (adding any not yet in it) just before `target`
    /// (nil = at the end).
    func place(_ cards: [LibraryCard], before target: String?, in key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            for card in cards { _ = ManuscriptBoards.attach(card, to: pile, in: &boards[i]) }
            let members = boards[i].members(of: pile)
            let targetPin = target.flatMap { path in members.first { $0.path == path }?.id }
            for card in cards where card.path != target {
                if let pin = members.first(where: { $0.path == card.path })?.id ?? boards[i].members(of: pile).first(where: { $0.path == card.path })?.id {
                    boards[i].reorder(pin, before: targetPin, inStack: pile)
                }
            }
        }
    }

    /// A section's stack, as a reference.
    func ref(forSection key: String?) -> StackRef? {
        guard let key, let pile = piles[key], let board else { return nil }
        return StackRef(board: board.id, stack: pile)
    }

    func cards(at ref: StackRef?, index: LibraryIndex) -> [LibraryCard] {
        guard let ref, let board = boards.first(where: { $0.id == ref.board }) else { return [] }
        return board.members(of: ref.stack).compactMap { $0.card(in: index) }
    }

    func title(of ref: StackRef) -> (board: String, stack: String)? {
        guard let board = boards.first(where: { $0.id == ref.board }), let pile = board.piles.first(where: { $0.id == ref.stack }) else { return nil }
        return (board.manuscript != nil ? board.name.replacingOccurrences(of: "Exposition · ", with: "") : board.name, pile.title)
    }

    /// Every stack on every board, for the picker: (where, its name, how many cards).
    var allStacks: [(ref: StackRef, board: String, stack: String, count: Int, manuscript: Bool)] {
        boards.flatMap { board in
            board.piles.map { pile in
                (StackRef(board: board.id, stack: pile.id),
                 board.manuscript != nil ? board.name.replacingOccurrences(of: "Exposition · ", with: "") : board.name,
                 pile.title, board.members(of: pile.id).count, board.manuscript != nil)
            }
        }
    }

    /// Puts cards (adding any not yet in it) just before `target` in any stack (nil = at the end).
    func place(_ cards: [LibraryCard], before target: String?, at ref: StackRef) {
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }), boards[i].piles.contains(where: { $0.id == ref.stack }) else { return }
            for card in cards where !boards[i].members(of: ref.stack).contains(where: { $0.path == card.path }) {
                // A card already loose on that board moves into the stack; otherwise it joins.
                if let loose = boards[i].pins.first(where: { $0.path == card.path && $0.pileID == nil }) { boards[i].put(loose.id, in: ref.stack) }
                else { _ = ManuscriptBoards.attach(card, to: ref.stack, in: &boards[i]) }
            }
            let targetPin = target.flatMap { path in boards[i].members(of: ref.stack).first { $0.path == path }?.id }
            for card in cards where card.path != target {
                if let pin = boards[i].members(of: ref.stack).first(where: { $0.path == card.path })?.id {
                    boards[i].reorder(pin, before: targetPin, inStack: ref.stack)
                }
            }
        }
    }

    func detach(_ path: String, at ref: StackRef) {
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }) else { return }
            ManuscriptBoards.detach(path, from: ref.stack, in: &boards[i])
        }
    }

    /// Reads the boards again (another window or the Board may have changed them).
    func reload() { mutate { _ in } }

    /// Links a folder to a section's stack (its cards join and stay in step with it).
    func link(folder: String, to ref: StackRef) {
        guard let index = libraryIndex else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }) else { return }
            ManuscriptBoards.link(folder: folder, to: ref.stack, in: &boards[i], cards: self.libraryCards, index: index)
        }
    }

    func unlink(folder: String, from ref: StackRef) {
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }) else { return }
            ManuscriptBoards.unlink(folder: folder, from: ref.stack, in: &boards[i])
        }
    }

    /// A new board from research cards: one stack per section (in order), laid out in rows.
    /// Returns the board's id.
    @discardableResult
    func makeBoard(named name: String, groups: [(title: String, cards: [LibraryCard])]) -> UUID? {
        var made: UUID?
        mutate { boards in
            var board = NamedBoard(name: name)
            board.freeform = true
            for (i, group) in groups.enumerated() where !group.cards.isEmpty {
                let pile = BoardPile(title: group.title, position: CGPoint(x: 20 + CGFloat(i % 3) * 400, y: 20 + CGFloat(i / 3) * 520))
                board.piles.append(pile)
                for card in group.cards { _ = ManuscriptBoards.attach(card, to: pile.id, in: &board) }
            }
            boards.append(board)
            made = board.id
        }
        return made
    }

    /// The folders linked to a stack.
    func folders(of ref: StackRef) -> [String] {
        boards.first { $0.id == ref.board }?.piles.first { $0.id == ref.stack }?.folders ?? []
    }

    func detach(_ path: String, from key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            ManuscriptBoards.detach(path, from: pile, in: &boards[i])
        }
    }

    /// Reads the latest boards, syncs this manuscript's piles, applies the change and saves (only
    /// if something changed), never overwriting a change the Board made meanwhile.
    private func mutate(_ change: (inout [NamedBoard]) -> Void) {
        guard let root, let manuscriptPath else { return }
        let url = BoardFiles.url(root)
        for _ in 0..<2 {
            do {
                let previous = try BoardFiles.read(url)
                var boards = previous
                let synced = ManuscriptBoards.sync(&boards, manuscript: manuscriptPath, title: title, sections: sections)
                change(&boards)
                // Linked folders: new cards join, cards that left go.
                if let index = libraryIndex, let i = boards.firstIndex(where: { $0.id == synced.board }) {
                    ManuscriptBoards.syncLinkedFolders(&boards[i], cards: libraryCards, index: index)
                }
                if boards != previous { try BoardFiles.save(boards, replacing: previous, at: url) }
                self.boards = boards
                board = boards.first { $0.id == synced.board }
                piles = synced.piles
                problem = ""
                return
            } catch CocoaError.fileWriteFileExists {
                continue   // the Board saved meanwhile: read again and retry
            } catch {
                problem = "Couldn't update this manuscript's stacks: \(error.localizedDescription)"
                return
            }
        }
    }
}

// MARK: The outline (left)

struct ExpositionOutline: View {
    let sections: [ManuscriptSection]
    let current: String?
    let select: (ManuscriptSection) -> Void
    /// Kept visible (true) or shown when the pointer reaches the left edge (false); nil = no choice.
    var pinned: Bool? = nil
    var togglePinned: () -> Void = {}
    /// Cards, folders or stacks dropped on a section: they join its stack.
    var drop: ((ManuscriptSection, [URL]) -> Void)? = nil
    /// A section dragged in the outline and let go before another (nil = at the end).
    var moveSection: ((String, String?) -> Void)? = nil
    @State private var dropTarget: String?
    @State private var hovered: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("OUTLINE").font(.system(size: 11, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
                Spacer()
                if let pinned {
                    Button(action: togglePinned) { Image(systemName: pinned ? "pin.fill" : "pin").font(.system(size: 11)) }
                        .buttonStyle(.plain).foregroundStyle(.secondary)
                        .help(pinned ? "Show the outline only when the pointer reaches the left edge" : "Keep the outline visible")
                        .accessibilityLabel(pinned ? "Show the outline on hover" : "Keep the outline visible")
                }
            }
            .padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 8)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) {
                    if sections.isEmpty {
                        Text("Start a line with # for a chapter, ## for a section or ### for a subsection. Then drop cards, a folder or a stack on it to gather its research.")
                            .font(.caption).foregroundStyle(.secondary).padding(.horizontal, 14).fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(sections) { section in
                        let selected = section.key == current
                        Button { select(section) } label: {
                            Text(section.title)
                                .font(.system(size: section.level == 3 ? 12 : 13, weight: section.level == 1 ? .medium : .regular))
                                .foregroundStyle(selected ? .primary : (section.level == 1 ? .primary : .secondary))
                                .lineLimit(2)
                                .padding(.leading, CGFloat(section.level - 1) * 14)
                                .padding(.horizontal, 8).padding(.vertical, 5)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(RoundedRectangle(cornerRadius: 6).fill(selected ? Color.accentColor.opacity(0.16) : hovered == section.key ? Color.primary.opacity(0.05) : .clear))
                                .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.accentColor, lineWidth: dropTarget == section.key ? 2 : 0))
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .onHover { inside in hovered = inside ? section.key : (hovered == section.key ? nil : hovered) }
                        // Drag a section to move it (with its text) before another.
                        .onDrag { NSItemProvider(object: ("kaster-section:" + section.key) as NSString) }
                        .onDrop(of: [.plainText, .fileURL, .url], isTargeted: Binding(get: { dropTarget == section.key },
                                                                         set: { dropTarget = $0 ? section.key : (dropTarget == section.key ? nil : dropTarget) })) { providers in
                            receive(providers, before: section)
                        }
                        .help("Drag to move this section. Drop cards, a folder or a stack here to add them to its stack.")
                    }
                    // The end of the outline: a section dropped here moves to the end.
                    if moveSection != nil && !sections.isEmpty {
                        Color.clear.frame(height: 40).frame(maxWidth: .infinity)
                            .overlay(alignment: .top) { if dropTarget == "end" { Capsule().fill(Color.accentColor).frame(height: 3).padding(.horizontal, 10) } }
                            .contentShape(Rectangle())
                            .onDrop(of: [.plainText], isTargeted: Binding(get: { dropTarget == "end" }, set: { dropTarget = $0 ? "end" : (dropTarget == "end" ? nil : dropTarget) })) { providers in
                                receive(providers, before: nil)
                            }
                    }
                }
                .padding(.horizontal, 6).padding(.bottom, 12)
                .animation(KasterMotion.hover, value: current)
            }
        }
    }

    /// A dragged section moves before `section` (nil = to the end); cards, folders and stacks
    /// join that section's stack.
    private func receive(_ providers: [NSItemProvider], before section: ManuscriptSection?) -> Bool {
        if let text = providers.first(where: { $0.canLoadObject(ofClass: NSString.self) && !$0.hasItemConformingToTypeIdentifier("public.file-url") }) {
            _ = text.loadObject(ofClass: NSString.self) { value, _ in
                guard let raw = value as? String, raw.hasPrefix("kaster-section:") else { return }
                let key = String(raw.dropFirst("kaster-section:".count))
                DispatchQueue.main.async { moveSection?(key, section?.key) }
            }
            return true
        }
        guard let section, let drop else { return false }
        ExpositionStack<EmptyView>.load(providers) { drop(section, $0) }
        return true
    }
}

// MARK: Adding cards to a stack: folders, stacks, boards, cards

/// The + on a stack: browse folders, stacks and boards (or search) and click cards to add them
/// (click again to take one out); "Add All" takes a whole folder, stack or board at once.
struct StackAddPicker: View {
    let title: String
    let cards: [LibraryCard]
    let boards: [NamedBoard]
    let index: LibraryIndex
    /// The paths already in the stack.
    let members: Set<String>
    let toggle: (LibraryCard) -> Void
    let addAll: ([LibraryCard]) -> Void
    var done: (() -> Void)? = nil
    @State private var query = ""
    @State private var open: Set<String> = []

    private var folders: [String] {
        Array(Set(cards.map { ($0.path as NSString).deletingLastPathComponent }.filter { !$0.isEmpty }))
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }
    private func cards(inFolder folder: String) -> [LibraryCard] {
        cards.filter { ($0.path as NSString).deletingLastPathComponent == folder }
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }
    private func cards(on board: NamedBoard, pile: UUID?) -> [LibraryCard] {
        let pins = pile.map { board.members(of: $0) } ?? board.pins.filter { $0.pileID == nil }
        return pins.compactMap { $0.card(in: index) }
    }
    private var stackBoards: [NamedBoard] { boards.filter { ($0.sourceFolder != nil || $0.manuscript != nil) && !$0.piles.isEmpty } }
    private var plainBoards: [NamedBoard] { boards.filter { $0.sourceFolder == nil && $0.manuscript == nil } }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Add to \(title)").font(.headline).lineLimit(1)
                Spacer()
                if let done { Button("Done", action: done).keyboardShortcut(.defaultAction) }
            }
            TextField("Search cards", text: $query).textFieldStyle(.roundedBorder)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 1) {
                    if !query.trimmingCharacters(in: .whitespaces).isEmpty {
                        let found = cards.filter { LibrarySearch.matches($0, query: query) }.prefix(150)
                        if found.isEmpty { Text("No cards match.").font(.caption).foregroundStyle(.secondary).padding(8) }
                        ForEach(Array(found), id: \.path) { cardRow($0, depth: 0, showFolder: true) }
                    } else {
                        heading("Folders")
                        ForEach(folders, id: \.self) { folder in
                            let inside = cards(inFolder: folder)
                            groupRow(key: "folder:" + folder, title: (folder as NSString).lastPathComponent, symbol: "folder",
                                     depth: folder.components(separatedBy: "/").count - 1, cards: inside)
                            if open.contains("folder:" + folder) { ForEach(inside, id: \.path) { cardRow($0, depth: folder.components(separatedBy: "/").count) } }
                        }
                        if !stackBoards.isEmpty {
                            heading("Stacks")
                            ForEach(stackBoards) { board in
                                ForEach(board.piles) { pile in
                                    let inside = cards(on: board, pile: pile.id)
                                    let place = board.sourceFolder.map { ($0 as NSString).lastPathComponent }
                                        ?? board.manuscript.map { (($0 as NSString).lastPathComponent as NSString).deletingPathExtension } ?? ""
                                    groupRow(key: "stack:" + pile.id.uuidString, title: pile.title, symbol: "square.stack.3d.up", depth: 0, cards: inside, detail: place)
                                    if open.contains("stack:" + pile.id.uuidString) { ForEach(inside, id: \.path) { cardRow($0, depth: 1) } }
                                }
                            }
                        }
                        if !plainBoards.isEmpty {
                            heading("Boards")
                            ForEach(plainBoards) { board in
                                let everything = board.pins.compactMap { $0.card(in: index) }
                                groupRow(key: "board:" + board.id.uuidString, title: board.name, symbol: "rectangle.grid.2x2", depth: 0, cards: everything)
                                if open.contains("board:" + board.id.uuidString) {
                                    ForEach(board.piles) { pile in
                                        let inside = cards(on: board, pile: pile.id)
                                        groupRow(key: "pile:" + pile.id.uuidString, title: pile.title, symbol: "square.stack.3d.up", depth: 1, cards: inside)
                                        if open.contains("pile:" + pile.id.uuidString) { ForEach(inside, id: \.path) { cardRow($0, depth: 2) } }
                                    }
                                    ForEach(cards(on: board, pile: nil), id: \.path) { cardRow($0, depth: 1) }
                                }
                            }
                        }
                    }
                }
            }
        }
        .padding(14)
        .frame(width: 380, height: 500)
    }

    private func heading(_ text: String) -> some View {
        Text(text.uppercased()).font(.system(size: 10.5, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
            .padding(.top, 10).padding(.bottom, 2).padding(.horizontal, 4)
    }

    private func groupRow(key: String, title: String, symbol: String, depth: Int, cards: [LibraryCard], detail: String = "") -> some View {
        let isOpen = open.contains(key)
        let missing = cards.filter { !members.contains($0.path) }
        return HStack(spacing: 6) {
            Image(systemName: "chevron.right").font(.system(size: 9, weight: .semibold)).rotationEffect(.degrees(isOpen ? 90 : 0))
                .foregroundStyle(.secondary).frame(width: 12)
            Image(systemName: symbol).foregroundStyle(.secondary).frame(width: 16)
            Text(title).lineLimit(1)
            if !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(.tertiary).lineLimit(1) }
            Spacer(minLength: 4)
            Text("\(cards.count)").font(.caption.monospacedDigit()).foregroundStyle(.tertiary)
            Button(missing.isEmpty ? "All Added" : "Add All") { addAll(missing) }
                .buttonStyle(.borderless).font(.caption).disabled(missing.isEmpty)
                .opacity(cards.isEmpty ? 0 : 1)
                .help(missing.isEmpty ? "Every card here is in the stack" : "Add the \(missing.count) card\(missing.count == 1 ? "" : "s") not yet in the stack")
        }
        .padding(.leading, 4 + CGFloat(depth) * 14).padding(.trailing, 4).padding(.vertical, 4)
        .contentShape(Rectangle())
        .onTapGesture { withAnimation(KasterMotion.fold) { if isOpen { open.remove(key) } else { open.insert(key) } } }
    }

    private func cardRow(_ card: LibraryCard, depth: Int, showFolder: Bool = false) -> some View {
        let added = members.contains(card.path)
        return Button { toggle(card) } label: {
            HStack(spacing: 6) {
                Image(systemName: added ? "checkmark.circle.fill" : "plus.circle").foregroundStyle(added ? Color.accentColor : .secondary)
                Text(card.title).lineLimit(1)
                if showFolder { Text((card.path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(.tertiary).lineLimit(1) }
                Spacer(minLength: 0)
            }
            .padding(.leading, 18 + CGFloat(depth) * 14).padding(.vertical, 3)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(added ? "In the stack: click to take it out" : "Click to add to the stack")
    }
}

// MARK: What a drop on a stack means

enum StackDrops {
    /// A stack dragged from the sidebar travels as this link.
    static func link(board: UUID, stack: UUID) -> URL { URL(string: "kaster-stack:\(board.uuidString):\(stack.uuidString)")! }

    /// What was dropped, as cards: a card, every card in a dropped folder (and its subfolders, in
    /// the folder's order), or a dropped stack's cards in its order. Each card once.
    static func cards(for urls: [URL], root: URL?, library: [LibraryCard], index: LibraryIndex,
                      stack: (StackRef) -> [LibraryCard]) -> [LibraryCard] {
        var cards: [LibraryCard] = []
        for url in urls {
            if url.scheme == "kaster-stack" {
                let parts = url.absoluteString.dropFirst("kaster-stack:".count).split(separator: ":").compactMap { UUID(uuidString: String($0)) }
                if parts.count == 2 { cards += stack(StackRef(board: parts[0], stack: parts[1])) }
                continue
            }
            var directory: ObjCBool = false
            if url.isFileURL, FileManager.default.fileExists(atPath: url.path, isDirectory: &directory), directory.boolValue,
               let root, let path = KasterVault.relativePath(of: url.resolvingSymlinksInPath().standardizedFileURL, in: root.resolvingSymlinksInPath().standardizedFileURL) {
                cards += index.sortedByOrder(library.filter { path.isEmpty || $0.path.hasPrefix(path + "/") })
            } else if let card = index.card(for: url) {
                cards.append(card)
            }
        }
        var seen = Set<String>()
        return cards.filter { seen.insert($0.path).inserted }
    }
}

// MARK: Every section's stack (research pane)

/// How the research beside the writing behaves.
struct StackModePicker: View {
    @Binding var mode: String
    private static let modes: [(tag: String, title: String, symbol: String, help: String)] = [
        ("follow", "Follow Cursor", "text.cursor", "All stacks; the section you're writing in opens and comes into view"),
        ("stay", "Stay Put", "pin", "All stacks, left as you arrange them"),
        ("one", "One Stack", "square.stack", "Only the stack you choose"),
    ]
    var body: some View {
        let current = Self.modes.first { $0.tag == mode } ?? Self.modes[0]
        HStack(spacing: 4) {
            Text("STACKS").font(.system(size: 10.5, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
            Spacer(minLength: 4)
            Menu {
                ForEach(Self.modes, id: \.tag) { item in
                    Button { mode = item.tag } label: { Label(item.title, systemImage: mode == item.tag ? "checkmark" : item.symbol) }
                        .help(item.help)
                }
            } label: {
                HStack(spacing: 3) {
                    Image(systemName: current.symbol)
                    Text(current.title)
                    Image(systemName: "chevron.down").font(.system(size: 8, weight: .semibold))
                }
                .font(.system(size: 11)).foregroundStyle(.secondary)
            }
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            .help(current.help)
            .accessibilityLabel("Stacks beside the writing: \(current.title)")
        }
        .padding(.horizontal, 14).padding(.top, 10).padding(.bottom, 2)
    }
}

/// All the manuscript's stacks at once, one collapsible group per section (like folders):
/// click a section's name to jump there, the arrow to fold it; drag cards to order them or move
/// them to another section; double-click a card to open it.
struct ManuscriptStackList: View {
    /// A stack in the list: a section's (with its heading), or one from a folder.
    struct Group {
        let key: String
        let title: String
        let level: Int
        let ref: StackRef
        let cards: [LibraryCard]
        var section: ManuscriptSection? = nil
        /// The folder a folder's stack lives in.
        var folder: String? = nil
        /// Folders linked to this stack (their cards stay in step).
        var folders: [String] = []
    }
    /// Scroll to a section's stack (a new token each click).
    struct ScrollRequest: Equatable { let key: String; let token: Int }
    let groups: [Group]
    let current: String?
    let follow: Bool
    /// The stack of the section you're writing in (drops on empty space go there).
    var currentRef: StackRef? = nil
    @Binding var collapsed: Set<String>
    var scrollRequest: ScrollRequest? = nil
    let jump: (ManuscriptSection) -> Void
    /// Shows a folder's stack by itself.
    var showStack: (StackRef) -> Void = { _ in }
    let open: (LibraryCard) -> Void
    let insert: (LibraryCard) -> Void
    let cite: (LibraryCard) -> Void
    let remove: (LibraryCard, StackRef) -> Void
    /// Unlinks a folder from a stack.
    var unlink: (String, StackRef) -> Void = { _, _ in }
    /// Prints cards (the chosen ones, or one).
    var printCards: (([LibraryCard]) -> Void)? = nil
    /// A section's stack dragged onto another: the section moves before it in the manuscript.
    var moveSection: ((String, String?) -> Void)? = nil
    /// Makes a board from these cards (grouped by section).
    var makeBoard: (([(title: String, cards: [LibraryCard])]) -> Void)? = nil
    /// The + picker for a stack.
    var addPicker: (Group) -> AnyView = { _ in AnyView(EmptyView()) }
    /// Moves a card from one stack to another (right-click ▸ Move to Section).
    var move: (LibraryCard, StackRef, StackRef) -> Void = { _, _, _ in }
    /// Cards dropped on a stack, before a card (nil = at its end), and where a dragged card came from.
    let drop: ([URL], StackRef, LibraryCard?, (path: String, ref: StackRef)?) -> Void
    @State private var dragging: (path: String, ref: StackRef)?
    @State private var target: String?
    /// Folders' stacks start folded; these were opened.
    @State private var openedFolderStacks: Set<String> = []
    @State private var adding: String?
    @State private var hoveredRow: String?
    /// Cards chosen in the pane ("section|path"), to print together.
    @State private var chosen: Set<String> = []

    private func folded(_ group: Group) -> Bool {
        group.section == nil ? !openedFolderStacks.contains(group.key) : collapsed.contains(group.key)
    }
    private func toggle(_ group: Group) {
        if group.section == nil {
            if openedFolderStacks.contains(group.key) { openedFolderStacks.remove(group.key) } else { openedFolderStacks.insert(group.key) }
        } else if collapsed.contains(group.key) { collapsed.remove(group.key) } else { collapsed.insert(group.key) }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) {
                    if groups.isEmpty {
                        Text("Add a #, ## or ### heading to the manuscript: each gets a stack of cards here.")
                            .font(.caption).foregroundStyle(.secondary).padding(14).fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(Array(groups.enumerated()), id: \.element.key) { offset, group in
                        if group.section == nil, offset == 0 || groups[offset - 1].section != nil {
                            Text("FROM FOLDERS").font(.system(size: 10.5, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
                                .padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 4)
                        }
                        if group.section == nil, let folder = group.folder, offset == 0 || groups[offset - 1].folder != folder {
                            Label((folder as NSString).lastPathComponent, systemImage: "folder").font(.system(size: 11)).foregroundStyle(.secondary)
                                .padding(.horizontal, 14).padding(.top, 4)
                        }
                        header(group).id(group.key)
                        if !group.folders.isEmpty {
                            HStack(spacing: 6) {
                                ForEach(group.folders, id: \.self) { folder in
                                    HStack(spacing: 3) {
                                        Image(systemName: "folder").font(.system(size: 10))
                                        Text(folder.isEmpty ? "Notes" : (folder as NSString).lastPathComponent).font(.system(size: 11)).lineLimit(1)
                                        Button { unlink(folder, group.ref) } label: { Image(systemName: "xmark").font(.system(size: 8, weight: .bold)) }
                                            .buttonStyle(.plain).help("Unlink this folder (cards you added yourself stay)")
                                    }
                                    .foregroundStyle(.secondary)
                                    .padding(.horizontal, 7).padding(.vertical, 2)
                                    .background(Capsule().fill(Color.primary.opacity(0.06)))
                                    .help("Linked folder: its cards are in this stack and stay in step with it")
                                }
                            }
                            .padding(.leading, indent(group) + 30).padding(.bottom, 4)
                        }
                        if !folded(group) {
                            ForEach(group.cards, id: \.path) { card in row(card, in: group) }
                            if group.cards.isEmpty {
                                Text("Drop cards, a folder or a stack").font(.system(size: 12)).foregroundStyle(.tertiary)
                                    .frame(maxWidth: .infinity, minHeight: 34)
                                    .background(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.1), style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
                                    .padding(.leading, indent(group) + 18).padding(.trailing, 10).padding(.bottom, 6)
                                    .onDrop(of: [.fileURL, .url], isTargeted: nil) { providers in
                                        ExpositionStack<EmptyView>.load(providers) { drop($0, group.ref, nil, dragging) }
                                        return true
                                    }
                            }
                        }
                    }
                }
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, minHeight: 200, alignment: .top)
                .contentShape(Rectangle())
                .contextMenu { paneMenu }
            }
            .onAppear { reveal(current, proxy, animated: false) }
            .onChange(of: current) { key in reveal(key, proxy, animated: true) }
            .onChange(of: scrollRequest) { request in
                guard let request else { return }
                collapsed.remove(request.key)
                withAnimation(KasterMotion.pane) { proxy.scrollTo(request.key, anchor: .top) }
            }
            .background(StackPaneKeys(selectAll: {
                chosen = Set(groups.flatMap { group in group.cards.map { group.key + "|" + $0.path } })
            }, print: {
                let cards = chosenCards
                guard !cards.isEmpty, let printCards else { return false }
                printCards(cards)
                return true
            }))
            // Anywhere else in the panel: the stack of the section you're writing in.
            .onDrop(of: [.fileURL, .url], isTargeted: nil) { providers in
                guard let currentRef else { return false }
                ExpositionStack<EmptyView>.load(providers) { drop($0, currentRef, nil, dragging); dragging = nil }
                return true
            }
        }
    }

    private func reveal(_ key: String?, _ proxy: ScrollViewProxy, animated: Bool) {
        guard follow, let key else { return }
        collapsed.remove(key)
        if animated { withAnimation(KasterMotion.pane) { proxy.scrollTo(key, anchor: .top) } } else { proxy.scrollTo(key, anchor: .top) }
    }

    private func indent(_ group: Group) -> CGFloat { CGFloat(group.level - 1) * 12 }

    private func header(_ group: Group) -> some View {
        let key = group.key
        let folded = folded(group)
        let here = group.section != nil && key == current
        return HStack(spacing: 6) {
            Button {
                withAnimation(KasterMotion.fold) { toggle(group) }
            } label: {
                Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
                    .rotationEffect(.degrees(folded ? 0 : 90)).frame(width: 14, height: 18).contentShape(Rectangle())
            }.buttonStyle(.plain).foregroundStyle(.secondary).help(folded ? "Show this stack" : "Fold this stack")
            Button { if let section = group.section { jump(section) } else { showStack(group.ref) } } label: {
                Text(group.title)
                    .font(.system(size: group.level == 3 ? 12 : 13, weight: group.level == 1 && group.section != nil ? .semibold : .medium))
                    .lineLimit(1).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            }.buttonStyle(.plain).help(group.section == nil ? "Show only this stack" : "Go to this section in the manuscript")
            Text("\(group.cards.count)").font(.system(size: 11).monospacedDigit()).foregroundStyle(.tertiary)
            Button { adding = key } label: { Image(systemName: "plus").font(.system(size: 11, weight: .semibold)).frame(width: 18, height: 18).contentShape(Rectangle()) }
                .buttonStyle(.plain).foregroundStyle(.secondary)
                .help("Add cards: from folders, stacks, boards, or search")
                .popover(isPresented: Binding(get: { adding == key }, set: { if !$0 { adding = nil } }), arrowEdge: .leading) { addPicker(group) }
        }
        .padding(.leading, 8 + indent(group)).padding(.trailing, 12).padding(.vertical, 5)
        .background(RoundedRectangle(cornerRadius: 6).fill(here ? Color.accentColor.opacity(0.14) : target == "head:" + key ? Color.accentColor.opacity(0.08) : .clear))
        .padding(.horizontal, 6)
        // Drag a section's stack onto another to move the section (and its text) before it.
        .onDrag { NSItemProvider(object: ("kaster-section:" + key) as NSString) }
        .onDrop(of: [.plainText, .fileURL, .url], isTargeted: Binding(get: { target == "head:" + key }, set: { target = $0 ? "head:" + key : (target == "head:" + key ? nil : target) })) { providers in
            if let text = providers.first(where: { $0.canLoadObject(ofClass: NSString.self) && !$0.hasItemConformingToTypeIdentifier("public.file-url") && !$0.hasItemConformingToTypeIdentifier("public.url") }) {
                _ = text.loadObject(ofClass: NSString.self) { value, _ in
                    guard let raw = value as? String, raw.hasPrefix("kaster-section:") else { return }
                    let moved = String(raw.dropFirst("kaster-section:".count))
                    DispatchQueue.main.async { if moved != key { moveSection?(moved, key) } }
                }
                return true
            }
            ExpositionStack<EmptyView>.load(providers) { drop($0, group.ref, nil, dragging) }
            return true
        }
        .contextMenu { paneMenu }
    }

    private func row(_ card: LibraryCard, in group: Group) -> some View {
        let id = group.key + "|" + card.path
        let isChosen = chosen.contains(id)
        let label = CardLabel.of(card.content)
        return VStack(alignment: .leading, spacing: 4) {
            if let label { Capsule().fill(label.color.opacity(0.85)).frame(height: 3) }
            Text(card.title).font(.system(size: 12.5, weight: .semibold)).fixedSize(horizontal: false, vertical: true)
            let text = Self.fullText(card.content)
            if !text.isEmpty {
                Text(text).font(.system(size: 11.5)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 9).padding(.vertical, 7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 7).fill(isChosen ? Color.accentColor.opacity(0.16) : Color.primary.opacity(0.035)))
        .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Color.accentColor.opacity(isChosen ? 0.6 : 0), lineWidth: 1))
        .overlay(alignment: .top) { if target == id { Capsule().fill(Color.accentColor).frame(height: 3).offset(y: -3) } }
        .overlay(alignment: .topTrailing) {
            if hoveredRow == id {
                Button { remove(card, group.ref) } label: { Image(systemName: "xmark.circle.fill").font(.system(size: 13)).foregroundStyle(.secondary) }
                    .buttonStyle(.plain).padding(5).help("Remove from this stack (the card stays in your notes)")
            }
        }
        .onHover { inside in hoveredRow = inside ? id : (hoveredRow == id ? nil : hoveredRow) }
        .contentShape(Rectangle())
        .onTapGesture(count: 2) { open(card) }
        .simultaneousGesture(TapGesture().onEnded { choose(id) })
        .contextMenu {
            let selection = chosenCards
            if selection.count > 1 && isChosen {
                Button { printCards?(selection) } label: { Label("Print \(selection.count) Cards", systemImage: "printer") }
                Divider()
            }
            Button { open(card) } label: { Label("Open Card", systemImage: "doc.text") }
            Button { insert(card) } label: { Label("Insert at Cursor", systemImage: "text.insert") }
            Button { cite(card) } label: { Label("Cite at Cursor", systemImage: "quote.bubble") }
            if !(selection.count > 1 && isChosen) { Button { printCards?([card]) } label: { Label("Print Card", systemImage: "printer") } }
            let others = groups.filter { $0.section != nil && $0.ref != group.ref }
            if !others.isEmpty {
                Menu("Move to Section") {
                    ForEach(others, id: \.key) { other in
                        Button(String(repeating: "  ", count: other.level - 1) + other.title) { move(card, group.ref, other.ref) }
                    }
                }
            }
            Divider()
            Button(role: .destructive) { remove(card, group.ref) } label: { Label("Remove from Stack", systemImage: "minus.circle") }
            Divider()
            paneMenu
        }
        .onDrag {
            dragging = (card.path, group.ref)
            return NSItemProvider(object: card.url as NSURL)
        }
        .onDrop(of: [.fileURL, .url], isTargeted: Binding(get: { target == id }, set: { target = $0 ? id : (target == id ? nil : target) })) { providers in
            ExpositionStack<EmptyView>.load(providers) { drop($0, group.ref, card, dragging); dragging = nil }
            return true
        }
        .padding(.leading, indent(group) + 26).padding(.trailing, 10).padding(.vertical, 2)
        .help("Click to choose (⌘- or ⇧-click for more, ⌘A for all, ⌘P to print). Double-click to open. Drag to reorder, or onto another section to add it there too (⌥-drag to move it).")
    }

    /// Right-click anywhere in the research pane.
    @ViewBuilder private var paneMenu: some View {
        let all = allCards
        let chosenNow = chosenCards
        Button { printCards?(all) } label: { Label("Print All Research Cards (\(all.count))", systemImage: "printer") }
            .disabled(all.isEmpty || printCards == nil)
        if chosenNow.count > 1 {
            Button { printCards?(chosenNow) } label: { Label("Print \(chosenNow.count) Chosen Cards", systemImage: "printer.dotmatrix") }
        }
        Divider()
        Button {
            let groupsForBoard: [(title: String, cards: [LibraryCard])] = groups.compactMap { group in
                let cards = chosenNow.isEmpty ? group.cards : group.cards.filter { chosen.contains(group.key + "|" + $0.path) }
                return cards.isEmpty ? nil : (group.title, cards)
            }
            makeBoard?(groupsForBoard)
        } label: {
            Label(chosenNow.isEmpty ? "Make a Board from These Cards" : "Make a Board from \(chosenNow.count) Chosen Cards", systemImage: "rectangle.grid.2x2")
        }
        .disabled(all.isEmpty || makeBoard == nil)
        Divider()
        Button("Choose All Cards (⌘A)") { chosen = Set(groups.flatMap { group in group.cards.map { group.key + "|" + $0.path } }) }
            .disabled(all.isEmpty)
    }

    /// Every research card, in order (each once).
    private var allCards: [LibraryCard] {
        var seen = Set<String>()
        return groups.flatMap(\.cards).filter { seen.insert($0.path).inserted }
    }

    /// A card's whole text, without Markdown symbols, paragraphs kept.
    static func fullText(_ content: String) -> String {
        let body = ManuscriptInsertion.body(of: content)
        let lines = body.components(separatedBy: "\n").map { line in
            line.replacingOccurrences(of: "^#{1,6} +|^> ?|\\[\\^[^\\]]+\\]|[*_=~`]|\\[\\[|\\]\\]", with: "", options: .regularExpression)
                .trimmingCharacters(in: .whitespaces)
        }
        var out: [String] = []
        for line in lines where !(line.isEmpty && (out.last?.isEmpty ?? true)) { out.append(line) }
        return out.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The chosen cards, in the order they're listed (each once).
    private var chosenCards: [LibraryCard] {
        var seen = Set<String>()
        return groups.flatMap { group in group.cards.filter { chosen.contains(group.key + "|" + $0.path) } }.filter { seen.insert($0.path).inserted }
    }

    /// A click chooses a card; ⌘-click adds or takes one away; ⇧-click adds.
    private func choose(_ id: String) {
        let flags = NSEvent.modifierFlags
        if flags.contains(.command) { if chosen.contains(id) { chosen.remove(id) } else { chosen.insert(id) } }
        else if flags.contains(.shift) { chosen.insert(id) }
        else { chosen = [id] }
    }
}

/// ⌘A chooses every card in the research pane and ⌘P prints the chosen ones, while the pane is
/// the last thing clicked (not while typing in the manuscript).
struct StackPaneKeys: NSViewRepresentable {
    let selectAll: () -> Void
    /// True when it printed (something was chosen).
    let print: () -> Bool
    func makeNSView(context: Context) -> Area { Area() }
    func updateNSView(_ view: Area, context: Context) { view.selectAll = selectAll; view.print = print }
    static func dismantleNSView(_ view: Area, coordinator: ()) { view.stop() }
    final class Area: NSView {
        var selectAll: (() -> Void)?
        var print: (() -> Bool)?
        private var active = false
        private var monitor: Any?
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            stop()
            guard window != nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .keyDown]) { [weak self] event in
                guard let self, let window = self.window, event.window === window else { return event }
                if event.type != .keyDown {
                    self.active = self.bounds.contains(self.convert(event.locationInWindow, from: nil))
                    return event
                }
                guard self.active, event.modifierFlags.intersection([.command, .option, .control, .shift]) == .command,
                      !(window.firstResponder is NSText) else { return event }
                switch event.charactersIgnoringModifiers {
                case "a": self.selectAll?(); return nil
                case "p": return self.print?() == true ? nil : event
                default: return event
                }
            }
        }
        func stop() { if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil } }
    }
}

// MARK: Chapter tabs (above the writing)

struct ChapterTabs: View {
    let chapters: [ManuscriptSection]
    let current: String?
    let select: (ManuscriptSection) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                ForEach(chapters) { chapter in
                    let selected = chapter.key == current
                    Button { select(chapter) } label: {
                        Text(chapter.title).font(.system(size: 12, weight: selected ? .semibold : .regular)).lineLimit(1)
                            .foregroundStyle(selected ? .primary : .secondary)
                            .padding(.horizontal, 10).padding(.vertical, 4)
                            .background(Capsule().fill(selected ? Color.primary.opacity(0.1) : .clear))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }.padding(.horizontal, 12).padding(.vertical, 6)
        }
        .animation(KasterMotion.hover, value: current)
    }
}

// MARK: The section's stack (right)

struct ExpositionStack<Picker: View>: View {
    /// What the stack is (a section's title, or "Board · Stack"); nil = no stack here yet.
    let subtitle: String?
    let cards: [LibraryCard]
    let insert: (LibraryCard) -> Void
    let cite: (LibraryCard) -> Void
    let open: (LibraryCard) -> Void
    let remove: (LibraryCard) -> Void
    let attach: () -> Void
    /// Cards dropped on the stack: before this card (nil = at the end).
    let drop: ([URL], LibraryCard?) -> Void
    /// The menu for choosing which stack to show.
    @ViewBuilder var picker: () -> Picker
    @State private var targeted = false
    @State private var dropBefore: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Menu { picker() } label: {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("STACK · \(cards.count) CARD\(cards.count == 1 ? "" : "S")").font(.system(size: 11, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
                        if let subtitle { Text(subtitle).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1) }
                    }
                    Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).foregroundStyle(.tertiary)
                }
            }
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            .help("Pull up another stack (⌥⌘K)")
            .padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 8)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    if subtitle == nil {
                        Text("Add a # or ## heading to the manuscript, then gather the cards for that section here, or pull up any stack from the menu above.")
                            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(cards, id: \.path) { card in tile(card) }
                    if subtitle != nil {
                        Button(action: attach) { Label("Attach cards", systemImage: "plus") }
                            .buttonStyle(.borderless).font(.system(size: 13))
                            .help("Gather cards for this section (or drag cards here from the card list)")
                            .padding(.top, 2)
                    }
                }
                .padding(.horizontal, 12).padding(.bottom, 14)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .background(targeted ? Color.accentColor.opacity(0.08) : .clear)
        .onDrop(of: [.fileURL, .url], isTargeted: subtitle == nil ? nil : $targeted) { providers in
            guard subtitle != nil else { return false }
            Self.load(providers) { drop($0, nil) }
            return true
        }
    }

    static func load(_ providers: [NSItemProvider], _ done: @escaping ([URL]) -> Void) {
        let group = DispatchGroup()
        var urls: [URL] = []
        let lock = NSLock()
        for provider in providers {
            group.enter()
            _ = provider.loadObject(ofClass: URL.self) { url, _ in
                if let url { lock.lock(); urls.append(url); lock.unlock() }
                group.leave()
            }
        }
        group.notify(queue: .main) { done(urls) }
    }

    private func tile(_ card: LibraryCard) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(card.cardID ?? (card.path as NSString).deletingLastPathComponent)
                .font(.system(size: 12).monospacedDigit()).foregroundStyle(.secondary).lineLimit(1)
            Text(card.title).font(.system(size: 13, weight: .semibold)).lineLimit(2)
            let preview = Self.preview(card.content)
            if !preview.isEmpty {
                Text(preview).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(3)
            }
            HStack(spacing: 6) {
                Button("Insert") { insert(card) }.help("Insert this card's writing at the cursor, with its footnotes")
                Text("·").foregroundStyle(.tertiary)
                Button("Cite") { cite(card) }.help("Add a footnote at the cursor citing this card's source (or the card)")
            }
            .buttonStyle(.borderless).font(.system(size: 12))
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.03)))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.primary.opacity(0.12)))
        .contentShape(Rectangle())
        .onTapGesture(count: 2) { open(card) }
        .contextMenu {
            Button { open(card) } label: { Label("Open Card", systemImage: "doc.text") }
            Button { insert(card) } label: { Label("Insert at Cursor", systemImage: "text.insert") }
            Button { cite(card) } label: { Label("Cite at Cursor", systemImage: "quote.bubble") }
            Divider()
            Button(role: .destructive) { remove(card) } label: { Label("Remove from Stack", systemImage: "minus.circle") }
        }
        .onDrag { NSItemProvider(object: card.url as NSURL) }
        // Drag cards to put them in the order you'll write from: a drop goes just before this card.
        .overlay(alignment: .top) {
            if dropBefore == card.path { Capsule().fill(Color.accentColor).frame(height: 3).offset(y: -7) }
        }
        .onDrop(of: [.fileURL, .url], isTargeted: Binding(get: { dropBefore == card.path },
                                                    set: { inside in dropBefore = inside ? card.path : (dropBefore == card.path ? nil : dropBefore) })) { providers in
            Self.load(providers) { drop($0, card) }
            return true
        }
        .help("Double-click to open. Drag to reorder the stack.")
    }

    /// The card's first words, without Markdown symbols.
    static func preview(_ content: String) -> String {
        let body = ManuscriptInsertion.body(of: content)
        let plain = body.replacingOccurrences(of: "\\[\\^[^\\]]+\\]|[*_>`#=~]|\\[\\[|\\]\\]", with: "", options: .regularExpression)
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        return String(plain.prefix(180))
    }
}

// MARK: Attaching cards

struct ExpositionAttachSheet: View {
    let section: String
    let cards: [LibraryCard]
    let attached: Set<String>
    let attach: ([LibraryCard]) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var chosen: Set<String> = []

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Attach cards to “\(section)”").font(.headline)
            TextField("Search titles, IDs and text", text: $query).textFieldStyle(.roundedBorder)
            List(matches, id: \.path) { card in
                let isAttached = attached.contains(card.path)
                Toggle(isOn: Binding(get: { isAttached || chosen.contains(card.path) },
                                     set: { on in if on { chosen.insert(card.path) } else { chosen.remove(card.path) } })) {
                    HStack(spacing: 8) {
                        if let id = card.cardID { Text(id).monospacedDigit().foregroundStyle(.secondary) }
                        Text(card.title).lineLimit(1)
                        Spacer()
                        Text((card.path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(.tertiary)
                    }
                }
                .disabled(isAttached)
            }
            .frame(minHeight: 280)
            HStack {
                Text(chosen.isEmpty ? "" : "\(chosen.count) chosen").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Attach") { attach(cards.filter { chosen.contains($0.path) }); dismiss() }
                    .keyboardShortcut(.defaultAction).disabled(chosen.isEmpty)
            }
        }
        .padding(18).frame(width: 520, height: 460)
    }

    private var matches: [LibraryCard] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        let list = q.isEmpty ? cards : cards.filter { $0.title.lowercased().contains(q) || ($0.cardID?.lowercased().hasPrefix(q) ?? false) || $0.content.lowercased().contains(q) }
        return Array(list.sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }.prefix(300))
    }
}

/// The outline of the manuscript, worked out once per text (the editor redraws often).
final class OutlineCache {
    private var text = ""
    private var sections: [ManuscriptSection] = []
    func sections(for value: String) -> [ManuscriptSection] {
        if !FastText.same(value, text) { text = value; sections = ManuscriptOutline.sections(in: value) }
        return sections
    }
}

// MARK: The three panes, for the main window and torn-off manuscript windows

/// Outline │ writing (a centred column) │ research (the current section's stack, plus any extra
/// tabs the window offers, such as the board or cards opened beside).
struct ManuscriptPanes<Extra: View>: View {
    @ObservedObject var manuscript: Exposition
    @ObservedObject var editor: EditorState
    @ObservedObject var library: LibraryStore
    @ObservedObject var stacks: ExpositionStacks
    let root: URL?
    @Binding var showOutline: Bool
    @Binding var showStack: Bool
    @Binding var rightTab: String
    var extraTabs: [String] = []
    let followLink: (CardLinkTarget) -> Void
    let openCard: (LibraryCard) -> Void
    var onStatus: (String) -> Void = { _ in }
    var onZotero: (() -> Void)? = nil
    var onFocus: () -> Void = {}
    var onBoardTab: () -> Void = {}
    /// Prints cards chosen in the research pane.
    var printCards: (([URL]) -> Void)? = nil
    /// Opens a board (one just made from research cards).
    var onOpenBoard: (UUID) -> Void = { _ in }
    @ViewBuilder var extra: (String) -> Extra
    @AppStorage(ExpositionStyle.faceKey) private var face = EditorTypography.Face.sans.rawValue
    @AppStorage(ExpositionStyle.widthKey) private var width = ExpositionStyle.Width.medium.rawValue
    @AppStorage(ExpositionStyle.spacingKey) private var spacing = ExpositionStyle.Spacing.comfortable.rawValue
    @AppStorage(ExpositionStyle.textScaleKey) private var textScale = 1.0
    @AppStorage(EditorTextScale.key) private var chromeZoom = 1.0
    @Environment(\.colorScheme) private var scheme
    @State private var caret = 0
    @State private var attaching = false
    @State private var cache = OutlineCache()
    /// A stack pulled up beside the writing; nil = follow the cursor's section.
    @State private var pulled: StackRef?
    @State private var finding = false
    /// Pane widths you dragged (remembered), and where a drag started.
    @AppStorage("kasterExpositionOutlineWidth") private var outlineWidth = 210.0
    @AppStorage("kasterExpositionResearchWidth") private var researchWidth = 300.0
    @State private var dragStart: Double?
    /// The research beside the writing: every section's stack, left as you arrange it ("stay") or
    /// following the cursor ("follow"); or one stack you choose ("one").
    @AppStorage("kasterExpositionStackMode") private var stackMode = "follow"
    /// The outline kept visible, or tucked away until the pointer reaches the left edge.
    @AppStorage("kasterExpositionOutlineHover") private var outlineHover = false
    @State private var outlinePeek = false
    @State private var collapsed: Set<String> = []
    /// Set when a section is clicked: the research list scrolls to its stack.
    @State private var scrollRequest: ManuscriptStackList.ScrollRequest?

    var body: some View {
        let sections = cache.sections(for: manuscript.text)
        let current = ManuscriptOutline.section(at: caret, in: sections)
        let tabs = ["stack"] + extraTabs
        let tab = tabs.contains(rightTab) ? rightTab : "stack"
        GeometryReader { geometry in
            let widest = max(320, geometry.size.width * 0.6)
            let rightWidth = min(widest, tab != "stack" ? max(researchWidth, 360) : researchWidth)
            HStack(spacing: 0) {
                if showOutline && !outlineHover {
                    ExpositionOutline(sections: sections, current: current?.key, select: goToSection,
                                      pinned: true, togglePinned: { withAnimation(KasterMotion.pane) { outlineHover = true; outlinePeek = false } },
                                      drop: { section, urls in dropOnSection(section, urls) }, moveSection: moveSection)
                        .frame(width: outlineWidth)
                        .transition(.move(edge: .leading).combined(with: .opacity))
                    PaneDivider(onDrag: { dx in
                        if dragStart == nil { dragStart = outlineWidth }
                        outlineWidth = min(420, max(150, (dragStart ?? outlineWidth) + dx))
                    }, onEnd: { dragStart = nil }, onReset: { outlineWidth = 210 })
                }
                // Bear-like long-form writing: a centred column that widens with the text size, so
                // lines keep the chosen length (Settings ▸ Workspaces ▸ Exposition).
                let scale = EditorTextScale.clamped(textScale)
                VStack(spacing: 0) {
                    // Chapter tabs: jump between chapters; the research beside follows.
                    let chapters = sections.filter { $0.level == 1 }
                    if chapters.count > 1 {
                        let chapter = chapters.last { $0.range.location <= (current?.range.location ?? 0) }?.key ?? chapters.first?.key
                        ChapterTabs(chapters: chapters, current: chapter, select: goToSection)
                        Divider()
                    }
                    MarkdownEditor(text: Binding(get: { manuscript.text }, set: manuscript.edit), editor: editor,
                                   onFollowLink: followLink, textScale: scale,
                                   typography: ExpositionStyle.typography(face: face, spacing: spacing),
                                   onZotero: onZotero,
                                   columnWidth: (ExpositionStyle.Width(rawValue: width) ?? .medium).points * scale * EditorTextScale.clamped(chromeZoom))
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(PaneClickArea { _ in onFocus() })
                }
                if showStack {
                    PaneDivider(onDrag: { dx in
                        if dragStart == nil { dragStart = rightWidth }
                        researchWidth = min(widest, max(240, (dragStart ?? rightWidth) - dx))
                    }, onEnd: { dragStart = nil }, onReset: { researchWidth = 300 })
                    VStack(spacing: 0) {
                        if tabs.count > 1 {
                            Picker("", selection: Binding(get: { tab }, set: { new in
                                withAnimation(KasterMotion.pane) { rightTab = new }
                                if new == "board" { onBoardTab() }
                            })) {
                                ForEach(tabs, id: \.self) { Text($0.capitalized).tag($0) }
                            }
                            .pickerStyle(.segmented).labelsHidden().padding(.horizontal, 10).padding(.top, 8)
                        }
                        if tab == "stack" {
                            // Every section's research at once; clicking a section scrolls to its stack.
                            HStack(spacing: 6) {
                                Text("RESEARCH").font(.system(size: 10.5, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
                                Spacer()
                                let allFolded = !sections.isEmpty && sections.allSatisfy { collapsed.contains($0.key) }
                                Button(allFolded ? "Open All" : "Fold All") {
                                    withAnimation(KasterMotion.fold) { collapsed = allFolded ? [] : Set(sections.map(\.key)) }
                                }
                                .buttonStyle(.borderless).font(.system(size: 11)).foregroundStyle(.secondary)
                                .disabled(sections.isEmpty)
                            }
                            .padding(.horizontal, 14).padding(.top, 10).padding(.bottom, 2)
                            ManuscriptStackList(
                                groups: sections.compactMap { section in
                                    stacks.ref(forSection: section.key).map {
                                        ManuscriptStackList.Group(key: section.key, title: section.title, level: section.level, ref: $0,
                                                                  cards: stacks.cards(at: $0, index: library.index), section: section,
                                                                  folders: stacks.folders(of: $0))
                                    }
                                },
                                current: current?.key, follow: false,
                                currentRef: stacks.ref(forSection: current?.key), collapsed: $collapsed,
                                scrollRequest: scrollRequest,
                                jump: goToSection,
                                open: openCard, insert: insert, cite: cite,
                                remove: { card, ref in stacks.detach(card.path, at: ref) },
                                unlink: { folder, ref in
                                    stacks.unlink(folder: folder, from: ref)
                                    onStatus("Unlinked “\((folder as NSString).lastPathComponent)”; the cards you added yourself stay.")
                                },
                                printCards: printCards.map { print in { cards in print(cards.map(\.url)) } },
                                moveSection: moveSection,
                                makeBoard: { groups in
                                    if let id = stacks.makeBoard(named: manuscript.title + " · Research", groups: groups) {
                                        onStatus("Made the board “\(manuscript.title) · Research” with \(groups.reduce(0) { $0 + $1.cards.count }) cards.")
                                        onOpenBoard(id)
                                    }
                                },
                                addPicker: { group in AnyView(addPicker(for: group.ref, title: group.title)) },
                                move: { card, from, to in
                                    stacks.place([card], before: nil, at: to)
                                    stacks.detach(card.path, at: from)
                                    onStatus("Moved “\(card.title)” to \(stacks.title(of: to)?.stack ?? "that section").")
                                },
                                drop: { urls, ref, before, from in
                                    attachDropped(urls, to: ref, before: before)
                                    // Dragged from another section's stack: it's in both (⌥-drag moves it).
                                    let sectionsBoard = stacks.board?.id
                                    if NSEvent.modifierFlags.contains(.option), let from, from.ref != ref, from.ref.board == sectionsBoard, ref.board == sectionsBoard,
                                       urls.contains(where: { library.index.card(for: $0)?.path == from.path }) {
                                        stacks.detach(from.path, at: from.ref)
                                    }
                                })
                        } else {
                            extra(tab)
                        }
                        if !stacks.problem.isEmpty { Text(stacks.problem).font(.caption).foregroundStyle(.red).padding(8) }
                    }
                    .frame(width: rightWidth)
                    .transition(.move(edge: .trailing).combined(with: .opacity))
                }
            }
            .animation(KasterMotion.pane, value: tab)
            // Tucked away: the left edge brings the outline out over the writing; leaving it, it goes.
            .overlay(alignment: .leading) {
                if showOutline && outlineHover {
                    ZStack(alignment: .leading) {
                        Color.clear.frame(width: 12).contentShape(Rectangle())
                            .onHover { inside in if inside { withAnimation(KasterMotion.pane) { outlinePeek = true } } }
                        if outlinePeek {
                            ExpositionOutline(sections: sections, current: current?.key, select: goToSection,
                                              pinned: false, togglePinned: { withAnimation(KasterMotion.pane) { outlineHover = false; outlinePeek = false } },
                                              drop: { section, urls in dropOnSection(section, urls) }, moveSection: moveSection)
                                .frame(width: outlineWidth).frame(maxHeight: .infinity)
                                .background(.regularMaterial)
                                .overlay(alignment: .trailing) { Divider() }
                                .shadow(color: .black.opacity(0.18), radius: 8, x: 2)
                                .onHover { inside in if !inside { withAnimation(KasterMotion.pane) { outlinePeek = false } } }
                                .transition(.move(edge: .leading).combined(with: .opacity))
                        }
                    }
                    .frame(maxHeight: .infinity, alignment: .leading)
                }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSTextView.didChangeSelectionNotification)) { note in
            guard let view = note.object as? NSTextView, view === editor.view else { return }
            hookCardMaking()
            let location = view.selectedRange().location
            if location != caret { caret = location }
        }
        // Moving into another section brings up its stack (a stack pulled up with ⌥⌘K stays
        // only while you write in the same section).
        .onChange(of: current?.key) { _ in if stackMode != "one" { pulled = nil } }
        .background {
            Button("") { if let view = editor.view, view.selectedRange().length > 0 { makeCard(from: view.selectedRange()) } }
                .keyboardShortcut("n", modifiers: [.command, .option]).hidden()
        }
        .background {
        }
        .sheet(isPresented: $finding) {
            StackFinder(stacks: stacks.allStacks) { ref in
                pulled = ref
                stackMode = "one"
                withAnimation(KasterMotion.pane) { showStack = true; rightTab = "stack" }
            }
        }
        .onChange(of: sections.map(\.key)) { _ in sync() }
        .onChange(of: library.generation) { _ in feedLibrary(); stacks.reload() }
        .onChange(of: rightTab) { tab in if tab == "stack" { stacks.reload() } }
        // Another document: its sections and their stacks.
        .onChange(of: manuscript.file) { _ in
            pulled = nil
            caret = editor.view.map { min($0.selectedRange().location, ($0.string as NSString).length) } ?? 0
            sync()
        }
        .onAppear { sync(); hookCardMaking() }
        .sheet(isPresented: $attaching) {
            if let shown = pulled ?? stacks.ref(forSection: current?.key) {
                addPicker(for: shown, title: subtitle(shown, current) ?? "this stack", done: { attaching = false })
            }
        }
    }

    /// The stacks keep linked folders in step with the library.
    private func feedLibrary() {
        stacks.libraryCards = library.snapshot.cards
        stacks.libraryIndex = library.index
    }

    private func sync() {
        guard let root else { return }
        feedLibrary()
        stacks.sync(root: root, manuscript: manuscript.file, title: manuscript.title, sections: cache.sections(for: manuscript.text))
    }

    /// Jumps to a section: the cursor goes to the end of its heading, the heading near the top.
    private func goToSection(_ section: ManuscriptSection) {
        pulled = nil
        collapsed.remove(section.key)
        scrollRequest = .init(key: section.key, token: (scrollRequest?.token ?? 0) + 1)
        if !showStack || rightTab != "stack" { withAnimation(KasterMotion.pane) { showStack = true; rightTab = "stack" } }
        let end = NSMaxRange(section.range)
        editor.reveal(NSRange(location: end, length: 0))
        caret = end
        guard let view = editor.view, let manager = view.layoutManager, let container = view.textContainer,
              let clip = view.enclosingScrollView?.contentView else { return }
        let glyphs = manager.glyphRange(forCharacterRange: section.range, actualCharacterRange: nil)
        let rect = manager.boundingRect(forGlyphRange: glyphs, in: container)
        let target = NSPoint(x: clip.bounds.minX, y: max(-clip.contentInsets.top, rect.minY + view.textContainerOrigin.y - 60))
        NSAnimationContext.runAnimationGroup { context in
            context.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.2
            clip.animator().setBoundsOrigin(target)
        }
        view.enclosingScrollView?.reflectScrolledClipView(clip)
    }

    /// The + picker for a stack: click cards to add or take out; Add All for a folder, stack or board.
    private func addPicker(for ref: StackRef, title: String, done: (() -> Void)? = nil) -> StackAddPicker {
        let members = Set(stacks.cards(at: ref, index: library.index).map(\.path))
        let folder = stacks.boards.first { $0.id == ref.board }?.sourceFolder
        func allowed(_ cards: [LibraryCard]) -> [LibraryCard] {
            guard let folder else { return cards }
            let fits = cards.filter { $0.path.hasPrefix(folder + "/") }
            if fits.count < cards.count { onStatus("Only cards in \((folder as NSString).lastPathComponent) can join its stacks.") }
            return fits
        }
        return StackAddPicker(title: title, cards: library.snapshot.cards, boards: stacks.boards, index: library.index, members: members,
                              toggle: { card in
                                  if members.contains(card.path) { stacks.detach(card.path, at: ref) }
                                  else { stacks.place(allowed([card]), before: nil, at: ref) }
                              },
                              addAll: { cards in
                                  let fitting = allowed(cards)
                                  stacks.place(fitting, before: nil, at: ref)
                                  if !fitting.isEmpty { onStatus("Added \(fitting.count) card\(fitting.count == 1 ? "" : "s") to \(title).") }
                              },
                              done: done)
    }

    /// Right-click ▸ Make Card from Selection (⌥⌘N) in the manuscript.
    private func hookCardMaking() {
        guard let view = editor.view as? LinkCompletionTextView, view.makeCard == nil else { return }
        view.makeCard = { [weak view] range in
            guard view != nil else { return }
            makeCard(from: range)
        }
    }

    /// The manuscript is one big index card: a passage becomes a card in Research, joins the
    /// stack of the section it came from, and links back to that section. The writing stays.
    private func makeCard(from range: NSRange) {
        guard let root, let view = editor.view else { return }
        let text = view.string as NSString
        guard range.length > 0, NSMaxRange(range) <= text.length else { return }
        let passage = text.substring(with: range)
        guard !passage.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        let section = ManuscriptOutline.section(at: range.location, in: cache.sections(for: manuscript.text))
        let title = ManuscriptCards.title(for: passage)
        let folder = root.appendingPathComponent(KasterMode.research.folder, isDirectory: true)
        do {
            try KasterVault.ensureFolder(folder)
            let url = KasterVault.uniqueURL(in: folder, filename: KasterVault.filename(mode: .research, id: nil, title: title) ?? "Passage.md")
            let content = ManuscriptCards.content(passage: passage, title: title, manuscript: manuscript.title, section: section?.title)
            try Data(content.utf8).write(to: url, options: .withoutOverwriting)
            if let key = section?.key, let path = KasterVault.relativePath(of: url, in: root) { stacks.attachNew(path: path, to: key) }
            pulled = nil
            if !showStack || rightTab != "stack" { withAnimation(KasterMotion.pane) { showStack = true; rightTab = "stack" } }
            library.refresh(files: [url], folder: root.path)
            onStatus(section.map { "Made “\(title)” in \($0.title)’s stack." } ?? "Made the card “\(title)” in Research.")
        } catch {
            onStatus("Couldn’t make the card: \(error.localizedDescription)")
        }
    }

    private func insert(_ card: LibraryCard) {
        let text = manuscript.text
        let result = ManuscriptInsertion.inserting(card: card.content, into: text, at: caret)
        if editor.replace(result.edits, expected: text) {
            editor.reveal(NSRange(location: result.caret, length: 0))
            onStatus("Inserted “\(card.title)”.")
        }
    }

    private func cite(_ card: LibraryCard) {
        let text = manuscript.text
        let result = ManuscriptInsertion.citing(card: card.content, path: card.path, into: text, at: caret)
        if editor.replace(result.edits, expected: text) {
            editor.reveal(NSRange(location: result.caret, length: 0))
            onStatus("Cited “\(card.title)”.")
        }
    }

    /// Dropped cards join the stack shown (or move within it) just before `before`.
    /// What was dropped, as cards: a card, every card in a dropped folder (and its subfolders, in
    /// the folder's order), or a dropped stack's cards in its order.
    private func droppedCards(_ urls: [URL]) -> [LibraryCard] {
        StackDrops.cards(for: urls, root: root, library: library.snapshot.cards, index: library.index) {
            stacks.cards(at: $0, index: library.index)
        }
    }

    /// A section dragged in the outline: its heading, text and subsections move (one undoable
    /// edit); the research list follows the new order.
    private func moveSection(_ key: String, before target: String?) {
        let text = manuscript.text
        guard let moved = ManuscriptOutline.moving(key, before: target, in: text) else { return }
        if editor.replace([(range: NSRange(location: 0, length: (text as NSString).length), replacement: moved)], expected: text) {
            onStatus("Moved “\(ManuscriptOutline.sections(in: moved).first { $0.key == key }?.title ?? key)”.")
        }
    }

    /// Cards, a folder or a stack dropped on a section in the outline: they join its stack, and
    /// that stack comes into view.
    private func dropOnSection(_ section: ManuscriptSection, _ urls: [URL]) {
        guard let ref = stacks.ref(forSection: section.key) else { return }
        collapsed.remove(section.key)
        if !showStack || rightTab != "stack" { withAnimation(KasterMotion.pane) { showStack = true; rightTab = "stack" } }
        attachDropped(urls, to: ref, before: nil)
    }

    private func attachDropped(_ urls: [URL], to ref: StackRef?, before: LibraryCard?) {
        guard let ref else { return }
        // A folder dropped on a section's stack is linked to it (kept in step); cards and stacks join.
        var rest: [URL] = []
        var linked: [String] = []
        for url in urls {
            var directory: ObjCBool = false
            if ref.board == stacks.board?.id, url.isFileURL, let root,
               FileManager.default.fileExists(atPath: url.path, isDirectory: &directory), directory.boolValue,
               let path = KasterVault.relativePath(of: url.resolvingSymlinksInPath().standardizedFileURL, in: root.resolvingSymlinksInPath().standardizedFileURL) {
                feedLibrary()
                stacks.link(folder: path, to: ref)
                linked.append(path.isEmpty ? "your notes folder" : (path as NSString).lastPathComponent)
            } else {
                rest.append(url)
            }
        }
        if !linked.isEmpty {
            let name = stacks.title(of: ref)?.stack ?? "this section"
            onStatus("Linked \(linked.map { "“\($0)”" }.joined(separator: ", ")) to \(name): its cards stay in step with the folder.")
        }
        guard !rest.isEmpty else { return }
        let cards = droppedCards(rest)
        guard !cards.isEmpty else { onStatus("Only cards from your notes folder can join a stack."); return }
        let already = Set(stacks.cards(at: ref, index: library.index).map(\.path))
        stacks.place(cards, before: before?.path, at: ref)
        let added = cards.filter { !already.contains($0.path) }.count
        let name = stacks.title(of: ref)?.stack ?? "the stack"
        if added > 0 { onStatus(added == 1 ? "Added “\(cards[0].title)” to \(name)." : "Added \(added) cards to \(name).") }
    }

    /// What the shown stack is: the section's title, or "Board · Stack" for one pulled up.
    private func subtitle(_ ref: StackRef?, _ current: ManuscriptSection?) -> String? {
        guard let ref else { return nil }
        if pulled == nil { return current?.title }
        guard let names = stacks.title(of: ref) else { return nil }
        return "\(names.board) · \(names.stack)"
    }

    /// Choose the stack beside the writing: follow the cursor, another section, or any board's stack.
    @ViewBuilder private func stackPicker(sections: [ManuscriptSection], current: ManuscriptSection?) -> some View {
        Button { pulled = nil } label: { Label("Follow the Cursor", systemImage: pulled == nil ? "checkmark" : "text.cursor") }
        if !sections.isEmpty {
            Section("This Manuscript") {
                ForEach(sections) { section in
                    Button(String(repeating: "    ", count: section.level - 1) + section.title) { pulled = stacks.ref(forSection: section.key) }
                }
            }
        }
        let others = Dictionary(grouping: stacks.allStacks.filter { $0.ref.board != stacks.board?.id }, by: \.board)
        if !others.isEmpty {
            Section("Boards") {
                ForEach(others.keys.sorted(), id: \.self) { name in
                    Menu(name) {
                        ForEach(others[name] ?? [], id: \.ref) { item in
                            Button("\(item.stack) (\(item.count))") { pulled = item.ref }
                        }
                    }
                }
            }
        }
        Divider()
        Button("Find a Stack… (⌥⌘K)") { stacks.reload(); finding = true }
    }
}


// MARK: Finding a stack

/// ⌥⌘K: find any stack by its name or its board's, and pull it up beside the writing.
struct StackFinder: View {
    let stacks: [(ref: StackRef, board: String, stack: String, count: Int, manuscript: Bool)]
    let choose: (StackRef) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField("Find a stack", text: $query).textFieldStyle(.roundedBorder)
                .onSubmit { if let first = matches.first { choose(first.ref); dismiss() } }
            List(matches, id: \.ref) { item in
                Button { choose(item.ref); dismiss() } label: {
                    HStack {
                        Image(systemName: item.manuscript ? "text.alignleft" : "square.stack.3d.up").foregroundStyle(.secondary)
                        Text(item.stack).lineLimit(1)
                        Text(item.board).foregroundStyle(.secondary).lineLimit(1)
                        Spacer()
                        Text("\(item.count)").monospacedDigit().foregroundStyle(.tertiary)
                    }.contentShape(Rectangle())
                }.buttonStyle(.plain)
            }
            .frame(minHeight: 260)
            HStack { Spacer(); Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction) }
        }
        .padding(16).frame(width: 460, height: 400)
    }

    private var matches: [(ref: StackRef, board: String, stack: String, count: Int, manuscript: Bool)] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        let list = q.isEmpty ? stacks : stacks.filter { $0.stack.lowercased().contains(q) || $0.board.lowercased().contains(q) }
        return list.sorted { $0.manuscript != $1.manuscript ? !$0.manuscript : $0.stack.localizedStandardCompare($1.stack) == .orderedAscending }
    }
}
