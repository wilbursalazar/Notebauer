import Foundation
import Combine
import CoreGraphics

// MARK: Each manuscript's section stacks (piles on its board)

/// The manuscript's board and its section piles, read from and saved to the vault's boards file
/// (the same file the Board uses, so stacks show there too).
/// A stack anywhere: on a manuscript's board (a section) or on any other board.
struct StackRef: Hashable {
    let board: UUID
    let stack: UUID
}

@MainActor
final class ExpositionStacks: ObservableObject {
    @Published private(set) var board: NamedBoard?
    /// Every board in the vault (to pull up any stack beside the manuscript).
    @Published private(set) var boards: [NamedBoard] = []
    @Published private(set) var piles: [String: UUID] = [:]
    @Published var problem = ""
    private var root: URL?
    private var manuscriptPath: String?
    private var title = ""
    private var sections: [ManuscriptSection] = []
    /// The library, for keeping linked folders' stacks in step.
    var libraryCards: [LibraryCard] = []
    var libraryIndex: LibraryIndex?

    /// Finds (or makes) the manuscript's board and its piles for these sections.
    func sync(root: URL, manuscript: URL?, title: String, sections: [ManuscriptSection]) {
        self.root = root
        self.title = title
        self.sections = sections
        guard let manuscript, let path = NotebauerVault.relativePath(of: manuscript, in: root) else {
            board = nil; piles = [:]; manuscriptPath = nil; return
        }
        manuscriptPath = path
        mutate { _ in }
    }

    /// The cards in a section's stack, in the pile's order.
    func cards(for key: String?, index: LibraryIndex) -> [LibraryCard] {
        guard let key, let pile = piles[key], let board else { return [] }
        return board.members(of: pile).compactMap { $0.card(in: index) }
    }

