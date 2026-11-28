import SwiftUI

/// Boards and stacks: one copy of the vault's boards for every screen. Each change re-reads the
/// file and is saved only over the version it read (Core's BoardFiles), so a change made on the
/// Mac meanwhile is kept, never overwritten.
extension PadWorkspace {
    struct StackListing { let boardID: UUID; let pile: UUID; let title: String; let board: String }

    func loadBoards() {
        guard let root else { boards = []; return }
        boards = (try? BoardFiles.read(BoardFiles.url(root))) ?? []
        boardsVersion += 1
    }

    /// The boards to show: folder boards whose folder is gone are hidden, not erased.
    var shownBoards: [NamedBoard] {
        guard let root else { return [] }
        return BoardFiles.available(boards, in: root)
    }

    /// Changes the boards and saves them. Returns false (with a status) if saving failed.
    @discardableResult func updateBoards(_ summary: String = "", _ change: (inout [NamedBoard]) -> Void) -> Bool {
        guard let root else { return false }
        let file = BoardFiles.url(root)
        for _ in 0..<2 {
            let previous = (try? BoardFiles.read(file)) ?? []
            var next = previous
            change(&next)
            guard next != previous else { boards = previous; boardsVersion += 1; return true }
            do {
                try BoardFiles.save(next, replacing: previous, at: file)
                boards = next
                boardsVersion += 1
                return true
            } catch { continue }   // changed meanwhile: read again and redo the change
        }
        status = "Couldn't save the boards\(summary.isEmpty ? "" : " (\(summary))"). Try again."
        return false
    }

    func openFolderAsBoard(_ path: String) {
        guard let root else { return }
        do {
            let id = try BoardFiles.openFolder(path, in: root)
            loadBoards()
            boardSelection = id
            place = .boards
        } catch { status = "Couldn't open the folder as a board: \(error.localizedDescription)" }
    }

    // MARK: Stacks

    var stackListings: [StackListing] {
        shownBoards.flatMap { board in
            board.piles.map { StackListing(boardID: board.id, pile: $0.id, title: $0.title, board: board.name) }
        }
    }

    func stackTitle(board: UUID, pile: UUID) -> String? {
        boards.first { $0.id == board }?.piles.first { $0.id == pile }?.title
    }

    func stackCards(board: UUID, pile: UUID) -> [LibraryCard] {
        guard let found = boards.first(where: { $0.id == board }) else { return [] }
        return found.members(of: pile).compactMap { $0.card(in: library.index) }
    }

    func addToStack(_ cards: [LibraryCard], board: UUID, pile: UUID) {
        var added = 0
        updateBoards("add to stack") { added = BoardStacks.add(cards, to: pile, onBoard: board, in: &$0) }
        let name = stackTitle(board: board, pile: pile) ?? "the stack"
        status = added == 0 ? "Already in \(name)." : "Added \(added == 1 ? "1 card" : "\(added) cards") to \(name)."
    }

    func removeFromStack(_ cards: [LibraryCard], board: UUID, pile: UUID) {
        updateBoards("remove from stack") { boards in
            guard let i = boards.firstIndex(where: { $0.id == board }) else { return }
            for card in cards { ManuscriptBoards.detach(card.path, from: pile, in: &boards[i]) }
        }
    }
}
