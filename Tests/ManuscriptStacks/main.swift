@testable import NotebauerCore
import Foundation

// Exposition's outline and stacks: # and ## headings (not in code or metadata) are the outline;
// each manuscript has a board with one pile per section; piles follow their headings through
// renames; Insert brings a card's writing with renumbered footnotes; Cite adds its source.
let manuscript = """
---
title: Draft
---
# Introduction

Why this matters.

# 1. Foundations

## Historical evidence

Text.

```
# not a heading (code)
```

## Argument

# Conclusion
"""
let sections = ManuscriptOutline.sections(in: manuscript)
precondition(sections.map(\.title) == ["Introduction", "1. Foundations", "Historical evidence", "Argument", "Conclusion"], "\(sections.map(\.title))")
precondition(sections.map(\.level) == [1, 1, 2, 2, 1])
let inEvidence = (manuscript as NSString).range(of: "Text.").location
precondition(ManuscriptOutline.section(at: inEvidence, in: sections)?.title == "Historical evidence")
precondition(ManuscriptOutline.section(at: 0, in: sections)?.title == "Introduction", "before the first heading: the first section")
precondition(ManuscriptOutline.sections(in: "# Notes\n\n# Notes\n").map(\.key) == ["Notes", "Notes (2)"], "repeated titles stay apart")

// The manuscript's board: one pile per section, made once.
var boards: [NamedBoard] = [NamedBoard(name: "Other board")]
let first = ManuscriptBoards.sync(&boards, manuscript: "Workspaces/Exposition/Draft.md", title: "Draft", sections: sections)
precondition(boards.count == 2 && boards[1].manuscript == "Workspaces/Exposition/Draft.md" && boards[1].name == "Exposition · Draft")
precondition(boards[1].piles.map(\.title) == sections.map(\.key) && first.piles.count == 5)
let again = ManuscriptBoards.sync(&boards, manuscript: "Workspaces/Exposition/Draft.md", title: "Draft", sections: sections)
precondition(again.board == first.board && again.piles == first.piles && boards.count == 2, "synced again: nothing new")

// Attach cards to a section's pile; once each.
func card(_ path: String, _ content: String) -> LibraryCard { LibraryCard(url: URL(fileURLWithPath: "/v/\(path).md"), path: path, title: path, cardID: nil, content: content) }
let evidencePile = first.piles["Historical evidence"]!
let testimony = card("Zettel/21-1-Primary testimony", "---\nuid: abc\n---\n# Primary testimony\n\n> Eusebius saw the image.[^1]\n\nIt was early.[^2]\n\n[^1]: Eusebius, *History*, 7.18.\n[^2]: Second note.\n")
precondition(ManuscriptBoards.attach(testimony, to: evidencePile, in: &boards[1]))
precondition(!ManuscriptBoards.attach(testimony, to: evidencePile, in: &boards[1]), "already in the stack")
precondition(boards[1].members(of: evidencePile).map(\.uid) == ["abc"])

// Renaming a heading keeps its pile (and cards); a removed heading's pile stays on the board.
let renamed = manuscript.replacingOccurrences(of: "## Historical evidence", with: "## Early testimony")
let afterRename = ManuscriptBoards.sync(&boards, manuscript: "Workspaces/Exposition/Draft.md", title: "Draft", sections: ManuscriptOutline.sections(in: renamed))
precondition(afterRename.piles["Early testimony"] == evidencePile, "the pile follows its renamed heading")
precondition(boards[1].members(of: evidencePile).count == 1 && boards[1].piles.count == 5)
let withNew = renamed.replacingOccurrences(of: "# Conclusion", with: "## Objections\n\n# Conclusion")
let afterNew = ManuscriptBoards.sync(&boards, manuscript: "Workspaces/Exposition/Draft.md", title: "Draft", sections: ManuscriptOutline.sections(in: withNew))
precondition(boards[1].piles.count == 6 && afterNew.piles["Objections"] != nil && afterNew.piles["Conclusion"] == first.piles["Conclusion"], "a new section gets a new pile; others keep theirs")
ManuscriptBoards.detach(testimony.path, from: evidencePile, in: &boards[1])
precondition(boards[1].members(of: evidencePile).isEmpty)

