@testable import KasterApp
import AppKit
import SwiftUI

// A click puts the cursor where you click, and the cursor is drawn there (only there), as tall
// as the text — in quotes, headings and Exposition's larger centred text. (The cursor used to
// stay painted where it was, so clicks seemed not to register.)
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
            // The drawn cursor: shown, at the clicked character, on its line, as tall as its text.
            manager.ensureLayout(for: container)
            let caret = view.caretView
            precondition(!caret.isHidden, "\(place): cursor shown after clicking \"\(word)\" (key \(window.isKeyWindow) responder \(String(describing: window.firstResponder)) sel \(view.selectedRange()) shows \(view.showsCaret) rect \(String(describing: view.caretRect())))")
            let at = manager.boundingRect(forGlyphRange: NSRange(location: manager.glyphIndexForCharacter(at: got), length: 1), in: container)
                .offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
            precondition(abs(caret.frame.midX - at.minX) < 2, "\(place): cursor drawn at the click for \"\(word)\": \(caret.frame) vs \(at)")
            precondition(caret.frame.minY >= at.minY - 2 && caret.frame.maxY <= at.maxY + 2, "\(place): cursor on the clicked line for \"\(word)\": \(caret.frame) vs \(at)")
            let font = view.textStorage!.attribute(.font, at: got, effectiveRange: nil) as! NSFont
            precondition(caret.frame.height >= floor(font.ascender - font.descender), "\(place): cursor as tall as the \(font.pointSize) pt text at \"\(word)\": \(caret.frame.height)")
            let carets = view.subviews.filter { $0 is LinkCompletionTextView.CaretView }
            precondition(carets.count == 1, "one cursor only")
            FileHandle.standardError.write("  \(place) \"\(word)\": cursor \(got), drawn \(Int(caret.frame.height)) pt tall for \(Int(font.pointSize)) pt text\n".data(using: .utf8)!)
        }
        // Typing moves the drawn cursor along; selecting hides it.
        let before = view.caretView.frame.minX
        view.insertText("x", replacementRange: view.selectedRange())
        RunLoop.main.run(until: Date().addingTimeInterval(0.1))
        precondition(view.caretView.frame.minX > before, "\(place): the cursor follows typing")
        view.setSelectedRange(NSRange(location: 0, length: 5))
        precondition(view.caretView.isHidden, "\(place): no cursor over a selection")
        window.makeFirstResponder(nil)
        view.setSelectedRange(NSRange(location: 3, length: 0))
        precondition(view.caretView.isHidden, "\(place): no cursor when the editor doesn't have the keyboard")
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
        // Scroll as far as it goes: the last line rises toward the middle, with room below it.
        let bottom = view.frame.maxY + scroll.contentInsets.bottom - clip.bounds.height
        clip.scroll(to: NSPoint(x: 0, y: bottom)); scroll.reflectScrolledClipView(clip)
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        let below = NSPoint(x: clip.bounds.midX, y: clip.bounds.maxY - 20)
        precondition(!view.frame.contains(below), "a point below the text: \(below) vs \(view.frame)")
        let event = NSEvent.mouseEvent(with: .leftMouseDown, location: clip.convert(below, to: nil), modifierFlags: [], timestamp: 0,
                                       windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        clip.mouseDown(with: event)
        precondition(view.selectedRange() == NSRange(location: (view.string as NSString).length, length: 0), "cursor at the end: \(view.selectedRange())")
        // A card ending on a line of text (no new line after it), like "## Response": a click
        // below lands on that line, at the column clicked.
        box.text = "# Adoptionism\n\nThe view that Christ was fully human.\n\n## Quotation\n\n> \n\n## Response and more words"
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        clip.scroll(to: .zero); scroll.reflectScrolledClipView(clip)
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        let ns = view.string as NSString
        let word = ns.range(of: "and")
        guard let manager = view.layoutManager, let container = view.textContainer else { fatalError() }
        manager.ensureLayout(for: container)
        let column = manager.boundingRect(forGlyphRange: manager.glyphRange(forCharacterRange: NSRange(location: word.location, length: 1), actualCharacterRange: nil), in: container)
            .offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
        let under = NSPoint(x: column.minX + 1, y: view.frame.maxY + 60)
        precondition(under.y < clip.bounds.maxY, "still on screen: \(under) in \(clip.bounds)")
        let click = NSEvent.mouseEvent(with: .leftMouseDown, location: view.convert(under, to: nil), modifierFlags: [], timestamp: 0,
                                       windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        clip.mouseDown(with: click)
        precondition(abs(view.selectedRange().location - word.location) <= 1, "on the last line, under the click: \(view.selectedRange()) vs \(word.location)")
        window.orderOut(nil)
    }
    print("Editor clicks: the cursor goes where you click and is drawn there, as tall as the text, in cards and Exposition")
}
