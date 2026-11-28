import Foundation

struct BoardPin: Codable, Identifiable, Equatable {
    var id = UUID()
    var uid: String?
    var path: String
    var position: CGPoint
    var pileID: UUID?
    var layer: Int?
    /// Put in its stack by a linked folder (and taken out again if it leaves the folder).
    var fromFolder: Bool?

    func card(in index: LibraryIndex) -> LibraryCard? {
        if let uid { return index.card(uid: uid) }
        return index.card(path: path)
    }
}

struct BoardPile: Codable, Identifiable, Equatable {
    var id = UUID()
    var title: String
    var position: CGPoint
    var layer = 0
    /// Folders linked to this stack: their cards are in it, kept in step as cards come and go.
    var folders: [String]? = nil
    /// Cards from a linked folder taken out of the stack by hand (they stay out).
    var excluded: [String]? = nil

    init(id: UUID = UUID(), title: String, position: CGPoint, layer: Int = 0) {
        self.id = id; self.title = title; self.position = position; self.layer = layer
    }
    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        id = try fields.decode(UUID.self, forKey: .id)
        title = try fields.decode(String.self, forKey: .title)
        position = try fields.decode(CGPoint.self, forKey: .position)
        layer = try fields.decodeIfPresent(Int.self, forKey: .layer) ?? 0
        folders = try fields.decodeIfPresent([String].self, forKey: .folders)
        excluded = try fields.decodeIfPresent([String].self, forKey: .excluded)
    }
}

/// A labelled area on a freeform board (as in Obsidian Canvas): moving it moves what's inside.
struct BoardGroup: Codable, Identifiable, Equatable {
    var id = UUID()
    var title: String
    var frame: CGRect
}

/// A line between two things on a board (cards or stacks), with an optional label. It lives on
/// the board only: the cards' text is untouched.
struct BoardLink: Codable, Identifiable, Equatable {
    var id = UUID()
    var from: UUID
    var to: UUID
    var label: String?
}

