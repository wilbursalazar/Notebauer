import SwiftUI
import AppKit

/// Every button the selection toolbar can show: each format Markdown and Wordbauer's Typst
/// typesetting both render. Settings ▸ Cards turns each one on or off.
enum SelectionToolbarItem: String, CaseIterable, Identifiable {
    case bold, italic, underline, strike, highlight, superscript, subscriptText, smallCaps, code
    case heading1, heading2, heading3, bullet, numbered, task, quote, codeBlock
    case cardLink, webLink, footnote, zotero
    case math, blockMath

    static let key = "kasterSelectionToolbar"
    var id: String { rawValue }

    enum Group: String, CaseIterable, Identifiable {
        case text = "Text", paragraph = "Paragraphs", links = "Links and sources", math = "Math"
        var id: String { rawValue }
    }
    var group: Group {
        switch self {
        case .bold, .italic, .underline, .strike, .highlight, .superscript, .subscriptText, .smallCaps, .code: return .text
        case .heading1, .heading2, .heading3, .bullet, .numbered, .task, .quote, .codeBlock: return .paragraph
        case .cardLink, .webLink, .footnote, .zotero: return .links
        case .math, .blockMath: return .math
        }
    }

    /// The buttons shown before anything is changed in Settings (the toolbar as it was).
    static let defaults: [SelectionToolbarItem] = allCases.filter { [.bold, .italic, .highlight, .code, .heading1, .heading2, .heading3, .bullet, .cardLink, .math, .zotero].contains($0) }

    var name: String {
        switch self {
        case .bold: return "Bold"
        case .italic: return "Italic"
        case .underline: return "Underline"
        case .strike: return "Strikethrough"
        case .highlight: return "Highlight"
        case .superscript: return "Superscript"
        case .subscriptText: return "Subscript"
        case .smallCaps: return "Small caps"
        case .code: return "Inline code"
        case .heading1: return "Heading 1"
        case .heading2: return "Heading 2"
        case .heading3: return "Heading 3"
        case .bullet: return "Bullet list"
        case .numbered: return "Numbered list"
        case .task: return "Checkbox"
        case .quote: return "Quote"
        case .codeBlock: return "Code block"
        case .cardLink: return "Card link [[…]]"
        case .webLink: return "Web link"
        case .footnote: return "Footnote"
        case .zotero: return "Zotero source"
        case .math: return "Inline math $…$"
        case .blockMath: return "Display math $$…$$"
        }
    }

    /// How the button shows: text (with optional styling) or an SF Symbol.
    enum Face { case text(String, NSFont, [NSAttributedString.Key: Any] = [:]), symbol(String) }
    var face: Face {
        let regular = NSFont.systemFont(ofSize: 12), bold = NSFont.boldSystemFont(ofSize: 12)
        switch self {
        case .bold: return .text("B", bold)
        case .italic: return .text("I", NSFontManager.shared.convert(regular, toHaveTrait: .italicFontMask))
        case .underline: return .text("U", regular, [.underlineStyle: NSUnderlineStyle.single.rawValue])
        case .strike: return .text("S", regular, [.strikethroughStyle: NSUnderlineStyle.single.rawValue])
        case .highlight: return .symbol("highlighter")
        case .superscript: return .symbol("textformat.superscript")
        case .subscriptText: return .symbol("textformat.subscript")
        case .smallCaps: return .text("Sᴄ", NSFont.systemFont(ofSize: 12, weight: .medium))
        case .code: return .symbol("chevron.left.forwardslash.chevron.right")
        case .heading1: return .text("H1", NSFont.boldSystemFont(ofSize: 11))
        case .heading2: return .text("H2", NSFont.boldSystemFont(ofSize: 10.5))
        case .heading3: return .text("H3", NSFont.boldSystemFont(ofSize: 10))
        case .bullet: return .symbol("list.bullet")
        case .numbered: return .symbol("list.number")
        case .task: return .symbol("checklist")
        case .quote: return .symbol("text.quote")
        case .codeBlock: return .symbol("curlybraces")
        case .cardLink: return .symbol("link")
        case .webLink: return .symbol("globe")
        case .footnote: return .text("[¹]", NSFont.systemFont(ofSize: 11, weight: .medium))
        case .zotero: return .symbol("books.vertical")
        case .math: return .text("$", NSFont.systemFont(ofSize: 13, weight: .medium))
        case .blockMath: return .text("$$", NSFont.systemFont(ofSize: 12, weight: .medium))
        }
    }

