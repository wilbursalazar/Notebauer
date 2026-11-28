import Foundation

/// Renaming a PDF or EPUB in the vault: the file moves, every card's link to it follows
/// (Markdown links, highlight page links, and [[wiki]] links), and the Reader's record of its
/// citation and highlights moves with it — one journaled change, undone together if any part fails.
enum AttachmentRename {
    struct Plan {
        let change: VaultChange
        let destination: URL
        /// Cards whose links were updated.
        let cards: [URL]
    }

    enum Failure: Error, LocalizedError {
        case emptyName, exists(String), outsideVault
        var errorDescription: String? {
            switch self {
            case .emptyName: return "Give the file a name."
            case .exists(let name): return "There's already a file named “\(name)” there."
            case .outsideVault: return "Only files inside your notes folder can be renamed here."
            }
        }
    }

    /// Plans renaming `file` to `name` (the extension is kept if left out).
    static func plan(_ file: URL, to name: String, root: URL, cards: [LibraryCard]) throws -> Plan {
        let root = root.resolvingSymlinksInPath().standardizedFileURL
        let file = file.resolvingSymlinksInPath().standardizedFileURL
        guard NotebauerVault.relativePath(of: file, in: root) != nil else { throw Failure.outsideVault }
        var clean = name.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        guard !clean.isEmpty, clean != "." && clean != ".." else { throw Failure.emptyName }
        let ext = file.pathExtension
        if (clean as NSString).pathExtension.lowercased() != ext.lowercased() { clean += "." + ext }
        let destination = file.deletingLastPathComponent().appendingPathComponent(clean).standardizedFileURL
        if destination.path.lowercased() != file.path.lowercased(), FileManager.default.fileExists(atPath: destination.path) { throw Failure.exists(clean) }

        var writes: [CardWrite] = []
        for card in cards {
            guard let text = try? String(contentsOf: card.url, encoding: .utf8) else { continue }
            let updated = retarget(text, in: card.url, root: root, from: file, to: destination)
            if updated != text { writes.append(CardWrite(url: card.url, text: updated, original: text)) }
        }

        var steps: [VaultChange.Step] = [.move(file.path, destination.path)]
        steps += writes.map { .update($0.url.standardizedFileURL.path, from: Data(($0.original ?? "").utf8), to: Data($0.text.utf8)) }
        // The Reader's citation and highlights for a vault file are keyed by its path.
        if let oldKey = NotebauerVault.relativePath(of: file, in: root), let newKey = NotebauerVault.relativePath(of: destination, in: root),
           let previous = try? Data(contentsOf: ReaderVaultFile.url(root)) {
            var readerFile = ReaderVaultFile.read(root)
            if let entry = readerFile.pdfs.removeValue(forKey: oldKey) {
                readerFile.pdfs[newKey] = entry
                if let next = try? readerFile.encoded() { steps.append(.update(ReaderVaultFile.url(root).path, from: previous, to: next)) }
            }
        }
        let change = VaultChange(summary: "Rename “\(file.lastPathComponent)” to “\(clean)”", steps: steps)
        return Plan(change: change, destination: destination, cards: writes.map(\.url))
    }

    /// The card text with links to `old` pointing at `new`, each kept in its own style: a link
    /// from the vault root stays one ("/Attachments/…"), a relative link stays relative, and the
    /// part after "#" (page, chapter, highlight) is kept.
    static func retarget(_ text: String, in card: URL, root: URL, from old: URL, to new: URL) -> String {
        var result = text
        let ns = text as NSString
        // Markdown links and images: ](target) or ](<target>), optionally with a "title".
        let markdown = try! NSRegularExpression(pattern: "\\]\\((<[^>\\n]+>|[^)\\s]+)((?:\\s+\"[^\"\\n]*\")?)\\)")
        var replacements: [(NSRange, String)] = []
        for match in markdown.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            var raw = ns.substring(with: match.range(at: 1))
            let angled = raw.hasPrefix("<") && raw.hasSuffix(">")
            if angled { raw = String(raw.dropFirst().dropLast()) }
            guard !raw.contains("://"), !raw.hasPrefix("mailto:") else { continue }
            let pieces = raw.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
            let path = String(pieces[0]).removingPercentEncoding ?? String(pieces[0])
            guard !path.isEmpty else { continue }
            let fromRoot = path.hasPrefix("/")
            let base = fromRoot ? root : card.deletingLastPathComponent()
            let resolved = base.appendingPathComponent(fromRoot ? String(path.dropFirst()) : path).standardizedFileURL
            guard resolved.path == old.path else { continue }
            var target: String
            if fromRoot {
                target = "/" + (NotebauerVault.relativePath(of: new, in: root) ?? new.lastPathComponent)
            } else {
                target = relative(from: card.deletingLastPathComponent(), to: new)
            }
            target = angled ? target : (target.addingPercentEncoding(withAllowedCharacters: linkCharacters) ?? target)
            if pieces.count > 1 { target += "#" + pieces[1] }
            if angled { target = "<" + target + ">" }
            replacements.append((match.range(at: 1), target))
        }
        // [[wiki]] and ![[embed]] links to the file by name or vault path (Obsidian style).
        let wiki = try! NSRegularExpression(pattern: "\\[\\[([^\\]|#\\n]+)((?:[#|][^\\]\\n]*)?)\\]\\]")
        let oldPath = NotebauerVault.relativePath(of: old, in: root) ?? old.lastPathComponent
        let newPath = NotebauerVault.relativePath(of: new, in: root) ?? new.lastPathComponent
        for match in wiki.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            let name = ns.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespaces)
            if name.caseInsensitiveCompare(old.lastPathComponent) == .orderedSame { replacements.append((match.range(at: 1), new.lastPathComponent)) }
            else if name.caseInsensitiveCompare(oldPath) == .orderedSame { replacements.append((match.range(at: 1), newPath)) }
        }
        for (range, replacement) in replacements.sorted(by: { $0.0.location > $1.0.location }) {
            result = (result as NSString).replacingCharacters(in: range, with: replacement)
        }
        return result
    }

    /// Characters left unencoded in link paths (what VaultImport writes).
    private static let linkCharacters: CharacterSet = {
        var set = CharacterSet.urlPathAllowed
        set.remove(charactersIn: "()#?")
        return set
    }()

    private static func relative(from folder: URL, to file: URL) -> String {
        let base = folder.standardizedFileURL.pathComponents, target = file.standardizedFileURL.pathComponents
        var common = 0
        while common < base.count, common < target.count - 1, base[common] == target[common] { common += 1 }
        return (Array(repeating: "..", count: base.count - common) + target[common...]).joined(separator: "/")
    }
}