struct NamedBoard: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var pins: [BoardPin] = []
    var freeform = false
    var snap = false
    var piles: [BoardPile] = []
    var sourceFolder: String?
    /// Set for a manuscript's board (Exposition): the manuscript's vault path; its piles are the sections.
    var manuscript: String?
    var groups: [BoardGroup] = []
    var links: [BoardLink] = []

    /// Things placed on the canvas by themselves: loose cards and stacks (by id and top-left corner).
    var placed: [(id: UUID, position: CGPoint)] {
        pins.filter { $0.pileID == nil }.map { ($0.id, $0.position) } + piles.map { ($0.id, $0.position) }
    }

    /// What a group holds: the loose cards and stacks whose corner sits inside it.
    func members(ofGroup id: UUID) -> Set<UUID> {
        guard let group = groups.first(where: { $0.id == id }) else { return [] }
        return Set(placed.filter { group.frame.contains($0.position) }.map(\.id))
    }

    /// Moves a group and everything in it.
    mutating func moveGroup(_ id: UUID, by delta: CGSize) {
        guard let g = groups.firstIndex(where: { $0.id == id }) else { return }
        let inside = members(ofGroup: id)
        func moved(_ p: CGPoint) -> CGPoint { CGPoint(x: max(0, p.x + delta.width), y: max(0, p.y + delta.height)) }
        for i in pins.indices where inside.contains(pins[i].id) { pins[i].position = moved(pins[i].position) }
        for i in piles.indices where inside.contains(piles[i].id) { piles[i].position = moved(piles[i].position) }
        groups[g].frame.origin = moved(groups[g].frame.origin)
    }

    /// Connects two things once (either way round counts as the same line).
    mutating func connect(_ from: UUID, _ to: UUID) {
        guard from != to, !links.contains(where: { ($0.from == from && $0.to == to) || ($0.from == to && $0.to == from) }) else { return }
        links.append(BoardLink(from: from, to: to))
    }

    /// Lines whose card or stack is no longer on the board go too.
    mutating func pruneLinks() {
        let present = Set(pins.map(\.id) + piles.map(\.id))
        links.removeAll { !present.contains($0.from) || !present.contains($0.to) }
    }

    /// Membership follows the Library folder, while every surviving pin keeps its order, position and pile.
    mutating func syncFolder(with index: LibraryIndex, keepMissing: (BoardPin) -> Bool = { _ in false }) {
        guard let folder = sourceFolder else { return }
        let prefix = folder + "/"
        let cards = index.cards.filter { $0.path.hasPrefix(prefix) }
        var retained = Set<String>()
        pins = pins.compactMap { pin in
            let indexed = pin.card(in: index) ?? index.card(path: pin.path)
            guard let card = indexed else { return keepMissing(pin) ? pin : nil }
            guard card.path.hasPrefix(prefix), retained.insert(card.path).inserted else { return nil }
            var updated = pin
            updated.path = card.path
            updated.uid = NotebauerFrontmatter.value("uid", in: card.content)
            return updated
        }
        let additions = index.sortedByOrder(cards.filter { !retained.contains($0.path) })
        let lastY = (pins.filter { $0.pileID == nil }.map(\.position.y) + piles.map(\.position.y)).max()
        for (i, card) in additions.enumerated() {
            let point = CGPoint(x: 20 + CGFloat(i % 2) * 400, y: (lastY.map { $0 + 325 } ?? 20) + CGFloat(i / 2) * 325)
            pins.append(BoardPin(uid: NotebauerFrontmatter.value("uid", in: card.content), path: card.path, position: point))
        }
    }

    private var nextLayer: Int {
        max(pins.compactMap(\.layer).max() ?? 0, piles.map(\.layer).max() ?? 0) + 1
    }

    func members(of pile: UUID) -> [BoardPin] { pins.filter { $0.pileID == pile } }

    func topCard(in pile: UUID) -> BoardPin? {
        members(of: pile).reversed().max { ($0.layer ?? 0) < ($1.layer ?? 0) }
    }

    mutating func raise(_ id: UUID) {
        let layer = nextLayer
        if let i = pins.firstIndex(where: { $0.id == id }) {
            pins[i].layer = layer
            if let pile = piles.firstIndex(where: { $0.id == pins[i].pileID }) { piles[pile].layer = layer }
        } else if let i = piles.firstIndex(where: { $0.id == id }) { piles[i].layer = layer }
    }

    mutating func put(_ id: UUID, in pile: UUID?) {
        guard let i = pins.firstIndex(where: { $0.id == id }), pins[i].pileID != pile,
              pile == nil || piles.contains(where: { $0.id == pile }) else { return }
        if pile == nil, let old = piles.first(where: { $0.id == pins[i].pileID }) {
            pins[i].position = CGPoint(x: old.position.x + 44, y: old.position.y + 48)
        }
        pins[i].pileID = pile
        raise(id)
    }

    mutating func unstack(_ pile: UUID) {
        guard let group = piles.first(where: { $0.id == pile }) else { return }
        for (offset, member) in members(of: pile).enumerated() {
            guard let i = pins.firstIndex(where: { $0.id == member.id }) else { continue }
            pins[i].pileID = nil
            pins[i].position = CGPoint(x: group.position.x + CGFloat(offset % 3) * 34,
                                       y: group.position.y + CGFloat(offset / 3) * 48)
        }
        piles.removeAll { $0.id == pile }
    }

    mutating func move(_ id: UUID, before target: UUID?) {
        guard target != id, let old = pins.firstIndex(where: { $0.id == id }) else { return }
        let pin = pins.remove(at: old)
        pins.insert(pin, at: pins.firstIndex { $0.id == target } ?? pins.endIndex)
    }

    var readingOrder: [BoardPin] {
        var seen = Set<UUID>()
        var groups: [(position: CGPoint, cards: [BoardPin])] = []
        for pin in pins {
            if let id = pin.pileID, let pile = piles.first(where: { $0.id == id }) {
                if seen.insert(id).inserted { groups.append((pile.position, members(of: id))) }
            } else { groups.append((pin.position, [pin])) }
        }
        return groups.sorted {
            let row = floor($0.position.y / 80), other = floor($1.position.y / 80)
            if row != other { return row < other }
            if $0.position.x != $1.position.x { return $0.position.x < $1.position.x }
            return $0.position.y < $1.position.y
        }.flatMap(\.cards)
    }
}

