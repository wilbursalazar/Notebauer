import SwiftUI
import UIKit

// MARK: Live styling

/// Kaster's Live editor on iPad: Markdown stays plain text on disk, but on screen the symbols
/// (#, **, [[ ]], link addresses…) are hidden except on the line you're editing, and the text
/// is styled as it reads. Mirrors the Mac's Live mode rules.
enum PadLiveStyle {
    static let hiddenFont = UIFont.systemFont(ofSize: 0.01)

    struct Palette {
        var ink: UIColor = .label
        var accent: UIColor = UIColor(red: 0.42, green: 0.25, blue: 0.76, alpha: 1)
        var faint: UIColor = .tertiaryLabel
    }

    private static var cache: [String: NSRegularExpression] = [:]
    private static func regex(_ pattern: String) -> NSRegularExpression? {
        if let cached = cache[pattern] { return cached }
        let made = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines])
        cache[pattern] = made
        return made
    }

    /// Styles the text (or only the paragraphs in `area`, while typing). `reveal` = the
    /// paragraphs touched by the selection (symbols shown); `source` shows every symbol.
    static func apply(to storage: NSTextStorage, typography: EditorTypography, scale: CGFloat, palette: Palette, reveal: NSRange,
                      area: NSRange? = nil, source: Bool = false) {
        let text = storage.string as NSString
        let whole = NSRange(location: 0, length: text.length)
        let full: NSRange = area.map { range in
            guard text.length > 0, range.location != NSNotFound, range.location <= text.length else { return whole }
            let start = min(range.location, text.length - 1)
            let end = min(NSMaxRange(range), text.length)
            return text.paragraphRange(for: NSRange(location: start, length: max(0, end - start)))
        } ?? whole
        let body = typography.font(typography.bodySize * scale)
        let paragraph = NSMutableParagraphStyle()
        if let lineHeight = typography.lineHeight {
            paragraph.lineHeightMultiple = lineHeight
            paragraph.paragraphSpacing = typography.bodySize * scale * typography.paragraphSpacing
        } else {
            paragraph.lineSpacing = 4
            paragraph.paragraphSpacing = 2
        }
        storage.beginEditing()
        storage.setAttributes([.font: body, .foregroundColor: palette.ink, .paragraphStyle: paragraph], range: full)
        var markers: [(NSRange, UIFont)] = []
        func each(_ pattern: String, _ body: (NSTextCheckingResult) -> Void) {
            regex(pattern)?.enumerateMatches(in: storage.string, range: full) { match, _, _ in if let match { body(match) } }
        }
        func font(at location: Int) -> UIFont {
            guard location < storage.length else { return body }
            return (storage.attribute(.font, at: location, effectiveRange: nil) as? UIFont) ?? body
        }
        func marker(_ range: NSRange, _ location: Int) {
            guard range.length > 0, NSMaxRange(range) <= text.length else { return }
            markers.append((range, font(at: min(max(location, 0), max(text.length - 1, 0)))))
        }
        func add(_ attributes: [NSAttributedString.Key: Any], _ range: NSRange) {
            guard range.location != NSNotFound, range.length > 0, NSMaxRange(range) <= text.length else { return }
            storage.addAttributes(attributes, range: range)
        }

        // Metadata at the top: small and quiet.
        if let front = frontmatter(in: storage.string), NSIntersectionRange(front, full).length > 0 {
            add([.font: UIFont.monospacedSystemFont(ofSize: 12 * scale, weight: .regular), .foregroundColor: UIColor.secondaryLabel], NSIntersectionRange(front, full))
        }
        // Headings: the whole line takes the heading's size.
        let sizes = typography.headingSizes
        let gentle = typography.headingScale != nil
        each("^(#{1,6}) +(.*)$") { match in
            let level = match.range(at: 1).length
            let size = sizes[level - 1] * scale * (typography.bodySize / 15)
            let style = NSMutableParagraphStyle()
            style.paragraphSpacingBefore = gentle ? size * 0.3 : (level == 1 ? 2 : 6)
            style.paragraphSpacing = gentle ? size * 0.12 : 2
            if gentle { style.lineHeightMultiple = 1.3 }
            add([.font: typography.font(size, weight: level == 1 && !gentle ? .bold : .semibold), .paragraphStyle: style], match.range)
            marker(NSRange(location: match.range(at: 1).location, length: match.range(at: 2).location - match.range(at: 1).location), match.range(at: 2).location)
        }
        func inline(_ pattern: String, size: Int, bold: Bool = false, italic: Bool = false, extra: [NSAttributedString.Key: Any] = [:]) {
            each(pattern) { match in
                let inner = match.range(at: 1)
                if bold || italic {
                    storage.enumerateAttribute(.font, in: inner) { value, range, _ in
                        add([.font: ((value as? UIFont) ?? body).adding(bold: bold, italic: italic)], range)
                    }
                }
                add(extra, inner)
                marker(NSRange(location: match.range.location, length: size), inner.location)
                marker(NSRange(location: NSMaxRange(match.range) - size, length: size), inner.location)
            }
        }
        inline("\\*\\*(?=\\S)(.+?)(?<=\\S)\\*\\*", size: 2, bold: true)
        inline("__(?=\\S)(.+?)(?<=\\S)__", size: 2, bold: true)
        inline("(?<![*\\w])\\*(?=[^*\\s])([^*\\n]+?)(?<=\\S)\\*(?![*\\w])", size: 1, italic: true)
        inline("(?<![_\\w])_(?=[^_\\s])([^_\\n]+?)(?<=\\S)_(?![_\\w])", size: 1, italic: true)
        inline("~~(?=\\S)(.+?)(?<=\\S)~~", size: 2, extra: [.strikethroughStyle: NSUnderlineStyle.single.rawValue])
        inline("==(?=\\S)([^=\\n]+?)(?<=\\S)==", size: 2, extra: [.backgroundColor: highlight])
        each("(?<!`)`([^`\\n]+)`(?!`)") { match in
            add([.font: UIFont.monospacedSystemFont(ofSize: 15 * scale, weight: .regular), .backgroundColor: UIColor.quaternarySystemFill], match.range(at: 1))
            marker(NSRange(location: match.range.location, length: 1), match.range(at: 1).location)
            marker(NSRange(location: NSMaxRange(match.range) - 1, length: 1), match.range(at: 1).location)
        }
        // Wiki links: show the name (or alias); brackets and folders stay out of sight.
        each("\\[\\[([^\\]|\\n]*\\|)?([^\\]\\n]+)\\]\\]") { match in
            var hidden = 2 + (match.range(at: 1).location == NSNotFound ? 0 : match.range(at: 1).length)
            if match.range(at: 1).location == NSNotFound {
                let target = text.substring(with: match.range(at: 2))
                let name = target.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? target
                if let slash = name.lastIndex(of: "/"), name.index(after: slash) < name.endIndex { hidden += (String(name[...slash]) as NSString).length }
            }
            add([.foregroundColor: palette.accent], match.range)
            let label = NSRange(location: match.range.location + hidden, length: max(0, match.range.length - hidden - 2))
            add([.underlineStyle: NSUnderlineStyle.single.rawValue, .underlineColor: palette.accent.withAlphaComponent(0.4)], label)
            marker(NSRange(location: match.range.location, length: hidden), match.range.location + hidden)
            marker(NSRange(location: NSMaxRange(match.range) - 2, length: 2), match.range.location + hidden)
        }
        // Footnotes [^1]: a small raised number.
        each("\\[\\^([^\\]\\s]+)\\](?!:)") { match in
            let label = match.range(at: 1)
            add([.font: UIFont.systemFont(ofSize: 11 * scale, weight: .semibold), .baselineOffset: 5 * scale, .foregroundColor: palette.accent], label)
            marker(NSRange(location: match.range.location, length: 2), label.location)
            marker(NSRange(location: NSMaxRange(match.range) - 1, length: 1), label.location)
        }
        // Markdown links [label](address): the address shows on the cursor's line.
        each("(?<![!\\[])\\[((?:\\\\.|[^\\]\\\\\\n^])(?:\\\\.|[^\\]\\\\\\n])*)\\]\\(([^)\\s]+)\\)") { match in
            let label = match.range(at: 1)
            add([.foregroundColor: palette.accent], label)
            marker(NSRange(location: match.range.location, length: 1), label.location)
            marker(NSRange(location: NSMaxRange(label), length: NSMaxRange(match.range) - NSMaxRange(label)), label.location)
        }
        each("^(\\s*)([-*+]|\\d+[.)])( \\[[ xX]\\])? ") { match in add([.foregroundColor: palette.accent], match.range(at: 2)); add([.foregroundColor: palette.accent], match.range(at: 3)) }
        each("^> ?.*$") { add([.foregroundColor: UIColor.secondaryLabel, .font: body.adding(italic: true)], $0.range) }
        let codeless = (area == nil ? CardSyntax.blankingCode(storage.string) : storage.string) as NSString
        each("(?<![\\w#&])#[A-Za-z][\\w/-]*") { match in
            if match.range.location < codeless.length, codeless.character(at: match.range.location) == 35 { add([.foregroundColor: palette.accent], match.range) }
        }
        // Symbols last, so each keeps the size of the text it wraps.
        for (range, font) in markers {
            let visible = source || (reveal.location != NSNotFound && touchesLine(range, reveal, text))
            if visible { add([.font: font, .foregroundColor: palette.faint], range) }
            else { add([.font: hiddenFont, .foregroundColor: UIColor.clear], range) }
        }
        storage.endEditing()
    }

    private static func touchesLine(_ range: NSRange, _ reveal: NSRange, _ text: NSString) -> Bool {
        guard reveal.location != NSNotFound, reveal.location <= text.length else { return false }
        let lines = text.paragraphRange(for: NSRange(location: min(reveal.location, max(text.length - 1, 0)), length: min(reveal.length, max(0, text.length - reveal.location))))
        return NSIntersectionRange(range, lines).length > 0
    }

    static let highlight = UIColor { traits in
        traits.userInterfaceStyle == .dark ? UIColor(red: 0.40, green: 0.32, blue: 0.18, alpha: 0.85) : UIColor(red: 0.99, green: 0.95, blue: 0.58, alpha: 0.75)
    }

    static func frontmatter(in text: String) -> NSRange? {
        guard text.hasPrefix("---\n") || text.hasPrefix("---\r\n") else { return nil }
        let ns = text as NSString
        let close = ns.range(of: "\n---", options: [], range: NSRange(location: 3, length: ns.length - 3))
        guard close.location != NSNotFound else { return nil }
        let end = ns.lineRange(for: NSRange(location: NSMaxRange(close), length: 0))
        return NSRange(location: 0, length: NSMaxRange(end))
    }

    /// The wiki link target under a character, if any ("Zettel/Card#Heading|alias" → "Zettel/Card#Heading").
    static func wikiTarget(at index: Int, in text: String) -> String? {
        let ns = text as NSString
        guard let pattern = regex("\\[\\[([^\\]\\n]+)\\]\\]") else { return nil }
        var found: String?
        pattern.enumerateMatches(in: text, range: NSRange(location: 0, length: ns.length)) { match, _, stop in
            guard let match, NSLocationInRange(index, match.range) else { return }
            let raw = ns.substring(with: match.range(at: 1))
            found = String(raw.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false)[0])
            stop.pointee = true
        }
        return found
    }

    /// The address of the Markdown link under a character ("[p. 42](/Attachments/A.pdf#page=42)" →
    /// "/Attachments/A.pdf#page=42"; "<…>" addresses unwrapped).
    static func markdownLinkTarget(at index: Int, in text: String) -> String? {
        let ns = text as NSString
        guard let pattern = regex("!?\\[(?:[^\\]\\n]|\\\\\\])*\\]\\((<[^>\\n]+>|[^)\\s]+)(?:\\s+\"[^\"\\n]*\")?\\)") else { return nil }
        var found: String?
        pattern.enumerateMatches(in: text, range: NSRange(location: 0, length: ns.length)) { match, _, stop in
            guard let match, NSLocationInRange(index, match.range) else { return }
            var address = ns.substring(with: match.range(at: 1))
            if address.hasPrefix("<"), address.hasSuffix(">") { address = String(address.dropFirst().dropLast()) }
            found = address
            stop.pointee = true
        }
        return found
    }
}