    func attach(_ cards: [LibraryCard], to key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            for card in cards { _ = ManuscriptBoards.attach(card, to: pile, in: &boards[i]) }
        }
    }

    /// A card file just written (the library hasn't read it yet) joins a section's stack.
    func attachNew(path: String, uid: String? = nil, to key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            _ = ManuscriptBoards.attach(path: path, uid: uid, to: pile, in: &boards[i])
        }
    }

    /// The stack's order is yours: puts cards (adding any not yet in it) just before `target`
    /// (nil = at the end).
    func place(_ cards: [LibraryCard], before target: String?, in key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            for card in cards { _ = ManuscriptBoards.attach(card, to: pile, in: &boards[i]) }
            let members = boards[i].members(of: pile)
            let targetPin = target.flatMap { path in members.first { $0.path == path }?.id }
            for card in cards where card.path != target {
                if let pin = members.first(where: { $0.path == card.path })?.id ?? boards[i].members(of: pile).first(where: { $0.path == card.path })?.id {
                    boards[i].reorder(pin, before: targetPin, inStack: pile)
                }
            }
        }
    }

    /// A section's stack, as a reference.
    func ref(forSection key: String?) -> StackRef? {
        guard let key, let pile = piles[key], let board else { return nil }
        return StackRef(board: board.id, stack: pile)
    }

    func cards(at ref: StackRef?, index: LibraryIndex) -> [LibraryCard] {
        guard let ref, let board = boards.first(where: { $0.id == ref.board }) else { return [] }
        return board.members(of: ref.stack).compactMap { $0.card(in: index) }
    }

    func title(of ref: StackRef) -> (board: String, stack: String)? {
        guard let board = boards.first(where: { $0.id == ref.board }), let pile = board.piles.first(where: { $0.id == ref.stack }) else { return nil }
        return (board.manuscript != nil ? board.name.replacingOccurrences(of: "Exposition · ", with: "") : board.name, pile.title)
    }

    /// Every stack on every board, for the picker: (where, its name, how many cards).
    var allStacks: [(ref: StackRef, board: String, stack: String, count: Int, manuscript: Bool)] {
        boards.flatMap { board in
            board.piles.map { pile in
                (StackRef(board: board.id, stack: pile.id),
                 board.manuscript != nil ? board.name.replacingOccurrences(of: "Exposition · ", with: "") : board.name,
                 pile.title, board.members(of: pile.id).count, board.manuscript != nil)
            }
        }
    }

    /// Puts cards (adding any not yet in it) just before `target` in any stack (nil = at the end).
    func place(_ cards: [LibraryCard], before target: String?, at ref: StackRef) {
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }), boards[i].piles.contains(where: { $0.id == ref.stack }) else { return }
            for card in cards where !boards[i].members(of: ref.stack).contains(where: { $0.path == card.path }) {
                // A card already loose on that board moves into the stack; otherwise it joins.
                if let loose = boards[i].pins.first(where: { $0.path == card.path && $0.pileID == nil }) { boards[i].put(loose.id, in: ref.stack) }
                else { _ = ManuscriptBoards.attach(card, to: ref.stack, in: &boards[i]) }
            }
            let targetPin = target.flatMap { path in boards[i].members(of: ref.stack).first { $0.path == path }?.id }
            for card in cards where card.path != target {
                if let pin = boards[i].members(of: ref.stack).first(where: { $0.path == card.path })?.id {
                    boards[i].reorder(pin, before: targetPin, inStack: ref.stack)
                }
            }
        }
    }

    func detach(_ path: String, at ref: StackRef) {
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }) else { return }
            ManuscriptBoards.detach(path, from: ref.stack, in: &boards[i])
        }
    }

    /// Reads the boards again (another window or the Board may have changed them).
    func reload() { mutate { _ in } }

    /// Links a folder to a section's stack (its cards join and stay in step with it).
    func link(folder: String, to ref: StackRef) {
        guard let index = libraryIndex else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }) else { return }
            ManuscriptBoards.link(folder: folder, to: ref.stack, in: &boards[i], cards: self.libraryCards, index: index)
        }
    }

    func unlink(folder: String, from ref: StackRef) {
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.id == ref.board }) else { return }
            ManuscriptBoards.unlink(folder: folder, from: ref.stack, in: &boards[i])
        }
    }

    /// A new board from research cards: one stack per section (in order), laid out in rows.
    /// Returns the board's id.
    @discardableResult
    func makeBoard(named name: String, groups: [(title: String, cards: [LibraryCard])]) -> UUID? {
        var made: UUID?
        mutate { boards in
            var board = NamedBoard(name: name)
            board.freeform = true
            for (i, group) in groups.enumerated() where !group.cards.isEmpty {
                let pile = BoardPile(title: group.title, position: CGPoint(x: 20 + CGFloat(i % 3) * 400, y: 20 + CGFloat(i / 3) * 520))
                board.piles.append(pile)
                for card in group.cards { _ = ManuscriptBoards.attach(card, to: pile.id, in: &board) }
            }
            boards.append(board)
            made = board.id
        }
        return made
    }

    /// The folders linked to a stack.
    func folders(of ref: StackRef) -> [String] {
        boards.first { $0.id == ref.board }?.piles.first { $0.id == ref.stack }?.folders ?? []
    }

    func detach(_ path: String, from key: String) {
        guard let pile = piles[key] else { return }
        mutate { boards in
            guard let i = boards.firstIndex(where: { $0.manuscript == self.manuscriptPath }) else { return }
            ManuscriptBoards.detach(path, from: pile, in: &boards[i])
        }
    }

    /// Reads the latest boards, syncs this manuscript's piles, applies the change and saves (only
    /// if something changed), never overwriting a change the Board made meanwhile.
    private func mutate(_ change: (inout [NamedBoard]) -> Void) {
        guard let root, let manuscriptPath else { return }
        let url = BoardFiles.url(root)
        for _ in 0..<2 {
            do {
                let previous = try BoardFiles.read(url)
                var boards = previous
                let synced = ManuscriptBoards.sync(&boards, manuscript: manuscriptPath, title: title, sections: sections)
                change(&boards)
                // Linked folders: new cards join, cards that left go.
                if let index = libraryIndex, let i = boards.firstIndex(where: { $0.id == synced.board }) {
                    ManuscriptBoards.syncLinkedFolders(&boards[i], cards: libraryCards, index: index)
                }
                if boards != previous { try BoardFiles.save(boards, replacing: previous, at: url) }
                self.boards = boards
                board = boards.first { $0.id == synced.board }
                piles = synced.piles
                problem = ""
                return
            } catch CocoaError.fileWriteFileExists {
                continue   // the Board saved meanwhile: read again and retry
            } catch {
                problem = "Couldn't update this manuscript's stacks: \(error.localizedDescription)"
                return
            }
        }
    }
}