// MARK: Stacks

extension NamedBoard {
    /// Where the next loose card or stack goes in the freeform layout (two columns, top to bottom).
    var nextPosition: CGPoint {
        let i = pins.filter { $0.pileID == nil }.count + piles.count
        return CGPoint(x: 20 + CGFloat(i % 2) * 400, y: 20 + CGFloat(i / 2) * 325)
    }

    /// Gathers these cards into a new stack where the first of them sat. Returns the stack.
    @discardableResult mutating func stack(pins ids: [UUID], titled title: String) -> UUID {
        let first = pins.first { ids.contains($0.id) }
        let position = first.map { pin in pin.pileID.flatMap { id in piles.first { $0.id == id }?.position } ?? pin.position } ?? nextPosition
        let group = BoardPile(title: title, position: position)
        piles.append(group)
        // In board order, so the stack reads as the cards did.
        for pin in pins where ids.contains(pin.id) { put(pin.id, in: group.id) }
        // Stacks the cards came from that are now empty go away.
        // (A manuscript's board keeps them: each stack there is a section.)
        let emptied = manuscript != nil ? [] : piles.filter { pile in pile.id != group.id && members(of: pile.id).isEmpty }.map(\.id)
        piles.removeAll { emptied.contains($0.id) }
        raise(group.id)
        freeform = true
        return group.id
    }

    /// A stack is an ordered collection: puts a card before another card of the same stack
    /// (nil = at the end of the stack). Cards outside the stack are untouched.
    mutating func reorder(_ id: UUID, before target: UUID?, inStack stack: UUID) {
        guard target != id, let moving = pins.firstIndex(where: { $0.id == id }), pins[moving].pileID == stack else { return }
        let pin = pins.remove(at: moving)
        if let target, let at = pins.firstIndex(where: { $0.id == target && $0.pileID == stack }) {
            pins.insert(pin, at: at)
        } else if let last = pins.lastIndex(where: { $0.pileID == stack }) {
            pins.insert(pin, at: last + 1)
        } else {
            pins.append(pin)
        }
    }

    /// A new stack of these cards: cards already on the board move into it, others join the board.
    @discardableResult mutating func stack(cards: [LibraryCard], titled title: String) -> UUID {
        var ids: [UUID] = []
        let position = nextPosition
        for card in cards {
            if let existing = pins.first(where: { $0.path == card.path }) { ids.append(existing.id); continue }
            let pin = BoardPin(uid: NotebauerFrontmatter.value("uid", in: card.content), path: card.path, position: position)
            pins.append(pin)
            ids.append(pin.id)
        }
        let group = BoardPile(title: title, position: position)
        piles.append(group)
        for id in ids { put(id, in: group.id) }
        raise(group.id)
        freeform = true
        return group.id
    }
}

enum BoardStacks {
    /// A stack as the sidebar lists it under its folder.
    struct Listing: Equatable {
        let board: UUID
        let pile: UUID
        let title: String
        let count: Int
        /// The manuscript the stack belongs to (a section's stack), if any.
        let manuscript: String?
    }

