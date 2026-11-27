import AppKit
import SwiftUI
import QuartzCore
import CoreText

// NSTextView uses UTF-16 locations. This also keeps ordinary Markdown editable:
// a suggestion is inserted only after the user explicitly selects it.
struct LinkCompletionContext: Equatable {
    let range: NSRange
    let query: String
    static func find(in text: String, caret: Int) -> LinkCompletionContext? {
        let source = text as NSString
        guard caret > 0 && caret <= source.length else { return nil }
        let line = source.lineRange(for: NSRange(location: max(0, caret - 1), length: 0))
        let before = source.substring(with: NSRange(location: line.location, length: caret - line.location)) as NSString
        let last = before.range(of: "[", options: .backwards)
        guard last.location != NSNotFound else { return nil }
        var start = line.location + last.location
        // A single '[' remains ordinary Markdown; autocomplete starts at '[['.
        guard start > line.location && source.substring(with: NSRange(location: start - 1, length: 1)) == "[" else { return nil }
        start -= 1
        if start > line.location {
            let prior = source.substring(with: NSRange(location: start - 1, length: 1))
            if prior == "[" || prior == "!" { return nil }
            var count = 0, i = start
            while i > line.location && source.substring(with: NSRange(location: i - 1, length: 1)) == "\\" { count += 1; i -= 1 }
            if count % 2 == 1 { return nil }
        }
        let openLength = source.substring(with: NSRange(location: start, length: min(2, caret - start))) == "[[" ? 2 : 1
        let queryStart = start + openLength
        guard queryStart <= caret else { return nil }
        let query = source.substring(with: NSRange(location: queryStart, length: caret - queryStart))
        if query.contains(where: { "[]\n\r".contains($0) }) { return nil }
        let prefix = source.substring(with: NSRange(location: line.location, length: start - line.location))
        if prefix.filter({ $0 == "`" }).count % 2 == 1 { return nil }
        var fence: String?
        for earlierLine in source.substring(to: line.location).components(separatedBy: "\n") {
            let trimmed = earlierLine.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                let marker = String(trimmed.prefix(3))
                if fence == nil { fence = marker } else if fence == marker { fence = nil }
            }
        }
        if fence != nil { return nil }
        var end = caret
        // Consume an editor's auto-paired closing delimiter, but no other text.
        let maxClosers = openLength == 2 ? 2 : 1
        while end < source.length && end - caret < maxClosers && source.substring(with: NSRange(location: end, length: 1)) == "]" { end += 1 }
        return LinkCompletionContext(range: NSRange(location: start, length: end - start), query: query)
    }
}

final class EditorState: ObservableObject {
    weak var view: NSTextView?
    /// Files dropped on the text (from Finder or the sidebar) and the character index where they
    /// landed. True when handled; nil leaves file drops to nobody (no file paths typed in).
    var dropFiles: (([URL], Int) -> Bool)?
    private var pendingSelection: (range: NSRange, text: String)?
    func selectWhenReady(range: NSRange, text: String) {
        pendingSelection = (range, text)
        applyPendingSelection()
    }
    func clearPendingSelection() { pendingSelection = nil }
    func discardUndoHistory() {
        clearPendingSelection()
        (view as? LinkCompletionTextView)?.discardEditorUndo()
    }
    func editorTextDidChange(_ view: NSTextView) {
        guard let pending = pendingSelection else { return }
        if view.string == pending.text { applyPendingSelection() } else { pendingSelection = nil }
    }
    func applyPendingSelection() {
        guard let view, let pending = pendingSelection, view.string == pending.text else { return }
        pendingSelection = nil
        guard pending.range.location != NSNotFound, NSMaxRange(pending.range) <= (view.string as NSString).length else { return }
        view.setSelectedRange(pending.range)
        view.scrollRangeToVisible(pending.range)
        view.window?.makeFirstResponder(view)
    }
    /// Replaces parts of the text as one undoable edit, keeping the cursor where it was.
    /// Returns false (changing nothing) if the view isn't showing `expected`.
    @discardableResult func replace(_ edits: [(range: NSRange, replacement: String)], expected: String) -> Bool {
        guard let view, view.string == expected, !edits.isEmpty else { return false }
        let length = (view.string as NSString).length
        guard edits.allSatisfy({ $0.range.location != NSNotFound && NSMaxRange($0.range) <= length }) else { return false }
        var selection = view.selectedRange()
        view.undoManager?.beginUndoGrouping()
        for edit in edits.sorted(by: { $0.range.location > $1.range.location }) {
            guard view.shouldChangeText(in: edit.range, replacementString: edit.replacement) else { continue }
            view.textStorage?.replaceCharacters(in: edit.range, with: edit.replacement)
            view.didChangeText()
            let delta = (edit.replacement as NSString).length - edit.range.length
            if selection.location >= NSMaxRange(edit.range) { selection.location += delta }
            else if selection.location > edit.range.location { selection = NSRange(location: edit.range.location, length: 0) }
        }
        view.undoManager?.endUndoGrouping()
        view.setSelectedRange(NSRange(location: min(selection.location, (view.string as NSString).length),
                                      length: min(selection.length, (view.string as NSString).length - min(selection.location, (view.string as NSString).length))))
        return true
    }
    /// Selects a range, scrolls to it and puts the cursor in the editor.
    func reveal(_ range: NSRange) {
        guard let view, NSMaxRange(range) <= (view.string as NSString).length else { return }
        view.setSelectedRange(range)
        view.scrollRangeToVisible(range)
        view.window?.makeFirstResponder(view)
    }
    func insert(_ content: String) {
        guard let view else { return }
        view.insertText(content, replacementRange: view.selectedRange())
        view.window?.makeFirstResponder(view)
    }
    func wrap(_ marker: String) {
        guard let view else { return }
        let range = view.selectedRange()
        let selected = (view.string as NSString).substring(with: range)
        view.insertText(marker + selected + marker, replacementRange: range)
        view.setSelectedRange(NSRange(location: range.location + (marker as NSString).length, length: range.length))
        view.window?.makeFirstResponder(view)
    }
    func prefix(_ prefix: String) {
        guard let view else { return }
        let selection = view.selectedRange()
        let location = (view.string as NSString).lineRange(for: NSRange(location: selection.location, length: 0)).location
        view.insertText(prefix, replacementRange: NSRange(location: location, length: 0))
        view.setSelectedRange(NSRange(location: selection.location + (prefix as NSString).length, length: selection.length))
        view.window?.makeFirstResponder(view)
    }
}

