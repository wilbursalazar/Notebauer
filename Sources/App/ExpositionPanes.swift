import SwiftUI
import AppKit
import UniformTypeIdentifiers

// MARK: Each manuscript's section stacks (piles on its board)

/// The manuscript's board and its section piles, read from and saved to the vault's boards file
/// (the same file the Board uses, so stacks show there too).
@MainActor
final class ExpositionStacks: ObservableObject {
    @Published private(set) var board: NamedBoard?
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
                        Text("Start a line with # for a chapter or ## for a section; it appears here with its own stack of cards.")
                            .font(.caption).foregroundStyle(.secondary).padding(.horizontal, 14).fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(sections) { section in
                        let selected = section.key == current
                        Button { select(section) } label: {
                            Text(section.title)
                                .font(.system(size: 13, weight: section.level == 1 ? .medium : .regular))
                                .foregroundStyle(selected ? .primary : (section.level == 1 ? .primary : .secondary))
                                .lineLimit(2)
                                .padding(.leading, section.level == 2 ? 14 : 0)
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

// MARK: The section's stack (right)

struct ExpositionStack: View {
    let section: ManuscriptSection?
    let cards: [LibraryCard]
    let insert: (LibraryCard) -> Void
    let cite: (LibraryCard) -> Void
    let open: (LibraryCard) -> Void
    let remove: (LibraryCard) -> Void
    let attach: () -> Void
    let drop: ([URL]) -> Void
    @State private var targeted = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 3) {
                Text("STACK · \(cards.count) CARD\(cards.count == 1 ? "" : "S")").font(.system(size: 11, weight: .semibold)).tracking(0.6).foregroundStyle(.secondary)
                if let section { Text(section.title).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1) }
            }
            .padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 8)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    if section == nil {
                        Text("Add a # or ## heading to the manuscript, then gather the cards for that section here.")
                            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(cards, id: \.path) { card in tile(card) }
                    if section != nil {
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
        .onDrop(of: [.fileURL], isTargeted: section == nil ? nil : $targeted) { providers in
            guard section != nil else { return false }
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
            group.notify(queue: .main) { drop(urls) }
            return true
        }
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
        .help("Double-click to open")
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
