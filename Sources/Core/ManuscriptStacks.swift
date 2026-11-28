import Foundation

// MARK: The outline

/// A chapter (#), section (##) or subsection (###) of a manuscript.
struct ManuscriptSection: Equatable, Identifiable {
    let title: String
    let level: Int
    /// The heading line.
    let range: NSRange
    /// Its position among the manuscript's sections (0-based).
    let index: Int
    /// Stable while the heading keeps its title (a repeated title gets " (2)", " (3)").
    let key: String
    var id: String { key }
}

enum ManuscriptOutline {
    private static let heading = try! NSRegularExpression(pattern: "^(#{1,3})[ \\t]+(.+?)[ \\t#]*$", options: .anchorsMatchLines)

    /// The manuscript's #, ## and ### headings, outside code blocks and the metadata block.
    static func sections(in text: String) -> [ManuscriptSection] {
        guard text.contains("#") else { return [] }
        let blanked = CardSyntax.blankingCode(text)
        let ns = blanked as NSString
        let start = NotebauerFrontmatter.range(in: text).map(NSMaxRange) ?? 0
        var seen: [String: Int] = [:]
        var result: [ManuscriptSection] = []
        heading.enumerateMatches(in: blanked, range: NSRange(location: start, length: ns.length - start)) { match, _, _ in
            guard let match else { return }
            let title = plainTitle((text as NSString).substring(with: match.range(at: 2)))
            guard !title.isEmpty else { return }
            let count = (seen[title] ?? 0) + 1
            seen[title] = count
            result.append(ManuscriptSection(title: title, level: match.range(at: 1).length, range: match.range,
                                            index: result.count, key: count == 1 ? title : "\(title) (\(count))"))
        }
        return result
    }

