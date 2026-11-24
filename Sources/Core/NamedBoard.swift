import Foundation

struct BoardPin: Codable, Identifiable, Equatable {
    var id = UUID()
    let uid: String?
    var path: String
    var position: CGPoint

    func card(in index: LibraryIndex) -> LibraryCard? {
        if let uid { return index.card(uid: uid) }
        return index.card(path: path)
    }
}

struct NamedBoard: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var pins: [BoardPin] = []
    var freeform = false
    var snap = false

    mutating func move(_ id: UUID, before target: UUID?) {
        guard target != id, let old = pins.firstIndex(where: { $0.id == id }) else { return }
        let pin = pins.remove(at: old)
        pins.insert(pin, at: pins.firstIndex { $0.id == target } ?? pins.endIndex)
    }

    var readingOrder: [BoardPin] {
        pins.sorted {
            let row = Int($0.position.y / 80), other = Int($1.position.y / 80)
            if row != other { return row < other }
            if $0.position.x != $1.position.x { return $0.position.x < $1.position.x }
            return $0.position.y < $1.position.y
        }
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