final class LinkCompletionTextView: NSTextView {
    var dropFiles: (([URL], Int) -> Bool)?
    private func droppedFiles(_ sender: NSDraggingInfo) -> [URL]? {
        guard sender.draggingPasteboard.string(forType: Self.bulletDragType) == nil,
              let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL],
              !urls.isEmpty else { return nil }
        return urls
    }
    var workspaceInk: NSColor?
    var titleTable = TypesetPreview.LinkNumberTable.none
    private var renamedLinks: [(range: NSRange, title: String)] = []

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard kasterLive, !renamedLinks.isEmpty, FastText.same(string, kasterStyledText), let layout = layoutManager, let container = textContainer else { return }
        for item in renamedLinks where kasterRevealed.map({ NSIntersectionRange(item.range, $0).length == 0 }) == true && NSMaxRange(item.range) <= (string as NSString).length {
            let glyphs = layout.glyphRange(forCharacterRange: item.range, actualCharacterRange: nil)
            var rect = layout.boundingRect(forGlyphRange: glyphs, in: container)
                .offsetBy(dx: textContainerOrigin.x, dy: textContainerOrigin.y)
            rect.size.width = max(1, min(rect.width + 2, container.containerSize.width + textContainerOrigin.x - rect.minX))
            guard dirtyRect.intersects(rect) else { continue }
            let style = NSMutableParagraphStyle()
            style.lineBreakMode = .byTruncatingTail
            (item.title as NSString).draw(in: rect, withAttributes: [.font: bodyFont, .foregroundColor: (workspaceInk ?? Self.purple), .paragraphStyle: style])
        }
    }

    private func updateLinkDisplay(_ storage: NSTextStorage, lines: NSRange) {
        for item in renamedLinks {
            guard NSMaxRange(item.range) <= storage.length else { continue }
            storage.removeAttribute(.kern, range: item.range)
            if NSIntersectionRange(item.range, lines).length > 0 {
                storage.addAttributes([.font: bodyFont, .foregroundColor: (workspaceInk ?? Self.purple)], range: item.range)
            } else {
                let width = (item.title as NSString).size(withAttributes: [.font: bodyFont]).width
                storage.addAttributes([.font: Self.hiddenFont, .foregroundColor: NSColor.clear, .underlineStyle: 0], range: item.range)
                let first = NSRange(location: item.range.location, length: 1)
                let bracketWidth = ("[" as NSString).size(withAttributes: [.font: bodyFont]).width
                let available = max(1, (textContainer?.containerSize.width ?? width) - 18)
                storage.addAttributes([.font: bodyFont, .kern: max(0, min(width, available) - bracketWidth)], range: first)
            }
        }
        needsDisplay = true
    }

    private let textUndoManager = UndoManager()
    private let bulletDragID = UUID()
    private var pendingBulletDrag: (location: Int, point: NSPoint)?
    static let bulletDragType = NSPasteboard.PasteboardType("com.wilbursalazar.cardify.bullet-row")
    // Hiding metadata changes only presentation attributes. The source string,
    // UTF-16 offsets and the text view's undo manager are never replaced.
    private var wantsHiddenFrontmatter = false
    private var hiddenFrontmatterRange: NSRange?
    // Live styling: Markdown symbols (with the font they show in) and the lines currently revealed.
    var kasterMarkers: [(range: NSRange, font: NSFont)] = []
    var kasterRevealed: NSRange?
    var kasterLive = false
    var kasterStyledText = ""
    /// True while a click (and its drag) is being tracked.
    var clickInProgress = false

    // MARK: Restyling only what was typed (as Bear does)

    /// A typed change since the last styling pass, in the text's coordinates.
    struct StyleEdit { var location: Int; var oldLength: Int; var newLength: Int; var crossesBlocks: Bool }
    private var pendingStyleEdit: StyleEdit?
    /// False after a change that wasn't recorded as a single edit: the next pass styles everything.
    private var styleEditsValid = false
    /// The text length when it was last styled (a recorded edit must account for any change).
    var styleBaselineLength = -1

    private func recordStyleEdit(_ range: NSRange, _ replacement: String?) {
        guard let replacement else { return }   // attributes only
        if pendingStyleEdit != nil { styleEditsValid = false }
        let source = textStorage?.mutableString ?? (string as NSString)
        // The paragraph(s) as they were: deleting one "~" of "~~~" ends a code fence.
        let before = NSMaxRange(range) <= source.length ? source.substring(with: source.paragraphRange(for: range)) : ""
        // Edits that can change styling beyond their paragraph (math blocks, code fences, metadata).
        let crosses = [before, replacement].contains(where: Self.reachesBeyondParagraph)
        pendingStyleEdit = StyleEdit(location: range.location, oldLength: range.length, newLength: (replacement as NSString).length, crossesBlocks: crosses)
    }

    /// Text whose edit can restyle other paragraphs: code fences and math blocks change everything
    /// after them, and "---" may open or close the metadata block.
    static func reachesBeyondParagraph(_ text: String) -> Bool {
        text.contains("```") || text.contains("~~~") || text.contains("$$") || text.contains("---")
    }

    /// The typed edit to restyle around, or nil when everything must be restyled.
    func takeStyleEdit() -> StyleEdit? {
        defer { pendingStyleEdit = nil }
        guard styleEditsValid, let edit = pendingStyleEdit, !edit.crossesBlocks else { return nil }
        return edit
    }
    func invalidateStyleEdits() { styleEditsValid = false; pendingStyleEdit = nil }

    // MARK: A centred writing column (Exposition)

    /// Text column width in points; nil = the text fills the view (cards). The view itself spans
    /// the whole pane (scroll anywhere, scroller at the edge), and the text sits centred in it.
    var columnWidth: CGFloat? { didSet { if columnWidth != oldValue { updateColumnInset() } } }
    var baseInset = NSSize(width: 28, height: 22)

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        updateColumnInset()
        queueCaretUpdate()
    }

    func updateColumnInset() {
        var inset = baseInset
        if let columnWidth { inset.width = max(baseInset.width, floor((bounds.width - columnWidth) / 2)) }
        if textContainerInset != inset { textContainerInset = inset; queueCaretUpdate() }
    }

    // MARK: Kaster's cursor

    /// Kaster draws its own cursor: a thin view it places itself whenever the cursor, the text, its
    /// layout or the window changes. (Resizing AppKit's cursor went through its legacy drawing,
    /// which on current macOS could leave the cursor painted where it was while the real one had
    /// moved, so clicks seemed to do nothing.) Like Bear's: 2 pt wide and as tall as the text on
    /// its line, from the tallest letters' top to their descenders, never the line spacing.
    static let caretWidth: CGFloat = 2
    nonisolated(unsafe) static var caretDrawn = 0   // diagnostics: times the cursor was placed

    final class CaretView: NSView {
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override var isFlipped: Bool { true }
    }
    private(set) lazy var caretView: CaretView = {
        let view = CaretView(frame: .zero)
        view.wantsLayer = true
        view.layer?.cornerRadius = 1
        view.isHidden = true
        addSubview(view)
        return view
    }()
    private var caretBlink: Timer?
    private var caretUpdateQueued = false
    private var storageObserver: NSObjectProtocol?
    private var windowObservers: [NSObjectProtocol] = []

    /// AppKit's own cursor stays undrawn; ours replaces it.
    override func drawInsertionPoint(in rect: NSRect, color: NSColor, turnedOn flag: Bool) {}

    override func updateInsertionPointStateAndRestartTimer(_ restartFlag: Bool) {
        super.updateInsertionPointStateAndRestartTimer(restartFlag)
        updateCaret()
    }
    override func setSelectedRanges(_ ranges: [NSValue], affinity: NSSelectionAffinity, stillSelecting: Bool) {
        super.setSelectedRanges(ranges, affinity: affinity, stillSelecting: stillSelecting)
        updateCaret()
    }
    override func becomeFirstResponder() -> Bool {
        let accepted = super.becomeFirstResponder()
        updateCaret()
        return accepted
    }
    override func resignFirstResponder() -> Bool {
        let resigned = super.resignFirstResponder()
        updateCaret()
        return resigned
    }
    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        windowObservers.forEach(NotificationCenter.default.removeObserver)
        windowObservers = []
        if let window {
            for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification] {
                windowObservers.append(NotificationCenter.default.addObserver(forName: name, object: window, queue: .main) { [weak self] _ in
                    MainActor.assumeIsolated { self?.updateCaret() }
                })
            }
        }
        watchStorage()
        updateCaret()
    }
    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        updateCaret()
    }
    /// Restyling (symbols shown or hidden around the cursor) moves the text after the selection
    /// has already changed; place the cursor again once the layout has settled.
    private func watchStorage() {
        if let storageObserver { NotificationCenter.default.removeObserver(storageObserver) }
        storageObserver = nil
        guard window != nil, let storage = textStorage else { return }
        storageObserver = NotificationCenter.default.addObserver(forName: NSTextStorage.didProcessEditingNotification, object: storage, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.queueCaretUpdate() }
        }
    }
    func queueCaretUpdate() {
        guard !caretUpdateQueued else { return }
        caretUpdateQueued = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.caretUpdateQueued = false
            self.updateCaret(restartBlink: false)
        }
    }

    /// Whether the cursor should show: this editor has the keyboard in the active window, and
    /// nothing is selected.
    var showsCaret: Bool {
        guard let window, window.isKeyWindow, window.firstResponder === self, isEditable else { return false }
        return selectedRange().length == 0
    }

    func updateCaret(restartBlink: Bool = true) {
        guard showsCaret, let rect = caretRect() else {
            if !caretView.isHidden { caretView.isHidden = true }
            caretBlink?.invalidate(); caretBlink = nil
            return
        }
        Self.caretDrawn += 1
        var color = NSColor.controlAccentColor.cgColor
        effectiveAppearance.performAsCurrentDrawingAppearance { color = self.insertionPointColor.cgColor }
        CATransaction.begin(); CATransaction.setDisableActions(true)
        caretView.frame = backingAlignedRect(rect, options: .alignAllEdgesNearest)
        caretView.layer?.backgroundColor = color
        caretView.isHidden = false
        if restartBlink || caretBlink == nil { caretView.layer?.opacity = 1 }
        CATransaction.commit()
        guard restartBlink || caretBlink == nil else { return }
        // Solid while moving or typing; blinks once the cursor rests.
        caretBlink?.invalidate()
        let blink = Timer(timeInterval: 0.53, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, let layer = self.caretView.layer else { return }
                CATransaction.begin(); CATransaction.setDisableActions(true)
                layer.opacity = layer.opacity > 0.5 ? 0 : 1
                CATransaction.commit()
            }
        }
        blink.fireDate = Date().addingTimeInterval(0.8)
        RunLoop.main.add(blink, forMode: .common)
        caretBlink = blink
    }

    /// Where the cursor goes for the current selection, in this view's coordinates.
    func caretRect() -> NSRect? {
        guard let manager = layoutManager, let container = textContainer, let storage = textStorage else { return nil }
        let text = string as NSString
        let index = min(max(0, selectedRange().location), text.length)
        let origin = textContainerOrigin
        // Text heights on one line: the tallest visible letters, ignoring hidden symbols and newlines.
        func extent(of fonts: [NSFont]) -> (ascent: CGFloat, descent: CGFloat) {
            (fonts.map(\.ascender).max() ?? 0, fonts.map { -$0.descender }.max() ?? 0)
        }
        let onExtraLine = index >= text.length && (text.length == 0 || manager.extraLineFragmentTextContainer != nil)
        if onExtraLine {
            manager.ensureLayout(for: container)
            let line = manager.extraLineFragmentRect
            let font = visibleFontAtCursor()
            let (ascent, descent) = extent(of: [font])
            var top = line.minY + max(0, (line.height - ascent - descent) / 2)
            // Sit where text sits on the line before (spacing above or below it alike).
            if text.length > 0 {
                let glyph = manager.glyphIndexForCharacter(at: text.length - 1)
                let previous = manager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
                let offset = manager.location(forGlyphAt: glyph).y   // baseline below the line's top
                top = line.minY + offset - ceil(ascent)
                if top + ascent + descent > line.maxY { top = line.maxY - ascent - descent }
                _ = previous
            }
            let paragraph = typingAttributes[.paragraphStyle] as? NSParagraphStyle
            let x = line.minX + container.lineFragmentPadding + (paragraph?.firstLineHeadIndent ?? 0)
            return NSRect(x: origin.x + x - Self.caretWidth / 2, y: origin.y + max(line.minY, top),
                          width: Self.caretWidth, height: ceil(ascent + descent))
        }
        guard manager.numberOfGlyphs > 0 else { return nil }
        let atEnd = index >= text.length
        let character = atEnd ? text.length - 1 : index
        let glyph = manager.glyphIndexForCharacter(at: character)
        var glyphs = NSRange()
        let line = manager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: &glyphs)
        let location = manager.location(forGlyphAt: glyph)
        var x = line.minX + location.x
        if atEnd { x = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container).maxX }
        let characters = manager.characterRange(forGlyphRange: glyphs, actualGlyphRange: nil)
        var fonts: [NSFont] = []
        storage.enumerateAttribute(.font, in: characters, options: []) { value, range, _ in
            guard let font = value as? NSFont, font.pointSize >= 4 else { return }
            let piece = text.substring(with: range)
            if piece.contains(where: { !$0.isNewline }) { fonts.append(font) }
        }
        if fonts.isEmpty { fonts = [visibleFontAtCursor()] }
        let (ascent, descent) = extent(of: fonts)
        let baseline = line.minY + location.y
        let top = max(line.minY, baseline - ceil(ascent))
        let height = min(line.maxY - top, ceil(ascent + descent))
        return NSRect(x: origin.x + x - Self.caretWidth / 2, y: origin.y + top, width: Self.caretWidth, height: height)
    }

    /// The font of the text the cursor is in. Hidden Markdown symbols use a tiny font (so they take
    /// no room); the cursor and typing must never take that, or the cursor shrinks to nothing.
    func visibleFontAtCursor() -> NSFont {
        let visible: (NSFont?) -> NSFont? = { font in font.flatMap { $0.pointSize >= 4 ? $0 : nil } }
        if let font = visible(typingAttributes[.font] as? NSFont) { return font }
        if let storage = textStorage, storage.length > 0 {
            let location = selectedRange().location
            // The nearest visible character on either side, within the line.
            let line = (string as NSString).paragraphRange(for: NSRange(location: min(location, storage.length), length: 0))
            var offset = 0
            while offset < 200 {
                for index in [location + offset, location - 1 - offset] where index >= line.location && index < min(NSMaxRange(line), storage.length) {
                    if let font = visible(storage.attribute(.font, at: index, effectiveRange: nil) as? NSFont) { return font }
                }
                if location + offset >= NSMaxRange(line) && location - 1 - offset < line.location { break }
                offset += 1
            }
        }
        return visible(self.font) ?? .systemFont(ofSize: 15)
    }

    // MARK: Typewriter mode

    /// Keeps the line being typed centred in the window (Settings ▸ Cards ▸ Editor).
    var typewriter = false
    private var typewriterLine: CGFloat?

    /// Scrolls so the cursor's line sits in the middle of the editor (softly, only when the line moves).
    func centreCursorLine(animated: Bool = true) {
        guard typewriter, let clip = enclosingScrollView?.contentView, let manager = layoutManager, let container = textContainer else { return }
        let index = min(selectedRange().location, (string as NSString).length)
        let rect: NSRect
        if index >= (string as NSString).length, manager.extraLineFragmentTextContainer != nil {
            rect = manager.extraLineFragmentRect
        } else if manager.numberOfGlyphs > 0 {
            let glyph = manager.glyphIndexForCharacter(at: max(0, min(index, (string as NSString).length - 1)))
            rect = manager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
        } else { return }
        _ = container
        let lineMid = rect.midY + textContainerOrigin.y
        guard typewriterLine != lineMid || !animated else { return }
        typewriterLine = lineMid
        let target = NSPoint(x: clip.bounds.minX, y: lineMid - clip.bounds.height / 2)
        guard abs(target.y - clip.bounds.minY) > 0.5 else { return }
        if animated && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.12
                context.timingFunction = CAMediaTimingFunction(name: .easeOut)
                clip.animator().setBoundsOrigin(target)
            }
        } else {
            clip.setBoundsOrigin(target)
        }
        enclosingScrollView?.reflectScrolledClipView(clip)
    }
    var kasterScale: CGFloat = 1
    /// How type is set: Kaster's card look, or Exposition's long-form rhythm.
    var typography = EditorTypography.card
    private var originalFrontmatterAttributes: [(NSRange, [NSAttributedString.Key: Any])] = []

    static func frontmatterRange(in text: String) -> NSRange? { frontmatterInfo(in: text)?.range }

    static func frontmatterInfo(in text: String) -> (range: NSRange, isCardify: Bool)? {
        let source = text as NSString
        guard source.length > 0 else { return nil }
        func lineContent(_ range: NSRange) -> String {
            var end = NSMaxRange(range)
            while end > range.location && [10, 13].contains(Int(source.character(at: end - 1))) { end -= 1 }
            return source.substring(with: NSRange(location: range.location, length: end - range.location))
        }
        let first = source.lineRange(for: NSRange(location: 0, length: 0))
        var opening = lineContent(first)
        if opening.hasPrefix("\u{feff}") { opening.removeFirst() }
        guard CardSyntax.isFrontmatterOpening(opening) else { return nil }
        let mapping = try! NSRegularExpression(pattern: #"^([\p{L}_][\p{L}\p{N}_. -]*|'(?:[^']|'')*'|"(?:[^"\\]|\\.)*")[ \t]*:[ \t]*(.*)$"#)
        var at = NSMaxRange(first)
        var hasMapping = false
        var hasCardifyMarker = false
        var allowsNested = false
        while at < source.length {
            let line = source.lineRange(for: NSRange(location: at, length: 0))
            let content = lineContent(line)
            if CardSyntax.isFrontmatterClosing(content) { return hasMapping ? (NSRange(location: 0, length: NSMaxRange(line)), hasCardifyMarker) : nil }
            let trimmed = content.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty || trimmed.hasPrefix("#") { at = NSMaxRange(line); continue }
            if content.hasPrefix(" ") || content.hasPrefix("\t") {
                guard hasMapping && allowsNested else { return nil }
            } else if content.hasPrefix("- ") || content == "-" {
                // YAML block sequences may be unindented after `tags:`.
                guard hasMapping && allowsNested else { return nil }
            } else {
                let value = content as NSString
                guard let match = mapping.firstMatch(in: content, range: NSRange(location: 0, length: value.length)) else { return nil }
                let key = value.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespaces).lowercased()
                let raw = value.substring(with: match.range(at: 2)).trimmingCharacters(in: .whitespaces)
                hasMapping = true
                hasCardifyMarker = hasCardifyMarker || key == "card_id" || key == "cardify_index" || key == "uid" || key == "order" || key == "orientation" || key == "kaster_filename"
                allowsNested = raw.isEmpty || raw.hasPrefix("#") || raw == "|" || raw == "|-" || raw == "|+" || raw == ">" || raw == ">-" || raw == ">+"
            }
            at = NSMaxRange(line)
        }
        return nil
    }

    func setFrontmatterHidden(_ hidden: Bool) {
        guard hidden != wantsHiddenFrontmatter || (hidden && hiddenFrontmatterRange == nil) else { return }
        wantsHiddenFrontmatter = hidden
        if hidden { hideFrontmatterIfPossible() } else { restoreFrontmatterAttributes() }
    }

    private func hideFrontmatterIfPossible() {
        guard wantsHiddenFrontmatter, hiddenFrontmatterRange == nil,
              let storage = textStorage, let range = Self.frontmatterRange(in: string), range.length > 0 else { return }
        let selection = selectedRange()
        var saved: [(NSRange, [NSAttributedString.Key: Any])] = []
        storage.enumerateAttributes(in: range, options: []) { attrs, effective, _ in saved.append((effective, attrs)) }
        let paragraph = NSMutableParagraphStyle()
        paragraph.minimumLineHeight = 0.1; paragraph.maximumLineHeight = 0.1; paragraph.lineSpacing = 0
        hiddenFrontmatterRange = range; originalFrontmatterAttributes = saved
        storage.beginEditing()
        storage.addAttributes([.font: NSFont.systemFont(ofSize: 0.1), .foregroundColor: NSColor.clear, .paragraphStyle: paragraph], range: range)
        storage.endEditing()
        if selectedRange() != selection { setSelectedRange(selection) }
        needsDisplay = true
    }

    private func restoreFrontmatterAttributes() {
        guard hiddenFrontmatterRange != nil, let storage = textStorage else { hiddenFrontmatterRange = nil; originalFrontmatterAttributes = []; return }
        let selection = selectedRange()
        storage.beginEditing()
        for (range, attributes) in originalFrontmatterAttributes where NSMaxRange(range) <= storage.length {
            storage.setAttributes(attributes, range: range)
        }
        storage.endEditing()
        hiddenFrontmatterRange = nil; originalFrontmatterAttributes = []
        if selectedRange() != selection, NSMaxRange(selection) <= storage.length { setSelectedRange(selection) }
        needsDisplay = true
    }

    // Select the editable document body when metadata is concealed. Selecting
    // the invisible header too would make Delete, Cut, and replacement fail
    // the metadata protection check below.
    override func selectAll(_ sender: Any?) {
        guard let hidden = hiddenFrontmatterRange else { super.selectAll(sender); return }
        let start = NSMaxRange(hidden)
        setSelectedRange(NSRange(location: start, length: (string as NSString).length - start))
    }

    enum SelectionFormat {
        case bold, italic, heading, heading2, heading3, bullet, task, link, highlight, code, math
        case underline, strike, superscript, subscriptText, smallCaps, numbered, quote, codeBlock, blockMath, webLink, footnote
        /// Markers wrapped around the selection, for formats that wrap it.
        var wrap: (prefix: String, suffix: String)? {
            switch self {
            case .bold: return ("**", "**")
            case .italic: return ("*", "*")
            case .highlight: return ("==", "==")
            case .code: return ("`", "`")
            case .math: return ("$", "$")
            case .link: return ("[[", "]]")
            case .underline: return ("<u>", "</u>")
            case .strike: return ("~~", "~~")
            case .superscript: return ("<sup>", "</sup>")
            case .subscriptText: return ("<sub>", "</sub>")
            case .smallCaps: return ("<sc>", "</sc>")
            default: return nil
            }
        }
    }

    // One replacement keeps each toolbar action as an ordinary text edit, so
    // AppKit's undo and UTF-16 selections continue to work as they do while typing.
    @discardableResult func formatSelection(_ format: SelectionFormat, range: NSRange, expectedText: Data) -> Bool {
        let source = string as NSString
        guard !hasMarkedText(), range.location != NSNotFound, range.length > 0,
              NSMaxRange(range) <= source.length, selectedRange() == range,
              Data(string.utf8) == expectedText else { return false }
        if let metadata = Self.frontmatterRange(in: string), NSIntersectionRange(metadata, range).length > 0 { return false }
        let selected = source.substring(with: range)
        var replaceRange = range
        var replacement = ""
        var nextSelection = range
        switch format {
        case .bold, .italic, .link, .highlight, .code, .math, .underline, .strike, .superscript, .subscriptText, .smallCaps:
            let (prefix, suffix) = format.wrap!
            if format == .link && selected.contains(where: { "[]\r\n".contains($0) }) { return false }
            let before = (prefix as NSString).length, after = (suffix as NSString).length
            if range.location >= before, NSMaxRange(range) + after <= source.length,
               source.substring(with: NSRange(location: range.location - before, length: before)) == prefix,
               source.substring(with: NSRange(location: NSMaxRange(range), length: after)) == suffix {
                replaceRange = NSRange(location: range.location - before, length: before + range.length + after)
                replacement = selected
                nextSelection = NSRange(location: replaceRange.location, length: range.length)
            } else {
                replacement = prefix + selected + suffix
                nextSelection = NSRange(location: range.location + before, length: range.length)
            }
        case .webLink:
            // [selection](https://) with the address selected, ready to paste over.
            if selected.contains(where: { "\r\n".contains($0) }) { return false }
            let isAddress = selected.hasPrefix("http://") || selected.hasPrefix("https://")
            let label = selected.replacingOccurrences(of: "[", with: "\\[").replacingOccurrences(of: "]", with: "\\]")
            replacement = "[\(label)](\(isAddress ? selected : "https://"))"
            let addressStart = range.location + (label as NSString).length + 3
            nextSelection = NSRange(location: addressStart, length: isAddress ? (selected as NSString).length : 8)
        case .footnote:
            // A typed footnote: the next free number after the selection, its definition at the end.
            let used = (try! NSRegularExpression(pattern: #"\[\^(\d+)\]"#)).matches(in: string, range: NSRange(location: 0, length: source.length))
                .compactMap { Int(source.substring(with: $0.range(at: 1))) }
            let label = "[^\((used.max() ?? 0) + 1)]"
            replaceRange = NSRange(location: NSMaxRange(range), length: source.length - NSMaxRange(range))
            let tail = source.substring(with: replaceRange)
            replacement = label + tail + (tail.hasSuffix("\n") || tail.isEmpty && string.hasSuffix("\n") ? "" : "\n") + "\n" + label + ": "
            nextSelection = NSRange(location: replaceRange.location + (replacement as NSString).length, length: 0)
        case .codeBlock, .blockMath, .quote, .numbered:
            let first = source.lineRange(for: NSRange(location: range.location, length: 0))
            let last = source.lineRange(for: NSRange(location: NSMaxRange(range) - 1, length: 0))
            replaceRange = NSRange(location: first.location, length: NSMaxRange(last) - first.location)
            if let metadata = Self.frontmatterRange(in: string), NSIntersectionRange(metadata, replaceRange).length > 0 { return false }
            let block = source.substring(with: replaceRange)
            let ending = block.hasSuffix("\n") ? "\n" : ""
            var lines = (ending.isEmpty ? block : String(block.dropLast())).components(separatedBy: "\n")
            switch format {
            case .codeBlock, .blockMath:
                let fence = format == .codeBlock ? "```" : "$$"
                if lines.count >= 2, lines.first?.trimmingCharacters(in: .whitespaces).hasPrefix(fence) == true, lines.last?.trimmingCharacters(in: .whitespaces) == fence {
                    lines = Array(lines.dropFirst().dropLast())
                } else {
                    lines = [fence] + lines + [fence]
                }
            case .quote:
                let nonblank = lines.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
                if !nonblank.isEmpty && nonblank.allSatisfy({ $0.hasPrefix(">") }) {
                    lines = lines.map { $0.hasPrefix("> ") ? String($0.dropFirst(2)) : $0.hasPrefix(">") ? String($0.dropFirst()) : $0 }
                } else {
                    lines = lines.map { $0.trimmingCharacters(in: .whitespaces).isEmpty ? $0 : "> " + $0 }
                }
            default: // numbered
                let numberPattern = try! NSRegularExpression(pattern: #"^([ \t]*)\d+[.)][ \t]+"#)
                let bulletPattern = try! NSRegularExpression(pattern: #"^([ \t]*)[-+*][ \t]+(?!\[[ xX]\])"#)
                func matches(_ pattern: NSRegularExpression, _ line: String) -> NSTextCheckingResult? { pattern.firstMatch(in: line, range: NSRange(location: 0, length: (line as NSString).length)) }
                let nonblank = lines.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
                guard !nonblank.isEmpty else { return false }
                if nonblank.allSatisfy({ matches(numberPattern, $0) != nil }) {
                    lines = lines.map { line in matches(numberPattern, line).map { (line as NSString).replacingCharacters(in: $0.range, with: (line as NSString).substring(with: $0.range(at: 1))) } ?? line }
                } else {
                    var number = 0
                    lines = lines.map { line in
                        guard !line.trimmingCharacters(in: .whitespaces).isEmpty else { return line }
                        number += 1
                        let ns = line as NSString
                        if let match = matches(numberPattern, line) ?? matches(bulletPattern, line) {
                            return ns.substring(with: match.range(at: 1)) + "\(number). " + ns.substring(from: NSMaxRange(match.range))
                        }
                        let indent = String(line.prefix { $0 == " " || $0 == "\t" })
                        return indent + "\(number). " + line.dropFirst(indent.count)
                    }
                }
            }
            replacement = lines.joined(separator: "\n") + ending
            nextSelection = NSRange(location: replaceRange.location, length: (replacement as NSString).length - (ending as NSString).length)
        case .heading, .heading2, .heading3, .bullet, .task:
            let isHeading = format == .heading || format == .heading2 || format == .heading3
            let hashes = format == .heading3 ? "### " : format == .heading2 ? "## " : "# "
            func strippedHeading(_ body: String) -> String { body.replacingOccurrences(of: "^#{1,6} ", with: "", options: .regularExpression) }
            let first = source.lineRange(for: NSRange(location: range.location, length: 0))
            let last = source.lineRange(for: NSRange(location: NSMaxRange(range) - 1, length: 0))
            replaceRange = NSRange(location: first.location, length: NSMaxRange(last) - first.location)
            if let metadata = Self.frontmatterRange(in: string), NSIntersectionRange(metadata, replaceRange).length > 0 { return false }
            let full = source.substring(with: replaceRange) as NSString
            var lines: [(String, String)] = []
            var offset = 0
            while offset < full.length {
                let line = full.lineRange(for: NSRange(location: offset, length: 0))
                var end = NSMaxRange(line)
                while end > line.location && [10, 13].contains(Int(full.character(at: end - 1))) { end -= 1 }
                lines.append((full.substring(with: NSRange(location: line.location, length: end - line.location)),
                              full.substring(with: NSRange(location: end, length: NSMaxRange(line) - end))))
                offset = NSMaxRange(line)
            }
            let nonblank = lines.map(\.0).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            guard !nonblank.isEmpty else { return false }
            let listPattern = try! NSRegularExpression(pattern: #"^([ \t]*)([-+*])([ \t]+)(?:\[([ xX])\]([ \t]+|$))?"#)
            func parts(_ line: String) -> (indent: String, bullet: String?, task: Bool, body: String) {
                let value = line as NSString
                if let match = listPattern.firstMatch(in: line, range: NSRange(location: 0, length: value.length)) {
                    return (value.substring(with: match.range(at: 1)), value.substring(with: match.range(at: 2)) + value.substring(with: match.range(at: 3)),
                            match.range(at: 4).location != NSNotFound, value.substring(from: NSMaxRange(match.range)))
                }
                let indent = String(line.prefix { $0 == " " || $0 == "\t" })
                return (indent, nil, false, String(line.dropFirst(indent.count)))
            }
            // Replacing a list marker with a heading would discard task state.
            // Leave list lines untouched until their list formatting is removed.
            if isHeading && nonblank.contains(where: { parts($0).bullet != nil }) { return false }
            let remove: Bool
            // Applying the same level again removes it; another level replaces it (## → #).
            if isHeading { remove = nonblank.allSatisfy { parts($0).body.hasPrefix(hashes) } }
            else if format == .bullet { remove = nonblank.allSatisfy { parts($0).bullet != nil && !parts($0).task } }
            else { remove = nonblank.allSatisfy { parts($0).task } }
            replacement = lines.map { line, ending in
                guard !line.trimmingCharacters(in: .whitespaces).isEmpty else { return line + ending }
                let item = parts(line)
                if isHeading {
                    if remove { return item.indent + strippedHeading(item.body) + ending }
                    return item.indent + hashes + strippedHeading(item.body) + ending
                }
                if format == .bullet {
                    if remove { return item.indent + item.body + ending }
                    return item.indent + (item.bullet ?? "- ") + item.body + ending
                }
                if remove { return item.indent + (item.bullet ?? "- ") + item.body + ending }
                if item.task { return line + ending }
                return item.indent + (item.bullet ?? "- ") + "[ ] " + item.body + ending
            }.joined()
            nextSelection = NSRange(location: replaceRange.location, length: (replacement as NSString).length)
        }
        let original = Data(string.utf8)
        breakUndoCoalescing()
        insertText(replacement, replacementRange: replaceRange)
        guard Data(string.utf8) != original else { return false }
        setSelectedRange(nextSelection)
        breakUndoCoalescing()
        window?.makeFirstResponder(self)
        return true
    }

    override func shouldChangeText(in affectedCharRange: NSRange, replacementString: String?) -> Bool {
        if let hidden = hiddenFrontmatterRange, affectedCharRange.location < NSMaxRange(hidden) {
            if undoManager?.isUndoing == true || undoManager?.isRedoing == true {
                // Undoing a previously visible metadata edit is still allowed;
                // restore its normal attributes before AppKit applies it.
                restoreFrontmatterAttributes()
            } else {
                return false
            }
        }
        let allowed = super.shouldChangeText(in: affectedCharRange, replacementString: replacementString)
        if allowed { recordStyleEdit(affectedCharRange, replacementString) }
        return allowed
    }

    // MARK: Wrapping a selection (as Obsidian does)

    /// Typing an opening bracket, quote or Markdown mark with text selected wraps the selection
    /// and keeps it selected, so typing it again doubles it: [[link]], **bold**, ==highlight==.
    static let wrapPairs: [String: String] = ["[": "]", "(": ")", "{": "}", "\"": "\"", "`": "`",
                                              "*": "*", "_": "_", "~": "~", "=": "=", "$": "$"]

    override func insertText(_ string: Any, replacementRange: NSRange) {
        let typed = (string as? String) ?? (string as? NSAttributedString)?.string
        let selection = selectedRange()
        if let typed, !hasMarkedText(), selection.length > 0,
           replacementRange.location == NSNotFound || replacementRange == selection,
           let wrapped = Self.wrap(in: self.string, selection: selection, with: typed) {
            breakUndoCoalescing()
            super.insertText(wrapped.text, replacementRange: selection)
            setSelectedRange(wrapped.selection)
            breakUndoCoalescing()
            return
        }
        super.insertText(string, replacementRange: replacementRange)
    }

    /// The selection wrapped by `opening` and its partner, and where the selected text ends up.
    static func wrap(in text: String, selection: NSRange, with opening: String) -> (text: String, selection: NSRange)? {
        let source = text as NSString
        guard let closing = wrapPairs[opening], selection.length > 0, NSMaxRange(selection) <= source.length else { return nil }
        let open = opening as NSString
        return (opening + source.substring(with: selection) + closing, NSRange(location: selection.location + open.length, length: selection.length))
    }

    // MARK: Tab and Shift-Tab nest list items

    override func insertTab(_ sender: Any?) {
        if !hasMarkedText(), nestListItems(deeper: true) { return }
        super.insertTab(sender)
    }
    override func insertBacktab(_ sender: Any?) {
        if !hasMarkedText(), nestListItems(deeper: false) { return }
        super.insertBacktab(sender)
    }

    /// Indents (or outdents) the list items on the selected lines one level, as one undoable edit.
    /// False when the selection isn't on list items (Tab then types a tab as usual).
    func nestListItems(deeper: Bool) -> Bool {
        let source = string as NSString
        guard let change = Self.nestedList(in: string, selection: selectedRange(), deeper: deeper) else { return false }
        let before = selectedRange()
        breakUndoCoalescing()
        insertText(change.text, replacementRange: change.range)   // one undoable edit
        breakUndoCoalescing()
        // Keep the cursor on the same text as it moves with the indent.
        let delta = (change.text as NSString).length - change.range.length
        let location = max(change.range.location, before.location + change.firstDelta)
        setSelectedRange(NSRange(location: min(location, (string as NSString).length), length: before.length == 0 ? 0 : max(0, before.length + delta - change.firstDelta)))
        _ = source
        return true
    }

    /// The edit that nests the list items on the selected lines: a deeper item lines up with its
    /// parent's text (Markdown's rule, so the nesting also prints); numbered items take the next
    /// number at their new level. Nil when the selection isn't on list items.
    static func nestedList(in text: String, selection: NSRange, deeper: Bool) -> (range: NSRange, text: String, firstDelta: Int)? {
        let source = text as NSString
        guard selection.location != NSNotFound, selection.location <= source.length else { return nil }
        let item = try! NSRegularExpression(pattern: #"^([ \t]*)([-+*]|(\d+)([.)]))([ \t]+)"#)
        struct Line { let range: NSRange; let indent: Int; let indentText: String; let marker: String; let number: Int?; let delimiter: String; let gap: String; let body: String }
        func parse(_ range: NSRange) -> Line? {
            var content = range
            while content.length > 0, [10, 13].contains(Int(source.character(at: NSMaxRange(content) - 1))) { content.length -= 1 }
            let line = source.substring(with: content)
            guard let m = item.firstMatch(in: line, range: NSRange(location: 0, length: (line as NSString).length)) else { return nil }
            let ns = line as NSString
            let indentText = ns.substring(with: m.range(at: 1))
            let width = indentText.reduce(0) { $0 + ($1 == "\t" ? 4 : 1) }
            let number = m.range(at: 3).location != NSNotFound ? Int(ns.substring(with: m.range(at: 3))) : nil
            return Line(range: content, indent: width, indentText: indentText, marker: ns.substring(with: m.range(at: 2)), number: number,
                        delimiter: m.range(at: 4).location != NSNotFound ? ns.substring(with: m.range(at: 4)) : "",
                        gap: ns.substring(with: m.range(at: 5)), body: ns.substring(from: NSMaxRange(m.range)))
        }
        // Every list line above the selection, nearest first, to find parents and siblings.
        func itemsAbove(_ location: Int) -> [Line] {
            var result: [Line] = []
            var cursor = location
            while cursor > 0 {
                let range = source.lineRange(for: NSRange(location: cursor - 1, length: 0))
                if let line = parse(range) { result.append(line) }
                else if source.substring(with: range).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false { break }
                cursor = range.location
                if result.count > 400 { break }
            }
            return result
        }
        let first = source.lineRange(for: NSRange(location: selection.location, length: 0))
        let endLocation = selection.length > 0 ? NSMaxRange(selection) - 1 : selection.location
        let last = source.lineRange(for: NSRange(location: max(selection.location, endLocation), length: 0))
        var lines: [NSRange] = []
        var cursor = first.location
        while cursor < NSMaxRange(last) || (cursor == first.location && lines.isEmpty) {
            let range = source.lineRange(for: NSRange(location: cursor, length: 0))
            lines.append(range)
            if NSMaxRange(range) <= cursor { break }
            cursor = NSMaxRange(range)
            if cursor >= source.length { break }
        }
        let parsed = lines.compactMap(parse)
        guard let lead = parsed.first, parsed.count == lines.filter({ !source.substring(with: $0).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }).count else { return nil }
        let above = itemsAbove(lead.range.location)
        // The lead item's new indent; the others in the selection move by the same amount.
        let target: Int
        if deeper {
            guard let parent = above.first(where: { $0.indent <= lead.indent }) else { return nil }
            target = parent.indent + (parent.marker as NSString).length + (parent.gap as NSString).length
            guard target > lead.indent else { return nil }
        } else {
            guard lead.indent > 0 else { return nil }
            target = above.first(where: { $0.indent < lead.indent })?.indent ?? 0
        }
        let shift = target - lead.indent
        var output = ""
        var firstDelta = 0
        // Numbers continue from the item above at the same level (or start at 1).
        var numbers: [Int: Int] = [:]
        for line in above.reversed() { if let n = line.number { numbers[line.indent] = n } }
        for (index, range) in lines.enumerated() {
            let original = source.substring(with: range)
            guard let line = parse(range) else { output += original; continue }
            let ending = source.substring(with: NSRange(location: NSMaxRange(line.range), length: NSMaxRange(range) - NSMaxRange(line.range)))
            let indent = max(0, line.indent + shift)
            var marker = line.marker
            if let _ = line.number {
                let next = (numbers.filter { $0.key == indent }.first?.value ?? 0) + 1
                numbers[indent] = next
                // Deeper levels restart below this one.
                for key in numbers.keys where key > indent { numbers.removeValue(forKey: key) }
                marker = "\(next)\(line.delimiter)"
            }
            let rebuilt = String(repeating: " ", count: indent) + marker + line.gap + line.body + ending
            if index == 0 { firstDelta = (rebuilt as NSString).length - (original as NSString).length }
            output += rebuilt
        }
        let whole = NSRange(location: first.location, length: NSMaxRange(lines.last!) - first.location)
        return (whole, output, firstDelta)
    }

    override func didChangeText() {
        super.didChangeText()
        updateCaret()
        if wantsHiddenFrontmatter && hiddenFrontmatterRange == nil { hideFrontmatterIfPossible() }
    }

    // List continuation operates on the actual UTF-16 source, including CRLF.
    // It continues bullet, task and numbered lists ("1." / "1)") outside fenced
    // code; a numbered item continues with the next number, keeping zero padding.
    static func listNewline(in text: String, selection: NSRange) -> (NSRange, String)? {
        let source = text as NSString
        guard selection.length == 0, selection.location != NSNotFound, selection.location <= source.length else { return nil }
        if let metadata = frontmatterRange(in: text), selection.location < NSMaxRange(metadata) { return nil }
        let probe = selection.location == source.length && source.length > 0 ? source.length - 1 : selection.location
        let line = source.lineRange(for: NSRange(location: probe, length: 0))
        // A caret immediately after a newline is on the following empty line.
        if selection.location == NSMaxRange(line) && selection.location > line.location && [10, 13].contains(Int(source.character(at: selection.location - 1))) { return nil }
        var contentEnd = NSMaxRange(line)
        while contentEnd > line.location && [10, 13].contains(Int(source.character(at: contentEnd - 1))) { contentEnd -= 1 }
        guard selection.location <= contentEnd else { return nil }
        let before = source.substring(with: NSRange(location: 0, length: line.location))
        var fence: (Character, Int)?
        for previous in before.components(separatedBy: .newlines) {
            let trimmed = previous.drop(while: { $0 == " " })
            guard previous.count - trimmed.count <= 3, let mark = trimmed.first, mark == "`" || mark == "~" else { continue }
            let count = trimmed.prefix(while: { $0 == mark }).count
            guard count >= 3 else { continue }
            if let open = fence {
                if open.0 == mark && count >= open.1 && trimmed.dropFirst(count).trimmingCharacters(in: .whitespaces).isEmpty { fence = nil }
            } else { fence = (mark, count) }
        }
        guard fence == nil else { return nil }
        let contentRange = NSRange(location: line.location, length: contentEnd - line.location)
        let content = source.substring(with: contentRange)
        // CommonMark caps an ordered-list number at nine digits.
        let pattern = try! NSRegularExpression(pattern: #"^([ \t]*)([-+*]|[0-9]{1,9}[.)])([ \t]+)(?:\[([ xX])\]([ \t]+|$))?"#)
        guard let match = pattern.firstMatch(in: content, range: NSRange(location: 0, length: (content as NSString).length)),
              selection.location >= line.location + NSMaxRange(match.range) else { return nil }
        let s = content as NSString
        let remainder = s.substring(from: NSMaxRange(match.range))
        if remainder.trimmingCharacters(in: .whitespaces).isEmpty { return (contentRange, "") }
        let indent = s.substring(with: match.range(at: 1)), spacing = s.substring(with: match.range(at: 3))
        var bullet = s.substring(with: match.range(at: 2))
        if let delimiter = bullet.last, delimiter == "." || delimiter == ")" {
            let digits = bullet.dropLast()
            let next = String((Int(digits) ?? 0) + 1)
            bullet = String(repeating: "0", count: max(0, digits.count - next.count)) + next + String(delimiter)
        }
        let task = match.range(at: 4).location != NSNotFound
        let suffix = task ? "[ ] " : ""
        var newline = NSMaxRange(line) > contentEnd ? source.substring(with: NSRange(location: contentEnd, length: NSMaxRange(line) - contentEnd)) : ""
        if newline.isEmpty {
            let all = text as NSString
            var i = 0
            while i < all.length {
                let c = all.character(at: i)
                if c == 13 { newline = i + 1 < all.length && all.character(at: i + 1) == 10 ? "\r\n" : "\r"; break }
                if c == 10 { newline = "\n"; break }
                i += 1
            }
        }
        if newline.isEmpty { newline = "\n" }
        return (selection, newline + indent + bullet + spacing + suffix)
    }

    override func insertNewline(_ sender: Any?) {
        if let (range, replacement) = Self.listNewline(in: string, selection: selectedRange()) {
            insertText(replacement, replacementRange: range)
        } else {
            super.insertNewline(sender)
        }
    }

    // Dragging a Markdown bullet moves its whole indented branch. Keeping the
    // edit inside the text view preserves the source, autosave and native undo.
    static func bulletMove(in text: String, from sourceLocation: Int, to targetLocation: Int, after: Bool) -> (NSRange, String)? {
        let value = text as NSString
        struct Line { let range: NSRange; let content: String; let ending: String; let indent: Int; let isBullet: Bool }
        let pattern = try! NSRegularExpression(pattern: #"^([ \t]*)([-+*])([ \t]+)"#)
        var lines: [Line] = []
        var offset = 0
        var inFence = false
        while offset < value.length {
            let range = value.lineRange(for: NSRange(location: offset, length: 0))
            var end = NSMaxRange(range)
            while end > range.location && [10, 13].contains(Int(value.character(at: end - 1))) { end -= 1 }
            let content = value.substring(with: NSRange(location: range.location, length: end - range.location))
            let trimmed = content.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") { inFence.toggle() }
            let match = inFence ? nil : pattern.firstMatch(in: content, range: NSRange(location: 0, length: (content as NSString).length))
            let indent = match.map { (content as NSString).substring(with: $0.range(at: 1)).reduce(0) { $0 + ($1 == "\t" ? 4 : 1) } } ?? 0
            lines.append(Line(range: range, content: content,
                              ending: value.substring(with: NSRange(location: end, length: NSMaxRange(range) - end)),
                              indent: indent, isBullet: match != nil))
            offset = NSMaxRange(range)
        }
        guard let source = lines.firstIndex(where: { $0.range.location == sourceLocation && $0.isBullet }),
              let target = lines.firstIndex(where: { $0.range.location == targetLocation && $0.isBullet }),
              source != target, lines[source].indent == lines[target].indent else { return nil }
        if let metadata = frontmatterRange(in: text), sourceLocation < NSMaxRange(metadata) || targetLocation < NSMaxRange(metadata) { return nil }
        var end = source + 1
        while end < lines.count && lines[end].isBullet && lines[end].indent > lines[source].indent { end += 1 }
        guard target < source || target >= end else { return nil }
        // Reordering stays within the same uninterrupted list. This avoids
        // pulling a bullet across unrelated prose or another list.
        var targetEnd = target + 1
        while targetEnd < lines.count && lines[targetEnd].isBullet && lines[targetEnd].indent > lines[target].indent { targetEnd += 1 }
        let first = min(source, target), last = max(end, targetEnd)
        guard (first..<last).allSatisfy({ lines[$0].isBullet }) else { return nil }
        var content = Array(lines[first..<last].map(\.content))
        let endings = lines[first..<last].map(\.ending)
        let branch = Array(content[(source - first)..<(end - first)])
        content.removeSubrange((source - first)..<(end - first))
        let insertion = (after ? targetEnd : target) - first - (source < target ? branch.count : 0)
        content.insert(contentsOf: branch, at: insertion)
        let range = NSRange(location: lines[first].range.location, length: NSMaxRange(lines[last - 1].range) - lines[first].range.location)
        let replacement = zip(content, endings).map { $0.0 + $0.1 }.joined()
        return replacement == value.substring(with: range) ? nil : (range, replacement)
    }

    private func bulletLocation(at event: NSEvent) -> Int? {
        guard let manager = layoutManager, let container = textContainer, manager.numberOfGlyphs > 0 else { return nil }
        var point = convert(event.locationInWindow, from: nil)
        point.x -= textContainerOrigin.x; point.y -= textContainerOrigin.y
        let glyph = manager.glyphIndex(for: point, in: container)
        guard glyph < manager.numberOfGlyphs,
              manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container).contains(point) else { return nil }
        let location = manager.characterIndexForGlyph(at: glyph)
        let value = string as NSString
        let line = value.lineRange(for: NSRange(location: location, length: 0))
        let content = value.substring(with: line) as NSString
        let pattern = try! NSRegularExpression(pattern: #"^[ \t]*[-+*](?=[ \t])"#)
        guard let match = pattern.firstMatch(in: content as String, range: NSRange(location: 0, length: content.length)),
              location == line.location + NSMaxRange(match.range) - 1,
              Self.frontmatterRange(in: string).map({ location >= NSMaxRange($0) }) ?? true else { return nil }
        return line.location
    }

    override func mouseDragged(with event: NSEvent) {
        guard let pending = pendingBulletDrag else { super.mouseDragged(with: event); return }
        let point = convert(event.locationInWindow, from: nil)
        guard hypot(point.x - pending.point.x, point.y - pending.point.y) > 4 else { return }
        pendingBulletDrag = nil
        let item = NSPasteboardItem()
        item.setString("\(bulletDragID.uuidString):\(pending.location)", forType: Self.bulletDragType)
        let dragging = NSDraggingItem(pasteboardWriter: item)
        let image = NSImage(size: NSSize(width: 20, height: 20))
        image.lockFocus(); NSColor.controlBackgroundColor.setFill(); NSRect(x: 0, y: 0, width: 20, height: 20).fill(); NSColor.labelColor.setFill(); NSRect(x: 8, y: 8, width: 4, height: 4).fill(); image.unlockFocus()
        dragging.setDraggingFrame(NSRect(origin: pending.point, size: image.size), contents: image)
        beginDraggingSession(with: [dragging], event: event, source: self)
    }

    override func mouseUp(with event: NSEvent) {
        if let pending = pendingBulletDrag {
            pendingBulletDrag = nil
            setSelectedRange(NSRange(location: pending.location, length: 0))
            window?.makeFirstResponder(self)
            return
        }
        super.mouseUp(with: event)
    }

    private func bulletDragInfo(_ sender: NSDraggingInfo) -> (Int, Int, Bool)? {
        guard let raw = sender.draggingPasteboard.string(forType: Self.bulletDragType),
              raw.hasPrefix(bulletDragID.uuidString + ":"),
              let source = Int(raw.dropFirst(bulletDragID.uuidString.count + 1)),
              let manager = layoutManager, let container = textContainer, manager.numberOfGlyphs > 0 else { return nil }
        var point = convert(sender.draggingLocation, from: nil)
        point.x -= textContainerOrigin.x; point.y -= textContainerOrigin.y
        let glyph = manager.glyphIndex(for: point, in: container)
        guard glyph < manager.numberOfGlyphs else { return nil }
        let location = manager.characterIndexForGlyph(at: glyph)
        let target = (string as NSString).lineRange(for: NSRange(location: location, length: 0))
        let rect = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
        return (source, target.location, point.y > rect.midY)
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        if let (source, target, after) = bulletDragInfo(sender) { return Self.bulletMove(in: string, from: source, to: target, after: after) == nil ? [] : .move }
        if droppedFiles(sender) != nil { _ = super.draggingEntered(sender); return dropFiles == nil ? [] : .move }
        return super.draggingEntered(sender)
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        if let (source, target, after) = bulletDragInfo(sender) { return Self.bulletMove(in: string, from: source, to: target, after: after) == nil ? [] : .move }
        // Keep the insertion caret following the pointer, but never type the file path in.
        if droppedFiles(sender) != nil { _ = super.draggingUpdated(sender); return dropFiles == nil ? [] : .move }
        return super.draggingUpdated(sender)
    }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        if let urls = droppedFiles(sender) {
            guard let dropFiles else { return false }
            let index = characterIndexForInsertion(at: convert(sender.draggingLocation, from: nil))
            breakUndoCoalescing()
            defer { breakUndoCoalescing() }
            return dropFiles(urls, index)
        }
        guard let (source, target, after) = bulletDragInfo(sender) else { return super.performDragOperation(sender) }
        guard let (range, replacement) = Self.bulletMove(in: string, from: source, to: target, after: after) else { return false }
        breakUndoCoalescing()
        insertText(replacement, replacementRange: range)
        breakUndoCoalescing()
        window?.makeFirstResponder(self)
        return true
    }
    override func draggingSession(_ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext) -> NSDragOperation { .move }
    override var undoManager: UndoManager? { textUndoManager }
    @objc func undo(_ sender: Any?) { if textUndoManager.canUndo { textUndoManager.undo() } }
    @objc func redo(_ sender: Any?) { if textUndoManager.canRedo { textUndoManager.redo() } }
    override func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if menuItem.action == #selector(undo(_:)) { return textUndoManager.canUndo }
        if menuItem.action == #selector(redo(_:)) { return textUndoManager.canRedo }
        return super.validateMenuItem(menuItem)
    }
    override func validateUserInterfaceItem(_ item: NSValidatedUserInterfaceItem) -> Bool {
        if item.action == #selector(undo(_:)) { return textUndoManager.canUndo }
        if item.action == #selector(redo(_:)) { return textUndoManager.canRedo }
        return super.validateUserInterfaceItem(item)
    }

    // Text supplied by a different draft or another control invalidates the
    // ranges and targets captured by previous AppKit text undo operations.
    func replaceEditorText(_ text: String) {
        guard string != text else { return }
        let selection = selectedRange()
        var bodySelection: NSRange?
        // Autosave can add naming metadata above the text the user is still editing.
        if let newHeader = Self.frontmatterRange(in: text), KasterFrontmatter.value("kaster_filename", in: text) != nil {
            let oldStart = Self.frontmatterRange(in: string).map(NSMaxRange) ?? 0
            let newStart = NSMaxRange(newHeader)
            if oldStart != newStart, selection.location >= oldStart,
               (string as NSString).substring(from: oldStart) == (text as NSString).substring(from: newStart) {
                bodySelection = NSRange(location: selection.location - oldStart + newStart, length: selection.length)
            }
        }
        restoreFrontmatterAttributes()
        breakUndoCoalescing()
        textUndoManager.removeAllActions()
        invalidateStyleEdits()
        string = text
        hideFrontmatterIfPossible()
        if let bodySelection { setSelectedRange(bodySelection) }
    }
    func discardEditorUndo() {
        breakUndoCoalescing()
        textUndoManager.removeAllActions()
    }

    var handleCompletionKey: ((NSEvent) -> Bool)?
    var handleToolbarKey: ((NSEvent) -> Bool)?
    var followLink: ((CardLinkTarget) -> Void)?
    /// True while a ⌘-clicked link is being followed: open it in a new tab.
    nonisolated(unsafe) static var followingInNewTab = false
    /// Exposition: makes a card from the selected passage (right-click ▸ Make Card from Selection).
    var makeCard: ((NSRange) -> Void)?

    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = super.menu(for: event)
        let selection = selectedRange()
        if let makeCard, selection.length > 0, let menu {
            menu.insertItem(ClosureMenuItem(title: "Make Card from Selection") { makeCard(selection) }, at: 0)
            menu.insertItem(.separator(), at: 1)
        }
        return menu
    }

    /// The link under a click on a line you aren't editing (its brackets hidden): a plain click
    /// follows it, as in Bear. On the line you're editing, a click just places the cursor.
    func followableLink(at event: NSEvent) -> CardLink? {
        guard kasterLive, event.clickCount == 1, event.modifierFlags.intersection([.command, .shift, .option, .control]).isEmpty,
              let manager = layoutManager, let container = textContainer, manager.numberOfGlyphs > 0,
              FastText.same(string, kasterStyledText) else { return nil }
        var point = convert(event.locationInWindow, from: nil)
        point.x -= textContainerOrigin.x; point.y -= textContainerOrigin.y
        var fraction: CGFloat = 0
        let glyph = manager.glyphIndex(for: point, in: container, fractionOfDistanceThroughGlyph: &fraction)
        guard glyph < manager.numberOfGlyphs else { return nil }
        let location = manager.characterIndexForGlyph(at: glyph)
        guard let link = CardLinkParser.link(in: string, atUTF16: location),
              kasterRevealed.map({ NSIntersectionRange($0, link.range).length == 0 && !NSLocationInRange(link.range.location, $0) }) ?? true else { return nil }
        let glyphs = manager.glyphRange(forCharacterRange: link.range, actualCharacterRange: nil)
        guard manager.boundingRect(forGlyphRange: glyphs, in: container).contains(point) else { return nil }
        return link
    }

    override func mouseDown(with event: NSEvent) {
        if !event.modifierFlags.contains(.command), let location = bulletLocation(at: event) {
            pendingBulletDrag = (location, convert(event.locationInWindow, from: nil))
            return
        }
        if let link = followableLink(at: event), let followLink {
            followLink(link.target)
            return
        }
        // Symbols appear on the clicked line only once the click is done: revealing them while the
        // mouse is still down moves the text under it, and the release would select a letter.
        clickInProgress = true
        defer {
            clickInProgress = false
            updateMarkerVisibility()
        }
        if event.modifierFlags.contains(.command), let manager = layoutManager, let container = textContainer, manager.numberOfGlyphs > 0 {
            var point = convert(event.locationInWindow, from: nil)
            point.x -= textContainerOrigin.x; point.y -= textContainerOrigin.y
            let glyph = manager.glyphIndex(for: point, in: container)
            if glyph < manager.numberOfGlyphs,
               manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container).contains(point) {
                let location = manager.characterIndexForGlyph(at: glyph)
                if let link = CardLinkParser.link(in: string, atUTF16: location) {
                    Self.followingInNewTab = true
                    defer { Self.followingInNewTab = false }
                    followLink?(link.target)
                    return
                }
            }
        }
        super.mouseDown(with: event)
    }
    override func keyDown(with event: NSEvent) {
        if handleCompletionKey?(event) == true { return }
        if handleToolbarKey?(event) == true { return }
        super.keyDown(with: event)
    }
}


// Kept in the editor's view hierarchy: suggestions never steal the text cursor.
final class LinkCompletionState: ObservableObject {
    @Published var visible = false
    @Published var matches: [CardifyNote] = []
    @Published var selectedIndex = 0
    @Published var message = ""
    private(set) var context: LinkCompletionContext?
    private var suppressed: LinkCompletionContext?
    private var cachedFolder = ""
    private var cachedNotes: [CardifyNote] = []
    private var loading = false
    private var scanFailed = false
    private var scanToken = UUID()
    weak var view: NSTextView?

    func refresh(in view: NSTextView) {
        self.view = view
        guard view.selectedRange().length == 0,
              let found = LinkCompletionContext.find(in: view.string, caret: view.selectedRange().location) else {
            close(); suppressed = nil; return
        }
        guard found != suppressed else { visible = false; return }
        suppressed = nil
        context = found
        let defaults = UserDefaults.standard
        let preferred = defaults.string(forKey: "notesFolder") ?? ""
        let fallback = defaults.string(forKey: "saveFolder") ?? ""
        let folder = preferred.isEmpty ? fallback : preferred
        if folder != cachedFolder {
            cachedFolder = folder
            cachedNotes = []
            loading = false
            scanFailed = false
            scanToken = UUID()
            if !folder.isEmpty { loadNotes(folder: folder, token: scanToken) }
        } else if !folder.isEmpty && cachedNotes.isEmpty && !loading && !visible {
            scanToken = UUID()
            loadNotes(folder: folder, token: scanToken)
        }
        if folder.isEmpty { message = "Choose your notes folder to search." }
        else if loading { message = "Searching notes…" }
        else if scanFailed { message = "Can't read this notes folder. Choose it again." }
        else { message = "No matching notes." }
        matches = Array(cachedNotes.lazy.filter { $0.canLink && (found.query.isEmpty || $0.path.localizedStandardContains(found.query)) }.prefix(30))
        selectedIndex = min(selectedIndex, max(0, matches.count - 1))
        visible = true
    }
    private func loadNotes(folder: String, token: UUID) {
        loading = true
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let found = CardifyNoteIndex.scan(folder: URL(fileURLWithPath: folder, isDirectory: true))
            DispatchQueue.main.async { [weak self] in
                guard let self, self.scanToken == token else { return }
                self.cachedNotes = found ?? []
                self.scanFailed = found == nil
                self.loading = false
                if let view = self.view { self.refresh(in: view) }
            }
        }
    }
    func close() {
        guard visible || context != nil || loading || !cachedFolder.isEmpty else { return }
        visible = false
        context = nil
        matches = []
        selectedIndex = 0
        scanToken = UUID()
        cachedFolder = ""
        cachedNotes = []
        loading = false
        scanFailed = false
    }
    func dismiss() { suppressed = context; close() }
    func choose(_ note: CardifyNote) {
        guard let view, view.selectedRange().length == 0,
              let current = LinkCompletionContext.find(in: view.string, caret: view.selectedRange().location), current == context else { close(); return }
        close()
        view.insertText(note.wikiLink(among: cachedNotes.map(\.path)), replacementRange: current.range)
        view.window?.makeFirstResponder(view)
    }
    func chooseFolder() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true; panel.canChooseFiles = false; panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let url = panel.url else { return }
        UserDefaults.standard.set(url.path, forKey: "notesFolder")
        cachedFolder = ""; cachedNotes = []; suppressed = nil
        if let view { view.window?.makeFirstResponder(view); refresh(in: view) }
    }
    func handleKey(_ event: NSEvent) -> Bool {
        guard visible else { return false }
        switch event.keyCode {
        case 53: dismiss(); return true
        case 125: if !matches.isEmpty { selectedIndex = min(matches.count - 1, selectedIndex + 1) }; return true
        case 126: if !matches.isEmpty { selectedIndex = max(0, selectedIndex - 1) }; return true
        case 36, 48, 76:
            guard matches.indices.contains(selectedIndex) else { return false }
            choose(matches[selectedIndex]); return true
        default: return false
        }
    }
}

// Position is measured in the scroll view; no text or selection is changed
// merely by showing the toolbar.
final class SelectionToolbarState: ObservableObject {
    @Published private(set) var anchor: CGPoint?
    @Published private(set) var canLink = false
    @Published private(set) var canHeading = false
    private var range = NSRange(location: NSNotFound, length: 0)
    private var expectedText = Data()
    private var dismissedRange: NSRange?
    private var dismissedText = Data()
    weak var view: LinkCompletionTextView?

    func clear(resetDismissal: Bool = true) {
        if anchor != nil { anchor = nil }
        range = NSRange(location: NSNotFound, length: 0); view = nil
        if resetDismissal { dismissedRange = nil }
    }

    func dismiss() {
        dismissedRange = range; dismissedText = expectedText
        clear(resetDismissal: false)
    }

    func refresh(_ view: LinkCompletionTextView, in scroll: NSScrollView) {
        let selected = view.selectedRange()
        let source = view.string as NSString
        guard selected.location != NSNotFound, selected.length > 0, NSMaxRange(selected) <= source.length,
              !view.hasMarkedText(), view.window?.firstResponder === view else { clear(); return }
        let bytes = Data(view.string.utf8)
        if dismissedRange == selected && dismissedText == bytes { clear(resetDismissal: false); return }
        dismissedRange = nil
        if let metadata = LinkCompletionTextView.frontmatterRange(in: view.string), NSIntersectionRange(metadata, selected).length > 0 { clear(); return }
        self.view = view; range = selected; expectedText = bytes
        canLink = !source.substring(with: selected).contains(where: { "[]\r\n".contains($0) })
        let first = source.lineRange(for: NSRange(location: selected.location, length: 0))
        let last = source.lineRange(for: NSRange(location: NSMaxRange(selected) - 1, length: 0))
        let selectedLines = source.substring(with: NSRange(location: first.location, length: NSMaxRange(last) - first.location))
        let listPattern = try! NSRegularExpression(pattern: #"^[ \t]*[-+*][ \t]+"#, options: [.anchorsMatchLines])
        canHeading = listPattern.firstMatch(in: selectedLines, range: NSRange(location: 0, length: (selectedLines as NSString).length)) == nil
        reposition(in: scroll)
    }

    /// Wheel and momentum events only move the existing selection toolbar.
    func reposition(in scroll: NSScrollView) {
        guard let view, view.selectedRange() == range, let window = view.window, window.firstResponder === view else {
            if anchor != nil { anchor = nil }
            return
        }
        let rect = view.firstRect(forCharacterRange: NSRange(location: range.location, length: 1), actualRange: nil)
        let local = scroll.convert(window.convertFromScreen(rect), from: nil)
        let top = scroll.isFlipped ? local.minY : scroll.bounds.height - local.maxY
        let position = local.intersects(scroll.bounds) ? CGPoint(x: local.midX, y: top) : nil
        if position != anchor { anchor = position }
    }

    func apply(_ format: LinkCompletionTextView.SelectionFormat) {
        guard let view, anchor != nil else { return }
        guard view.formatSelection(format, range: range, expectedText: expectedText) else { clear(); return }
        if let scroll = view.enclosingScrollView { refresh(view, in: scroll) } else { clear() }
    }
}

// A mouse click on a formatting button must not steal the text selection
// between mouse-down and mouse-up.
final class SelectionToolbarNSButton: NSButton {
    override var acceptsFirstResponder: Bool { false }
}

struct SelectionToolbarButton: NSViewRepresentable {
    let title: String
    var symbol: String? = nil
    var font: NSFont = .systemFont(ofSize: 12)
    var attributes: [NSAttributedString.Key: Any] = [:]
    let help: String
    var enabled = true
    let action: () -> Void
    func makeCoordinator() -> Coordinator { Coordinator(action) }
    func makeNSView(context: Context) -> SelectionToolbarNSButton {
        let button = SelectionToolbarNSButton()
        button.isBordered = false
        button.target = context.coordinator
        button.action = #selector(Coordinator.buttonPressed)
        return button
    }
    func updateNSView(_ button: SelectionToolbarNSButton, context: Context) {
        context.coordinator.action = action
        button.font = font; button.toolTip = help; button.isEnabled = enabled
        // Drawn in an explicit color, so a disabled button shows dimmed rather than vanishing.
        let color: NSColor = enabled ? .labelColor : .tertiaryLabelColor
        if let symbol {
            button.title = ""; button.image = NSImage(systemSymbolName: symbol, accessibilityDescription: help)
            button.imagePosition = .imageOnly
            button.contentTintColor = color
        } else {
            button.image = nil
            let paragraph = NSMutableParagraphStyle(); paragraph.alignment = .center
            button.attributedTitle = NSAttributedString(string: title, attributes: attributes.merging([.font: font, .foregroundColor: color, .paragraphStyle: paragraph]) { _, new in new })
        }
        button.setAccessibilityLabel(help)
    }
    final class Coordinator: NSObject {
        var action: () -> Void
        init(_ action: @escaping () -> Void) { self.action = action }
        @objc func buttonPressed() { action() }
    }
}

private struct KasterAccentKey: EnvironmentKey { static let defaultValue: Color? = nil }
private struct CardTitleTableKey: EnvironmentKey {
    static let defaultValue = TypesetPreview.LinkNumberTable.none
}
extension EnvironmentValues {
    var kasterWindowAccent: Color? {
        get { self[KasterAccentKey.self] }
        set { self[KasterAccentKey.self] = newValue }
    }
    var cardTitleTable: TypesetPreview.LinkNumberTable {
        get { self[CardTitleTableKey.self] }
        set { self[CardTitleTableKey.self] = newValue }
    }
}

struct MarkdownEditor: View {
    @Environment(\.interfaceScale) private var interfaceScale
    @Environment(\.cardTitleTable) private var titleTable
    @Environment(\.kasterWindowAccent) private var windowAccent
    @Binding var text: String
    let editor: EditorState
    let onFollowLink: (CardLinkTarget) -> Void
    var live: Bool = true
    var textScale: CGFloat = 1
    var typography: EditorTypography = .card
    var onZotero: (() -> Void)? = nil
    /// Called right after each edit, before SwiftUI redraws, so the preview can start at once.
    var onEdit: (() -> Void)? = nil
    /// Typewriter mode (Settings ▸ Cards ▸ Editor): the line being typed stays centred.
    @AppStorage("kasterTypewriter") private var typewriter = false
    /// A centred text column of this width (Exposition); nil = full width.
    var columnWidth: CGFloat? = nil
    @StateObject private var completion = LinkCompletionState()
    @StateObject private var selectionToolbar = SelectionToolbarState()
    @AppStorage("hideEditorFrontmatter") private var hideFrontmatter = true
    @AppStorage("cardifyAppearance") private var appearance = ""
    @AppStorage(AppearancePreference.accentKey) private var customAccent = ""
    @State private var hiddenCustomHeader: String?
    @AppStorage(SelectionToolbarItem.key) private var toolbarStore = ""
    var body: some View {
        let metadata = LinkCompletionTextView.frontmatterInfo(in: text)
        let header = metadata.map { (text as NSString).substring(with: $0.range) }
        // A plain mapping may be prose between two horizontal rules. Keep it
        // visible until the user explicitly chooses to hide that exact block.
        let isHidden = metadata.map { $0.isCardify ? hideFrontmatter : (header != nil && header == hiddenCustomHeader) } ?? false
        return VStack(spacing: 0) {
            if let metadata, let header {
                HStack {
                    Button(isHidden ? "Show Metadata" : "Hide Metadata") {
                        if metadata.isCardify { hideFrontmatter.toggle() }
                        else { hiddenCustomHeader = isHidden ? nil : header }
                        if let view = editor.view { view.window?.makeFirstResponder(view) }
                    }
                        .font(.caption).buttonStyle(.plain)
                        .help(isHidden ? "Reveal the Markdown frontmatter for editing" : "Hide the Markdown frontmatter")
                    Spacer()
                }.padding(.horizontal, 12).padding(.vertical, 6)
                Divider()
            }
            MarkdownTextView(text: $text, editor: editor, completion: completion, selectionToolbar: selectionToolbar, hideFrontmatter: isHidden, live: live, scale: textScale * interfaceScale, typography: typography, theme: appearance + customAccent, windowAccent: windowAccent, titleTable: titleTable, onFollowLink: onFollowLink, onEdit: onEdit, typewriter: typewriter, columnWidth: columnWidth)
                .overlay(alignment: .topLeading) {
                    GeometryReader { geometry in
                        if let anchor = selectionToolbar.anchor {
                            let size = toolbarSize(width: geometry.size.width)
                            let half = size.width / 2 + 4
                            selectionToolbarView(width: geometry.size.width)
                                .position(x: min(max(anchor.x, half), max(half, geometry.size.width - half)),
                                          y: anchor.y >= size.height + 6 ? anchor.y - size.height / 2 - 2 : min(geometry.size.height - size.height / 2, anchor.y + size.height / 2 + 24))
                        }
                    }
                }
            if completion.visible {
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(completion.matches.isEmpty ? completion.message : "Link a note · ↑↓ to select · Return to insert")
                            .font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        Button("Choose Notes Folder…") { completion.chooseFolder() }
                        Button("Close") { completion.dismiss() }
                    }
                    if !completion.matches.isEmpty {
                        ScrollView {
                            VStack(alignment: .leading, spacing: 1) {
                                ForEach(Array(completion.matches.enumerated()), id: \.element.id) { index, note in
                                    Button { completion.choose(note) } label: {
                                        Text(note.path).lineLimit(1).truncationMode(.middle)
                                            .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 3).padding(.horizontal, 5)
                                            .background(index == completion.selectedIndex ? Color.accentColor.opacity(0.2) : Color.clear)
                                            .contentShape(Rectangle())
                                    }.buttonStyle(.plain)
                                }
                            }
                        }.frame(maxHeight: 130)
                    }
                }.padding(8).background(Color(nsColor: .controlBackgroundColor))
                    .overlay(Rectangle().stroke(Color.secondary.opacity(0.2)))
            }
        }
    }

    /// The buttons chosen in Settings ▸ Cards, minus Zotero where it doesn't apply.
    private var toolbarItems: [SelectionToolbarItem] {
        SelectionToolbarItem.enabled(toolbarStore).filter { $0 != .zotero || onZotero != nil }
    }
    private static let toolbarButtonWidth: CGFloat = 32
    /// Buttons per row: as many as fit the editor, so a long toolbar wraps instead of overflowing.
    private func toolbarColumns(width: CGFloat) -> Int { max(4, min(toolbarItems.count, Int((width - 24) / Self.toolbarButtonWidth))) }
    private func toolbarSize(width: CGFloat) -> CGSize {
        let columns = toolbarColumns(width: width)
        let rows = max(1, Int(ceil(Double(toolbarItems.count) / Double(columns))))
        return CGSize(width: CGFloat(min(columns, toolbarItems.count)) * Self.toolbarButtonWidth + 8, height: CGFloat(rows) * 28 + 4)
    }

    private func selectionToolbarView(width: CGFloat) -> some View {
        let items = toolbarItems, columns = toolbarColumns(width: width)
        let rows = stride(from: 0, to: items.count, by: columns).map { Array(items[$0..<min($0 + columns, items.count)]) }
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(rows.indices, id: \.self) { row in
                HStack(spacing: 0) {
                    ForEach(rows[row]) { item in toolbarButton(item).frame(width: Self.toolbarButtonWidth, height: 28) }
                }
            }
        }
        .padding(.horizontal, 4).padding(.vertical, 2)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 7))
        .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color.secondary.opacity(0.25)))
        .shadow(color: .black.opacity(0.18), radius: 5, y: 2)
    }

    private func toolbarButton(_ item: SelectionToolbarItem) -> SelectionToolbarButton {
        let heading = [.heading1, .heading2, .heading3].contains(item)
        let enabled = heading ? selectionToolbar.canHeading : item == .cardLink ? selectionToolbar.canLink : true
        let help = heading && !enabled ? "Remove list formatting first" : item == .cardLink && !enabled ? "Card links can't wrap brackets or several lines" : item.help
        let action: () -> Void = {
            if item == .zotero { selectionToolbar.dismiss(); onZotero?() }
            else if let format = item.format { selectionToolbar.apply(format) }
        }
        switch item.face {
        case .text(let title, let font, let attributes):
            return SelectionToolbarButton(title: title, font: font, attributes: attributes, help: help, enabled: enabled, action: action)
        case .symbol(let name):
            return SelectionToolbarButton(title: "", symbol: name, help: help, enabled: enabled, action: action)
        }
    }
}

