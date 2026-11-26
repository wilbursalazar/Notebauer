import Foundation

/// Exposition remains one ordinary Markdown document. A hidden marker directly
/// before a heading carries the section's identity and ordered folder-board IDs.
struct ExpositionSection: Equatable, Identifiable {
    let title: String
    let level: Int
    let heading: NSRange
    let marker: NSRange?
    let anchor: UUID?
    let stacks: [UUID]
    var id: Int { heading.location }
    var start: Int { marker?.location ?? heading.location }

    private static let prefix = "<!-- cardify:section="
    private static let suffix = " -->"

    static func metadata(_ anchor: UUID, stacks: [UUID]) -> String {
        prefix + anchor.uuidString + ";stacks=" + stacks.map(\.uuidString).joined(separator: ",") + suffix
    }

    private static func decode(_ line: String) -> (UUID, [UUID])? {
        guard line.hasPrefix(prefix), line.hasSuffix(suffix) else { return nil }
        let fields = line.dropFirst(prefix.count).dropLast(suffix.count).components(separatedBy: ";stacks=")
        guard fields.count == 2, let anchor = UUID(uuidString: fields[0]) else { return nil }
        let strings = fields[1].isEmpty ? [] : fields[1].components(separatedBy: ",")
        let ids = strings.compactMap(UUID.init(uuidString:))
        guard ids.count == strings.count else { return nil }
        var seen = Set<UUID>()
        return (anchor, ids.filter { seen.insert($0).inserted })
    }

    /// Parse ATX headings, excluding front matter, fenced code and HTML comments.
    /// Keep UTF-16 offsets so AppKit selection and replacement remain exact.
    private static func scan(_ text: String) -> (sections: [Self], markers: [NSRange]) {
        let source = text as NSString
        var sections: [Self] = [], markers: [NSRange] = []
        var pending: (range: NSRange, anchor: UUID, stacks: [UUID])?
        var seen = Set<UUID>()
        var fence: (Character, Int)?
        var comment = false, frontmatter = false
        var offset = 0
        while offset < source.length {
            var end = 0, contentEnd = 0
            source.getLineStart(nil, end: &end, contentsEnd: &contentEnd, for: NSRange(location: offset, length: 0))
            guard end > offset else { break }
            let content = NSRange(location: offset, length: contentEnd - offset)
            let full = NSRange(location: offset, length: end - offset)
            let line = source.substring(with: content)
            let first = offset == 0
            offset = end
            if first && (line == "---" || line == "\u{FEFF}---") { frontmatter = true; continue }
            if frontmatter {
                if line == "---" || line == "..." { frontmatter = false }
                continue
            }
            let trimmed = line.drop(while: { $0 == " " })
            let indent = line.count - trimmed.count
            if !comment, indent <= 3, let character = trimmed.first, character == "~" || character == "\u{0060}" {
                let count = trimmed.prefix(while: { $0 == character }).count
                if count >= 3 {
                    if let open = fence {
                        if open.0 == character && count >= open.1 && trimmed.dropFirst(count).trimmingCharacters(in: .whitespaces).isEmpty { fence = nil }
                    } else { fence = (character, count) }
                    pending = nil
                    continue
                }
            }
            if fence != nil { pending = nil; continue }
            if !comment, let (anchor, stacks) = decode(line) {
                markers.append(full)
                pending = (full, anchor, stacks)
                continue
            }
            if comment || line.contains("<!--") {
                var cursor = line.startIndex
                while cursor < line.endIndex {
                    guard let range = line.range(of: comment ? "-->" : "<!--", range: cursor..<line.endIndex) else { break }
                    comment.toggle()
                    cursor = range.upperBound
                }
                pending = nil
                continue
            }
            let hashes = trimmed.prefix(while: { $0 == "#" }).count
            if indent <= 3, (1...6).contains(hashes), let next = trimmed.dropFirst(hashes).first, next == " " || next == "\t" {
                let title = trimmed.dropFirst(hashes).trimmingCharacters(in: .whitespaces)
                    .replacingOccurrences(of: #"\s+#+\s*$"#, with: "", options: .regularExpression)
                if !title.isEmpty {
                    let valid = pending.map { seen.insert($0.anchor).inserted } ?? false
                    sections.append(Self(title: title, level: hashes, heading: content, marker: pending?.range,
                                         anchor: valid ? pending?.anchor : nil, stacks: valid ? pending?.stacks ?? [] : []))
                }
            }
            pending = nil
        }
        return (sections, markers)
    }

    static func headings(in text: String) -> [Self] { scan(text).sections }

    static func publicationText(_ text: String) -> String {
        let markers = scan(text).markers
        guard !markers.isEmpty else { return text }
        let result = NSMutableString(string: text)
        for marker in markers.reversed() { result.deleteCharacters(in: marker) }
        return result as String
    }

    static func newline(in text: String) -> String {
        if let first = text.firstIndex(where: { $0.isNewline }) { return String(text[first]) }
        return "\n"
    }

    func attachmentEdit(stacks: [UUID], in text: String) -> (range: NSRange, replacement: String) {
        (marker ?? NSRange(location: heading.location, length: 0),
         Self.metadata(anchor ?? UUID(), stacks: stacks) + Self.newline(in: text))
    }

    /// Move a whole heading subtree, including its research marker. Never split
    /// a section's prose or move it across its parent's boundary.
    static func siblingMove(_ section: Self, earlier: Bool, in text: String) -> (range: NSRange, replacement: String)? {
        let headings = headings(in: text)
        guard let index = headings.firstIndex(of: section) else { return nil }
        func end(_ i: Int) -> Int {
            headings.dropFirst(i + 1).first { $0.level <= headings[i].level }?.start ?? (text as NSString).length
        }
        let other: Int
        if earlier {
            guard let previous = (0..<index).reversed().first(where: { headings[$0].level <= section.level }),
                  headings[previous].level == section.level else { return nil }
            other = previous
        } else {
            guard let next = ((index + 1)..<headings.count).first(where: { headings[$0].level <= section.level }),
                  headings[next].level == section.level else { return nil }
            other = next
        }
        let a = min(index, other), b = max(index, other)
        guard end(a) == headings[b].start else { return nil }
        let range = NSRange(location: headings[a].start, length: end(b) - headings[a].start)
        let source = text as NSString
        let first = source.substring(with: NSRange(location: headings[a].start, length: headings[b].start - headings[a].start))
        var second = source.substring(with: NSRange(location: headings[b].start, length: end(b) - headings[b].start))
        if second.last?.isNewline != true { second += newline(in: text) }
        return (range, second + first)
    }
}