// Insert: the card's writing (no metadata, title or definitions), footnotes renumbered after the manuscript's.
let draft = "# Historical evidence\n\nThe record begins early.[^1]\n\n[^1]: Earlier source.\n"
let at = (draft as NSString).range(of: "early.[^1]").location + 6
let inserted = ManuscriptInsertion.inserting(card: testimony.content, into: draft, at: (draft as NSString).range(of: "[^1]\n\n[^1]:").location + 4)
precondition(inserted.text.contains("> Eusebius saw the image.[^2]\n\nIt was early.[^3]"), inserted.text)
precondition(inserted.text.hasSuffix("[^1]: Earlier source.\n[^2]: Eusebius, *History*, 7.18.\n[^3]: Second note.\n"), inserted.text)
precondition(!inserted.text.contains("uid: abc") && !inserted.text.contains("# Primary testimony"), "no metadata or title")
_ = at

// Cite: a footnote carrying the card's source; a card without one is linked instead.
let cited = ManuscriptInsertion.citing(card: testimony.content, path: testimony.path, into: draft, at: 23)
precondition(cited.text.contains("[^2]") && cited.text.hasSuffix("[^2]: Eusebius, *History*, 7.18.\n"), cited.text)
let plain = ManuscriptInsertion.citing(card: "# An idea\n\nNo sources.\n", path: "Zettel/3-An idea", into: draft, at: 23)
precondition(plain.text.hasSuffix("[^2]: [[Zettel/3-An idea]]\n"), plain.text)
// The edits rebuild the same text from the original (what the editor applies as one undo).
func apply(_ edits: [(range: NSRange, replacement: String)], to text: String) -> String {
    edits.sorted { $0.range.location > $1.range.location }.reduce(text) { ($0 as NSString).replacingCharacters(in: $1.range, with: $1.replacement) }
}
precondition(apply(inserted.edits, to: draft) == inserted.text && apply(cited.edits, to: draft) == cited.text)
let atEnd = ManuscriptInsertion.citing(card: testimony.content, path: testimony.path, into: draft, at: (draft as NSString).length)
precondition(apply(atEnd.edits, to: draft) == atEnd.text)
// Boards and stacks: chosen cards stack together; a folder becomes a stack (a snapshot) on a board
// you pick or a new one; a board's stack can join a manuscript section's stack.
let a1 = card("Zettel/1-A", "# A"), b1 = card("Zettel/2-B", "# B"), c1 = card("Quick/C", "# C"), d1 = card("Zettel/Sub/3-D", "# D")
var board = NamedBoard(name: "Research")
for c in [a1, b1, c1] { board.pins.append(BoardPin(path: c.path, position: board.nextPosition)) }
let chosen = board.pins.filter { $0.path != c1.path }.map(\.id)
let stackID = board.stack(pins: chosen, titled: "Early witnesses")
precondition(board.piles.map(\.title) == ["Early witnesses"] && board.members(of: stackID).map(\.path) == [a1.path, b1.path] && board.freeform)
precondition(board.pins.first { $0.path == c1.path }?.pileID == nil, "unchosen cards stay loose")
// Re-stacking the whole stack elsewhere leaves no empty stack behind.
let again2 = board.stack(pins: board.members(of: stackID).map(\.id), titled: "Renamed")
precondition(board.piles.map(\.title) == ["Renamed"] && board.members(of: again2).count == 2)

var allBoards = [board]
let target = BoardStacks.folderStack("Zettel", cards: [c1, b1, d1, a1], onto: allBoards[0].id, in: &allBoards)
precondition(target == allBoards[0].id && allBoards[0].piles.last?.title == "Zettel")
precondition(allBoards[0].members(of: allBoards[0].piles.last!.id).map(\.path) == [a1.path, b1.path, d1.path], "the folder's cards (with subfolders), in order; Quick/C stays out")
precondition(allBoards[0].pins.filter { $0.path == a1.path }.count == 1, "a card already on the board moves into the stack, not copied")
let fresh = BoardStacks.folderStack("Quick", cards: [c1], onto: nil, in: &allBoards)
precondition(allBoards.count == 2 && allBoards[1].id == fresh && allBoards[1].name == "Quick" && allBoards[1].piles.first?.title == "Quick")