private struct MarkdownTextView: NSViewRepresentable {
    @Binding var text: String
    let editor: EditorState
    @ObservedObject var completion: LinkCompletionState
    @ObservedObject var selectionToolbar: SelectionToolbarState
    let hideFrontmatter: Bool
    let live: Bool
    var scale: CGFloat = 1
    var typography: EditorTypography = .card
    /// Theme and accent: restyles the text when either changes.
    var theme = ""
    var windowAccent: Color?
    var titleTable = TypesetPreview.LinkNumberTable.none
    let onFollowLink: (CardLinkTarget) -> Void
    var onEdit: (() -> Void)? = nil
    /// Typewriter mode: the line being typed stays centred.
    var typewriter = false
    /// A centred text column of this width (Exposition); nil = full width.
    var columnWidth: CGFloat? = nil
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSScrollView()
        scroll.contentView = WritingClipView()
        scroll.hasVerticalScroller = true; scroll.autohidesScrollers = true; scroll.borderType = .noBorder; scroll.drawsBackground = false
        scroll.contentView.postsBoundsChangedNotifications = true
        scroll.postsFrameChangedNotifications = true
        // Bear lets the last line scroll up to the middle of the window (and typewriter mode
        // centres every line): room past the end of the text, kept in step with the window size.
        scroll.automaticallyAdjustsContentInsets = false
        context.coordinator.scroll = scroll
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.resized), name: NSView.frameDidChangeNotification, object: scroll)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.scrolled), name: NSView.boundsDidChangeNotification, object: scroll.contentView)
        let contentSize = scroll.contentSize
        let view = LinkCompletionTextView(frame: NSRect(origin: .zero, size: contentSize))
        view.minSize = NSSize(width: 0, height: contentSize.height)
        view.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        view.isVerticallyResizable = true; view.isHorizontallyResizable = false; view.autoresizingMask = [.width]
        view.textContainer?.containerSize = NSSize(width: contentSize.width, height: CGFloat.greatestFiniteMagnitude)
        view.textContainer?.widthTracksTextView = true
        view.font = .systemFont(ofSize: 14, weight: .regular); view.drawsBackground = false
        view.isRichText = false; view.isAutomaticQuoteSubstitutionEnabled = false; view.isAutomaticDashSubstitutionEnabled = false; view.isAutomaticTextReplacementEnabled = false
        view.allowsUndo = true; view.delegate = context.coordinator; view.string = text; view.textContainerInset = NSSize(width: 28, height: 22)
        view.registerForDraggedTypes([LinkCompletionTextView.bulletDragType, .fileURL])
        view.dropFiles = { [weak editor = editor] urls, index in editor?.dropFiles?(urls, index) ?? false }
        view.handleCompletionKey = { [weak coordinator = context.coordinator] event in coordinator?.parent.completion.handleKey(event) ?? false }
        view.handleToolbarKey = { [weak coordinator = context.coordinator] event in
            guard event.keyCode == 53, let selection = coordinator?.parent.selectionToolbar, selection.anchor != nil else { return false }
            selection.dismiss(); return true
        }
        view.followLink = { [weak coordinator = context.coordinator] target in coordinator?.parent.onFollowLink(target) }
        scroll.documentView = view; editor.view = view; completion.view = view
        view.typewriter = typewriter
        context.coordinator.updateInsets()
        view.setFrontmatterHidden(hideFrontmatter)
        context.coordinator.restyle(view, live: live)
        editor.applyPendingSelection()
        return scroll
    }
    func updateNSView(_ scroll: NSScrollView, context: Context) {
        context.coordinator.parent = self
        guard let view = scroll.documentView as? LinkCompletionTextView else { return }
        if view.columnWidth != columnWidth { view.columnWidth = columnWidth }
        if view.typewriter != typewriter {
            view.typewriter = typewriter
            context.coordinator.updateInsets()
            view.centreCursorLine(animated: false)
        }
        let current = view.string
        if !FastText.same(current, text) { selectionToolbar.clear(); view.replaceEditorText(text); completion.close() }
        view.setFrontmatterHidden(hideFrontmatter)
        if live != context.coordinator.styledLive || !FastText.same(view.string, context.coordinator.observedText) || hideFrontmatter != context.coordinator.styledHidden
            || windowAccent != context.coordinator.styledAccent || scale != context.coordinator.styledScale || typography != context.coordinator.styledTypography || theme != context.coordinator.styledTheme || view.titleTable.generation != titleTable.generation {
            context.coordinator.styledHidden = hideFrontmatter
            context.coordinator.restyle(view, live: live)
        }
        editor.view = view; completion.view = view
        editor.applyPendingSelection()
    }
    static func dismantleNSView(_ scroll: NSScrollView, coordinator: Coordinator) {
        guard let view = scroll.documentView as? LinkCompletionTextView else { return }
        coordinator.pendingStyle?.cancel()
        view.discardEditorUndo()
        view.delegate = nil
        view.handleCompletionKey = nil
        view.handleToolbarKey = nil
        view.followLink = nil
        NotificationCenter.default.removeObserver(coordinator)
        // SwiftUI is dismantling the window right now: changing published state here aborts the
        // app (a Swift exclusivity violation inside SwiftUI). Clear the toolbar just afterwards.
        let toolbar = coordinator.parent.selectionToolbar
        DispatchQueue.main.async { [weak toolbar] in toolbar?.clear() }
        if coordinator.parent.editor.view === view { coordinator.parent.editor.view = nil }
        if coordinator.parent.completion.view === view { coordinator.parent.completion.view = nil }
    }
    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: MarkdownTextView
        weak var scroll: NSScrollView?
        var styledLive: Bool?
        var observedText: String?
        var pendingStyle: DispatchWorkItem?
        var styledHidden: Bool?
        var styledAccent: Color?
        var styledScale: CGFloat?
        var styledTypography: EditorTypography?
        var styledTheme: String?
        init(_ parent: MarkdownTextView) { self.parent = parent }
        func restyle(_ view: LinkCompletionTextView, live: Bool) {
            pendingStyle?.cancel()
            pendingStyle = nil
            // Text size changed (⌘+ / ⌘−): keep the line you were reading where it was, and fade
            // to the new size rather than snapping.
            let rescaling = styledScale != nil && styledScale != parent.scale
            let anchor = rescaling ? readingAnchor(view) : nil
            if rescaling, let scroll, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
                scroll.wantsLayer = true
                let fade = CATransition(); fade.type = .fade; fade.duration = 0.14
                fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
                scroll.layer?.add(fade, forKey: "kasterRescale")
            }
            styledAccent = parent.windowAccent
            view.workspaceInk = styledAccent.map { NSColor($0) }
            view.titleTable = parent.titleTable
            view.baseInset = NSSize(width: 28 * parent.scale, height: 22 * parent.scale)
            view.columnWidth = parent.columnWidth
            view.updateColumnInset()
            view.kasterScale = parent.scale
            view.typography = parent.typography
            view.applyKasterStyle(live: live)
            styledLive = live; observedText = view.string; styledScale = parent.scale; styledTheme = parent.theme
            styledTypography = parent.typography
            if let anchor { restoreReadingAnchor(anchor, in: view) }
        }
        /// The first visible character and how far down the visible area its line sat (0…1 of its height).
        private func readingAnchor(_ view: NSTextView) -> (index: Int, fraction: CGFloat)? {
            guard let scroll, let manager = view.layoutManager, let container = view.textContainer, manager.numberOfGlyphs > 0 else { return nil }
            let visible = scroll.contentView.bounds
            guard visible.minY > 1 else { return nil }   // at the top: stays at the top anyway
            let point = NSPoint(x: visible.minX + 1, y: visible.minY - view.textContainerOrigin.y)
            let glyph = manager.glyphIndex(for: point, in: container)
            let line = manager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
            let fraction = line.height > 0 ? (visible.minY - view.textContainerOrigin.y - line.minY) / line.height : 0
            return (manager.characterIndexForGlyph(at: glyph), min(max(fraction, 0), 1))
        }
        private func restoreReadingAnchor(_ anchor: (index: Int, fraction: CGFloat), in view: NSTextView) {
            guard let scroll, let manager = view.layoutManager, anchor.index < (view.string as NSString).length else { return }
            manager.ensureLayout(forCharacterRange: NSRange(location: 0, length: anchor.index + 1))
            let glyph = manager.glyphIndexForCharacter(at: anchor.index)
            let line = manager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
            let y = line.minY + view.textContainerOrigin.y + anchor.fraction * line.height
            let maxY = max(0, view.frame.height - scroll.contentView.bounds.height)
            scroll.contentView.scroll(to: NSPoint(x: scroll.contentView.bounds.minX, y: min(max(0, y), maxY)))
            scroll.reflectScrolledClipView(scroll.contentView)
        }
        /// Room past the end (and above the start, in typewriter mode) so any line can reach the middle.
        @objc func resized() { updateInsets() }
        func updateInsets() {
            guard let scroll else { return }
            let half = scroll.contentView.bounds.height / 2
            let typewriter = (scroll.documentView as? LinkCompletionTextView)?.typewriter ?? false
            let insets = NSEdgeInsets(top: typewriter ? half : 0, left: 0, bottom: max(0, half - 30), right: 0)
            if scroll.contentInsets.top != insets.top || scroll.contentInsets.bottom != insets.bottom { scroll.contentInsets = insets }
        }
        @objc func scrolled() {
            if let scroll { parent.selectionToolbar.reposition(in: scroll) }
        }
        private func updateToolbar(_ view: NSTextView) {
            guard let view = view as? LinkCompletionTextView, let scroll else { parent.selectionToolbar.clear(); return }
            parent.selectionToolbar.refresh(view, in: scroll)
        }
        func textDidChange(_ notification: Notification) {
            guard let view = notification.object as? NSTextView else { return }
            parent.editor.editorTextDidChange(view)
            if let view = view as? LinkCompletionTextView {
                if let edit = view.takeStyleEdit(), view.applyKasterStyle(live: parent.live, edit: edit) {
                    // Only the paragraphs typed in were restyled (Bear's way): fast on any card.
                    pendingStyle?.cancel(); pendingStyle = nil
                    observedText = view.string
                } else if (view.textStorage?.length ?? 0) < 4096 {
                    restyle(view, live: parent.live)
                } else {
                    view.invalidateStyleEdits()
                    // TextKit displays the edit immediately. Coalesce document-wide Markdown styling during a burst.
                    observedText = view.string
                    pendingStyle?.cancel()
                    let work = DispatchWorkItem { [weak self, weak view] in
                        guard let self, let view else { return }
                        self.restyle(view, live: self.parent.live)
                    }
                    pendingStyle = work
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: work)
                }
            }
            (view as? LinkCompletionTextView)?.centreCursorLine()
            parent.text = view.string
            parent.onEdit?()
            NotificationCenter.default.post(name: .kasterDidType, object: nil)
            DispatchQueue.main.async { [weak self, weak view] in if let view { self?.parent.completion.refresh(in: view); self?.updateToolbar(view) } }
        }
        func textViewDidChangeSelection(_ notification: Notification) {
            guard let view = notification.object as? NSTextView else { return }
            (view as? LinkCompletionTextView)?.updateMarkerVisibility()
            DispatchQueue.main.async { [weak self, weak view] in if let view { self?.parent.completion.refresh(in: view); self?.updateToolbar(view) } }
        }
        func textDidBeginEditing(_ notification: Notification) {
            guard let view = notification.object as? NSTextView else { return }
            DispatchQueue.main.async { [weak self, weak view] in if let view { self?.updateToolbar(view) } }
        }
        func textDidEndEditing(_ notification: Notification) {
            guard let view = notification.object as? NSTextView else { return }
            DispatchQueue.main.async { [weak self, weak view] in if let view { self?.updateToolbar(view) } }
        }
    }
}

