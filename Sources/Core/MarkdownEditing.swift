import Foundation

enum MarkdownFormat {
    case bold, italic, heading, heading2, heading3, bullet, task, link, highlight, code, math
    case underline, strike, superscript, subscriptText, smallCaps, numbered, quote, codeBlock, blockMath, webLink, footnote
    /// Markers wrapped around the selection, for formats that wrap it.
    var wrap: (prefix: String, suffix: String)? {
        switch self {
        case .bold: return ("**", "**")
        case .italic: return ("*", "*")
        case .highlight: return ("==", "==")
        case .code: return ("`", "`")
        case .math: return ("$", "$")
        case .link: return ("[[", "]]")
        case .underline: return ("<u>", "</u>")
        case .strike: return ("~~", "~~")
        case .superscript: return ("<sup>", "</sup>")
        case .subscriptText: return ("<sub>", "</sub>")
        case .smallCaps: return ("<sc>", "</sc>")
        default: return nil
        }
    }
}

/// The Markdown editing rules both editors (Mac and iPad) follow, as plain text edits:
/// lists that continue themselves, Tab to nest list items, wrapping a selection in marks, and
/// the formatting commands (⌘B, ⌘I, headings…). Each returns the range to replace, the new
/// text and where the selection goes; the editor applies it as one undoable edit.
enum MarkdownEditing {
    static func frontmatterRange(in text: String) -> NSRange? { frontmatterInfo(in: text)?.range }

    static func frontmatterInfo(in text: String) -> (range: NSRange, isCardify: Bool)? {
        let source = text as NSString
        guard source.length > 0 else { return nil }
        func lineContent(_ range: NSRange) -> String {
            var end = NSMaxRange(range)
            while end > range.location && [10, 13].contains(Int(source.character(at: end - 1))) { end -= 1 }
            return source.substring(with: NSRange(location: range.location, length: end - range.location))
        }
        let first = source.lineRange(for: NSRange(location: 0, length: 0))
        var opening = lineContent(first)
        if opening.hasPrefix("\u{feff}") { opening.removeFirst() }
        guard CardSyntax.isFrontmatterOpening(opening) else { return nil }
        let mapping = try! NSRegularExpression(pattern: #"^([\p{L}_][\p{L}\p{N}_. -]*|'(?:[^']|'')*'|"(?:[^"\\]|\\.)*")[ \t]*:[ \t]*(.*)$"#)
        var at = NSMaxRange(first)
        var hasMapping = false
        var hasCardifyMarker = false
        var allowsNested = false
        while at < source.length {
            let line = source.lineRange(for: NSRange(location: at, length: 0))
            let content = lineContent(line)
            if CardSyntax.isFrontmatterClosing(content) { return hasMapping ? (NSRange(location: 0, length: NSMaxRange(line)), hasCardifyMarker) : nil }
            let trimmed = content.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty || trimmed.hasPrefix("#") { at = NSMaxRange(line); continue }
            if content.hasPrefix(" ") || content.hasPrefix("\t") {
                guard hasMapping && allowsNested else { return nil }
            } else if content.hasPrefix("- ") || content == "-" {
                // YAML block sequences may be unindented after `tags:`.
                guard hasMapping && allowsNested else { return nil }
            } else {
                let value = content as NSString
                guard let match = mapping.firstMatch(in: content, range: NSRange(location: 0, length: value.length)) else { return nil }
                let key = value.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespaces).lowercased()
                let raw = value.substring(with: match.range(at: 2)).trimmingCharacters(in: .whitespaces)
                hasMapping = true
                hasCardifyMarker = hasCardifyMarker || key == "card_id" || key == "cardify_index" || key == "uid" || key == "order" || key == "orientation" || key == "kaster_filename"
                allowsNested = raw.isEmpty || raw.hasPrefix("#") || raw == "|" || raw == "|-" || raw == "|+" || raw == ">" || raw == ">-" || raw == ">+"
            }
            at = NSMaxRange(line)
        }
        return nil
    }

    /// Typing an opening bracket, quote or Markdown mark with text selected wraps the selection
    /// and keeps it selected, so typing it again doubles it: [[link]], **bold**, ==highlight==.
    static let wrapPairs: [String: String] = ["[": "]", "(": ")", "{": "}", "\"": "\"", "`": "`",
                                              "*": "*", "_": "_", "~": "~", "=": "=", "$": "$"]

    static func wrap(in text: String, selection: NSRange, with opening: String) -> (text: String, selection: NSRange)? {
        let source = text as NSString
        guard let closing = wrapPairs[opening], selection.length > 0, NSMaxRange(selection) <= source.length else { return nil }
        let open = opening as NSString
        return (opening + source.substring(with: selection) + closing, NSRange(location: selection.location + open.length, length: selection.length))
    }