    var help: String {
        switch self {
        case .bold: return "Bold (**text**)"
        case .italic: return "Italic (*text*)"
        case .underline: return "Underline (<u>text</u>)"
        case .strike: return "Strikethrough (~~text~~)"
        case .highlight: return "Highlight (==text==)"
        case .superscript: return "Superscript (<sup>text</sup>): x², 1st"
        case .subscriptText: return "Subscript (<sub>text</sub>): H₂O"
        case .smallCaps: return "Small caps (<sc>text</sc>)"
        case .code: return "Inline code (`text`)"
        case .heading1: return "Heading 1"
        case .heading2: return "Heading 2"
        case .heading3: return "Heading 3"
        case .bullet: return "Bullet list"
        case .numbered: return "Numbered list"
        case .task: return "Checkbox list"
        case .quote: return "Block quote (> text)"
        case .codeBlock: return "Code block (``` … ```)"
        case .cardLink: return "Wrap the selection in a [[card link]]"
        case .webLink: return "Web link: [text](address), with the address selected to paste over"
        case .footnote: return "Typed footnote: [^n] after the selection, its note at the end of the card"
        case .zotero: return "Add a Zotero source (⌘⇧F)"
        case .math:
            return (UserDefaults.standard.string(forKey: "kasterTypesetEngine") ?? "typst") == "latex"
                ? "Inline math ($…$), LaTeX syntax, e.g. \\frac{a}{b}" : "Inline math ($…$), Typst syntax, e.g. frac(a, b); LaTeX commands also work"
        case .blockMath: return "Display math on its own lines ($$ … $$)"
        }
    }

    var format: LinkCompletionTextView.SelectionFormat? {
        switch self {
        case .bold: return .bold
        case .italic: return .italic
        case .underline: return .underline
        case .strike: return .strike
        case .highlight: return .highlight
        case .superscript: return .superscript
        case .subscriptText: return .subscriptText
        case .smallCaps: return .smallCaps
        case .code: return .code
        case .heading1: return .heading
        case .heading2: return .heading2
        case .heading3: return .heading3
        case .bullet: return .bullet
        case .numbered: return .numbered
        case .task: return .task
        case .quote: return .quote
        case .codeBlock: return .codeBlock
        case .cardLink: return .link
        case .webLink: return .webLink
        case .footnote: return .footnote
        case .zotero: return nil
        case .math: return .math
        case .blockMath: return .blockMath
        }
    }

    /// The saved choice ("" means the defaults), in toolbar order.
    static func enabled(_ stored: String) -> [SelectionToolbarItem] {
        guard !stored.isEmpty else { return defaults }
        let names = Set(stored.split(separator: ",").map(String.init))
        return allCases.filter { names.contains($0.rawValue) }
    }
    static func store(_ items: Set<SelectionToolbarItem>) -> String {
        let ordered = allCases.filter { items.contains($0) }
        if ordered == defaults { return "" }
        return ordered.isEmpty ? "none" : ordered.map(\.rawValue).joined(separator: ",")
    }
}

/// Settings ▸ Cards: a switch for every selection-toolbar button.
struct SelectionToolbarSettings: View {
    @AppStorage(SelectionToolbarItem.key) private var stored = ""
    private var enabled: Set<SelectionToolbarItem> { Set(SelectionToolbarItem.enabled(stored)) }

    var body: some View {
        ForEach(SelectionToolbarItem.Group.allCases) { group in
            VStack(alignment: .leading, spacing: 6) {
                Text(group.rawValue).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 160), alignment: .leading)], alignment: .leading, spacing: 6) {
                    ForEach(SelectionToolbarItem.allCases.filter { $0.group == group }) { item in
                        Toggle(isOn: Binding(get: { enabled.contains(item) }, set: { on in
                            var next = enabled
                            if on { next.insert(item) } else { next.remove(item) }
                            stored = SelectionToolbarItem.store(next)
                        })) { Text(item.name) }
                        .toggleStyle(.checkbox).help(item.help)
                    }
                }
            }
        }
        HStack {
            Text("\(enabled.count) of \(SelectionToolbarItem.allCases.count) buttons shown. A long toolbar wraps onto a second row.")
                .font(.caption).foregroundStyle(.secondary)
            Spacer()
            Button("Restore Defaults") { stored = "" }.disabled(stored.isEmpty)
        }
    }
}