    /// Stacks live in folders: a folder's stacks are the piles on its folder board (cards from that
    /// folder); a manuscript's section stacks live in the manuscript's folder.
    static func byFolder(_ boards: [NamedBoard]) -> [String: [Listing]] {
        var result: [String: [Listing]] = [:]
        for board in boards {
            let folder: String
            if let source = board.sourceFolder { folder = source }
            else if let manuscript = board.manuscript { folder = (manuscript as NSString).deletingLastPathComponent }
            else { continue }
            let prefix = board.manuscript.map { ((($0 as NSString).lastPathComponent as NSString).deletingPathExtension) + " · " } ?? ""
            for pile in board.piles {
                result[folder, default: []].append(Listing(board: board.id, pile: pile.id, title: prefix + pile.title,
                                                           count: board.members(of: pile.id).count, manuscript: board.manuscript))
            }
        }
        return result
    }

    /// A new, empty stack in a folder (on its folder board, made if needed).
    static func newStack(_ title: String, inFolder path: String, in boards: inout [NamedBoard]) -> (board: UUID, pile: UUID) {
        let index: Int
        if let found = boards.firstIndex(where: { $0.sourceFolder == path }) { index = found }
        else { boards.append(NamedBoard(name: path, sourceFolder: path)); index = boards.count - 1 }
        let pile = BoardPile(title: title, position: boards[index].nextPosition)
        boards[index].piles.append(pile)
        return (boards[index].id, pile.id)
    }

    /// Cards join a stack (once each), at its end. A folder's stack takes only that folder's cards.
    @discardableResult
    static func add(_ cards: [LibraryCard], to pile: UUID, onBoard board: UUID, in boards: inout [NamedBoard]) -> Int {
        guard let i = boards.firstIndex(where: { $0.id == board }), boards[i].piles.contains(where: { $0.id == pile }) else { return 0 }
        var added = 0
        for card in cards {
            if let folder = boards[i].sourceFolder, !card.path.hasPrefix(folder + "/") { continue }
            if boards[i].members(of: pile).contains(where: { $0.path == card.path }) { continue }
            if let loose = boards[i].pins.first(where: { $0.path == card.path && $0.pileID == nil }) { boards[i].put(loose.id, in: pile) }
            else { _ = ManuscriptBoards.attach(card, to: pile, in: &boards[i]) }
            added += 1
        }
        return added
    }

    /// A folder's cards (in ID order, then title) as a stack named after it, on a board (or a new
    /// board named after the folder). A snapshot: later changes to the folder don't follow.
    /// Returns the board it went on.
    @discardableResult
    static func folderStack(_ folder: String, cards: [LibraryCard], onto boardID: UUID?, in boards: inout [NamedBoard]) -> UUID {
        let name = (folder as NSString).lastPathComponent.isEmpty ? "Notes" : (folder as NSString).lastPathComponent
        let ordered = cards.filter { ($0.path as NSString).deletingLastPathComponent == folder || $0.path.hasPrefix(folder + "/") }
            .sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
        let index: Int
        if let boardID, let found = boards.firstIndex(where: { $0.id == boardID }) { index = found }
        else { boards.append(NamedBoard(name: name)); index = boards.count - 1 }
        boards[index].stack(cards: ordered, titled: name)
        return boards[index].id
    }

    /// A board stack's cards join a manuscript section's stack (Exposition). Returns how many joined.
    @discardableResult
    static func send(_ cards: [LibraryCard], toManuscript path: String, title: String, sections: [ManuscriptSection],
                     section key: String, in boards: inout [NamedBoard]) -> Int {
        let synced = ManuscriptBoards.sync(&boards, manuscript: path, title: title, sections: sections)
        guard let pile = synced.piles[key], let i = boards.firstIndex(where: { $0.id == synced.board }) else { return 0 }
        return cards.filter { ManuscriptBoards.attach($0, to: pile, in: &boards[i]) }.count
    }
}

