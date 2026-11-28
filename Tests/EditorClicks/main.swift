@testable import NotebauerApp
import AppKit
import SwiftUI

// A click puts the cursor where you click: in quotes, headings, Exposition's larger centred text,
// under a horizontal rule, and anywhere in the room left to scroll past the end.
final class KeyWindow: NSWindow {
    override var isKeyWindow: Bool { true }
    override var isMainWindow: Bool { true }
    override var canBecomeKey: Bool { true }
}

MainActor.assumeIsolated {
    _ = NSApplication.shared
    let quote = "# Romans 8\n\nPaul ends the chapter with confidence.\n\n> *For I am sure that neither death, nor life, nor angels, nor principalities, nor things present, nor things to come, nor powers, nor height, nor depth, nor anything else in all creation, will be able to separate us from the love of God in Christ Jesus our Lord.*\n\n## After the quote\n\nThe argument turns to Israel.\n"
    final class Box: ObservableObject { @Published var text: String; init(_ t: String) { text = t } }
    struct Host: View {
        @ObservedObject var box: Box
        let editor: EditorState
        let exposition: Bool
        var body: some View {
            if exposition {
                MarkdownEditor(text: $box.text, editor: editor, onFollowLink: { _ in }, textScale: 1.3,
                               typography: ExpositionStyle.typography(face: "system", spacing: "airy"), columnWidth: 520)
                    .frame(width: 900, height: 700)
            } else {
                MarkdownEditor(text: $box.text, editor: editor, onFollowLink: { _ in }).frame(width: 560, height: 700)
            }
        }
    }
    for exposition in [false, true] {
        let box = Box(quote), editor = EditorState()
        let host = NSHostingView(rootView: Host(box: box, editor: editor, exposition: exposition))
        host.frame = CGRect(x: 0, y: 0, width: exposition ? 900 : 560, height: 700)
        let window = KeyWindow(contentRect: host.frame, styleMask: [.titled, .resizable], backing: .buffered, defer: false)
        window.contentView = host
        window.makeKeyAndOrderFront(nil)
        RunLoop.main.run(until: Date().addingTimeInterval(1))
        guard let view = editor.view as? LinkCompletionTextView, let manager = view.layoutManager, let container = view.textContainer else { fatalError("no editor") }
        window.makeFirstResponder(view)
        let ns = view.string as NSString
        let place = exposition ? "Exposition" : "card"
        for word in ["principalities", "all creation", "depth", "love of God", "After the quote", "Romans", "argument"] {
            manager.ensureLayout(for: container)
            let index = ns.range(of: word).location + 3
            let glyph = manager.glyphIndexForCharacter(at: index)
            let rect = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
                .offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
            let point = view.convert(NSPoint(x: rect.minX + 1, y: rect.midY), to: nil)
            let time = ProcessInfo.processInfo.systemUptime
            let down = NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [], timestamp: time, windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
            let up = NSEvent.mouseEvent(with: .leftMouseUp, location: point, modifierFlags: [], timestamp: time + 0.05, windowNumber: window.windowNumber, context: nil, eventNumber: 2, clickCount: 1, pressure: 0)!
            NSApp.postEvent(up, atStart: false)
            view.mouseDown(with: down)
            RunLoop.main.run(until: Date().addingTimeInterval(0.25))
            // (A selection stretched toward the real pointer, see below, has the click at one end.)
            let picked = view.selectedRange()
            let got = abs(picked.location - index) <= 1 || picked.length == 0 ? picked.location : NSMaxRange(picked)
            precondition(abs(got - index) <= 1, "\(place): click on \"\(word)\" put the cursor at \(got), wanted \(index)")
            // While a synthesized click is held, AppKit reads the real pointer (wherever the mouse
            // is on this Mac) and may stretch the selection to it; in use, the pointer is the click.
            if view.selectedRange().length > 0 { view.setSelectedRange(NSRange(location: got, length: 0)) }
            FileHandle.standardError.write("  \(place) \"\(word)\": cursor \(got)\n".data(using: .utf8)!)
        }
        // Select words and type [[: they become a link, still selected.
        let words = (view.string as NSString).range(of: "the love of God")
        view.setSelectedRange(words)
        view.insertText("[", replacementRange: NSRange(location: NSNotFound, length: 0))
        view.insertText("[", replacementRange: NSRange(location: NSNotFound, length: 0))
        precondition((view.string as NSString).substring(with: NSRange(location: words.location, length: words.length + 4)) == "[[the love of God]]",
                     "\(place): [[ wraps the selection")
        precondition(view.selectedRange() == NSRange(location: words.location + 2, length: words.length), "the words stay selected")
        view.undoManager?.undo(); view.undoManager?.undo()
        precondition(!view.string.contains("[[the love of God"), "\(place): each wrap undoes on its own")
        // As in Obsidian: ** makes bold, == a highlight, ( a parenthesis, across lines too.
        for (marks, expected) in [("**", "**the love of God**"), ("==", "==the love of God=="), ("(", "(the love of God)")] {
            let range = (view.string as NSString).range(of: "the love of God")
            view.setSelectedRange(range)
            for mark in marks { view.insertText(String(mark), replacementRange: NSRange(location: NSNotFound, length: 0)) }
            let wrapped = (view.string as NSString).substring(with: NSRange(location: range.location, length: range.length + marks.count * 2))
            precondition(wrapped == expected, "\(place): \(marks) wraps the selection: \(wrapped)")
            precondition(view.selectedRange().length == range.length, "still selected after \(marks)")
            for _ in marks { view.undoManager?.undo() }
        }
        let lines = (view.string as NSString).range(of: "After the quote\n\nThe argument")
        view.setSelectedRange(lines)
        view.insertText("`", replacementRange: NSRange(location: NSNotFound, length: 0))
        precondition(view.string.contains("`After the quote\n\nThe argument`"), "\(place): a selection over lines wraps too")
        view.undoManager?.undo()
        // Typing a mark with nothing selected types it as usual.
        view.setSelectedRange(NSRange(location: 0, length: 0))
        view.insertText("*", replacementRange: NSRange(location: NSNotFound, length: 0))
        precondition(view.string.hasPrefix("*# Romans") || view.string.hasPrefix("*"), "no selection: just the mark")
        window.orderOut(nil)
    }
    // A click in the room below the text (scroll past the end) puts the cursor at the end.
    do {
        let box = Box(String(repeating: "A paragraph of the manuscript that runs on.\n\n", count: 60)), editor = EditorState()
        let host = NSHostingView(rootView: Host(box: box, editor: editor, exposition: false))
        host.frame = CGRect(x: 0, y: 0, width: 560, height: 700)
        let window = KeyWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = host
        window.makeKeyAndOrderFront(nil)
        RunLoop.main.run(until: Date().addingTimeInterval(1))
        guard let view = editor.view as? LinkCompletionTextView, let scroll = view.enclosingScrollView else { fatalError("no editor") }
        let clip = scroll.contentView
        precondition(clip is WritingClipView, "the writing's clip view")
        view.setSelectedRange(NSRange(location: 0, length: 0))
        // The room past the end is part of the text view: nothing below the text is dead.
        precondition(view.scrollPast > 100, "room past the end: \(view.scrollPast)")
        precondition(scroll.contentInsets.bottom == 0, "no empty, unclickable margin below the text view")
        func click(at point: NSPoint) {
            let time = ProcessInfo.processInfo.systemUptime
            let down = NSEvent.mouseEvent(with: .leftMouseDown, location: view.convert(point, to: nil), modifierFlags: [], timestamp: time,
                                          windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
            let up = NSEvent.mouseEvent(with: .leftMouseUp, location: view.convert(point, to: nil), modifierFlags: [], timestamp: time + 0.05,
                                        windowNumber: window.windowNumber, context: nil, eventNumber: 2, clickCount: 1, pressure: 0)!
            NSApp.postEvent(up, atStart: false)
            (window.contentView?.superview?.hitTest(view.convert(point, to: nil)) ?? view).mouseDown(with: down)
            RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        }
        // A synthesized click held while the real pointer is elsewhere can stretch into a
        // selection (AppKit reads the real pointer); the click is one end of it.
        func landed(near want: Int, within tolerance: Int = 1) -> Bool {
            let picked = view.selectedRange()
            return abs(picked.location - want) <= tolerance || abs(NSMaxRange(picked) - want) <= tolerance
        }
        // Scrolled to the very end: the last line near the middle, room below it. Click in that room.
        view.scrollToEndOfDocument(nil)
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        let below = NSPoint(x: clip.bounds.midX, y: clip.bounds.maxY - 20)
        precondition(view.frame.contains(below), "the room below the text is the text view's: \(below) vs \(view.frame)")
        click(at: below)
        precondition(landed(near: (view.string as NSString).length, within: 0), "cursor at the end: \(view.selectedRange())")
        // A card ending on a line of text (no new line after it), like "## Response": a click
        // below lands on that line, at the column clicked.
        box.text = "# Adoptionism\n\nThe view that Christ was fully human.\n\n## Quotation\n\n> \n\n## Response and more words"
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        view.scrollToBeginningOfDocument(nil)
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        let ns = view.string as NSString
        let word = ns.range(of: "and")
        guard let manager = view.layoutManager, let container = view.textContainer else { fatalError() }
        manager.ensureLayout(for: container)
        let column = manager.boundingRect(forGlyphRange: manager.glyphRange(forCharacterRange: NSRange(location: word.location, length: 1), actualCharacterRange: nil), in: container)
            .offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
        let under = NSPoint(x: column.minX + 2, y: column.maxY + 120)
        precondition(view.frame.contains(under), "below the last line, still in the text view: \(under) vs \(view.frame)")
        click(at: under)
        precondition(landed(near: word.location, within: 2), "on the last line, under the click: \(view.selectedRange()) vs \(word.location)")
        // Under a horizontal rule and a footnote, as in a manuscript: clicks land on those lines.
        box.text = "# Draft\n\nSome writing.\n\n\n\n---\n[^2]: Hahn and Mitch, *Ignatius Catholic Study Bible* (2018). Romans 5:16"
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        manager.ensureLayout(for: container)
        let footnote = (view.string as NSString).range(of: "Romans")
        let spot = manager.boundingRect(forGlyphRange: manager.glyphRange(forCharacterRange: NSRange(location: footnote.location + 2, length: 1), actualCharacterRange: nil), in: container)
            .offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
        let target = NSPoint(x: spot.midX, y: spot.midY)
        click(at: target)
        precondition(landed(near: footnote.location + 2), "a click under the rule lands: \(view.selectedRange())")
        window.orderOut(nil)
    }
    print("Editor clicks: the cursor goes where you click, in cards and Exposition, below a rule, and in the room past the end")
}