struct PadLinkInsert: Equatable {
    let id = UUID()
    let title: String
}

// MARK: The text view

/// UITextView that writes Markdown for the formatting commands instead of rich text: the
/// Mac's keys (⌘B, ⌘I, ⌘U, ⇧⌘X, ⇧⌘H, ⌥⌘C, ⌘1–3, ⌥⌘0, ⌘K) and Tab / ⇧Tab to nest list items.
final class PadTextView: UITextView {
    weak var coordinator: PadMarkdownEditor.Coordinator?
    /// A centred column of this width (Exposition), else the usual margins.
    var columnWidth: CGFloat? { didSet { if columnWidth != oldValue { setNeedsLayout() } } }
    override func layoutSubviews() {
        super.layoutSubviews()
        let side = columnWidth.map { max(20, (bounds.width - $0) / 2) } ?? 20
        if abs(textContainerInset.left - side) > 0.5 {
            textContainerInset = UIEdgeInsets(top: textContainerInset.top, left: side, bottom: textContainerInset.bottom, right: side)
        }
    }
    override func toggleBoldface(_ sender: Any?) { coordinator?.format(.bold) }
    override func toggleItalics(_ sender: Any?) { coordinator?.format(.italic) }
    override func toggleUnderline(_ sender: Any?) { coordinator?.format(.underline) }

