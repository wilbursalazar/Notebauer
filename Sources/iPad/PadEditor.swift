import SwiftUI
import UIKit

// MARK: Live styling

/// Wordbauer's Live editor on iPad: Markdown stays plain text on disk, but on screen the symbols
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

    /// Styles the whole text. `reveal` = the paragraphs touched by the selection (symbols shown).
    static func apply(to storage: NSTextStorage, typography: EditorTypography, scale: CGFloat, palette: Palette, reveal: NSRange) {
        let text = storage.string as NSString
        let full = NSRange(location: 0, length: text.length)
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
        if let front = frontmatter(in: storage.string) {
            add([.font: UIFont.monospacedSystemFont(ofSize: 12 * scale, weight: .regular), .foregroundColor: UIColor.secondaryLabel], front)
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
        let codeless = CardSyntax.blankingCode(storage.string) as NSString
        each("(?<![\\w#&])#[A-Za-z][\\w/-]*") { match in
            if match.range.location < codeless.length, codeless.character(at: match.range.location) == 35 { add([.foregroundColor: palette.accent], match.range) }
        }
        // Symbols last, so each keeps the size of the text it wraps.
        for (range, font) in markers {
            let visible = reveal.location != NSNotFound && touchesLine(range, reveal, text)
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

/// UITextView that writes Markdown for the standard formatting commands (⌘B, ⌘I, ⌘U and the
/// text menu) instead of rich text.
final class PadTextView: UITextView {
    var onFormat: ((String) -> Void)?
    override func toggleBoldface(_ sender: Any?) { onFormat?("**") }
    override func toggleItalics(_ sender: Any?) { onFormat?("*") }
    override func toggleUnderline(_ sender: Any?) { onFormat?("==") }
}

/// The Live editor for SwiftUI.
struct PadMarkdownEditor: UIViewRepresentable {
    @Binding var text: String
    var typography: EditorTypography = .card
    var scale: CGFloat = 1
    var palette = PadLiveStyle.Palette()
    /// Card titles, for [[ completion.
    var linkTitles: [String] = []
    var onFollowLink: (String) -> Void = { _ in }
    /// A Markdown link's address was tapped ([label](address)), e.g. a highlight's page link.
    var onOpenLink: (String) -> Void = { _ in }
    @Binding var completion: [String]
    /// Set to insert a chosen [[link]] in place of the typed "[[query".
    var insertLink: PadLinkInsert? = nil

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> PadTextView {
        let view = PadTextView()
        view.delegate = context.coordinator
        view.backgroundColor = .clear
        view.smartQuotesType = .no
        view.smartDashesType = .no
        view.autocorrectionType = .default
        view.alwaysBounceVertical = true
        view.keyboardDismissMode = .interactive
        view.textContainerInset = UIEdgeInsets(top: 24, left: 20, bottom: 120, right: 20)
        view.text = text
        view.onFormat = { [weak coordinator = context.coordinator] marker in coordinator?.wrap(marker) }
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped(_:)))
        tap.delegate = context.coordinator
        view.addGestureRecognizer(tap)
        context.coordinator.view = view
        context.coordinator.restyle()
        return view
    }

    func updateUIView(_ view: PadTextView, context: Context) {
        context.coordinator.parent = self
        if view.text != text {
            let selection = view.selectedRange
            view.text = text
            view.selectedRange = NSRange(location: min(selection.location, (text as NSString).length), length: 0)
            context.coordinator.restyle()
        } else if context.coordinator.styled != typography || context.coordinator.styledScale != scale {
            context.coordinator.restyle()
        }
        if let link = insertLink, link.id != context.coordinator.insertedLink {
            context.coordinator.insertedLink = link.id
            context.coordinator.completeLink(link.title)
        }
    }

    final class Coordinator: NSObject, UITextViewDelegate, UIGestureRecognizerDelegate {
        var parent: PadMarkdownEditor
        weak var view: PadTextView?
        var styled: EditorTypography?
        var styledScale: CGFloat = 0
        var insertedLink: UUID?
        private var revealed = NSRange(location: NSNotFound, length: 0)
        init(_ parent: PadMarkdownEditor) { self.parent = parent }

        func restyle() {
            guard let view, view.markedTextRange == nil else { return }
            // Symbols show only on the line being edited; with no editing, none show.
            let selection = view.isFirstResponder ? view.selectedRange : NSRange(location: NSNotFound, length: 0)
            PadLiveStyle.apply(to: view.textStorage, typography: parent.typography, scale: parent.scale, palette: parent.palette, reveal: selection)
            view.typingAttributes = [.font: parent.typography.font(parent.typography.bodySize * parent.scale), .foregroundColor: parent.palette.ink]
            styled = parent.typography; styledScale = parent.scale; revealed = selection
        }

        func textViewDidBeginEditing(_ textView: UITextView) { restyle() }
        func textViewDidEndEditing(_ textView: UITextView) { restyle() }

        func textViewDidChange(_ textView: UITextView) {
            parent.text = textView.text
            restyle()
            updateCompletion()
        }

        func textViewDidChangeSelection(_ textView: UITextView) {
            // Reveal symbols on the new line and hide them on the old one.
            let text = textView.text as NSString
            let line = { (range: NSRange) -> NSRange in
                guard range.location != NSNotFound, range.location <= text.length else { return range }
                return text.paragraphRange(for: NSRange(location: min(range.location, max(text.length - 1, 0)), length: 0))
            }
            if line(textView.selectedRange) != line(revealed) { restyle() }
            updateCompletion()
        }

        // ⌘B / ⌘I / ⌘U and the Format menu: wrap the selection in Markdown markers.
        func wrap(_ marker: String) {
            guard let view else { return }
            let range = view.selectedRange
            let selected = (view.text as NSString).substring(with: range)
            if let textRange = view.textRange(from: view.position(from: view.beginningOfDocument, offset: range.location)!,
                                              to: view.position(from: view.beginningOfDocument, offset: NSMaxRange(range))!) {
                view.replace(textRange, withText: marker + selected + marker)
                view.selectedRange = NSRange(location: range.location + (marker as NSString).length, length: range.length)
            }
        }

        func prefixLine(_ prefix: String) {
            guard let view else { return }
            let text = view.text as NSString
            let line = text.paragraphRange(for: NSRange(location: view.selectedRange.location, length: 0))
            let current = text.substring(with: line)
            let stripped = current.replacingOccurrences(of: "^#{1,6} ", with: "", options: .regularExpression)
            if let start = view.position(from: view.beginningOfDocument, offset: line.location),
               let end = view.position(from: start, offset: line.length), let range = view.textRange(from: start, to: end) {
                view.replace(range, withText: prefix + stripped)
            }
        }

        func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
            let format = UIMenu(title: "Format", image: UIImage(systemName: "textformat"), children: [
                UIAction(title: "Bold", image: UIImage(systemName: "bold")) { [weak self] _ in self?.wrap("**") },
                UIAction(title: "Italic", image: UIImage(systemName: "italic")) { [weak self] _ in self?.wrap("*") },
                UIAction(title: "Highlight", image: UIImage(systemName: "highlighter")) { [weak self] _ in self?.wrap("==") },
                UIAction(title: "Strikethrough", image: UIImage(systemName: "strikethrough")) { [weak self] _ in self?.wrap("~~") },
                UIAction(title: "Code", image: UIImage(systemName: "chevron.left.forwardslash.chevron.right")) { [weak self] _ in self?.wrap("`") },
                UIAction(title: "Heading 1") { [weak self] _ in self?.prefixLine("# ") },
                UIAction(title: "Heading 2") { [weak self] _ in self?.prefixLine("## ") },
                UIAction(title: "Heading 3") { [weak self] _ in self?.prefixLine("### ") },
                UIAction(title: "Link to Card", image: UIImage(systemName: "link")) { [weak self] _ in self?.wrapLink() },
            ])
            return UIMenu(children: suggestedActions + [format])
        }

        func wrapLink() {
            guard let view else { return }
            let range = view.selectedRange
            if range.length > 0 { wrap("[[") ; fixClosing(); return }
            view.insertText("[[")
            updateCompletion()
        }
        private func fixClosing() {
            // wrap("[[") produced "[[x[[" — make it "[[x]]".
            guard let view else { return }
            let text = view.text as NSString
            let range = view.selectedRange
            let closing = NSRange(location: NSMaxRange(range), length: 2)
            guard NSMaxRange(closing) <= text.length, text.substring(with: closing) == "[[",
                  let start = view.position(from: view.beginningOfDocument, offset: closing.location),
                  let end = view.position(from: start, offset: 2), let textRange = view.textRange(from: start, to: end) else { return }
            view.replace(textRange, withText: "]]")
        }

        // [[ completion: the text typed after an unclosed "[[" on this line.
        private var linkQueryRange: NSRange?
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
            if parent.completion != list { DispatchQueue.main.async { self.parent.completion = list } }
        }
        func completeLink(_ title: String) {
            guard let view, let range = linkQueryRange,
                  let start = view.position(from: view.beginningOfDocument, offset: range.location),
                  let end = view.position(from: start, offset: range.length), let textRange = view.textRange(from: start, to: end) else { return }
            view.replace(textRange, withText: "[[\(title)]]")
            setCompletion([])
        }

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
