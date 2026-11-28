@testable import NotebauerCore
import Foundation

var panes = BesidePanes()
let reference = UUID(), other = UUID()
let first = panes.split(reference, after: nil)
let second = panes.split(reference, after: first)
var last = second
for _ in 0..<30 { last = panes.split(UUID(), after: last) }
let inserted = panes.split(other, after: first)
precondition(panes.groups.count == 33 && panes.groups.prefix(3).map(\.id) == [first, inserted, second])

panes.select(other, in: second)
panes.select(other, in: second)
precondition(panes.groups[2].tabs == [reference, other] && panes.groups[2].selected == other)
panes.close(reference, in: first)
precondition(panes.contains(reference) && panes.groups[0].id == inserted)
panes.close(other, in: second)
precondition(panes.groups[1].selected == reference)
panes.close(reference, in: second)
precondition(!panes.contains(reference) && panes.contains(other) && panes.groups.count == 31)
print("Repeated splits, relative placement, independent tabs and closing a shared card passed")

var routing = BesidePanes()
let left = routing.split(reference, after: nil)
let right = routing.split(reference, after: left)
precondition(routing.focused == right)
routing.focus(left)
routing.select(other, in: left, replacing: true)
precondition(routing.groups.map(\.tabs) == [[other], [reference]])
let third = UUID()
routing.select(third, in: left)
routing.select(other, in: left, replacing: true)
precondition(routing.groups[0].tabs == [other, third] && routing.groups[0].selected == other)
routing.focus(right)
routing.close(reference, in: right)
precondition(routing.focused == left)
routing.focus(nil)
routing.focus(right)
precondition(routing.focused == nil)
print("The active pane replaces only its own tab, reuses existing tabs and recovers focus after close")

// Pane layout: panes always fit the row; past the minimum, far panes fold into spines.
do {
    func layout(_ width: CGFloat, _ count: Int, focused: Int, weights: [CGFloat?] = []) -> PaneLayout {
        PaneLayout.compute(width: width, count: count, focused: focused, weights: weights, minWidth: 200, spine: 30, divider: 1)
    }
    func fits(_ l: PaneLayout, _ width: CGFloat) -> Bool {
        guard let last = l.items.last else { return true }
        return abs(last.x + last.width - width) < 0.5
    }
    // Three panes in 900 pt: equal, all open, exactly filling the row (no overflow off the window).
    let three = layout(900, 3, focused: 2)
    precondition(three.items.allSatisfy { $0.kind == .pane } && fits(three, 900))
    precondition(three.items.map(\.width).allSatisfy { abs($0 - three.items[0].width) < 0.01 })
    // Five panes in 700 pt: only three fit at 200; the two farthest from the focused one fold.
    let five = layout(700, 5, focused: 4)
    precondition(five.items.map(\.kind) == [.spine, .spine, .pane, .pane, .pane], "\(five.items.map(\.kind))")
    precondition(fits(five, 700) && five.items.filter { $0.kind == .pane }.allSatisfy { $0.width >= 200 })
    // Focusing the main editor folds the panes at the other end instead.
    precondition(layout(700, 5, focused: 0).items.map(\.kind) == [.pane, .pane, .pane, .spine, .spine])
    // The focused pane never folds, even when only one fits.
    let tight = layout(300, 4, focused: 1)
    precondition(tight.items.map(\.kind) == [.spine, .pane, .spine, .spine] && fits(tight, 300))
    // Weights from a divider drag are honoured, but no open pane drops below the minimum.
    let weighted = layout(1001, 2, focused: 0, weights: [700, 300])
    precondition(abs(weighted.items[0].width - 700) < 0.5 && abs(weighted.items[1].width - 300) < 0.5)
    let squeezed = layout(601, 2, focused: 0, weights: [900, 100])
    precondition(squeezed.items[1].width >= 199.9 && fits(squeezed, 601), "\(squeezed.items)")
    // A click lands on the pane under it.
    precondition(five.pane(at: 10) == 0 && five.pane(at: 690) == 4)
    // A lone main editor takes the whole row.
    precondition(layout(500, 1, focused: 0).items == [PaneLayout.Item(index: 0, kind: .pane, x: 0, width: 500)])
    print("Pane layout: always fits, folds far panes into spines, keeps the focused pane, honours weights")
}

// Tab strip: standard width while they fit, then even shrinking; the active tab stays usable.
do {
    func w(_ n: Int, _ available: CGFloat, active: Int? = 0, frozen: CGFloat? = nil) -> [CGFloat] {
        TabStripLayout.widths(count: n, active: active, available: available, standard: 200, minActive: 110, minInactive: 44, frozen: frozen)
    }
    precondition(w(2, 1000) == [200, 200], "fits: standard width")
    precondition(w(5, 600).allSatisfy { $0 == 120 }, "shrinks evenly")
    let crowded = w(10, 600, active: 3)
    precondition(crowded[3] == 110 && crowded.enumerated().allSatisfy { $0.offset == 3 || $0.element < 110 }, "\(crowded)")
    precondition(abs(crowded.reduce(0, +) - 600) < 0.5)
    precondition(w(30, 300, active: 0).dropFirst().allSatisfy { $0 == 44 }, "inactive tabs bottom out")
    precondition(w(4, 300, frozen: 150) == [150, 150, 150, 150], "frozen after a close")
    precondition(!TabStripLayout.showsClose(width: 70, threshold: 96) && TabStripLayout.showsClose(width: 120, threshold: 96))
    print("Tab strip: standard width, even shrinking, usable active tab, frozen widths while closing")
}