    override var keyCommands: [UIKeyCommand]? {
        func key(_ input: String, _ flags: UIKeyModifierFlags, _ title: String, _ action: Selector) -> UIKeyCommand {
            let command = UIKeyCommand(title: title, action: action, input: input, modifierFlags: flags)
            command.wantsPriorityOverSystemBehavior = true
            return command
        }
        var commands = [
            key("\t", [], "Indent List Item", #selector(indent)),
            key("\t", .shift, "Outdent List Item", #selector(outdent)),
            key("x", [.command, .shift], "Strikethrough", #selector(strike)),
            key("h", [.command, .shift], "Highlight", #selector(highlight)),
            key("c", [.command, .alternate], "Inline Code", #selector(code)),
            key("1", .command, "Heading 1", #selector(heading1)),
            key("2", .command, "Heading 2", #selector(heading2)),
            key("3", .command, "Heading 3", #selector(heading3)),
            key("0", [.command, .alternate], "Body Text", #selector(body)),
            key("k", .command, "Web Link", #selector(webLink)),
            key("l", [.command, .shift], "Link to Card", #selector(cardLink)),
        ]
        if coordinator?.completionActive == true {
            commands.insert(key(UIKeyCommand.inputDownArrow, [], "Next Suggestion", #selector(nextSuggestion)), at: 0)
            commands.insert(key(UIKeyCommand.inputUpArrow, [], "Previous Suggestion", #selector(previousSuggestion)), at: 0)
            commands.insert(key("\r", [], "Choose Suggestion", #selector(chooseSuggestion)), at: 0)
            commands.insert(key(UIKeyCommand.inputEscape, [], "Close Suggestions", #selector(closeSuggestions)), at: 0)
        }
        return commands
    }
    @objc private func indent() { if coordinator?.nest(deeper: true) != true { insertText("\t") } }
    @objc private func outdent() { _ = coordinator?.nest(deeper: false) }
    @objc private func strike() { coordinator?.format(.strike) }
    @objc private func highlight() { coordinator?.format(.highlight) }
    @objc private func code() { coordinator?.format(.code) }
    @objc private func heading1() { coordinator?.format(.heading) }
    @objc private func heading2() { coordinator?.format(.heading2) }
    @objc private func heading3() { coordinator?.format(.heading3) }
    @objc private func body() { coordinator?.bodyText() }
    @objc private func webLink() { coordinator?.format(.webLink) }
    @objc private func cardLink() { coordinator?.wrapLink() }
    @objc private func nextSuggestion() { coordinator?.moveSuggestion(1) }
    @objc private func previousSuggestion() { coordinator?.moveSuggestion(-1) }
    @objc private func chooseSuggestion() { coordinator?.chooseSuggestion() }
    @objc private func closeSuggestions() { coordinator?.closeSuggestions() }
}

/// The Live editor for SwiftUI.
struct PadMarkdownEditor: UIViewRepresentable {
    @Binding var text: String
    var typography: EditorTypography = .card
    var scale: CGFloat = 1
    var palette = PadLiveStyle.Palette()
    /// Source mode shows every Markdown symbol (Settings ▸ Editor, as on the Mac).
    var source = false
    /// Card titles, for [[ completion.
    var linkTitles: [String] = []
    var onFollowLink: (String) -> Void = { _ in }
    /// A Markdown link's address was tapped ([label](address)), e.g. a highlight's page link.
    var onOpenLink: (String) -> Void = { _ in }
    @Binding var completion: [String]
    /// The suggestion chosen with the arrow keys.
    var completionIndex: Binding<Int>? = nil
    /// Set to insert a chosen [[link]] in place of the typed "[[query".
    var insertLink: PadLinkInsert? = nil
    /// Text to insert at the cursor (a diagram, a citation, a sketch…).
    var insertText: PadTextInsert? = nil
    /// Extra buttons for the bar above the keyboard (Sketch, Diagram…).
    var extraTools: [PadEditorTool] = []
    /// The bar above the keyboard.
    var showsFormatBar = true
    /// Lets the screen around the editor reach it (the selection, inserting text).
    var handle: PadEditorHandle? = nil
    /// Where the cursor is, as it moves (Exposition's outline follows it).
    var onSelectionChange: ((Int) -> Void)? = nil
    /// "Make Card from Selection" in the text menu (Exposition).
    var onMakeCard: ((NSRange) -> Void)? = nil
    /// The writing column's width (Exposition's line length); nil fills the space.
    var columnWidth: CGFloat? = nil

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> PadTextView {
        let view = PadTextView()
        view.coordinator = context.coordinator
        view.delegate = context.coordinator
        view.backgroundColor = .clear
        view.smartQuotesType = .no
        view.smartDashesType = .no
        view.autocorrectionType = .default
        view.alwaysBounceVertical = true
        view.keyboardDismissMode = .interactive
        view.textContainerInset = UIEdgeInsets(top: 24, left: 20, bottom: 160, right: 20)
        view.text = text
        view.columnWidth = columnWidth
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped(_:)))
        tap.delegate = context.coordinator
        view.addGestureRecognizer(tap)
        context.coordinator.view = view
        handle?.coordinator = context.coordinator
        if showsFormatBar { view.inputAccessoryView = context.coordinator.makeFormatBar() }
        context.coordinator.restyle()
        return view
    }

    func updateUIView(_ view: PadTextView, context: Context) {
        let coordinator = context.coordinator
        coordinator.parent = self
        handle?.coordinator = coordinator
        view.columnWidth = columnWidth
        if view.markedTextRange == nil, view.text != text {
            // The text changed from outside (a menu, a reload): keep the cursor where it was.
            let selection = view.selectedRange
            view.text = text
            view.selectedRange = NSRange(location: min(selection.location, (text as NSString).length), length: 0)
            coordinator.restyle()
        } else if coordinator.styled != typography || coordinator.styledScale != scale || coordinator.styledSource != source
                    || coordinator.styledPalette != palette.key {
            coordinator.restyle()
        }
        if let link = insertLink, link.id != coordinator.insertedLink {
            coordinator.insertedLink = link.id
            coordinator.completeLink(link.title)
        }
        if let insert = insertText, insert.id != coordinator.insertedText {
            coordinator.insertedText = insert.id
            coordinator.insert(insert.text)
        }
    }

    final class Coordinator: NSObject, UITextViewDelegate, UIGestureRecognizerDelegate {
        var parent: PadMarkdownEditor
        weak var view: PadTextView?
        var styled: EditorTypography?
        var styledScale: CGFloat = 0
        var styledSource = false
        var styledPalette = ""
        var insertedLink: UUID?
        var insertedText: UUID?
        private var revealed = NSRange(location: NSNotFound, length: 0)
        /// The text an edit touched, so only those paragraphs are restyled (as Bear does).
        private var pendingArea: NSRange?
        private var pendingFull = false
        init(_ parent: PadMarkdownEditor) { self.parent = parent }

        // MARK: Styling

        func restyle() {
            guard let view, view.markedTextRange == nil else { return }
            let selection = view.isFirstResponder ? view.selectedRange : NSRange(location: NSNotFound, length: 0)
            PadLiveStyle.apply(to: view.textStorage, typography: parent.typography, scale: parent.scale, palette: parent.palette,
                               reveal: selection, source: parent.source)
            fixTypingAttributes()
            styled = parent.typography; styledScale = parent.scale; styledSource = parent.source; styledPalette = parent.palette.key
            revealed = selection
        }

        /// Restyles only some paragraphs (the ones typed in, or the lines the cursor left and entered).
        private func restyle(_ areas: [NSRange]) {
            guard let view, view.markedTextRange == nil else { return }
            let selection = view.isFirstResponder ? view.selectedRange : NSRange(location: NSNotFound, length: 0)
            let length = (view.text as NSString).length
            let keep = view.selectedRange
            for area in areas where area.location != NSNotFound && area.location <= length {
                PadLiveStyle.apply(to: view.textStorage, typography: parent.typography, scale: parent.scale, palette: parent.palette,
                                   reveal: selection, area: area, source: parent.source)
            }
            if view.selectedRange != keep { view.selectedRange = keep }
            fixTypingAttributes()
            revealed = selection
        }

        private func fixTypingAttributes() {
            guard let view else { return }
            view.typingAttributes = [.font: parent.typography.font(parent.typography.bodySize * parent.scale), .foregroundColor: parent.palette.ink]
        }

        func textViewDidBeginEditing(_ textView: UITextView) { restyle() }
        func textViewDidEndEditing(_ textView: UITextView) { restyle() }

        func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            guard textView.markedTextRange == nil else { return true }
            // Return in a list starts the next item (or ends the list on an empty one).
            if text == "\n", range.length == 0, let (target, replacement) = MarkdownEditing.listNewline(in: textView.text, selection: range) {
                replace(target, with: replacement, select: NSRange(location: target.location + (replacement as NSString).length, length: 0))
                return false
            }
            // Typing a mark with text selected wraps the selection in it.
            if range.length > 0, let wrapped = MarkdownEditing.wrap(in: textView.text, selection: range, with: text) {
                replace(range, with: wrapped.text, select: wrapped.selection)
                return false
            }
            noteEdit(range, text)
            return true
        }

        /// Remembers what an edit touches. Fences (``` ~~~ $$), metadata and the first line can
        /// change how everything after them reads, so those restyle the whole card.
        private func noteEdit(_ range: NSRange, _ replacement: String) {
            func block(_ s: String) -> Bool { s.contains("`") || s.contains("~") || s.contains("$") }
            if let view {
                let text = view.text as NSString
                let old = text.substring(with: NSRange(location: range.location, length: max(0, min(range.length, text.length - range.location))))
                let firstLine = text.paragraphRange(for: NSRange(location: 0, length: 0))
                if block(old) || block(replacement) || range.location <= NSMaxRange(firstLine)
                    || PadLiveStyle.frontmatter(in: view.text).map({ range.location <= NSMaxRange($0) + 1 }) == true {
                    pendingFull = true
                }
            }
            let area = NSRange(location: range.location, length: (replacement as NSString).length)
            pendingArea = pendingArea.map { NSUnionRange($0, area) } ?? area
        }

        func textViewDidChange(_ textView: UITextView) {
            parent.text = textView.text
            if pendingFull || pendingArea == nil { restyle() }
            else if let area = pendingArea { restyle([area]) }
            pendingArea = nil; pendingFull = false
            updateCompletion()
        }

        func textViewDidChangeSelection(_ textView: UITextView) {
            // Reveal symbols on the new line and hide them on the old one.
            let text = textView.text as NSString
            let line = { (range: NSRange) -> NSRange in
                guard range.location != NSNotFound, text.length > 0, range.location <= text.length else { return range }
                return text.paragraphRange(for: NSRange(location: min(range.location, max(text.length - 1, 0)), length: 0))
            }
            let now = line(textView.selectedRange), before = line(revealed)
            if now != before, !parent.source {
                restyle([before, now].filter { $0.location != NSNotFound })
            }
            updateCompletion()
            if let report = parent.onSelectionChange {
                let location = textView.selectedRange.location
                DispatchQueue.main.async { report(location) }
            }
        }

        // MARK: Edits

        /// Replaces text as the person would (one undoable edit), then selects `select`.
        func replace(_ range: NSRange, with replacement: String, select: NSRange? = nil) {
            guard let view,
                  let start = view.position(from: view.beginningOfDocument, offset: range.location),
                  let end = view.position(from: start, offset: range.length),
                  let textRange = view.textRange(from: start, to: end) else { return }
            pendingFull = true
            view.replace(textRange, withText: replacement)
            if let select, NSMaxRange(select) <= (view.text as NSString).length { view.selectedRange = select }
        }

        func insert(_ text: String) {
            guard let view else { return }
            replace(view.selectedRange, with: text)
        }

        /// A format from a key or the bar: wraps (or unwraps) the selection; with nothing selected,
        /// line formats apply to the cursor's line and marks go in with the cursor between them.
        func format(_ format: MarkdownFormat) {
            guard let view, view.markedTextRange == nil else { return }
            if format == .footnote { footnote(); return }
            var range = view.selectedRange
            let text = view.text as NSString
            let lineFormats: [MarkdownFormat] = [.heading, .heading2, .heading3, .bullet, .task, .quote, .numbered]
            if range.length == 0, lineFormats.contains(format) {
                var line = text.paragraphRange(for: NSRange(location: min(range.location, max(text.length - 1, 0)), length: 0))
                if text.length == 0 { line = NSRange(location: 0, length: 0) }
                while line.length > 0, [10, 13].contains(Int(text.character(at: NSMaxRange(line) - 1))) { line.length -= 1 }
                if line.length == 0 || text.substring(with: line).trimmingCharacters(in: .whitespaces).isEmpty {
                    let marker: String
                    switch format {
                    case .heading: marker = "# "
                    case .heading2: marker = "## "
                    case .heading3: marker = "### "
                    case .bullet: marker = "- "
                    case .task: marker = "- [ ] "
                    case .quote: marker = "> "
                    default: marker = "1. "
                    }
                    replace(NSRange(location: line.location, length: line.length), with: marker,
                            select: NSRange(location: line.location + (marker as NSString).length, length: 0))
                    return
                }
                range = line
            }
            if range.length > 0 {
                guard let edit = MarkdownEditing.formatEdit(format, in: view.text, range: range) else { return }
                let caretOnly = view.selectedRange.length == 0
                replace(edit.range, with: edit.replacement,
                        select: caretOnly && lineFormats.contains(format) ? NSRange(location: NSMaxRange(edit.selection), length: 0) : edit.selection)
                return
            }
            if format == .webLink {
                replace(range, with: "[](https://)", select: NSRange(location: range.location + 1, length: 0)); return
            }
            guard let marks = format.wrap else { return }
            replace(range, with: marks.prefix + marks.suffix, select: NSRange(location: range.location + (marks.prefix as NSString).length, length: 0))
        }

        /// ⌥⌘0: the cursor's line (or the selected lines) back to body text.
        func bodyText() {
            guard let view else { return }
            let text = view.text as NSString
            guard text.length > 0 else { return }
            let selection = view.selectedRange
            let first = text.paragraphRange(for: NSRange(location: min(selection.location, text.length - 1), length: 0))
            let last = text.paragraphRange(for: NSRange(location: min(max(selection.location, NSMaxRange(selection) - 1), text.length - 1), length: 0))
            let range = NSRange(location: first.location, length: NSMaxRange(last) - first.location)
            let stripped = text.substring(with: range).replacingOccurrences(of: "(?m)^(\\s*)#{1,6} ", with: "$1", options: .regularExpression)
            if stripped != text.substring(with: range) { replace(range, with: stripped) }
        }

        /// Tab / ⇧Tab on list items. False when the cursor isn't on a list item.
        func nest(deeper: Bool) -> Bool {
            guard let view, view.markedTextRange == nil,
                  let change = MarkdownEditing.nestedList(in: view.text, selection: view.selectedRange, deeper: deeper) else { return false }
            let before = view.selectedRange
            let delta = (change.text as NSString).length - change.range.length
            let location = max(change.range.location, before.location + change.firstDelta)
            replace(change.range, with: change.text)
            let length = (view.text as NSString).length
            view.selectedRange = NSRange(location: min(location, length), length: before.length == 0 ? 0 : max(0, before.length + delta - change.firstDelta))
            return true
        }

        func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
            func item(_ title: String, _ symbol: String?, _ format: MarkdownFormat) -> UIAction {
                UIAction(title: title, image: symbol.map { UIImage(systemName: $0) } ?? nil) { [weak self] _ in self?.format(format) }
            }
            let formatMenu = UIMenu(title: "Format", image: UIImage(systemName: "textformat"), children: [
                item("Bold", "bold", .bold), item("Italic", "italic", .italic), item("Highlight", "highlighter", .highlight),
                item("Strikethrough", "strikethrough", .strike), item("Code", "chevron.left.forwardslash.chevron.right", .code),
                item("Math", "function", .math),
                UIMenu(title: "Heading", options: .displayInline, children: [item("Heading 1", nil, .heading), item("Heading 2", nil, .heading2), item("Heading 3", nil, .heading3)]),
                item("Bulleted List", "list.bullet", .bullet), item("Checklist", "checklist", .task), item("Numbered List", "list.number", .numbered),
                item("Quote", "text.quote", .quote),
                UIAction(title: "Link to Card", image: UIImage(systemName: "link")) { [weak self] _ in self?.wrapLink() },
                item("Web Link", "globe", .webLink), item("Footnote", "textformat.superscript", .footnote),
            ])
            var extra: [UIMenuElement] = [formatMenu]
            if let makeCard = parent.onMakeCard, range.length > 0 {
                extra.insert(UIAction(title: "Make Card from Selection", image: UIImage(systemName: "rectangle.stack.badge.plus")) { _ in makeCard(range) }, at: 0)
            }
            return UIMenu(children: suggestedActions + extra)
        }

        func wrapLink() {
            guard let view else { return }
            if view.selectedRange.length > 0 { format(.link); return }
            replace(view.selectedRange, with: "[[", select: NSRange(location: view.selectedRange.location + 2, length: 0))
            updateCompletion()
        }

        // MARK: The bar above the keyboard

        func makeFormatBar() -> UIView {
            let bar = UIInputView(frame: CGRect(x: 0, y: 0, width: 600, height: 48), inputViewStyle: .default)
            bar.allowsSelfSizing = true
            let backdrop = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
            backdrop.translatesAutoresizingMaskIntoConstraints = false
            bar.addSubview(backdrop)
            NSLayoutConstraint.activate([
                backdrop.leadingAnchor.constraint(equalTo: bar.leadingAnchor), backdrop.trailingAnchor.constraint(equalTo: bar.trailingAnchor),
                backdrop.topAnchor.constraint(equalTo: bar.topAnchor), backdrop.bottomAnchor.constraint(equalTo: bar.bottomAnchor),
            ])
            let scroll = UIScrollView()
            scroll.showsHorizontalScrollIndicator = false
            scroll.translatesAutoresizingMaskIntoConstraints = false
            let stack = UIStackView()
            stack.axis = .horizontal
            stack.spacing = 2
            stack.translatesAutoresizingMaskIntoConstraints = false
            func button(_ symbol: String, _ label: String, _ action: @escaping () -> Void) -> UIButton {
                var config = UIButton.Configuration.plain()
                config.image = UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .regular))
                config.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 10, bottom: 8, trailing: 10)
                let button = UIButton(configuration: config, primaryAction: UIAction { _ in action() })
                button.accessibilityLabel = label
                button.tintColor = .label
                button.toolTip = label
                return button
            }
            func divider() -> UIView {
                let line = UIView(); line.backgroundColor = .separator
                line.widthAnchor.constraint(equalToConstant: 1).isActive = true
                line.heightAnchor.constraint(equalToConstant: 22).isActive = true
                return line
            }
            let items: [UIView] = [
                button("number", "Heading", { [weak self] in self?.format(.heading2) }),
                button("bold", "Bold", { [weak self] in self?.format(.bold) }),
                button("italic", "Italic", { [weak self] in self?.format(.italic) }),
                button("highlighter", "Highlight", { [weak self] in self?.format(.highlight) }),
                divider(),
                button("list.bullet", "Bulleted List", { [weak self] in self?.format(.bullet) }),
                button("checklist", "Checklist", { [weak self] in self?.format(.task) }),
                button("list.number", "Numbered List", { [weak self] in self?.format(.numbered) }),
                button("increase.indent", "Indent", { [weak self] in _ = self?.nest(deeper: true) }),
                button("decrease.indent", "Outdent", { [weak self] in _ = self?.nest(deeper: false) }),
                button("text.quote", "Quote", { [weak self] in self?.format(.quote) }),
                divider(),
                button("link", "Link to Card", { [weak self] in self?.wrapLink() }),
                button("function", "Math", { [weak self] in self?.format(.math) }),
                button("chevron.left.forwardslash.chevron.right", "Code", { [weak self] in self?.format(.code) }),
                button("textformat.superscript", "Footnote", { [weak self] in self?.footnote() }),
            ] + (parent.extraTools.isEmpty ? [] : [divider()] + parent.extraTools.map { tool in button(tool.symbol, tool.title, tool.action) }) + [
                divider(),
                button("arrow.uturn.backward", "Undo", { [weak self] in self?.view?.undoManager?.undo() }),
                button("arrow.uturn.forward", "Redo", { [weak self] in self?.view?.undoManager?.redo() }),
                button("keyboard.chevron.compact.down", "Hide Keyboard", { [weak self] in self?.view?.resignFirstResponder() }),
            ]
            items.forEach(stack.addArrangedSubview)
            scroll.addSubview(stack)
            bar.addSubview(scroll)
            NSLayoutConstraint.activate([
                scroll.leadingAnchor.constraint(equalTo: bar.leadingAnchor, constant: 6),
                scroll.trailingAnchor.constraint(equalTo: bar.trailingAnchor, constant: -6),
                scroll.topAnchor.constraint(equalTo: bar.topAnchor),
                scroll.bottomAnchor.constraint(equalTo: bar.bottomAnchor),
                scroll.heightAnchor.constraint(equalToConstant: 48),
                stack.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
                stack.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
                stack.centerYAnchor.constraint(equalTo: scroll.centerYAnchor),
                stack.heightAnchor.constraint(equalTo: scroll.frameLayoutGuide.heightAnchor),
            ])
            return bar
        }

        /// A footnote: the next free number at the cursor, its definition at the end of the card.
        func footnote() {
            guard let view else { return }
            let text = view.text as NSString
            let used = (try? NSRegularExpression(pattern: #"\[\^(\d+)\]"#))?.matches(in: view.text, range: NSRange(location: 0, length: text.length))
                .compactMap { Int(text.substring(with: $0.range(at: 1))) } ?? []
            let label = "[^\((used.max() ?? 0) + 1)]"
            let caret = NSMaxRange(view.selectedRange)
            let tail = text.substring(from: caret)
            let ending = tail.hasSuffix("\n") || (tail.isEmpty && view.text.hasSuffix("\n")) ? "" : "\n"
            let replacement = label + tail + ending + "\n" + label + ": "
            replace(NSRange(location: caret, length: text.length - caret), with: replacement,
                    select: NSRange(location: caret + (replacement as NSString).length, length: 0))
        }

        // MARK: [[ completion

        private var linkQueryRange: NSRange?
        var completionActive: Bool { !parent.completion.isEmpty }
        func updateCompletion() {
            guard let view else { return }
            let text = view.text as NSString
            let cursor = view.selectedRange.location
            guard view.selectedRange.length == 0, cursor <= text.length else { setCompletion([]); return }
            let line = text.paragraphRange(for: NSRange(location: min(cursor, max(text.length - 1, 0)), length: 0))
            let before = text.substring(with: NSRange(location: line.location, length: max(0, cursor - line.location)))
            guard let open = before.range(of: "[[", options: .backwards), !before[open.upperBound...].contains("]") else { setCompletion([]); return }
            let query = String(before[open.upperBound...])
            let start = line.location + (before[..<open.lowerBound] as Substring).utf16.count
            linkQueryRange = NSRange(location: start, length: cursor - start)
            let matches = parent.linkTitles.filter { query.isEmpty || $0.localizedCaseInsensitiveContains(query) }
                .sorted { a, b in
                    let pa = a.lowercased().hasPrefix(query.lowercased()), pb = b.lowercased().hasPrefix(query.lowercased())
                    return pa != pb ? pa : a.localizedStandardCompare(b) == .orderedAscending
                }
            setCompletion(Array(matches.prefix(8)))
        }
        private func setCompletion(_ list: [String]) {
            if parent.completion != list {
                DispatchQueue.main.async {
                    self.parent.completion = list
                    self.parent.completionIndex?.wrappedValue = 0
                }
            }
        }
        func completeLink(_ title: String) {
            guard let range = linkQueryRange else { return }
            replace(range, with: "[[\(title)]]", select: NSRange(location: range.location + ("[[\(title)]]" as NSString).length, length: 0))
            setCompletion([])
        }
        func moveSuggestion(_ step: Int) {
            guard let index = parent.completionIndex, !parent.completion.isEmpty else { return }
            index.wrappedValue = (index.wrappedValue + step + parent.completion.count) % parent.completion.count
        }
        func chooseSuggestion() {
            let index = parent.completionIndex?.wrappedValue ?? 0
            guard parent.completion.indices.contains(index) else { return }
            completeLink(parent.completion[index])
        }
        func closeSuggestions() { setCompletion([]) }

        // MARK: Tapping links

        /// Where a tap touched down and whether that line was being edited, captured before the
        /// text view moves the cursor (and reveals the line's link syntax, which reflows it).
        private var touchDown: (index: Int, editingThatLine: Bool)?

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            guard let view, let position = view.closestPosition(to: touch.location(in: view)) else { touchDown = nil; return true }
            let index = view.offset(from: view.beginningOfDocument, to: position)
            let text = view.text as NSString
            let clamp = { (i: Int) in min(i, max(text.length - 1, 0)) }
            let line = text.paragraphRange(for: NSRange(location: clamp(index), length: 0))
            let cursorLine = text.paragraphRange(for: NSRange(location: clamp(view.selectedRange.location), length: 0))
            touchDown = (index, view.isFirstResponder && line == cursorLine)
            return true
        }

        // Tapping a link opens it (put the cursor on the line first to edit the link itself).
        @objc func tapped(_ gesture: UITapGestureRecognizer) {
            guard let view, let down = touchDown, !down.editingThatLine else { return }
            touchDown = nil
            if let target = PadLiveStyle.wikiTarget(at: down.index, in: view.text) {
                parent.onFollowLink(target)
            } else if let address = PadLiveStyle.markdownLinkTarget(at: down.index, in: view.text) {
                // Stay out of editing: the tap was for the link, not to type.
                view.resignFirstResponder()
                parent.onOpenLink(address)
            }
        }
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}

/// The editor as the screen around it sees it: where the cursor is, and inserting text there.
final class PadEditorHandle {
    weak var coordinator: PadMarkdownEditor.Coordinator?
    var selection: NSRange { coordinator?.view?.selectedRange ?? NSRange(location: 0, length: 0) }
    /// Replaces `range` (or the selection) with `text`, as typing would.
    func insert(_ text: String, replacing range: NSRange? = nil) {
        guard let coordinator, let view = coordinator.view else { return }
        let target = range ?? view.selectedRange
        coordinator.replace(target, with: text, select: NSRange(location: target.location + (text as NSString).length, length: 0))
    }
    func format(_ format: MarkdownFormat) { coordinator?.format(format) }
    func focus() { coordinator?.view?.becomeFirstResponder() }
    /// Puts the cursor at `range` and scrolls so that line sits near the top.
    func reveal(_ range: NSRange) {
        guard let view = coordinator?.view else { return }
        let length = (view.text as NSString).length
        let target = NSRange(location: min(range.location, length), length: 0)
        view.selectedRange = target
        let glyphs = view.layoutManager.glyphRange(forCharacterRange: NSRange(location: target.location, length: 0), actualCharacterRange: nil)
        view.layoutManager.ensureLayout(forCharacterRange: NSRange(location: 0, length: min(length, NSMaxRange(range) + 1)))
        let rect = view.layoutManager.boundingRect(forGlyphRange: glyphs, in: view.textContainer)
        let maxY = max(0, view.contentSize.height - view.bounds.height + view.adjustedContentInset.bottom)
        let y = min(maxY, max(-view.adjustedContentInset.top, rect.minY + view.textContainerInset.top - 60))
        view.setContentOffset(CGPoint(x: 0, y: y), animated: !UIAccessibility.isReduceMotionEnabled)
    }
    /// Replaces the whole text as one undoable edit (moving a section).
    func replaceAll(with text: String) {
        guard let coordinator, let view = coordinator.view else { return }
        coordinator.replace(NSRange(location: 0, length: (view.text as NSString).length), with: text)
    }
}

/// Text to insert at the cursor, once (a new id each time).
struct PadTextInsert: Equatable {
    let id = UUID()
    let text: String
}

/// An extra button on the bar above the keyboard.
struct PadEditorTool {
    let symbol: String
    let title: String
    let action: () -> Void
}

extension PadLiveStyle.Palette {
    /// Changes when the colours change (to restyle).
    var key: String { "\(ink.hashValue)|\(accent.hashValue)|\(faint.hashValue)" }
}
