@testable import NotebauerApp
import AppKit

// Tab and Shift-Tab nest list items: a deeper item lines up with its parent's text (Markdown's
// rule, so nesting also prints), numbered items take the next number at their level, several
// selected items move together, and Tab outside a list is left alone.
func nest(_ text: String, at caret: Int, length: Int = 0, deeper: Bool = true) -> String? {
    guard let change = LinkCompletionTextView.nestedList(in: text, selection: NSRange(location: caret, length: length), deeper: deeper) else { return nil }
    return (text as NSString).replacingCharacters(in: change.range, with: change.text)
}
func caret(_ text: String, on line: String) -> Int { (text as NSString).range(of: line).location + 2 }

let bullets = "- Cards\n- Boxes\n- Links\n"
precondition(nest(bullets, at: caret(bullets, on: "- Boxes")) == "- Cards\n  - Boxes\n- Links\n")
let nested = "- Cards\n  - Boxes\n  - Links\n"
precondition(nest(nested, at: caret(nested, on: "  - Links")) == "- Cards\n  - Boxes\n    - Links\n", "deeper again, under Boxes")
precondition(nest(nested, at: caret(nested, on: "  - Links"), deeper: false) == "- Cards\n  - Boxes\n- Links\n", "Shift-Tab outdents")
precondition(nest(bullets, at: caret(bullets, on: "- Cards")) == nil, "the first item has no parent to nest under")
precondition(nest(bullets, at: caret(bullets, on: "- Cards"), deeper: false) == nil, "already at the left edge")
let numbered = "1. Read\n2. Note\n3. Write\n"
precondition(nest(numbered, at: caret(numbered, on: "2. Note")) == "1. Read\n   1. Note\n3. Write\n", "numbered: under the parent's text, restarting at 1")
let afterChild = "1. Read\n   1. Note\n2. Write\n"
precondition(nest(afterChild, at: caret(afterChild, on: "2. Write")) == "1. Read\n   1. Note\n   2. Write\n", "continues the level's numbering")
precondition(nest("1. Read\n   1. Note\n", at: caret("1. Read\n   1. Note\n", on: "   1. Note"), deeper: false) == "1. Read\n2. Note\n", "outdented: next number at its level")
let task = "- [ ] Draft\n- [ ] Revise\n"
precondition(nest(task, at: caret(task, on: "- [ ] Revise")) == "- [ ] Draft\n  - [ ] Revise\n", "tasks nest too")
let many = "- A\n- B\n- C\n"
let b = (many as NSString).range(of: "- B").location
precondition(nest(many, at: b, length: (many as NSString).length - b) == "- A\n  - B\n  - C\n", "selected items move together")
precondition(nest("Just a paragraph\n", at: 3) == nil, "outside a list Tab types a tab")

// In the editor: Tab nests and one Undo puts it back.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let view = LinkCompletionTextView(frame: NSRect(x: 0, y: 0, width: 400, height: 300))
    view.allowsUndo = true
    view.string = bullets
    view.setSelectedRange(NSRange(location: caret(bullets, on: "- Boxes") + 3, length: 0))
    view.insertTab(nil)
    precondition(view.string == "- Cards\n  - Boxes\n- Links\n", view.string)
    precondition(view.selectedRange().location == caret(bullets, on: "- Boxes") + 5, "the cursor stays on its word: \(view.selectedRange())")
    view.insertBacktab(nil)
    precondition(view.string == bullets, "Shift-Tab undoes the nesting")
}
print("List nesting: Tab/Shift-Tab nest bullets, numbers and tasks to the parent's text, renumbering; selections move together")
