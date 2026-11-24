import Foundation

struct BoardPin: Codable, Identifiable, Equatable {
    var id = UUID()
    let uid: String?
    var path: String
    var position: CGPoint
    var pileID: UUID?
    var layer: Int?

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
}

struct NamedBoard: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var pins: [BoardPin] = []
    var freeform = false
    var snap = false
    var piles: [BoardPile] = []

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

extension NamedBoard {
    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        id = try fields.decode(UUID.self, forKey: .id)
        name = try fields.decode(String.self, forKey: .name)
        pins = try fields.decode([BoardPin].self, forKey: .pins)
        freeform = try fields.decode(Bool.self, forKey: .freeform)
        snap = try fields.decode(Bool.self, forKey: .snap)
        piles = try fields.decodeIfPresent([BoardPile].self, forKey: .piles) ?? []
    }
}

enum BoardFiles {
    static func url(_ root: URL) -> URL { root.appendingPathComponent(".kaster-boards.json") }
    static func read(_ url: URL) throws -> [NamedBoard] {
        do { return try JSONDecoder().decode([NamedBoard].self, from: Data(contentsOf: url)) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile { return [] }
    }

    static func following(_ moves: [(from: URL, to: URL)], in root: URL) throws -> VaultChange.Step? {
        let file = url(root)
        guard !moves.isEmpty, FileManager.default.fileExists(atPath: file.path) else { return nil }
        let original = try Data(contentsOf: file)
        var boards = try JSONDecoder().decode([NamedBoard].self, from: original)
        var paths: [String: String] = [:]
        for move in moves {
            if let from = KasterVault.relativePath(of: move.from.deletingPathExtension(), in: root),
               let to = KasterVault.relativePath(of: move.to.deletingPathExtension(), in: root) { paths[from] = to }
        }
        var changed = false
        for b in boards.indices {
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
