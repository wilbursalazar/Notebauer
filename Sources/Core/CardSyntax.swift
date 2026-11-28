import Foundation

/// The one definition of the Markdown Notebauer reads from cards, used by the library, editor,
/// register, rename, preview and print alike, so they never disagree about a card:
/// - wiki links come from CardLinkParser, which skips code blocks, inline code, escaped
///   brackets and (unless asked) `![[embeds]]`; `WikiTarget` says what a link names;
/// - a #tag is `#` + a letter, then letters, digits, `_`, `-` or `/`, not inside a word, URL
///   fragment or HTML entity;
/// - frontmatter opens with a `---` line and closes with `---` or `...` (trailing spaces allowed).
enum CardSyntax {
    // MARK: Wiki links

    /// What a `[[…]]` link names. `Folder/Card.md#Heading|Label` → path "Folder/Card",
    /// fragment "Heading", alias "Label".
    struct WikiTarget: Equatable {
        /// The card path: trimmed, without ".md" or a leading "/". Empty for `[[#Heading]]`.
        let path: String
        let fragment: String?
        let alias: String?
        /// The text before the alias, as written (`Folder/Card#Heading`).
        let destination: String

        init(_ raw: String) {
            let parts = raw.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false)
            destination = String(parts[0])
            alias = parts.count > 1 ? String(parts[1]) : nil
            let pieces = destination.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
            fragment = pieces.count > 1 ? String(pieces[1]) : nil
            var path = String(pieces[0]).trimmingCharacters(in: .whitespacesAndNewlines)
            if path.lowercased().hasSuffix(".md") { path = String(path.dropLast(3)) }
            if path.hasPrefix("/") { path.removeFirst() }
            self.path = path
        }

