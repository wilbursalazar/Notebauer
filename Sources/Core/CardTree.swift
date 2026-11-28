import Foundation

/// The nearest existing ancestor owns each branch, even when an intermediate card is missing.
struct CardTree {
    enum Direction { case parent, child, previous, next }
    let cards: [LibraryCard]
    private var parents: [String: String] = [:]
    private(set) var children: [String: [LibraryCard]] = [:]

    init(_ numbered: [LibraryCard]) {
        cards = numbered.filter { $0.cardID.map(LuhmannIDs.isLuhmann) == true }
            .sorted { ($0.cardID ?? "").localizedStandardCompare($1.cardID ?? "") == .orderedAscending }
        let groups = Dictionary(grouping: cards, by: { $0.cardID!.lowercased() })
        for card in cards {
            let address = card.cardID!.lowercased()
            var prefix = address
            var parent: String?
            while !prefix.isEmpty {
                prefix.removeLast()
                if let matches = groups[prefix], matches.count == 1, NotebauerSequence.isDescendant(address, of: prefix) {
                    parent = matches[0].path
                    break
                }
            }
            parents[card.path] = parent
            children[parent ?? "", default: []].append(card)
        }
    }

    func destination(from card: LibraryCard, direction: Direction) -> LibraryCard? {
        let parent = parents[card.path]
        switch direction {
        case .parent: return parent.flatMap { path in cards.first { $0.path == path } }
        case .child: return children[card.path]?.first
        case .previous, .next:
            guard let siblings = children[parent ?? ""], let index = siblings.firstIndex(where: { $0.path == card.path }) else { return nil }
            let target = index + (direction == .previous ? -1 : 1)
            return siblings.indices.contains(target) ? siblings[target] : nil
        }
    }
}