// MARK: Kaster Live / Source styling
// Styling only changes display attributes; the Markdown string, undo history,
// selection and saved file are untouched. Hidden frontmatter keeps its own attributes.
// In Live mode, Markdown symbols are hidden except on the line(s) holding the cursor,
// and every visible character keeps its line's font, so the cursor never changes size.
extension LinkCompletionTextView {
    static let liveBodyFont = NSFont.systemFont(ofSize: 15)
    static let sourceFont = NSFont.monospacedSystemFont(ofSize: 13, weight: .regular)
    // The writing surface chooses its base type size independently of printed output.
    private var bodyFont: NSFont { typography.font(typography.bodySize * kasterScale) }
    private var codeFont: NSFont { NSFont.monospacedSystemFont(ofSize: 13 * kasterScale, weight: .regular) }
    private func mono(_ size: CGFloat) -> NSFont { NSFont.monospacedSystemFont(ofSize: size * kasterScale, weight: .regular) }
    private static let hiddenFont = NSFont.systemFont(ofSize: 0.01)
    private static let defaultPurple = NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        ? NSColor(red: 0.71, green: 0.56, blue: 0.94, alpha: 1) : NSColor(red: 0.42, green: 0.25, blue: 0.76, alpha: 1) }
    private static var themePalette: KasterPalette? { AppearancePreference.palette(for: UserDefaults.standard.string(forKey: "cardifyAppearance") ?? "") }
    /// Markdown symbols, links, tags and footnotes: the custom accent, else the theme's, else Kaster purple.
    private static var purple: NSColor { AppearancePreference.customAccentNSColor() ?? themePalette?.nsAccent ?? defaultPurple }
    /// ==Highlights==: a soft pastel by day, a muted amber by night.
    private static let highlight = NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        ? NSColor(red: 0.40, green: 0.32, blue: 0.18, alpha: 0.85) : NSColor(red: 0.99, green: 0.95, blue: 0.58, alpha: 0.75) }
    /// Body text: the theme's ink, else the system text color.
    private static var ink: NSColor { themePalette?.nsText ?? .textColor }

    private func baseParagraph(live: Bool) -> NSParagraphStyle {
        let style = NSMutableParagraphStyle()
        if live, let lineHeight = typography.lineHeight {
            style.lineHeightMultiple = lineHeight
            style.paragraphSpacing = typography.bodySize * kasterScale * typography.paragraphSpacing
            return style
        }
        style.lineSpacing = live ? 4 : 3
        style.paragraphSpacing = live ? 2 : 0
        return style
    }

    /// The paragraphs touched by the selection; their symbols stay visible.
    private func cursorLines() -> NSRange {
        let ns = string as NSString
        let selection = selectedRange()
        guard selection.location != NSNotFound, selection.location <= ns.length else { return NSRange(location: 0, length: 0) }
        return ns.paragraphRange(for: NSRange(location: selection.location, length: min(selection.length, ns.length - selection.location)))
    }

    private func touches(_ marker: NSRange, _ lines: NSRange?) -> Bool {
        guard let lines else { return false }
        // Inside the cursor's line(s); on an empty line (no length) only a symbol right there. A
        // symbol starting the next line isn't this line's ([[ would show without its ]]).
        if NSIntersectionRange(marker, lines).length > 0 { return true }
        return lines.length == 0 && marker.location == lines.location
    }

    private func applyMarker(_ marker: (range: NSRange, font: NSFont), visible: Bool, to storage: NSTextStorage) {
        guard NSMaxRange(marker.range) <= storage.length else { return }
        if visible {
            // Exposition draws the symbols on the cursor's line as a whisper, so the words lead.
            let color = Self.themePalette?.nsSymbols ?? (typography.quietSymbols ? Self.ink.withAlphaComponent(0.28) : NSColor.tertiaryLabelColor)
            storage.addAttributes([.font: marker.font, .foregroundColor: color], range: marker.range)
        } else {
            storage.addAttributes([.font: Self.hiddenFont, .foregroundColor: NSColor.clear], range: marker.range)
        }
    }

    /// Reveals symbols on the cursor's line and hides them on the line it left.
    func updateMarkerVisibility() {
        // Symbol positions belong to the text they were measured in; never apply them to new text.
        guard !clickInProgress, kasterLive, let storage = textStorage, !hasMarkedText(), FastText.same(string, kasterStyledText) else { return }
        let lines = cursorLines()
        guard lines != kasterRevealed else { fixTypingAttributes(); return }
        let previous = kasterRevealed
        kasterRevealed = lines
        storage.beginEditing()
        for marker in kasterMarkers where touches(marker.range, previous) || touches(marker.range, lines) {
            applyMarker(marker, visible: touches(marker.range, lines), to: storage)
        }
        updateLinkDisplay(storage, lines: lines)
        storage.endEditing()
        fixTypingAttributes()
    }

    /// On an empty line, type at body size (not the heading size of the line above); next to a
    /// hidden symbol, type in the surrounding text's style, never the symbol's invisible one.
    private func fixTypingAttributes() {
        let ns = string as NSString
        let lines = cursorLines()
        let content = ns.substring(with: lines).trimmingCharacters(in: .newlines)
        if content.isEmpty {
            typingAttributes = [.font: kasterLive ? bodyFont : codeFont, .foregroundColor: Self.ink, .paragraphStyle: baseParagraph(live: kasterLive)]
            return
        }
        let font = typingAttributes[.font] as? NSFont
        let color = typingAttributes[.foregroundColor] as? NSColor
        if (font?.pointSize ?? 0) < 4 || color == .clear {
            var attributes = typingAttributes
            attributes[.font] = visibleFontAtCursor()
            if color == .clear || color == nil { attributes[.foregroundColor] = Self.ink }
            typingAttributes = attributes
        }
    }

    /// Styling runs on every keystroke; compile each pattern once, not once per keystroke.
    private static var stylePatterns: [String: NSRegularExpression] = [:]
    static func stylePattern(_ pattern: String) -> NSRegularExpression? {
        if let compiled = stylePatterns[pattern] { return compiled }
        let compiled = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines])
        stylePatterns[pattern] = compiled
        return compiled
    }

    func applyKasterStyle(live: Bool) { style(live: live, area: nil, previousRevealed: nil) }

    /// After a typed edit, restyles only the paragraphs it touched; symbols and renamed links
    /// elsewhere just move with the text. Returns false when it can't (then style everything).
    func applyKasterStyle(live: Bool, edit: StyleEdit) -> Bool {
        guard live == kasterLive, textStorage != nil, !hasMarkedText() else { return false }
        let text = string
        let ns = text as NSString
        let delta = edit.newLength - edit.oldLength
        guard styleBaselineLength >= 0, styleBaselineLength + delta == ns.length, edit.location <= ns.length else { return false }
        // Math blocks span paragraphs; metadata is styled as a whole.
        if ns.range(of: "$$").location != NSNotFound { return false }
        if let front = Self.frontmatterRange(in: text), edit.location <= NSMaxRange(front) { return false }
        if let hidden = hiddenFrontmatterRange, edit.location <= NSMaxRange(hidden) { return false }
        let editEnd = edit.location + edit.oldLength
        // A range before the edit stays; one after it moves by the change in length; one the edit
        // touched is dropped (its paragraph is restyled anyway).
        func shift(_ r: NSRange) -> NSRange? {
            if NSMaxRange(r) <= edit.location { return r }
            if r.location >= editEnd { return NSRange(location: r.location + delta, length: r.length) }
            return nil
        }
        let start = min(edit.location, ns.length)
        // The edited text and the character after it: Return splits a paragraph, and the second
        // half must lose the first half's style (say, a heading's).
        let area = ns.paragraphRange(for: NSRange(location: start, length: min(edit.newLength + 1, ns.length - start)))
        // The paragraph(s) as they are now: splitting a line can make "~~~" a fence line.
        if Self.reachesBeyondParagraph(ns.substring(with: area)) { return false }
        func outside(_ r: NSRange) -> Bool { NSMaxRange(r) <= area.location || r.location >= NSMaxRange(area) }
        kasterMarkers = kasterMarkers.compactMap { m in shift(m.range).flatMap { r in outside(r) ? (r, m.font) : nil } }
        renamedLinks = renamedLinks.compactMap { l in shift(l.range).flatMap { r in outside(r) ? (r, l.title) : nil } }
        style(live: live, area: area, previousRevealed: kasterRevealed.flatMap(shift))
        return true
    }

    private func style(live: Bool, area scope: NSRange?, previousRevealed: NSRange?) {
        guard let storage = textStorage, !hasMarkedText() else { return }
        kasterLive = live
        // One snapshot of the text for the whole pass (each `string` read copies it).
        let text = string
        let ns = text as NSString
        let full = NSRange(location: 0, length: ns.length)
        let area = scope ?? full
        let skip = hiddenFrontmatterRange
        let base: [NSAttributedString.Key: Any] = [
            .font: live ? bodyFont : codeFont,
            .foregroundColor: Self.ink,
            .paragraphStyle: baseParagraph(live: live),
        ]
        var markers: [(range: NSRange, font: NSFont)] = []
        if scope == nil {
            let selection = Self.themePalette?.nsSelection ?? NSColor.selectedTextBackgroundColor
            if (selectedTextAttributes[.backgroundColor] as? NSColor) != selection { selectedTextAttributes = [.backgroundColor: selection] }
        }
        storage.beginEditing()
        func set(_ attrs: [NSAttributedString.Key: Any], _ range: NSRange) {
            guard range.length > 0, NSMaxRange(range) <= ns.length else { return }
            if let skip, NSIntersectionRange(skip, range).length > 0 { return }
            storage.addAttributes(attrs, range: range)
        }
        func reset(_ range: NSRange) {
            let part = NSIntersectionRange(range, area)
            if part.length > 0 { storage.setAttributes(base, range: part) }
        }
        if let skip {
            if skip.location > 0 { reset(NSRange(location: 0, length: skip.location)) }
            let after = NSMaxRange(skip)
            if after < ns.length { reset(NSRange(location: after, length: ns.length - after)) }
        } else {
            reset(full)
        }
        func each(_ pattern: String, _ body: (NSTextCheckingResult) -> Void) {
            Self.stylePattern(pattern)?.enumerateMatches(in: text, range: area) { match, _, _ in if let match { body(match) } }
        }
        func font(at location: Int) -> NSFont {
            guard location < storage.length else { return base[.font] as! NSFont }
            return (storage.attribute(.font, at: location, effectiveRange: nil) as? NSFont) ?? (base[.font] as! NSFont)
        }
        func marker(_ range: NSRange, fontFrom location: Int) {
            guard range.length > 0, NSMaxRange(range) <= ns.length else { return }
            if let skip, NSIntersectionRange(skip, range).length > 0 { return }
            markers.append((range, font(at: min(max(location, 0), max(ns.length - 1, 0)))))
        }
        if scope == nil { renamedLinks = [] }
        let purple = (workspaceInk ?? Self.purple)
        // Links in the styled area (a link never spans paragraphs).
        // A link inside a code block isn't one, and a code block can open far above the area:
        // with fences in the card, read its links from the top (and keep those in the area).
        let fenced = scope != nil && (ns.range(of: "```").location != NSNotFound || ns.range(of: "~~~").location != NSNotFound)
        let found: [(range: NSRange, label: NSRange, target: CardLinkTarget)] = scope == nil || fenced
            ? CardLinkParser.links(in: text).filter { NSIntersectionRange($0.range, area).length > 0 || scope == nil }.map { ($0.range, $0.labelRange, $0.target) }
            : CardLinkParser.links(in: ns.substring(with: area)).map {
                (NSRange(location: $0.range.location + area.location, length: $0.range.length),
                 NSRange(location: $0.labelRange.location + area.location, length: $0.labelRange.length), $0.target) }
        for link in found {
            if live, case .wiki(let raw) = link.target {
                let target = CardSyntax.WikiTarget(raw)
                let title = target.displayTitle(titleTable.titles)
                if target.alias == nil, title != target.label { renamedLinks.append((link.range, title)) }
            }
            set([.foregroundColor: purple], link.range)
            if case .wiki = link.target { set([.underlineStyle: NSUnderlineStyle.single.rawValue, .underlineColor: purple.withAlphaComponent(0.4)], link.label) }
        }
        if scope == nil, let front = Self.frontmatterRange(in: text), skip == nil {
            set([.foregroundColor: NSColor.secondaryLabelColor, .font: mono(12)], front)
        }
        guard live else {
            each("^(#{1,6} )") { set([.foregroundColor: purple], $0.range(at: 1)) }
            storage.endEditing()
            kasterMarkers = []; kasterRevealed = nil; kasterStyledText = ""
            styleBaselineLength = ns.length; styleEditsValid = true
            return
        }
        // Kaster's own markers (<!-- cardify:debate=aff -->) stay out of sight unless the cursor is on them.
        each("^<!-- cardify:[^\\n]*?-->[ \\t]*\\n?") { marker($0.range, fontFrom: $0.range.location) }
        // Headings: the whole line, symbols included, uses the heading's size.
        let sizes = typography.headingSizes
        let gentle = typography.headingScale != nil
        each("^(#{1,6}) +(.*)$") { match in
            let level = match.range(at: 1).length
            let size = sizes[level - 1] * kasterScale
            let paragraph = NSMutableParagraphStyle()
            if gentle {
                // Room above a heading and a little below, so sections breathe.
                paragraph.lineHeightMultiple = 1.3
                paragraph.paragraphSpacingBefore = size * 0.3
                paragraph.paragraphSpacing = size * 0.12
            } else {
                paragraph.paragraphSpacingBefore = level == 1 ? 2 : 6
                paragraph.paragraphSpacing = 2
            }
            set([.font: typography.font(size, weight: level == 1 && !gentle ? .bold : .semibold), .paragraphStyle: paragraph], match.range)
            if let heading = Self.themePalette?.nsHeading, !(workspaceInk != nil) { set([.foregroundColor: heading], match.range(at: 2)) }
            marker(NSRange(location: match.range(at: 1).location, length: match.range(at: 2).location - match.range(at: 1).location), fontFrom: match.range(at: 2).location)
        }
        func inline(_ pattern: String, marker size: Int, trait: NSFontTraitMask?, extra: [NSAttributedString.Key: Any] = [:]) {
            each(pattern) { match in
                let inner = match.range(at: 1)
                if let trait {
                    storage.enumerateAttribute(.font, in: inner) { value, range, _ in
                        let current = (value as? NSFont) ?? bodyFont
                        set([.font: NSFontManager.shared.convert(current, toHaveTrait: trait)], range)
                    }
                }
                set(extra, inner)
                marker(NSRange(location: match.range.location, length: size), fontFrom: inner.location)
                marker(NSRange(location: NSMaxRange(match.range) - size, length: size), fontFrom: inner.location)
            }
        }
        inline("\\*\\*(?=\\S)(.+?)(?<=\\S)\\*\\*", marker: 2, trait: .boldFontMask)
        inline("__(?=\\S)(.+?)(?<=\\S)__", marker: 2, trait: .boldFontMask)
        inline("(?<![*\\w])\\*(?=[^*\\s])([^*\\n]+?)(?<=\\S)\\*(?![*\\w])", marker: 1, trait: .italicFontMask)
        inline("(?<![_\\w])_(?=[^_\\s])([^_\\n]+?)(?<=\\S)_(?![_\\w])", marker: 1, trait: .italicFontMask)
        inline("~~(?=\\S)(.+?)(?<=\\S)~~", marker: 2, trait: nil, extra: [.strikethroughStyle: NSUnderlineStyle.single.rawValue])
        inline("==(?=\\S)([^=\\n]+?)(?<=\\S)==", marker: 2, trait: nil, extra: [.backgroundColor: Self.highlight])
        inline("<u>(.+?)</u>", marker: 3, trait: nil, extra: [.underlineStyle: NSUnderlineStyle.single.rawValue])
        // <sup>, <sub> and <sc>: raised, lowered or small capitals, with the tags out of sight.
        for (tag, offset) in [("sup", 5.0), ("sub", -3.0), ("sc", 0.0)] {
            each("<\(tag)>(.+?)</\(tag)>") { match in
                let inner = match.range(at: 1)
                if tag == "sc" {
                    let caps = NSFont(descriptor: bodyFont.fontDescriptor.addingAttributes([.featureSettings: [
                        [NSFontDescriptor.FeatureKey.typeIdentifier: kLowerCaseType, NSFontDescriptor.FeatureKey.selectorIdentifier: kLowerCaseSmallCapsSelector]]]), size: bodyFont.pointSize) ?? bodyFont
                    set([.font: caps], inner)
                } else {
                    set([.font: NSFont.systemFont(ofSize: bodyFont.pointSize * 0.72), .baselineOffset: offset * kasterScale], inner)
                }
                let open = ("<\(tag)>" as NSString).length
                marker(NSRange(location: match.range.location, length: open), fontFrom: inner.location)
                marker(NSRange(location: NSMaxRange(inner), length: open + 1), fontFrom: inner.location)
            }
        }
        each("(?<!`)`([^`\\n]+)`(?!`)") { match in
            set([.font: mono(13), .backgroundColor: NSColor.quaternaryLabelColor.withAlphaComponent(0.25)], match.range(at: 1))
            marker(NSRange(location: match.range.location, length: 1), fontFrom: match.range(at: 1).location)
            marker(NSRange(location: NSMaxRange(match.range) - 1, length: 1), fontFrom: match.range(at: 1).location)
        }
        // Wiki links: hide the brackets (and the target, when an alias is shown).
        each("\\[\\[([^\\]|\\n]*\\|)?([^\\]\\n]+)\\]\\]") { match in
            var hidden = 2 + (match.range(at: 1).location == NSNotFound ? 0 : match.range(at: 1).length)
            // Without an alias, show only the card name: hide a folder path ("Zettel/") too.
            if match.range(at: 1).location == NSNotFound {
                let target = ns.substring(with: match.range(at: 2))
                let name = target.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? target
                if let slash = name.lastIndex(of: "/"), name.index(after: slash) < name.endIndex { hidden += (String(name[...slash]) as NSString).length }
            }
            let open = NSRange(location: match.range.location, length: hidden)
            marker(open, fontFrom: match.range.location + hidden)
            marker(NSRange(location: NSMaxRange(match.range) - 2, length: 2), fontFrom: match.range.location + hidden)
        }
        // Footnote markers [^1]: a small raised number; "[^" and "]" show only on the cursor's line.
        // Definitions ("[^1]: …" at the start of a line) keep their label visible.
        each("\\[\\^([^\\]\\s]+)\\](?!:)") { match in
            let label = match.range(at: 1)
            set([.font: NSFont.systemFont(ofSize: 10 * kasterScale, weight: .semibold), .baselineOffset: 5 * kasterScale, .foregroundColor: purple], label)
            marker(NSRange(location: match.range.location, length: 2), fontFrom: label.location)
            marker(NSRange(location: NSMaxRange(match.range) - 1, length: 1), fontFrom: label.location)
        }
        each("^\\[\\^[^\\]\\s]+\\]:") { set([.foregroundColor: purple], $0.range) }
        // Markdown links [label](address): show the label; the address appears on the cursor's line.
        each("(?<![!\\[])\\[((?:\\\\.|[^\\]\\\\\\n^])(?:\\\\.|[^\\]\\\\\\n])*)\\]\\(([^)\\s]+)\\)") { match in
            let label = match.range(at: 1)
            set([.foregroundColor: purple], label)
            marker(NSRange(location: match.range.location, length: 1), fontFrom: label.location)
            marker(NSRange(location: NSMaxRange(label), length: NSMaxRange(match.range) - NSMaxRange(label)), fontFrom: label.location)
        }
        each("^(\\s*)([-*+]|\\d+[.)])( \\[[ xX]\\])? ") { match in set([.foregroundColor: purple], match.range(at: 2)); set([.foregroundColor: purple], match.range(at: 3)) }
        each("^> ?.*$") { match in
            set([.foregroundColor: NSColor.secondaryLabelColor, .font: NSFontManager.shared.convert(bodyFont, toHaveTrait: .italicFontMask)], match.range)
        }
        each("^\\s*\\|.*\\|\\s*$") { set([.font: mono(13)], $0.range) }
        each("^\\s*\\|?[\\s:|-]*-{3,}[\\s:|-]*$") { set([.foregroundColor: NSColor.tertiaryLabelColor], $0.range) }
        let codeless = CardSyntax.blankingCode(text) as NSString  // no tags inside code
        each("(?<![\\w#&])#[A-Za-z][\\w/-]*") { if codeless.character(at: $0.range.location) == 35 { set([.foregroundColor: purple], $0.range) } }
        // Math is typeset in the preview and on the card; in the editor it reads as code.
        each("\\$\\$[\\s\\S]+?\\$\\$|(?<![\\\\$])\\$(?=\\S)[^$\\n]+?(?<=\\S)\\$(?!\\d)") { match in
            set([.font: mono(13), .foregroundColor: purple.withAlphaComponent(0.85)], match.range)
        }
        // Symbols last, so each keeps the font of the text it wraps.
        let lines = cursorLines()
        if scope == nil {
            kasterMarkers = markers
            for item in markers { applyMarker(item, visible: touches(item.range, lines), to: storage) }
        } else {
            // Symbols outside the area keep their look unless the cursor's line changed around them.
            for item in kasterMarkers where touches(item.range, previousRevealed) || touches(item.range, lines) {
                applyMarker(item, visible: touches(item.range, lines), to: storage)
            }
            for item in markers { applyMarker(item, visible: touches(item.range, lines), to: storage) }
            kasterMarkers += markers
        }
        kasterRevealed = lines
        kasterStyledText = text
        styleBaselineLength = ns.length
        styleEditsValid = true
        updateLinkDisplay(storage, lines: lines)
        storage.endEditing()
        fixTypingAttributes()
    }
}



