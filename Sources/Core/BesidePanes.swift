import Foundation

/// Tab groups reference shared documents. A card can appear in as many groups as needed.
struct BesidePanes {
    struct Group: Identifiable {
        let id = UUID()
        var tabs: [UUID]
        var selected: UUID
    }

    private(set) var groups: [Group] = []

    private(set) var focused: UUID?

    mutating func focus(_ group: UUID?) {
        if group == nil || groups.contains(where: { $0.id == group }) { focused = group }
    }

    @discardableResult mutating func split(_ document: UUID, after source: UUID?) -> UUID {
        let group = Group(tabs: [document], selected: document)
        let index = groups.firstIndex { $0.id == source }.map { $0 + 1 } ?? 0
        groups.insert(group, at: index)
        focused = group.id
        return group.id
    }

    mutating func select(_ document: UUID, in group: UUID, replacing: Bool = false) {
        guard let i = groups.firstIndex(where: { $0.id == group }) else { return }
        if !groups[i].tabs.contains(document) {
            if replacing, let selected = groups[i].tabs.firstIndex(of: groups[i].selected) {
                groups[i].tabs[selected] = document
            } else {
                groups[i].tabs.append(document)
            }
        }
        focused = group
        groups[i].selected = document
    }

    mutating func close(_ document: UUID, in group: UUID) {
        guard let i = groups.firstIndex(where: { $0.id == group }),
              let j = groups[i].tabs.firstIndex(of: document) else { return }
        groups[i].tabs.remove(at: j)
        if groups[i].tabs.isEmpty {
            groups.remove(at: i)
            if focused == group { focused = i > 0 ? groups[i - 1].id : nil }
        }
        else if groups[i].selected == document { groups[i].selected = groups[i].tabs[min(j, groups[i].tabs.count - 1)] }
    }

    func contains(_ document: UUID) -> Bool { groups.contains { $0.tabs.contains(document) } }
}

/// Where each pane in the beside row goes. Panes always fit the window (like Obsidian's splits):
/// they share the width by their weights, never narrower than `minWidth`. When there isn't room
/// for every pane at `minWidth`, the panes farthest from the focused one fold into slim spines
/// that show their title; clicking a spine brings that pane back (and folds another).
struct PaneLayout: Equatable {
    enum Kind: Equatable { case pane, spine }
    struct Item: Equatable {
        let index: Int
        let kind: Kind
        let x: CGFloat
        let width: CGFloat
    }
    let items: [Item]

    /// `weights[i]` is pane i's share (nil = an equal share); `focused` is the pane kept open.
    static func compute(width total: CGFloat, count: Int, focused: Int, weights: [CGFloat?],
                        minWidth: CGFloat, spine: CGFloat, divider: CGFloat) -> PaneLayout {
        guard count > 0, total > 0 else { return PaneLayout(items: []) }
        let focus = min(max(focused, 0), count - 1)
        let dividers = CGFloat(count - 1) * divider
        // As many open panes as fit at their minimum, with the rest as spines.
        var open = count
        while open > 1 && CGFloat(open) * minWidth + CGFloat(count - open) * spine + dividers > total { open -= 1 }
        // Keep the panes nearest the focused one open (to the right first on a tie: newer panes).
        let order = (0..<count).sorted { a, b in
            let da = abs(a - focus), db = abs(b - focus)
            return da != db ? da < db : a > b
        }
        let openSet = Set(order.prefix(open))
        let available = max(0, total - dividers - CGFloat(count - open) * spine)
        let openIndices = (0..<count).filter { openSet.contains($0) }
        let raw = openIndices.map { i -> CGFloat in
            let w = i < weights.count ? weights[i] : nil
            return max(0.0001, w ?? 1)
        }
        let widths = fit(raw, into: available, minimum: min(minWidth, available / CGFloat(max(open, 1))))
        var items: [Item] = []
        var x: CGFloat = 0
        var next = 0
        for i in 0..<count {
            if openSet.contains(i) {
                let w = widths[next]; next += 1
                items.append(Item(index: i, kind: .pane, x: x, width: w)); x += w
            } else {
                items.append(Item(index: i, kind: .spine, x: x, width: spine)); x += spine
            }
            if i < count - 1 { x += divider }
        }
        return PaneLayout(items: items)
    }

    /// Splits `available` by `weights`, raising any share below `minimum` and taking the
    /// difference from the others in proportion.
    static func fit(_ weights: [CGFloat], into available: CGFloat, minimum: CGFloat) -> [CGFloat] {
        guard !weights.isEmpty else { return [] }
        var fixed = [CGFloat?](repeating: nil, count: weights.count)
        while true {
            let free = weights.indices.filter { fixed[$0] == nil }
            let left = available - fixed.compactMap { $0 }.reduce(0, +)
            let sum = free.map { weights[$0] }.reduce(0, +)
            let under = free.filter { left * weights[$0] / max(sum, 0.0001) < minimum }
            if under.isEmpty || under.count == free.count {
                return weights.indices.map { fixed[$0] ?? (under.count == free.count ? left / CGFloat(max(free.count, 1)) : left * weights[$0] / max(sum, 0.0001)) }
            }
            for i in under { fixed[i] = minimum }
        }
    }

    /// The pane under a point, or nil on a divider.
    func pane(at x: CGFloat) -> Int? { items.first { x >= $0.x && x < $0.x + $0.width }?.index }
}

/// Tab widths in a tab bar, the way Chrome lays out its tab strip: every tab at a standard width
/// while they fit, then all shrinking evenly; the active tab never narrower than `minActive`
/// (title and close button stay usable), the others down to `minInactive`. While the pointer is
/// still in the bar after closing a tab, widths can be frozen so the next close button lands
/// under the pointer; they spread out again when the pointer leaves.
enum TabStripLayout {
    static func widths(count: Int, active: Int?, available: CGFloat, standard: CGFloat,
                       minActive: CGFloat, minInactive: CGFloat, frozen: CGFloat? = nil) -> [CGFloat] {
        guard count > 0 else { return [] }
        if let frozen { return Array(repeating: frozen, count: count) }
        let even = min(standard, max(0, available) / CGFloat(count))
        guard let active, active >= 0, active < count, even < minActive, count > 1 else {
            return Array(repeating: max(even, minInactive), count: count)
        }
        let others = max(minInactive, min(standard, (available - minActive) / CGFloat(count - 1)))
        return (0..<count).map { $0 == active ? minActive : others }
    }

    /// Whether an inactive, unhovered tab this wide still shows its close button (Chrome hides it
    /// on narrow tabs so a stray click on a crowded strip doesn't close one).
    static func showsClose(width: CGFloat, threshold: CGFloat) -> Bool { width >= threshold }
}