    static func nestedList(in text: String, selection: NSRange, deeper: Bool) -> (range: NSRange, text: String, firstDelta: Int)? {
        let source = text as NSString
        guard selection.location != NSNotFound, selection.location <= source.length else { return nil }
        let item = try! NSRegularExpression(pattern: #"^([ \t]*)([-+*]|(\d+)([.)]))([ \t]+)"#)
        struct Line { let range: NSRange; let indent: Int; let indentText: String; let marker: String; let number: Int?; let delimiter: String; let gap: String; let body: String }
        func parse(_ range: NSRange) -> Line? {
            var content = range
            while content.length > 0, [10, 13].contains(Int(source.character(at: NSMaxRange(content) - 1))) { content.length -= 1 }
            let line = source.substring(with: content)
            guard let m = item.firstMatch(in: line, range: NSRange(location: 0, length: (line as NSString).length)) else { return nil }
            let ns = line as NSString
            let indentText = ns.substring(with: m.range(at: 1))
            let width = indentText.reduce(0) { $0 + ($1 == "\t" ? 4 : 1) }
            let number = m.range(at: 3).location != NSNotFound ? Int(ns.substring(with: m.range(at: 3))) : nil
            return Line(range: content, indent: width, indentText: indentText, marker: ns.substring(with: m.range(at: 2)), number: number,
                        delimiter: m.range(at: 4).location != NSNotFound ? ns.substring(with: m.range(at: 4)) : "",
                        gap: ns.substring(with: m.range(at: 5)), body: ns.substring(from: NSMaxRange(m.range)))
        }
        // Every list line above the selection, nearest first, to find parents and siblings.
        func itemsAbove(_ location: Int) -> [Line] {
            var result: [Line] = []
            var cursor = location
            while cursor > 0 {
                let range = source.lineRange(for: NSRange(location: cursor - 1, length: 0))
                if let line = parse(range) { result.append(line) }
                else if source.substring(with: range).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false { break }
                cursor = range.location
                if result.count > 400 { break }
            }
            return result
        }
        let first = source.lineRange(for: NSRange(location: selection.location, length: 0))
        let endLocation = selection.length > 0 ? NSMaxRange(selection) - 1 : selection.location
        let last = source.lineRange(for: NSRange(location: max(selection.location, endLocation), length: 0))
        var lines: [NSRange] = []
        var cursor = first.location
        while cursor < NSMaxRange(last) || (cursor == first.location && lines.isEmpty) {
            let range = source.lineRange(for: NSRange(location: cursor, length: 0))
            lines.append(range)
            if NSMaxRange(range) <= cursor { break }
            cursor = NSMaxRange(range)
            if cursor >= source.length { break }
        }
        let parsed = lines.compactMap(parse)
        guard let lead = parsed.first, parsed.count == lines.filter({ !source.substring(with: $0).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }).count else { return nil }
        let above = itemsAbove(lead.range.location)
        // The lead item's new indent; the others in the selection move by the same amount.
        let target: Int
        if deeper {
            guard let parent = above.first(where: { $0.indent <= lead.indent }) else { return nil }
            target = parent.indent + (parent.marker as NSString).length + (parent.gap as NSString).length
            guard target > lead.indent else { return nil }
        } else {
            guard lead.indent > 0 else { return nil }
            target = above.first(where: { $0.indent < lead.indent })?.indent ?? 0
        }
        let shift = target - lead.indent
        var output = ""
        var firstDelta = 0
        // Numbers continue from the item above at the same level (or start at 1).
        var numbers: [Int: Int] = [:]
        for line in above.reversed() { if let n = line.number { numbers[line.indent] = n } }
        for (index, range) in lines.enumerated() {
            let original = source.substring(with: range)
            guard let line = parse(range) else { output += original; continue }
            let ending = source.substring(with: NSRange(location: NSMaxRange(line.range), length: NSMaxRange(range) - NSMaxRange(line.range)))
            let indent = max(0, line.indent + shift)
            var marker = line.marker
            if let _ = line.number {
                let next = (numbers.filter { $0.key == indent }.first?.value ?? 0) + 1
                numbers[indent] = next
                // Deeper levels restart below this one.
                for key in numbers.keys where key > indent { numbers.removeValue(forKey: key) }
                marker = "\(next)\(line.delimiter)"
            }
            let rebuilt = String(repeating: " ", count: indent) + marker + line.gap + line.body + ending
            if index == 0 { firstDelta = (rebuilt as NSString).length - (original as NSString).length }
            output += rebuilt
        }
        let whole = NSRange(location: first.location, length: NSMaxRange(lines.last!) - first.location)
        return (whole, output, firstDelta)
    }

    static func listNewline(in text: String, selection: NSRange) -> (NSRange, String)? {
        let source = text as NSString
        guard selection.length == 0, selection.location != NSNotFound, selection.location <= source.length else { return nil }
        if let metadata = frontmatterRange(in: text), selection.location < NSMaxRange(metadata) { return nil }
        let probe = selection.location == source.length && source.length > 0 ? source.length - 1 : selection.location
        let line = source.lineRange(for: NSRange(location: probe, length: 0))
        // A caret immediately after a newline is on the following empty line.
        if selection.location == NSMaxRange(line) && selection.location > line.location && [10, 13].contains(Int(source.character(at: selection.location - 1))) { return nil }
        var contentEnd = NSMaxRange(line)
        while contentEnd > line.location && [10, 13].contains(Int(source.character(at: contentEnd - 1))) { contentEnd -= 1 }
        guard selection.location <= contentEnd else { return nil }
        let before = source.substring(with: NSRange(location: 0, length: line.location))
        var fence: (Character, Int)?
        for previous in before.components(separatedBy: .newlines) {
            let trimmed = previous.drop(while: { $0 == " " })
            guard previous.count - trimmed.count <= 3, let mark = trimmed.first, mark == "`" || mark == "~" else { continue }
            let count = trimmed.prefix(while: { $0 == mark }).count
            guard count >= 3 else { continue }
            if let open = fence {
                if open.0 == mark && count >= open.1 && trimmed.dropFirst(count).trimmingCharacters(in: .whitespaces).isEmpty { fence = nil }
            } else { fence = (mark, count) }
        }
        guard fence == nil else { return nil }
        let contentRange = NSRange(location: line.location, length: contentEnd - line.location)
        let content = source.substring(with: contentRange)
        // CommonMark caps an ordered-list number at nine digits.
        let pattern = try! NSRegularExpression(pattern: #"^([ \t]*)([-+*]|[0-9]{1,9}[.)])([ \t]+)(?:\[([ xX])\]([ \t]+|$))?"#)
        guard let match = pattern.firstMatch(in: content, range: NSRange(location: 0, length: (content as NSString).length)),
              selection.location >= line.location + NSMaxRange(match.range) else { return nil }
        let s = content as NSString
        let remainder = s.substring(from: NSMaxRange(match.range))
        if remainder.trimmingCharacters(in: .whitespaces).isEmpty { return (contentRange, "") }
        let indent = s.substring(with: match.range(at: 1)), spacing = s.substring(with: match.range(at: 3))
        var bullet = s.substring(with: match.range(at: 2))
        if let delimiter = bullet.last, delimiter == "." || delimiter == ")" {
            let digits = bullet.dropLast()
            let next = String((Int(digits) ?? 0) + 1)
            bullet = String(repeating: "0", count: max(0, digits.count - next.count)) + next + String(delimiter)
        }
        let task = match.range(at: 4).location != NSNotFound
        let suffix = task ? "[ ] " : ""
        var newline = NSMaxRange(line) > contentEnd ? source.substring(with: NSRange(location: contentEnd, length: NSMaxRange(line) - contentEnd)) : ""
        if newline.isEmpty {
            let all = text as NSString
            var i = 0
            while i < all.length {
                let c = all.character(at: i)
                if c == 13 { newline = i + 1 < all.length && all.character(at: i + 1) == 10 ? "\r\n" : "\r"; break }
                if c == 10 { newline = "\n"; break }
                i += 1
            }
        }
        if newline.isEmpty { newline = "\n" }
        return (selection, newline + indent + bullet + spacing + suffix)
    }

    /// The edit a format makes to the selected text (wrap or unwrap, headings, lists, quotes,
    /// blocks, footnotes, web links), and what to select after. Nil when it doesn't apply.
    static func formatEdit(_ format: MarkdownFormat, in text: String, range: NSRange) -> (range: NSRange, replacement: String, selection: NSRange)? {
        let source = text as NSString
        guard range.location != NSNotFound, range.length > 0, NSMaxRange(range) <= source.length else { return nil }
        if let metadata = frontmatterRange(in: text), NSIntersectionRange(metadata, range).length > 0 { return nil }
        let selected = source.substring(with: range)
        var replaceRange = range
        var replacement = ""
        var nextSelection = range
        switch format {
        case .bold, .italic, .link, .highlight, .code, .math, .underline, .strike, .superscript, .subscriptText, .smallCaps:
            let (prefix, suffix) = format.wrap!
            if format == .link && selected.contains(where: { "[]\r\n".contains($0) }) { return nil }
            let before = (prefix as NSString).length, after = (suffix as NSString).length
            if range.location >= before, NSMaxRange(range) + after <= source.length,
               source.substring(with: NSRange(location: range.location - before, length: before)) == prefix,
               source.substring(with: NSRange(location: NSMaxRange(range), length: after)) == suffix {
                replaceRange = NSRange(location: range.location - before, length: before + range.length + after)
                replacement = selected
                nextSelection = NSRange(location: replaceRange.location, length: range.length)
            } else {
                replacement = prefix + selected + suffix
                nextSelection = NSRange(location: range.location + before, length: range.length)
            }
        case .webLink:
            // [selection](https://) with the address selected, ready to paste over.
            if selected.contains(where: { "\r\n".contains($0) }) { return nil }
            let isAddress = selected.hasPrefix("http://") || selected.hasPrefix("https://")
            let label = selected.replacingOccurrences(of: "[", with: "\\[").replacingOccurrences(of: "]", with: "\\]")
            replacement = "[\(label)](\(isAddress ? selected : "https://"))"
            let addressStart = range.location + (label as NSString).length + 3
            nextSelection = NSRange(location: addressStart, length: isAddress ? (selected as NSString).length : 8)
        case .footnote:
            // A typed footnote: the next free number after the selection, its definition at the end.
            let used = (try! NSRegularExpression(pattern: #"\[\^(\d+)\]"#)).matches(in: text, range: NSRange(location: 0, length: source.length))
                .compactMap { Int(source.substring(with: $0.range(at: 1))) }
            let label = "[^\((used.max() ?? 0) + 1)]"
            replaceRange = NSRange(location: NSMaxRange(range), length: source.length - NSMaxRange(range))
            let tail = source.substring(with: replaceRange)
            replacement = label + tail + (tail.hasSuffix("\n") || tail.isEmpty && text.hasSuffix("\n") ? "" : "\n") + "\n" + label + ": "
            nextSelection = NSRange(location: replaceRange.location + (replacement as NSString).length, length: 0)
        case .codeBlock, .blockMath, .quote, .numbered:
            let first = source.lineRange(for: NSRange(location: range.location, length: 0))
            let last = source.lineRange(for: NSRange(location: NSMaxRange(range) - 1, length: 0))
            replaceRange = NSRange(location: first.location, length: NSMaxRange(last) - first.location)
            if let metadata = frontmatterRange(in: text), NSIntersectionRange(metadata, replaceRange).length > 0 { return nil }
            let block = source.substring(with: replaceRange)
            let ending = block.hasSuffix("\n") ? "\n" : ""
            var lines = (ending.isEmpty ? block : String(block.dropLast())).components(separatedBy: "\n")
            switch format {
            case .codeBlock, .blockMath:
                let fence = format == .codeBlock ? "```" : "$$"
                if lines.count >= 2, lines.first?.trimmingCharacters(in: .whitespaces).hasPrefix(fence) == true, lines.last?.trimmingCharacters(in: .whitespaces) == fence {
                    lines = Array(lines.dropFirst().dropLast())
                } else {
                    lines = [fence] + lines + [fence]
                }
            case .quote:
                let nonblank = lines.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
                if !nonblank.isEmpty && nonblank.allSatisfy({ $0.hasPrefix(">") }) {
                    lines = lines.map { $0.hasPrefix("> ") ? String($0.dropFirst(2)) : $0.hasPrefix(">") ? String($0.dropFirst()) : $0 }
                } else {
                    lines = lines.map { $0.trimmingCharacters(in: .whitespaces).isEmpty ? $0 : "> " + $0 }
                }
            default: // numbered
                let numberPattern = try! NSRegularExpression(pattern: #"^([ \t]*)\d+[.)][ \t]+"#)
                let bulletPattern = try! NSRegularExpression(pattern: #"^([ \t]*)[-+*][ \t]+(?!\[[ xX]\])"#)
                func matches(_ pattern: NSRegularExpression, _ line: String) -> NSTextCheckingResult? { pattern.firstMatch(in: line, range: NSRange(location: 0, length: (line as NSString).length)) }
                let nonblank = lines.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
                guard !nonblank.isEmpty else { return nil }
                if nonblank.allSatisfy({ matches(numberPattern, $0) != nil }) {
                    lines = lines.map { line in matches(numberPattern, line).map { (line as NSString).replacingCharacters(in: $0.range, with: (line as NSString).substring(with: $0.range(at: 1))) } ?? line }
                } else {
                    var number = 0
                    lines = lines.map { line in
                        guard !line.trimmingCharacters(in: .whitespaces).isEmpty else { return line }
                        number += 1
                        let ns = line as NSString
                        if let match = matches(numberPattern, line) ?? matches(bulletPattern, line) {
                            return ns.substring(with: match.range(at: 1)) + "\(number). " + ns.substring(from: NSMaxRange(match.range))
                        }
                        let indent = String(line.prefix { $0 == " " || $0 == "\t" })
                        return indent + "\(number). " + line.dropFirst(indent.count)
                    }
                }
            }
            replacement = lines.joined(separator: "\n") + ending
            nextSelection = NSRange(location: replaceRange.location, length: (replacement as NSString).length - (ending as NSString).length)
        case .heading, .heading2, .heading3, .bullet, .task:
            let isHeading = format == .heading || format == .heading2 || format == .heading3
            let hashes = format == .heading3 ? "### " : format == .heading2 ? "## " : "# "
            func strippedHeading(_ body: String) -> String { body.replacingOccurrences(of: "^#{1,6} ", with: "", options: .regularExpression) }
            let first = source.lineRange(for: NSRange(location: range.location, length: 0))
            let last = source.lineRange(for: NSRange(location: NSMaxRange(range) - 1, length: 0))
            replaceRange = NSRange(location: first.location, length: NSMaxRange(last) - first.location)
            if let metadata = frontmatterRange(in: text), NSIntersectionRange(metadata, replaceRange).length > 0 { return nil }
            let full = source.substring(with: replaceRange) as NSString
            var lines: [(String, String)] = []
            var offset = 0
            while offset < full.length {
                let line = full.lineRange(for: NSRange(location: offset, length: 0))
                var end = NSMaxRange(line)
                while end > line.location && [10, 13].contains(Int(full.character(at: end - 1))) { end -= 1 }
                lines.append((full.substring(with: NSRange(location: line.location, length: end - line.location)),
                              full.substring(with: NSRange(location: end, length: NSMaxRange(line) - end))))
                offset = NSMaxRange(line)
            }
            let nonblank = lines.map(\.0).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            guard !nonblank.isEmpty else { return nil }
            let listPattern = try! NSRegularExpression(pattern: #"^([ \t]*)([-+*])([ \t]+)(?:\[([ xX])\]([ \t]+|$))?"#)
            func parts(_ line: String) -> (indent: String, bullet: String?, task: Bool, body: String) {
                let value = line as NSString
                if let match = listPattern.firstMatch(in: line, range: NSRange(location: 0, length: value.length)) {
                    return (value.substring(with: match.range(at: 1)), value.substring(with: match.range(at: 2)) + value.substring(with: match.range(at: 3)),
                            match.range(at: 4).location != NSNotFound, value.substring(from: NSMaxRange(match.range)))
                }
                let indent = String(line.prefix { $0 == " " || $0 == "\t" })
                return (indent, nil, false, String(line.dropFirst(indent.count)))
            }
            // Replacing a list marker with a heading would discard task state.
            // Leave list lines untouched until their list formatting is removed.
            if isHeading && nonblank.contains(where: { parts($0).bullet != nil }) { return nil }
            let remove: Bool
            // Applying the same level again removes it; another level replaces it (## → #).
            if isHeading { remove = nonblank.allSatisfy { parts($0).body.hasPrefix(hashes) } }
            else if format == .bullet { remove = nonblank.allSatisfy { parts($0).bullet != nil && !parts($0).task } }
            else { remove = nonblank.allSatisfy { parts($0).task } }
            replacement = lines.map { line, ending in
                guard !line.trimmingCharacters(in: .whitespaces).isEmpty else { return line + ending }
                let item = parts(line)
                if isHeading {
                    if remove { return item.indent + strippedHeading(item.body) + ending }
                    return item.indent + hashes + strippedHeading(item.body) + ending
                }
                if format == .bullet {
                    if remove { return item.indent + item.body + ending }
                    return item.indent + (item.bullet ?? "- ") + item.body + ending
                }
                if remove { return item.indent + (item.bullet ?? "- ") + item.body + ending }
                if item.task { return line + ending }
                return item.indent + (item.bullet ?? "- ") + "[ ] " + item.body + ending
            }.joined()
            nextSelection = NSRange(location: replaceRange.location, length: (replacement as NSString).length)
        }
        return (replaceRange, replacement, nextSelection)
    }
}