        /// The card's own name (no folders), as links show it.
        var name: String { (path as NSString).lastPathComponent }
        /// What a link displays: its label, else the card name (with `#Heading`).
        func displayTitle(_ titles: [String: String]) -> String {
            guard alias == nil else { return label }
            let key = path.lowercased()
            guard let title = titles["path:" + key] ?? titles["name:" + key] else { return label }
            return title + (fragment.map { "#" + $0 } ?? "")
        }
        var label: String { alias ?? ((name.isEmpty ? path : name) + (fragment.map { "#" + $0 } ?? "")) }
    }

    struct WikiLink: Equatable {
        /// The whole `[[…]]` (without an embed's `!`).
        let range: NSRange
        /// The text between the brackets.
        let raw: String
        var target: WikiTarget { WikiTarget(raw) }
    }

    /// The card's wiki links, in order. Embeds (`![[…]]`) only with `includeEmbeds`.
    static func wikiLinks(in text: String, includeEmbeds: Bool = false) -> [WikiLink] {
        CardLinkParser.links(in: text, includeEmbeds: includeEmbeds).compactMap { link in
            if case .wiki(let raw) = link.target { return WikiLink(range: link.range, raw: raw) }
            return nil
        }
    }

    // MARK: Tags

    static let tagPattern = try! NSRegularExpression(pattern: "(?<![\\w#&/])#([A-Za-z][\\w/-]*)")

    /// The text with fenced code blocks and `inline code` blanked out (same length), so a
    /// `#cetz.canvas(…)` in a Typst drawing or `#include` in code never reads as a tag.
    static func blankingCode(_ text: String) -> String {
        guard text.contains("`") || text.contains("~~~") else { return text }
        let fence = try! NSRegularExpression(pattern: "^[ ]{0,3}(`{3,}|~{3,})[^\\n]*\\n[\\s\\S]*?(?:^[ ]{0,3}\\1[ \\t]*$|\\z)", options: [.anchorsMatchLines])
        let inline = try! NSRegularExpression(pattern: "(`+)(?!`)[^\\n]*?(?<!`)\\1(?!`)")
        let result = NSMutableString(string: text)
        for pattern in [fence, inline] {
            for match in pattern.matches(in: result as String, range: NSRange(location: 0, length: result.length)).reversed() {
                let blank = (result.substring(with: match.range) as NSString).replacingOccurrences(of: "[^\\n]", with: " ", options: .regularExpression, range: NSRange(location: 0, length: match.range.length))
                result.replaceCharacters(in: match.range, with: blank)
            }
        }
        return result as String
    }

    /// Every #tag in the text, first spelling kept, each once (case-insensitively). Code is skipped.
    static func tags(in text: String) -> [String] {
        let text = blankingCode(text)
        let ns = text as NSString
        var seen: [String] = []
        for match in tagPattern.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            let tag = ns.substring(with: match.range(at: 1))
            if !seen.contains(where: { $0.caseInsensitiveCompare(tag) == .orderedSame }) { seen.append(tag) }
        }
        return seen
    }

    /// The card with `theme` as its theme (its first #tag): before its first tag, or on a line of
    /// its own at the end when it has none. Nil when it already is the theme. Code is skipped.
    static func settingTheme(_ theme: String, in text: String) -> String? {
        let name = theme.hasPrefix("#") ? String(theme.dropFirst()) : theme
        guard !name.isEmpty else { return nil }
        if let first = firstTag(in: text), first.caseInsensitiveCompare(name) == .orderedSame { return nil }
        let ns = text as NSString
        let start = NotebauerFrontmatter.range(in: text).map(NSMaxRange) ?? 0
        let blanked = blankingCode(text)
        if let match = tagPattern.firstMatch(in: blanked, range: NSRange(location: start, length: ns.length - start)) {
            return ns.replacingCharacters(in: NSRange(location: match.range.location, length: 0), with: "#\(name) ")
        }
        let trimmed = text.replacingOccurrences(of: "\\s+$", with: "", options: .regularExpression)
        return trimmed + (trimmed.isEmpty ? "" : "\n\n") + "#\(name)" + (text.hasSuffix("\n") ? "\n" : "")
    }

    /// The first #tag after the frontmatter (a card's Holiday–Greene theme).
    static func firstTag(in text: String) -> String? {
        let body = blankingCode(NotebauerTypesetter.stripFrontmatter(text))
        guard let match = tagPattern.firstMatch(in: body, range: NSRange(location: 0, length: (body as NSString).length)) else { return nil }
        return (body as NSString).substring(with: match.range(at: 1))
    }

    /// The body without its first #tag, for a card whose theme already prints that tag as its
    /// header. A line left holding nothing else is removed with its line break; other tags stay.
    /// `body` has no frontmatter. Code is skipped, as in `firstTag`.
    static func removingFirstTag(from body: String) -> String {
        let ns = body as NSString
        let blanked = blankingCode(body)
        guard let match = tagPattern.firstMatch(in: blanked, range: NSRange(location: 0, length: ns.length)) else { return body }
        let line = ns.lineRange(for: match.range)
        let rest = ns.replacingCharacters(in: match.range, with: "") as NSString
        let remaining = rest.substring(with: NSRange(location: line.location, length: line.length - match.range.length))
        if remaining.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            // Drop the emptied line; if that leaves two blank lines in a row, drop one of them too.
            var removal = NSRange(location: line.location, length: line.length - match.range.length)
            let before = rest.substring(to: removal.location)
            let after = rest.substring(from: NSMaxRange(removal))
            if (before.isEmpty || before.hasSuffix("\n\n")) && after.hasPrefix("\n") { removal.length += 1 }
            return rest.replacingCharacters(in: removal, with: "")
        }
        // Inline ("Notes on memory #memory today"): also drop the space it leaves doubled.
        let location = match.range.location
        if location > 0, location < rest.length, rest.substring(with: NSRange(location: location - 1, length: 2)) == "  " {
            return rest.replacingCharacters(in: NSRange(location: location, length: 1), with: "")
        }
        return rest as String
    }

    // MARK: Frontmatter

    /// A line that opens frontmatter (the card's first line): `---`, then only spaces or tabs.
    static func isFrontmatterOpening<S: StringProtocol>(_ line: S) -> Bool {
        let value = line.hasPrefix("\u{FEFF}") ? line.dropFirst() : line[...]
        return value.hasPrefix("---") && value.dropFirst(3).allSatisfy { $0 == " " || $0 == "\t" }
    }

    /// A line that closes frontmatter: `---` or `...`, then only spaces or tabs.
    static func isFrontmatterClosing<S: StringProtocol>(_ line: S) -> Bool {
        (line.hasPrefix("---") || line.hasPrefix("...")) && line.dropFirst(3).allSatisfy { $0 == " " || $0 == "\t" }
    }
}
