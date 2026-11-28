import Foundation

/// The Index: Notebauer's one way into the box from outside the numbered sequences.
/// Each subject you want to find again is an index card (`cardify_index: true`) whose links are
/// the cards about it. The Index view lists the subjects A–Z and prints them as one stack; links
/// print each card's number, so the paper Index finds cards in the physical box too.
///
/// This replaces the older keyword register (`Register.md`, one "keyword: [[card]]" line per
/// subject): `conversion(...)` turns each register line into an index card.
enum NotebauerIndex {
    /// New index cards are saved here (index cards elsewhere in the vault count too).
    static let folder = "Index"

    /// Every index card, A–Z by title. The old Register.md is not a subject.
    static func subjects(in index: LibraryIndex) -> [LibraryCard] {
        index.cards.filter { $0.path != "Register" && IndexCardMetadata.isIndex($0.content) }
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    /// The entry cards an index card points to, in the order written.
    static func entries(of card: LibraryCard) -> [String] { entries(in: card.content) }
    static func entries(in text: String) -> [String] { CardSyntax.wikiLinks(in: text).map(\.raw) }

    /// A new index card for `subject` listing `links`.
    static func markdown(subject: String, links: [String]) -> String {
        let list = links.map { "- [[\($0)]]" }.joined(separator: "\n")
        return NotebauerFrontmatter.ensuringUID(in: "---\ncardify_index: true\n---\n# \(subject)\n\n" + list + (list.isEmpty ? "" : "\n"))
    }

    /// Adds `- [[link]]` after the card's last list line (or at the end); never twice.
    static func adding(_ link: String, to text: String) -> String {
        let name = CardSyntax.WikiTarget(link).name.lowercased()
        if entries(in: text).contains(where: { CardSyntax.WikiTarget($0).name.lowercased() == name }) { return text }
        var lines = text.components(separatedBy: "\n")
        let line = "- [[\(link)]]"
        if let last = lines.lastIndex(where: { $0.trimmingCharacters(in: .whitespaces).hasPrefix("- ") }) {
            lines.insert(line, at: last + 1)
            return lines.joined(separator: "\n")
        }
        let trimmed = text.trimmingCharacters(in: .newlines)
        return trimmed + "\n\n" + line + "\n"
    }

    // MARK: Converting Register.md

    struct Conversion: Equatable {
        struct NewCard: Equatable { let subject: String; let url: URL; let text: String }
        struct Merge: Equatable { let subject: String; let url: URL; let original: String; let text: String }
        /// Index cards to create, one per register line.
        var creates: [NewCard]
        /// Existing index cards with the same subject, which gain the register's links.
        var merges: [Merge]
        /// Register.md, moved to the Trash once its lines are index cards.
        var register: URL
        var isEmpty: Bool { creates.isEmpty && merges.isEmpty }
    }

    /// What converting Register.md would do, or nil when there's nothing to convert.
    static func conversion(registerText: String, root: URL, index: LibraryIndex) -> Conversion? {
        let entries = KeywordRegister.entries(in: registerText)
        guard !entries.isEmpty else { return nil }
        let existing = Dictionary(subjects(in: index).map { ($0.title.lowercased(), $0) }, uniquingKeysWith: { first, _ in first })
        let folderURL = root.appendingPathComponent(folder, isDirectory: true)
        var creates: [Conversion.NewCard] = [], merges: [Conversion.Merge] = [], claimed = Set<String>()
        for entry in entries {
            if let card = existing[entry.keyword.lowercased()] {
                let merged = entry.links.reduce(card.content) { adding($1, to: $0) }
                if merged != card.content { merges.append(.init(subject: entry.keyword, url: card.url, original: card.content, text: merged)) }
                continue
            }
            guard let name = NotebauerVault.filename(mode: .quick, id: nil, title: entry.keyword) else { continue }
            var url = NotebauerVault.uniqueURL(in: folderURL, filename: name)
            var counter = 2
            while claimed.contains(url.path.lowercased()) {
                url = folderURL.appendingPathComponent("\((name as NSString).deletingPathExtension) \(counter).md"); counter += 1
            }
            claimed.insert(url.path.lowercased())
            creates.append(.init(subject: entry.keyword, url: url, text: markdown(subject: entry.keyword, links: entry.links)))
        }
        return Conversion(creates: creates, merges: merges, register: KeywordRegister.url(in: root))
    }

    /// The conversion as one journaled change: make Index/, write the new cards, extend the
    /// matching ones (only if unchanged since planning), then put Register.md in the Trash.
    static func change(for conversion: Conversion, registerText: String) -> VaultChange {
        var steps: [VaultChange.Step] = []
        if let first = conversion.creates.first { steps.append(.makeFolder(first.url.deletingLastPathComponent().standardizedFileURL.path)) }
        steps += conversion.creates.map { .write($0.url.standardizedFileURL.path, Data($0.text.utf8)) }
        steps += conversion.merges.map { .update($0.url.standardizedFileURL.path, from: Data($0.original.utf8), to: Data($0.text.utf8)) }
        steps.append(.trash(conversion.register.standardizedFileURL.path))
        let count = conversion.creates.count + conversion.merges.count
        return VaultChange(summary: "Turn the register into \(count) index card\(count == 1 ? "" : "s")", steps: steps)
    }
}
