@testable import KasterApp
import AppKit

// Restyling only the paragraphs typed in (Bear's way) must look exactly like restyling the whole
// card: after each of hundreds of random edits (typing, Return, deleting, pasting Markdown), every
// character's font, colour, paragraph style and hidden-symbol state matches a full restyle. Edits
// that can reach beyond their paragraph (code fences, math, metadata) restyle everything.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    func makeView(_ text: String) -> LinkCompletionTextView {
        let view = LinkCompletionTextView(frame: NSRect(x: 0, y: 0, width: 600, height: 800))
        view.textContainer?.widthTracksTextView = true
        view.string = text
        view.typography = .card
        view.kasterScale = 1
        view.applyKasterStyle(live: true)
        return view
    }
    /// Every display attribute that matters, character by character.
    func snapshot(_ view: NSTextView) -> [String] {
        guard let storage = view.textStorage else { return [] }
        var rows: [String] = []
        storage.enumerateAttributes(in: NSRange(location: 0, length: storage.length)) { attrs, range, _ in
            let font = (attrs[.font] as? NSFont).map { "\($0.fontName) \($0.pointSize)" } ?? "-"
            let color = (attrs[.foregroundColor] as? NSColor).map { "\($0)" } ?? "-"
            let para = (attrs[.paragraphStyle] as? NSParagraphStyle).map { "\($0.lineHeightMultiple)/\($0.paragraphSpacingBefore)/\($0.paragraphSpacing)/\($0.lineSpacing)" } ?? "-"
            let extra = [NSAttributedString.Key.underlineStyle, .strikethroughStyle, .backgroundColor, .baselineOffset, .kern]
                .map { attrs[$0].map { "\($0)" } ?? "-" }.joined(separator: ",")
            for i in 0..<range.length { rows.append("\(range.location + i): \(font) | \(color) | \(para) | \(extra)") }
        }
        return rows
    }
    let seed = """
    # A card about slip boxes

    Luhmann kept **two** boxes and *many* [[Linked card]] notes with #tags and `code`.

    ## Branching

    - A list item with ==highlight== and ~~strike~~
    - Another [link](https://example.com) and a footnote[^1]

    > A quotation about writing.

    Plain closing paragraph.

    [^1]: Ahrens, *How to Take Smart Notes* (2017), 42.
    """
    let snippets = ["a", " ", "\n", "**bold**", "*it*", "[[New card]]", "#tag", "`x`", "# ", "## Heading ", "- ", "> ", "==hi==", "[l](u)", "[^2]", "~~s~~", "\n\n", "<u>u</u>", "~", "`", "$", "-"]
    var rng = SystemRandomNumberGenerator()
    var incremental = 0, total = 0
    let view = makeView(seed)
    for step in 0..<400 {
        let length = (view.string as NSString).length
        let location = Int.random(in: 0...length, using: &rng)
        let removeLength = Int.random(in: 0...3, using: &rng) == 0 ? min(Int.random(in: 1...6, using: &rng), length - location) : 0
        let insert = Int.random(in: 0...4, using: &rng) == 0 && removeLength > 0 ? "" : snippets.randomElement(using: &rng)!
        view.setSelectedRange(NSRange(location: location, length: removeLength))
        view.insertText(insert, replacementRange: NSRange(location: location, length: removeLength))
        // What typing does after each change (MarkdownTextView.Coordinator.textDidChange).
        total += 1
        if let edit = view.takeStyleEdit(), view.applyKasterStyle(live: true, edit: edit) { incremental += 1 }
        else { view.applyKasterStyle(live: true) }
        // The reference: the same text and cursor, styled from scratch.
        let fresh = makeView(view.string)
        fresh.setSelectedRange(view.selectedRange())
        fresh.updateMarkerVisibility()
        let a = snapshot(view), b = snapshot(fresh)
        if a != b {
            let first = zip(a, b).first { $0 != $1 }
            fatalError("step \(step): styles differ after inserting \(insert.debugDescription) at \(location) (removing \(removeLength))\n incremental: \(first?.0 ?? "-")\n full:        \(first?.1 ?? "-")\n text: \(view.string.debugDescription)")
        }
    }
    // How many take the fast path depends on how many fence/math markers the random text builds
    // up (those correctly restyle everything); the speed check below proves the fast path itself.
    precondition(incremental > 0, "edits restyle only their paragraphs: \(incremental) of \(total)")
    // Edits that reach beyond their paragraph restyle everything.
    view.setSelectedRange(NSRange(location: 0, length: 0))
    view.insertText("```\n", replacementRange: NSRange(location: 0, length: 0))
    precondition(view.takeStyleEdit() == nil, "a code fence restyles everything")

    // Speed: a 30 KB card, one keystroke restyled in its paragraph.
    let long = String(repeating: seed + "\n\n", count: 60)
    let big = makeView(long)
    big.setSelectedRange(NSRange(location: (long as NSString).length / 2, length: 0))
    var times: [Double] = []
    for _ in 0..<50 {
        let at = big.selectedRange().location
        big.insertText("x", replacementRange: NSRange(location: at, length: 0))
        let start = CFAbsoluteTimeGetCurrent()
        if let edit = big.takeStyleEdit() { _ = big.applyKasterStyle(live: true, edit: edit) }
        times.append((CFAbsoluteTimeGetCurrent() - start) * 1000)
    }
    let fullStart = CFAbsoluteTimeGetCurrent()
    big.applyKasterStyle(live: true)
    let fullTime = (CFAbsoluteTimeGetCurrent() - fullStart) * 1000
    let median = times.sorted()[times.count / 2]
    print(String(format: "  %d KB card: one keystroke restyled in %.2f ms (whole card: %.1f ms)", (long as NSString).length / 1024, median, fullTime))
    precondition(median < fullTime / 5, "paragraph restyle is much faster than a full one")
    // Kaster's cursor: 2 pt wide, as tall as the line's text (tallest letters to descenders),
    // never the line spacing, and never the size of a hidden symbol's tiny font.
    func checkCaret(_ view: LinkCompletionTextView, at location: Int, _ label: String) {
        view.setSelectedRange(NSRange(location: location, length: 0))
        if location > 0 { view.typingAttributes = view.textStorage!.attributes(at: location - 1, effectiveRange: nil) }
        view.updateMarkerVisibility()
        let manager = view.layoutManager!, ns = view.string as NSString
        manager.ensureLayout(for: view.textContainer!)
        let glyph = manager.glyphIndexForCharacter(at: min(location, ns.length - 1))
        var glyphs = NSRange()
        let line = manager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: &glyphs).offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
        let chars = manager.characterRange(forGlyphRange: glyphs, actualGlyphRange: nil)
        var tallest: NSFont?
        view.textStorage!.enumerateAttribute(.font, in: chars) { value, range, _ in
            if let font = value as? NSFont, font.pointSize >= 4, ns.substring(with: range).contains(where: { !$0.isNewline }), font.pointSize > (tallest?.pointSize ?? 0) { tallest = font }
        }
        let font = tallest!
        guard let caret = view.caretRect() else { preconditionFailure("no cursor \(label)") }
        let baseline = line.minY + manager.location(forGlyphAt: glyph).y
        precondition(caret.width == 2, "2 pt wide")
        precondition(caret.height >= floor(font.ascender - font.descender) && caret.height <= line.height + 0.5,
                     "\(label): as tall as the text (\(font.pointSize) pt), within the line: \(caret) in \(line)")
        precondition(caret.minY >= line.minY - 0.5 && abs(caret.minY - max(line.minY, baseline - ceil(font.ascender))) < 1,
                     "\(label): sits on the text: \(caret) baseline \(baseline)")
        let x = view.textContainerOrigin.x + line.minX - view.textContainerOrigin.x + manager.location(forGlyphAt: glyph).x
        if location < ns.length { precondition(abs(caret.midX - x) < 1.5, "\(label): at the character: \(caret.midX) vs \(x)") }
    }
    let caretView = makeView("# Heading\n\nBody text with spacing.\nSecond line.")
    checkCaret(caretView, at: 20, "body text")
    checkCaret(caretView, at: 4, "inside a heading")
    checkCaret(caretView, at: 2, "right after the heading's #")
    let symbols = makeView("# A heading\n\nSome **bold** words and a [[Linked card]] here.\n\nLast line.")
    let ns = symbols.string as NSString
    for marker in ["**bold**", "[[Linked card]]", "# A heading"] {
        let range = ns.range(of: marker)
        for location in [range.location + 2, NSMaxRange(range), range.location] {
            checkCaret(symbols, at: location, "next to \(marker) at \(location)")
            let typing = symbols.typingAttributes[.font] as? NSFont
            precondition((typing?.pointSize ?? 0) >= 10, "typing after a symbol uses visible text, not the hidden font: \(String(describing: typing))")
        }
    }
    // A heading's cursor is the heading's size, even beside its smaller grey "#".
    symbols.setSelectedRange(NSRange(location: 2, length: 0)); symbols.updateMarkerVisibility()
    let headingFont = symbols.textStorage!.attribute(.font, at: 4, effectiveRange: nil) as! NSFont
    precondition(symbols.caretRect()!.height >= floor(headingFont.ascender - headingFont.descender), "heading-sized cursor after #")
    // The end of the text, on an empty last line.
    let ending = makeView("Some words.\n")
    ending.setSelectedRange(NSRange(location: (ending.string as NSString).length, length: 0))
    precondition((ending.caretRect()?.height ?? 0) >= 14, "a cursor on the empty last line: \(String(describing: ending.caretRect()))")

    // A link starting the next line keeps both brackets hidden while the cursor is on the line
    // above (its [[ used to show without its ]]).
    let nextLine = makeView("## test\n[[Test]] after\n")
    nextLine.setSelectedRange(NSRange(location: 7, length: 0))
    nextLine.updateMarkerVisibility()
    let open = nextLine.textStorage!.attribute(.font, at: 8, effectiveRange: nil) as! NSFont
    let close = nextLine.textStorage!.attribute(.font, at: 14, effectiveRange: nil) as! NSFont
    precondition(open.pointSize < 1 && close.pointSize < 1, "[[ and ]] both hidden: \(open.pointSize) \(close.pointSize)")
    nextLine.setSelectedRange(NSRange(location: 10, length: 0))
    nextLine.updateMarkerVisibility()
    precondition((nextLine.textStorage!.attribute(.font, at: 8, effectiveRange: nil) as! NSFont).pointSize > 4, "shown on its own line")

    // Typewriter mode: the cursor's line is brought to the middle of the editor.
    let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 500, height: 300))
    let typed = makeView(String(repeating: "A line of writing in the card.\n", count: 80))
    typed.isVerticallyResizable = true; typed.minSize = NSSize(width: 0, height: 300); typed.maxSize = NSSize(width: 1e7, height: 1e7)
    scroll.documentView = typed
    scroll.automaticallyAdjustsContentInsets = false
    scroll.contentInsets = NSEdgeInsets(top: 150, left: 0, bottom: 150, right: 0)
    typed.layoutManager?.ensureLayout(for: typed.textContainer!)
    typed.sizeToFit()
    typed.setFrameOrigin(.zero)
    typed.typewriter = true
    let middle = (typed.string as NSString).range(of: "card.", options: [], range: NSRange(location: 1200, length: 400)).location
    typed.setSelectedRange(NSRange(location: middle, length: 0))
    typed.centreCursorLine(animated: false)
    let glyph = typed.layoutManager!.glyphIndexForCharacter(at: middle)
    let lineMid = typed.layoutManager!.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil).midY + typed.textContainerOrigin.y
    let clip = scroll.contentView.bounds
    precondition(abs(clip.midY - lineMid) < 1, "the line sits mid-window: \(clip.midY) vs \(lineMid); clip \(clip) doc \(typed.frame) insets \(scroll.contentInsets.top)")
    print("Typing style: \(incremental) of \(total) random edits restyled only their paragraphs, all identical to a full restyle")
}