    /// A heading as words: links show their text ("See [[Clement|him]]" → "See him"), and half-typed
    /// brackets are left out, so a stack's name stays readable while you type.
    static func plainTitle(_ raw: String) -> String {
        var title = raw.replacingOccurrences(of: #"\[\[[^\]|]*\|([^\]]*)\]\]"#, with: "$1", options: .regularExpression)
        title = title.replacingOccurrences(of: #"\[\[([^\]]*)\]\]"#, with: "$1", options: .regularExpression)
        title = title.replacingOccurrences(of: "[[", with: "").replacingOccurrences(of: "]]", with: "")
        title = title.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        return title.trimmingCharacters(in: .whitespaces)
    }

    /// Where a section's text runs: from its heading to the next heading of the same or a higher
    /// level (so a chapter carries its sections, a section its subsections), or the end.
    static func span(of section: ManuscriptSection, in sections: [ManuscriptSection], text: String) -> NSRange {
        let ns = text as NSString
        let start = ns.lineRange(for: NSRange(location: section.range.location, length: 0)).location
        let next = sections.first { $0.index > section.index && $0.level <= section.level }
        let end = next.map { ns.lineRange(for: NSRange(location: $0.range.location, length: 0)).location } ?? ns.length
        return NSRange(location: start, length: max(0, end - start))
    }

    /// The text with a section (and what's under it) moved to just before another section
    /// (nil = to the end). Nil when nothing would change or the target is inside the section.
    static func moving(_ key: String, before target: String?, in text: String) -> String? {
        let sections = sections(in: text)
        guard let moved = sections.first(where: { $0.key == key }) else { return nil }
        let ns = text as NSString
        let block = span(of: moved, in: sections, text: text)
        var piece = ns.substring(with: block)
        if !piece.hasSuffix("\n") { piece += "\n" }
        var rest = ns.replacingCharacters(in: block, with: "") as NSString
        let insertAt: Int
        if let target {
            guard target != key, let place = sections.first(where: { $0.key == target }) else { return nil }
            let placeStart = ns.lineRange(for: NSRange(location: place.range.location, length: 0)).location
            // Not into itself (a section under the one being moved).
            if placeStart >= block.location && placeStart < NSMaxRange(block) { return nil }
            insertAt = placeStart > block.location ? placeStart - block.length : placeStart
        } else {
            if !(rest as String).hasSuffix("\n") && rest.length > 0 { rest = (rest as String + "\n") as NSString }
            insertAt = rest.length
        }
        let result = rest.replacingCharacters(in: NSRange(location: insertAt, length: 0), with: piece)
        return result == text ? nil : result
    }

    /// The section the cursor is in: the last heading at or before it.
    static func section(at location: Int, in sections: [ManuscriptSection]) -> ManuscriptSection? {
        sections.last { $0.range.location <= location } ?? sections.first
    }
}

// MARK: Each manuscript's board: one pile per section

enum ManuscriptBoards {
    /// The manuscript's board (made the first time), with one pile per section in outline order.
    /// Piles follow their headings by title; a renamed heading keeps its pile (an unmatched pile
    /// takes the next unmatched heading, in order). Piles whose heading is gone stay on the board,
    /// cards and all; empty ones are removed. Returns the board and each section's pile.
    static func sync(_ boards: inout [NamedBoard], manuscript path: String, title: String,
                     sections: [ManuscriptSection]) -> (board: UUID, piles: [String: UUID]) {
        let index: Int
        if let found = boards.firstIndex(where: { $0.manuscript == path }) {
            index = found
        } else {
            var board = NamedBoard(name: "Exposition · " + title)
            board.freeform = true
            board.manuscript = path
            boards.append(board)
            index = boards.count - 1
        }
        var board = boards[index]
        var matched: [String: UUID] = [:]
        var usedPiles = Set<UUID>()
        // Same title first (in order, so repeated titles pair up one by one).
        for section in sections {
            if let pile = board.piles.first(where: { !usedPiles.contains($0.id) && $0.title == section.key }) {
                matched[section.key] = pile.id
                usedPiles.insert(pile.id)
            }
        }
        // Renamed headings: unmatched piles take unmatched headings in order, if the pile sat in
        // the same place in the outline (its old position among the piles).
        let unmatchedPiles = board.piles.enumerated().filter { !usedPiles.contains($0.element.id) }
        for section in sections where matched[section.key] == nil {
            if let pile = unmatchedPiles.first(where: { !usedPiles.contains($0.element.id) && $0.offset == section.index }) {
                if let i = board.piles.firstIndex(where: { $0.id == pile.element.id }) { board.piles[i].title = section.key }
                matched[section.key] = pile.element.id
                usedPiles.insert(pile.element.id)
            }
        }
        // New headings: new piles, laid out in outline order.
        for section in sections where matched[section.key] == nil {
            let i = board.piles.count
            let pile = BoardPile(title: section.key, position: CGPoint(x: 20 + CGFloat(i % 4) * 360, y: 20 + CGFloat(i / 4) * 360))
            board.piles.append(pile)
            matched[section.key] = pile.id
        }
        // Piles whose heading is gone: an empty one goes (a deleted heading, or one left behind
        // while a heading was typed); one with cards stays, after the outline's piles. The rest
        // follow the outline's order, so a heading being edited finds its own pile next time.
        let live = Set(matched.values)
        let emptied = Set(board.piles.map(\.id).filter { !live.contains($0) && board.members(of: $0).isEmpty })
        board.piles.removeAll { emptied.contains($0.id) }
        let order = Dictionary(uniqueKeysWithValues: sections.compactMap { section in matched[section.key].map { ($0, section.index) } })
        board.piles = board.piles.enumerated().sorted { a, b in
            (order[a.element.id] ?? Int.max, a.offset) < (order[b.element.id] ?? Int.max, b.offset)
        }.map(\.element)
        if board.name != "Exposition · " + title { board.name = "Exposition · " + title }
        boards[index] = board
        return (board.id, matched)
    }

    /// Adds a card to a section's pile (once).
    /// A card file by its path in the vault (a card just written, before the library reads it).
    static func attach(path: String, uid: String?, to pile: UUID, in board: inout NamedBoard) -> Bool {
        guard board.piles.contains(where: { $0.id == pile }), !board.members(of: pile).contains(where: { $0.path == path }) else { return false }
        let pin = BoardPin(uid: uid, path: path, position: board.piles.first { $0.id == pile }?.position ?? .zero, pileID: pile)
        board.pins.append(pin)
        board.raise(pin.id)
        return true
    }

    static func attach(_ card: LibraryCard, to pile: UUID, in board: inout NamedBoard) -> Bool {
        guard board.piles.contains(where: { $0.id == pile }),
              !board.members(of: pile).contains(where: { $0.path == card.path }) else { return false }
        let uid = NotebauerFrontmatter.value("uid", in: card.content)
        let place = board.piles.first { $0.id == pile }?.position ?? .zero
        let pin = BoardPin(uid: uid, path: card.path, position: place, pileID: pile)
        board.pins.append(pin)
        board.raise(pin.id)
        return true
    }

    /// Removes a card from a pile (the card itself is untouched).
    static func detach(_ path: String, from pile: UUID, in board: inout NamedBoard) {
        // A card from a linked folder stays out (it isn't brought back by the link).
        if let i = board.piles.firstIndex(where: { $0.id == pile }), let folders = board.piles[i].folders,
           folders.contains(where: { path.hasPrefix($0 + "/") || $0.isEmpty }) {
            board.piles[i].excluded = Array(Set((board.piles[i].excluded ?? []) + [path])).sorted()
        }
        board.pins.removeAll { $0.pileID == pile && $0.path == path }
    }

    /// Links a folder to a stack: its cards join (and stay in step with the folder).
    static func link(folder: String, to pile: UUID, in board: inout NamedBoard, cards: [LibraryCard], index: LibraryIndex) {
        guard let i = board.piles.firstIndex(where: { $0.id == pile }) else { return }
        var folders = board.piles[i].folders ?? []
        if !folders.contains(folder) { folders.append(folder) }
        board.piles[i].folders = folders
        board.piles[i].excluded = board.piles[i].excluded?.filter { !($0.hasPrefix(folder + "/") || folder.isEmpty) }
        syncLinkedFolders(&board, cards: cards, index: index)
    }

    /// Unlinks a folder: the cards it brought leave the stack (cards you added yourself stay).
    static func unlink(folder: String, from pile: UUID, in board: inout NamedBoard) {
        guard let i = board.piles.firstIndex(where: { $0.id == pile }) else { return }
        let remaining = (board.piles[i].folders ?? []).filter { $0 != folder }
        board.piles[i].folders = remaining.isEmpty ? nil : remaining
        func inRemaining(_ path: String) -> Bool { remaining.contains { $0.isEmpty || path.hasPrefix($0 + "/") } }
        board.pins.removeAll { $0.pileID == pile && $0.fromFolder == true && (folder.isEmpty || $0.path.hasPrefix(folder + "/")) && !inRemaining($0.path) }
    }

    /// Keeps every linked folder's stack in step with the library: new cards in the folder join at
    /// the end (in the folder's order), cards that left the folder go; the order you set stays.
    @discardableResult
    static func syncLinkedFolders(_ board: inout NamedBoard, cards: [LibraryCard], index: LibraryIndex) -> Bool {
        let before = board
        for pile in board.piles {
            guard let folders = pile.folders, !folders.isEmpty else { continue }
            let excluded = Set(pile.excluded ?? [])
            let wanted = index.sortedByOrder(cards.filter { card in
                folders.contains { $0.isEmpty || card.path.hasPrefix($0 + "/") } && !excluded.contains(card.path)
            })
            let wantedPaths = Set(wanted.map(\.path))
            board.pins.removeAll { $0.pileID == pile.id && $0.fromFolder == true && !wantedPaths.contains($0.path) }
            let present = Set(board.members(of: pile.id).map(\.path))
            for card in wanted where !present.contains(card.path) {
                var pin = BoardPin(uid: NotebauerFrontmatter.value("uid", in: card.content), path: card.path, position: pile.position, pileID: pile.id)
                pin.fromFolder = true
                board.pins.append(pin)
            }
        }
        return board != before
    }
}

// MARK: Insert and Cite

enum ManuscriptInsertion {
    private static let marker = try! NSRegularExpression(pattern: "\\[\\^([^\\]\\s]+)\\](?!:)")

    /// A card's writing, ready for a manuscript: no metadata, no headings (they'd become outline
    /// sections), no footnote definitions.
    static func body(of card: String) -> String {
        var text = card
        if let front = NotebauerFrontmatter.range(in: text) { text = (text as NSString).substring(from: NSMaxRange(front)) }
        let lines = text.components(separatedBy: "\n").filter { line in
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.range(of: "^#{1,6}[ \\t]", options: .regularExpression) != nil { return false }
            if trimmed.range(of: "^\\[\\^[^\\]\\s]+\\]:", options: .regularExpression) != nil { return false }
            return true
        }
        return lines.joined(separator: "\n").replacingOccurrences(of: "\n{3,}", with: "\n\n", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Insert: the card's writing at the cursor, its footnotes renumbered to follow the
    /// manuscript's and their definitions added at the end.
    static func inserting(card: String, into text: String, at location: Int) -> (text: String, caret: Int, edits: [(range: NSRange, replacement: String)]) {
        var piece = body(of: card)
        let definitions = Dictionary(FootnoteSources.definitions(in: card).map { ($0.label, $0.text) }, uniquingKeysWith: { a, _ in a })
        var next = Int(ZoteroFootnote.nextLabel(in: text)) ?? 1
        var renamed: [String: String] = [:]
        let ns = piece as NSString
        for match in marker.matches(in: piece, range: NSRange(location: 0, length: ns.length)) {
            let label = ns.substring(with: match.range(at: 1))
            if renamed[label] == nil, definitions[label] != nil { renamed[label] = String(next); next += 1 }
        }
        for match in marker.matches(in: piece, range: NSRange(location: 0, length: ns.length)).reversed() {
            let label = ns.substring(with: match.range(at: 1))
            if let new = renamed[label] { piece = (piece as NSString).replacingCharacters(in: match.range, with: "[^\(new)]") }
        }
        let doc = text as NSString
        let at = min(max(0, location), doc.length)
        // A paragraph of its own: blank lines around it unless it's already on an empty line.
        let before = at > 0 && doc.character(at: at - 1) != 10 ? "\n\n" : (at > 1 && doc.character(at: at - 2) != 10 ? "\n" : "")
        let after = at < doc.length && doc.character(at: at) != 10 ? "\n\n" : ""
        let inserted = before + piece + after
        var result = doc.replacingCharacters(in: NSRange(location: at, length: 0), with: inserted)
        var appended = ""
        for (label, new) in renamed.sorted(by: { Int($0.value) ?? 0 < Int($1.value) ?? 0 }) {
            let more = ZoteroFootnote.appendix(label: new, citation: definitions[label] ?? "", to: result)
            result += more; appended += more
        }
        // As edits to the original text (one undo step): the passage, and the definitions at the end.
        var edits: [(range: NSRange, replacement: String)] = [(NSRange(location: at, length: 0), inserted)]
        if !appended.isEmpty { edits.append((NSRange(location: doc.length, length: 0), appended)) }
        if at == doc.length, !appended.isEmpty { edits = [(NSRange(location: at, length: 0), inserted + appended)] }
        return (result, at + (before + piece as NSString).length, edits)
    }

    /// Cite: a footnote at the cursor carrying the card's source (its first footnote), or a link
    /// to the card when it has none, so every claim leads back to its card or source.
    static func citing(card: String, path: String, into text: String, at location: Int) -> (text: String, caret: Int, edits: [(range: NSRange, replacement: String)]) {
        let label = ZoteroFootnote.nextLabel(in: text)
        let citation = FootnoteSources.definitions(in: card).first?.text ?? "[[\(path)]]"
        let doc = text as NSString
        let at = min(max(0, location), doc.length)
        let mark = "[^\(label)]"
        let withMarker = doc.replacingCharacters(in: NSRange(location: at, length: 0), with: mark)
        let appendix = ZoteroFootnote.appendix(label: label, citation: citation, to: withMarker)
        let edits: [(range: NSRange, replacement: String)] = at == doc.length
            ? [(NSRange(location: at, length: 0), mark + appendix)]
            : [(NSRange(location: at, length: 0), mark), (NSRange(location: doc.length, length: 0), appendix)]
        return (withMarker + appendix, at + (mark as NSString).length, edits)
    }
}


// MARK: A card from a passage of the manuscript

enum ManuscriptCards {
    /// A short title from a passage: its first sentence, at most about eight words.
    static func title(for passage: String) -> String {
        let plain = passage.replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: #"[#>*_`\[\]]"#, with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        let sentence = plain.split(whereSeparator: { ".!?;:".contains($0) }).first.map(String.init) ?? plain
        let words = sentence.split(separator: " ")
        let title = words.prefix(8).joined(separator: " ") + (words.count > 8 ? "…" : "")
        return title.isEmpty ? "Passage" : title
    }

    /// The new card: a title, the passage, and a link back to the manuscript's section.
    static func content(passage: String, title: String, manuscript: String, section: String?) -> String {
        let source = section.map { "[[\(manuscript)#\($0)]]" } ?? "[[\(manuscript)]]"
        return "# \(title)\n\n\(passage.trimmingCharacters(in: .whitespacesAndNewlines))\n\nFrom \(source)\n"
    }
}
