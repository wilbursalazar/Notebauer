import Foundation

/// ⌘K Quick Open: finds a card by title, ID, path or text, best matches first.
enum QuickOpen {
    /// Title starts with the query, then a title word does, then the title contains it, then the
    /// card ID, then the path, then the text. Every word of the query must match somewhere.
    static func rank(_ cards: [LibraryCard], query: String, limit: Int = 50) -> [LibraryCard] {
        let words = query.lowercased().split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return [] }
        let phrase = words.joined(separator: " ")
        var scored: [(score: Int, card: LibraryCard)] = []
        for card in cards {
            let title = card.title.lowercased(), id = card.cardID?.lowercased() ?? "", path = card.path.lowercased()
            guard words.allSatisfy({ title.contains($0) || id.contains($0) || path.contains($0) || card.content.localizedCaseInsensitiveContains($0) }) else { continue }
            let score: Int
            if title == phrase || id == phrase { score = 0 }
            else if title.hasPrefix(phrase) { score = 1 }
            else if title.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).contains(where: { $0.hasPrefix(phrase) }) { score = 2 }
            else if title.contains(phrase) { score = 3 }
            else if id.hasPrefix(phrase) { score = 4 }
            else if words.allSatisfy({ title.contains($0) }) { score = 5 }
            else if path.contains(phrase) { score = 6 }
            else { score = 7 }
            scored.append((score, card))
        }
        return scored.sorted {
            $0.score != $1.score ? $0.score < $1.score : $0.card.title.localizedStandardCompare($1.card.title) == .orderedAscending
        }.prefix(limit).map(\.card)
    }
}

/// The capture panel (⌃⌥Space from any app) writes a Quick card straight into the vault.
enum QuickCapture {
    enum Failure: LocalizedError, Equatable {
        case empty, noVault, failed(String)
        var errorDescription: String? {
            switch self {
            case .empty: return "Type a title or a thought first."
            case .noVault: return "Choose a vault in Notebauer first."
            case .failed(let message): return message
            }
        }
    }

    /// The card's Markdown: a permanent uid, the title as its heading, then the thought.
    static func markdown(title: String, body: String) -> String {
        let heading = title.components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        let text = body.trimmingCharacters(in: .whitespacesAndNewlines)
        return NotebauerFrontmatter.ensuringUID(in: "# \(heading)\n" + (text.isEmpty ? "" : "\n\(text)\n"))
    }

    /// The title used: the one typed, else the thought's first line, else the time.
    static func title(_ title: String, body: String, now: Date = Date()) -> String {
        let typed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !typed.isEmpty { return typed }
        let firstLine = body.split(whereSeparator: \.isNewline).first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        if !firstLine.isEmpty { return firstLine.count > 80 ? String(firstLine.prefix(80)).trimmingCharacters(in: .whitespaces) + "…" : firstLine }
        let format = DateFormatter(); format.dateFormat = "yyyy-MM-dd HH.mm"
        return "Quick note \(format.string(from: now))"
    }

    /// Writes Quick/<Title>.md (a new name if one exists) and returns where it went.
    static func save(title: String, body: String, root: URL?, now: Date = Date()) -> Result<URL, Failure> {
        guard !(title + body).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return .failure(.empty) }
        guard let root, FileManager.default.fileExists(atPath: root.path) else { return .failure(.noVault) }
        let heading = self.title(title, body: body, now: now)
        guard let filename = NotebauerVault.filename(mode: .quick, id: nil, title: heading) else { return .failure(.empty) }
        let folder = root.appendingPathComponent(NotebauerMode.quick.folder, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let url = NotebauerVault.uniqueURL(in: folder, filename: filename)
            try Data(markdown(title: heading, body: body).utf8).write(to: url, options: .withoutOverwriting)
            return .success(url)
        } catch {
            return .failure(.failed("Could not save the card: \(error.localizedDescription)"))
        }
    }
}
