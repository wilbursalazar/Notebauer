@testable import KasterCore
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