extension NamedBoard {
    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        id = try fields.decode(UUID.self, forKey: .id)
        name = try fields.decode(String.self, forKey: .name)
        pins = try fields.decode([BoardPin].self, forKey: .pins)
        freeform = try fields.decode(Bool.self, forKey: .freeform)
        snap = try fields.decode(Bool.self, forKey: .snap)
        sourceFolder = try fields.decodeIfPresent(String.self, forKey: .sourceFolder)
        piles = try fields.decodeIfPresent([BoardPile].self, forKey: .piles) ?? []
        manuscript = try fields.decodeIfPresent(String.self, forKey: .manuscript)
        groups = try fields.decodeIfPresent([BoardGroup].self, forKey: .groups) ?? []
        links = try fields.decodeIfPresent([BoardLink].self, forKey: .links) ?? []
    }
}

enum BoardFiles {
    static func url(_ root: URL) -> URL { root.appendingPathComponent(".kaster-boards.json") }
    static func read(_ url: URL) throws -> [NamedBoard] {
        do { return try JSONDecoder().decode([NamedBoard].self, from: Data(contentsOf: url)) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile { return [] }
    }

    /// The boards to offer: a folder board whose folder is gone (deleted or renamed in Finder) is
    /// hidden, not erased, so a folder that only vanishes for a moment (iCloud) gets its layout back.
    static func available(_ boards: [NamedBoard], in root: URL) -> [NamedBoard] {
        boards.filter { board in
            guard let folder = board.sourceFolder else { return true }
            var directory: ObjCBool = false
            return FileManager.default.fileExists(atPath: root.appendingPathComponent(folder, isDirectory: true).path, isDirectory: &directory) && directory.boolValue
        }
    }

    static func openFolder(_ path: String, in root: URL) throws -> UUID {
        let file = url(root)
        let previous = try read(file)
        if let existing = previous.first(where: { $0.sourceFolder == path }) { return existing.id }
        let board = NamedBoard(name: path, sourceFolder: path)
        try save(previous + [board], replacing: previous, at: file)
        return board.id
    }

    static func following(_ moves: [(from: URL, to: URL)], in root: URL, folderMove: (from: URL, to: URL)? = nil) throws -> VaultChange.Step? {
        let file = url(root)
        guard (!moves.isEmpty || folderMove != nil), FileManager.default.fileExists(atPath: file.path) else { return nil }
        let original = try Data(contentsOf: file)
        var boards = try JSONDecoder().decode([NamedBoard].self, from: original)
        var paths: [String: String] = [:]
        for move in moves {
            if let from = NotebauerVault.relativePath(of: move.from.deletingPathExtension(), in: root),
               let to = NotebauerVault.relativePath(of: move.to.deletingPathExtension(), in: root) { paths[from] = to }
        }
        var changed = false
        for b in boards.indices {
            if let folderMove, let folder = boards[b].sourceFolder,
               let from = NotebauerVault.relativePath(of: folderMove.from, in: root),
               let to = NotebauerVault.relativePath(of: folderMove.to, in: root),
               folder == from || folder.hasPrefix(from + "/") {
                let path = to + String(folder.dropFirst(from.count))
                boards[b].sourceFolder = path; boards[b].name = path; changed = true
            }
            for i in boards[b].pins.indices {
                if let path = paths[boards[b].pins[i].path] {
                    boards[b].pins[i].path = path
                    changed = true
                }
            }
        }
        guard changed else { return nil }
        return .update(file.path, from: original, to: try JSONEncoder().encode(boards))
    }

    /// Serialize windows updating this vault and reject a stale board before replacing the file.
    static func save(_ boards: [NamedBoard], replacing previous: [NamedBoard], at url: URL) throws {
        var coordinationError: NSError?
        var result: Result<Void, Error>?
        NSFileCoordinator().coordinate(writingItemAt: url, options: .forReplacing, error: &coordinationError) { target in
            result = Result {
                guard try read(target) == previous else { throw CocoaError(.fileWriteFileExists) }
                try JSONEncoder().encode(boards).write(to: target, options: .atomic)
            }
        }
        if let coordinationError { throw coordinationError }
        try result?.get()
    }
}
