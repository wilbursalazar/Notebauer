import Foundation

/// Six unnamed colour labels a card can carry (saved as `color:` in its metadata, never printed).
/// The Mac and iPad each give them their screen colours.
enum CardLabel: String, CaseIterable, Identifiable {
    case red, orange, yellow, green, blue, purple
    var id: String { rawValue }
    static func of(_ text: String) -> CardLabel? { NotebauerFrontmatter.value("color", in: text).flatMap { CardLabel(rawValue: $0.lowercased()) } }
}

/// A card's opening words for the card list: no metadata, title, footnotes or Markdown symbols.
enum NotePreview {
    static func text(_ content: String) -> String {
        var body = content
        if let front = NotebauerFrontmatter.range(in: body) { body = (body as NSString).substring(from: NSMaxRange(front)) }
        // Skip the title line and empty lines; take enough for two lines.
        var lines: [Substring] = []
        var skippedTitle = false
        for line in body.split(separator: "\n", omittingEmptySubsequences: true) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty { continue }
            if !skippedTitle && trimmed.hasPrefix("# ") { skippedTitle = true; continue }
            if trimmed.hasPrefix("[^") && trimmed.contains("]:") { continue }
            lines.append(line)
            if lines.count >= 4 { break }
        }
        let joined = lines.joined(separator: " ")
        let plain = joined.replacingOccurrences(of: "\\[\\^[^\\]]+\\]|[*_>`=~]|^#+ |\\[\\[|\\]\\]|<!--[^>]*-->", with: "", options: .regularExpression)
            .replacingOccurrences(of: "\\[([^\\]]*)\\]\\([^)]*\\)", with: "$1", options: .regularExpression)
            .replacingOccurrences(of: "#{1,6} ", with: "", options: .regularExpression)
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        return String(plain.prefix(220))
    }
}
