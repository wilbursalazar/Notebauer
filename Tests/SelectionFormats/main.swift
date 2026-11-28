@testable import NotebauerApp
import AppKit
import SwiftUI

// Every selection-toolbar format, applied as one undoable edit.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let window = NSWindow(contentRect: NSRect(x: 100, y: 100, width: 500, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
let view = LinkCompletionTextView(frame: NSRect(x: 0, y: 0, width: 500, height: 400))
view.isRichText = false; view.allowsUndo = true
window.contentView!.addSubview(view); window.makeKeyAndOrderFront(nil); window.makeFirstResponder(view)

@discardableResult
func apply(_ format: LinkCompletionTextView.SelectionFormat, to text: String, selecting target: String) -> (String, String) {
    view.string = text
    let range = (text as NSString).range(of: target)
    precondition(range.location != NSNotFound)
    view.setSelectedRange(range)
    precondition(view.formatSelection(format, range: range, expectedText: Data(text.utf8)), "\(format) refused")
    return (view.string, (view.string as NSString).substring(with: view.selectedRange()))
}

// Wrapping formats add their markers, and applying again removes them.
for (format, wrapped) in [(LinkCompletionTextView.SelectionFormat.underline, "<u>word</u>"), (.strike, "~~word~~"), (.superscript, "<sup>word</sup>"),
                          (.subscriptText, "<sub>word</sub>"), (.smallCaps, "<sc>word</sc>"), (.math, "$word$")] {
    let (text, selection) = apply(format, to: "a word here", selecting: "word")
    precondition(text == "a \(wrapped) here" && selection == "word", "\(format): \(text)")
    view.formatSelection(format, range: view.selectedRange(), expectedText: Data(text.utf8))
    precondition(view.string == "a word here", "\(format) toggles off")
}
// Web link: the address is selected, ready to paste over; a selected address links itself.
var (text, selection) = apply(.webLink, to: "see Notebauer now", selecting: "Notebauer")
precondition(text == "see [Notebauer](https://) now" && selection == "https://")
(text, selection) = apply(.webLink, to: "at https://example.com ok", selecting: "https://example.com")
precondition(text == "at [https://example.com](https://example.com) ok" && selection == "https://example.com")
// Footnote: the next free number after the selection, its note at the end, cursor in the note.
(text, _) = apply(.footnote, to: "One claim.[^1]\nAnother claim.\n\n[^1]: First.\n", selecting: "Another claim.")
precondition(text == "One claim.[^1]\nAnother claim.[^2]\n\n[^1]: First.\n\n[^2]: ", "\(text.debugDescription)")
precondition(view.selectedRange() == NSRange(location: (text as NSString).length, length: 0))
// Quote and numbered lists act on whole lines and toggle; numbering replaces plain bullets.
(text, _) = apply(.quote, to: "first\nsecond\n", selecting: "irst\nsec")
precondition(text == "> first\n> second\n")
view.formatSelection(.quote, range: view.selectedRange(), expectedText: Data(text.utf8))
precondition(view.string == "first\nsecond\n")
(text, _) = apply(.numbered, to: "- apples\n- pears\n\nplums", selecting: "apples\n- pears\n\nplums")
precondition(text == "1. apples\n2. pears\n\n3. plums", text)
view.formatSelection(.numbered, range: view.selectedRange(), expectedText: Data(text.utf8))
precondition(view.string == "apples\npears\n\nplums")
// Code blocks and display math fence the lines, and unfence them again.
(text, _) = apply(.codeBlock, to: "let x = 1\nlet y = 2\n", selecting: "x = 1\nlet")
precondition(text == "```\nlet x = 1\nlet y = 2\n```\n")
(text, _) = apply(.blockMath, to: "E = m c^2", selecting: "m c")
precondition(text == "$$\nE = m c^2\n$$")
view.formatSelection(.blockMath, range: view.selectedRange(), expectedText: Data(text.utf8))
precondition(view.string == "E = m c^2")
// One undo restores the text exactly.
view.undoManager!.groupsByEvent = false
view.undoManager!.removeAllActions()
view.undoManager!.beginUndoGrouping()
apply(.footnote, to: "Claim.", selecting: "Claim.")
view.undoManager!.endUndoGrouping()
view.undoManager!.undo()
precondition(view.string == "Claim.", "footnote is one undoable edit: \(view.string.debugDescription)")

// Settings: the default toolbar is today's; choices round-trip; turning all off stays off.
precondition(SelectionToolbarItem.enabled("") == SelectionToolbarItem.defaults)
precondition(SelectionToolbarItem.store(Set(SelectionToolbarItem.defaults)) == "")
let picked: Set<SelectionToolbarItem> = [.superscript, .bold, .footnote]
precondition(SelectionToolbarItem.enabled(SelectionToolbarItem.store(picked)) == [.bold, .superscript, .footnote], "kept in toolbar order")
precondition(SelectionToolbarItem.enabled(SelectionToolbarItem.store([])).isEmpty)
precondition(SelectionToolbarItem.allCases.allSatisfy { $0 == .zotero || $0.format != nil })
for item in SelectionToolbarItem.allCases { if case .symbol(let name) = item.face { precondition(NSImage(systemSymbolName: name, accessibilityDescription: nil) != nil, "missing symbol \(name)") } }

// A disabled button stays visible (dimmed), never blank.
let host = NSHostingView(rootView: SelectionToolbarButton(title: "H1", font: .boldSystemFont(ofSize: 11), help: "Heading 1", enabled: false) {})
host.frame = NSRect(x: 0, y: 0, width: 32, height: 28); window.contentView!.addSubview(host); host.layoutSubtreeIfNeeded()
func findButton(_ item: NSView) -> NSButton? { (item as? NSButton) ?? item.subviews.lazy.compactMap(findButton).first }
let button = findButton(host)!
precondition(!button.isEnabled && button.attributedTitle.string == "H1")
precondition((button.attributedTitle.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor) == .tertiaryLabelColor)
print("Selection toolbar formats, settings and dimmed buttons passed")