let joined = BoardStacks.send([a1, b1], toManuscript: "Workspaces/Exposition/Draft.md", title: "Draft", sections: sections, section: "Argument", in: &allBoards)
let draftBoard = allBoards.first { $0.manuscript == "Workspaces/Exposition/Draft.md" }!
let argument = draftBoard.piles.first { $0.title == "Argument" }!
precondition(joined == 2 && draftBoard.members(of: argument.id).map(\.path) == [a1.path, b1.path])
precondition(BoardStacks.send([a1], toManuscript: "Workspaces/Exposition/Draft.md", title: "Draft", sections: sections, section: "Argument", in: &allBoards) == 0, "already there")
// A stack's order is yours: move a card before another, or to the end; loose cards don't move.
var ordered = NamedBoard(name: "Order")
for c in [a1, b1, c1, d1] { ordered.pins.append(BoardPin(path: c.path, position: .zero)) }
let loose = ordered.pins[2].id
let st = ordered.stack(pins: [ordered.pins[0].id, ordered.pins[1].id, ordered.pins[3].id], titled: "S")
func order() -> [String] { ordered.members(of: st).map(\.path) }
precondition(order() == [a1.path, b1.path, d1.path])
let dPin = ordered.members(of: st)[2].id, aPin = ordered.members(of: st)[0].id
ordered.reorder(dPin, before: aPin, inStack: st)
precondition(order() == [d1.path, a1.path, b1.path], "\(order())")
ordered.reorder(dPin, before: nil, inStack: st)
precondition(order() == [a1.path, b1.path, d1.path], "to the end")
ordered.reorder(loose, before: aPin, inStack: st)
precondition(order() == [a1.path, b1.path, d1.path] && ordered.pins.first { $0.id == loose }?.pileID == nil, "a loose card isn't pulled in")
print("Manuscript stacks: outline (# and ##, not code or metadata), one pile per section following renames, attach/detach, Insert renumbers footnotes, Cite adds the source")

// Typing a heading one keystroke at a time keeps one pile (no "test [", "test [[t" … left behind),
// and a heading's link shows as words.
do {
    var typed: [NamedBoard] = []
    var text = "# Intro\n\n## test\n\nBody.\n"
    let start = ManuscriptBoards.sync(&typed, manuscript: "M.md", title: "M", sections: ManuscriptOutline.sections(in: text))
    let pile = start.piles["test"]!
    for heading in ["test [", "test [[", "test [[T", "test [[Te", "test [[Test", "test [[Test]", "test [[Test]]"] {
        text = "# Intro\n\n## \(heading)\n\nBody.\n"
        _ = ManuscriptBoards.sync(&typed, manuscript: "M.md", title: "M", sections: ManuscriptOutline.sections(in: text))
    }
    let sections = ManuscriptOutline.sections(in: text)
    precondition(sections.map(\.title) == ["Intro", "test Test"], "\(sections.map(\.title))")
    let end = ManuscriptBoards.sync(&typed, manuscript: "M.md", title: "M", sections: sections)
    precondition(typed[0].piles.count == 2, "one pile per heading: \(typed[0].piles.map(\.title))")
    precondition(end.piles["test Test"] == pile, "the heading kept its pile while typed")
    precondition(ManuscriptOutline.plainTitle("See [[Clement of Rome|Clement]] and [[Irenaeus]]") == "See Clement and Irenaeus")
    // A deleted heading's empty pile goes; one with cards stays.
    let card = LibraryCard(url: URL(fileURLWithPath: "/v/Z/a.md"), path: "Z/a", title: "a", cardID: nil, content: "# a\n")
    _ = ManuscriptBoards.attach(card, to: end.piles["Intro"]!, in: &typed[0])
    _ = ManuscriptBoards.sync(&typed, manuscript: "M.md", title: "M", sections: ManuscriptOutline.sections(in: "Body only.\n"))
    precondition(typed[0].piles.map(\.title) == ["Intro"], "only the pile with cards stays: \(typed[0].piles.map(\.title))")
    print("Typing a heading keeps one stack; empty leftovers go")
}

// Dragging a section in the outline moves its heading, text and subsections.
do {
    let draft = "# One\n\nFirst.\n\n## One A\n\nSub.\n\n# Two\n\nSecond.\n\n# Three\n\nThird.\n"
    let moved = ManuscriptOutline.moving("Three", before: "One", in: draft)!
    precondition(ManuscriptOutline.sections(in: moved).map(\.title) == ["Three", "One", "One A", "Two"], "\(ManuscriptOutline.sections(in: moved).map(\.title))")
    precondition(moved.contains("# Three\n\nThird.\n# One") || moved.contains("# Three\n\nThird.\n\n# One"), moved)
    let chapter = ManuscriptOutline.moving("One", before: nil, in: draft)!
    precondition(ManuscriptOutline.sections(in: chapter).map(\.title) == ["Two", "Three", "One", "One A"], "a chapter carries its section: \(ManuscriptOutline.sections(in: chapter).map(\.title))")
    precondition(ManuscriptOutline.moving("One", before: "One A", in: draft) == nil, "not into itself")
    precondition(ManuscriptOutline.moving("Two", before: "Three", in: draft) == nil, "already there: nothing changes")
    precondition(chapter.contains("Sub.") && chapter.contains("First.") && chapter.count == draft.count, "no text lost")
    print("Outline: a dragged section moves with its text and subsections")
}