/// The room left to scroll past the end of the text (Bear's) belongs to the writing: a click
/// there puts the cursor at the nearest place in the text — the last line, at the column clicked
/// (or the end, when the last line is empty).
final class WritingClipView: NSClipView {
    override func mouseDown(with event: NSEvent) {
        guard let text = documentView as? NSTextView else { super.mouseDown(with: event); return }
        let point = convert(event.locationInWindow, from: nil)
        guard !text.frame.contains(point) else { super.mouseDown(with: event); return }
        window?.makeFirstResponder(text)
        let index = Self.nearestIndex(in: text, at: text.convert(event.locationInWindow, from: nil))
        text.setSelectedRange(NSRange(location: index, length: 0))
        text.scrollRangeToVisible(NSRange(location: index, length: 0))
    }

    /// The place in the text nearest a point (in the text view's coordinates), even outside it.
    static func nearestIndex(in text: NSTextView, at point: NSPoint) -> Int {
        let length = (text.string as NSString).length
        guard let manager = text.layoutManager, let container = text.textContainer, manager.numberOfGlyphs > 0 else { return length }
        manager.ensureLayout(for: container)
        let local = NSPoint(x: point.x - text.textContainerOrigin.x, y: point.y - text.textContainerOrigin.y)
        let used = manager.usedRect(for: container)
        // Below an empty last line (the text ends with a new line): the end.
        if local.y >= used.maxY, manager.extraLineFragmentTextContainer != nil { return length }
        var fraction: CGFloat = 0
        let probe = NSPoint(x: local.x, y: min(max(local.y, used.minY), used.maxY - 1))
        let glyph = manager.glyphIndex(for: probe, in: container, fractionOfDistanceThroughGlyph: &fraction)
        var index = manager.characterIndexForGlyph(at: glyph)
        let source = text.string as NSString
        if fraction > 0.5, index < length, source.character(at: index) != 10 { index += 1 }
        return min(index, length)
    }
}
