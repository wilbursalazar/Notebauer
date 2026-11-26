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
    @State private var hovered: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("OUTLINE").font(.system(size: 11, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
                .padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 8)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) {
                    if sections.isEmpty {
                        Text("Start a line with # for a chapter, ## for a section or ### for a subsection; it appears here with its own stack of cards.")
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
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .onHover { inside in hovered = inside ? section.key : (hovered == section.key ? nil : hovered) }
                    }
                }
                .padding(.horizontal, 6).padding(.bottom, 12)
                .animation(KasterMotion.hover, value: current)
            }
        }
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
        .onDrop(of: [.fileURL], isTargeted: subtitle == nil ? nil : $targeted) { providers in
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
        .onDrop(of: [.fileURL], isTargeted: Binding(get: { dropBefore == card.path },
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

    var body: some View {
        let sections = cache.sections(for: manuscript.text)
        let current = ManuscriptOutline.section(at: caret, in: sections)
        let tabs = ["stack"] + extraTabs
        let tab = tabs.contains(rightTab) ? rightTab : "stack"
        GeometryReader { geometry in
            let rightWidth = tab != "stack" ? max(360, geometry.size.width * 0.42) : 290
            HStack(spacing: 0) {
                if showOutline {
                    ExpositionOutline(sections: sections, current: current?.key, select: goToSection)
                        .frame(width: 210)
                        .transition(.move(edge: .leading).combined(with: .opacity))
                    Divider()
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
                    Divider()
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
                            let shown = pulled ?? stacks.ref(forSection: current?.key)
                            ExpositionStack(subtitle: subtitle(shown, current), cards: stacks.cards(at: shown, index: library.index),
                                            insert: insert, cite: cite, open: openCard,
                                            remove: { card in if let shown { stacks.detach(card.path, at: shown) } },
                                            attach: { attaching = true },
                                            drop: { urls, before in attachDropped(urls, to: shown, before: before) }) {
                                stackPicker(sections: sections, current: current)
                            }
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
        }
        .onReceive(NotificationCenter.default.publisher(for: NSTextView.didChangeSelectionNotification)) { note in
            guard let view = note.object as? NSTextView, view === editor.view else { return }
            hookCardMaking()
            let location = view.selectedRange().location
            if location != caret { caret = location }
        }
        // Moving into another section brings up its stack (a stack pulled up with ⌥⌘K stays
        // only while you write in the same section).
        .onChange(of: current?.key) { _ in pulled = nil }
        .background {
            Button("") { if let view = editor.view, view.selectedRange().length > 0 { makeCard(from: view.selectedRange()) } }
                .keyboardShortcut("n", modifiers: [.command, .option]).hidden()
        }
        .background {
            Button("") { stacks.reload(); finding = true }.keyboardShortcut("k", modifiers: [.command, .option]).hidden()
        }
        .sheet(isPresented: $finding) {
            StackFinder(stacks: stacks.allStacks) { ref in
                pulled = ref
                withAnimation(KasterMotion.pane) { showStack = true; rightTab = "stack" }
            }
        }
        .onChange(of: sections.map(\.key)) { _ in sync() }
        .onChange(of: library.generation) { _ in stacks.reload() }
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
                ExpositionAttachSheet(section: subtitle(shown, current) ?? "this stack", cards: library.snapshot.cards,
                                      attached: Set(stacks.cards(at: shown, index: library.index).map(\.path))) { cards in
                    stacks.place(cards, before: nil, at: shown)
                }
            }
        }
    }

    private func sync() {
        guard let root else { return }
        stacks.sync(root: root, manuscript: manuscript.file, title: manuscript.title, sections: cache.sections(for: manuscript.text))
    }

    /// Jumps to a section: the cursor goes to the end of its heading, the heading near the top.
    private func goToSection(_ section: ManuscriptSection) {
        pulled = nil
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
    private func attachDropped(_ urls: [URL], to ref: StackRef?, before: LibraryCard?) {
        guard let ref else { return }
        let cards = urls.compactMap { library.index.card(for: $0) }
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
