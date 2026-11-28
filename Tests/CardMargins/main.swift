@testable import NotebauerCore
import Foundation
import PDFKit

// Card margins (Settings ▸ Text on cards): 2/8, 3/8 or 4/8 in reach the typeset page, the text
// width used for drawings, and the preview request (so it re-typesets when the margin changes).
let defaults = UserDefaults.standard
let saved = defaults.object(forKey: CardMargin.key)
defer { if let saved { defaults.set(saved, forKey: CardMargin.key) } else { defaults.removeObject(forKey: CardMargin.key) } }

defaults.removeObject(forKey: CardMargin.key)
precondition(CardMargin.stored == .standard && CardMargin.standard.points == 27, "3/8 in by default")
for margin in CardMargin.allCases {
    defaults.set(margin.rawValue, forKey: CardMargin.key)
    let layout = TypesetLayout.card(portrait: false, fontSize: 9, dotGrid: true)
    let source = NotebauerTypesetter.typstSource(cardCount: 1, layout: layout)
    precondition(source.contains("margin: \(margin.points)pt"), "page margin \(margin.points)pt")
    precondition(source.contains("dx: \(margin.points)pt, dy: \(margin.points)pt"), "dot grid follows the margin")
    precondition(NotebauerTypesetter.textWidth(layout).width == 360 - 2 * margin.points)
}
precondition(CardMargin.narrow.points == 18 && CardMargin.wide.points == 36)

// The preview re-typesets when only the margin changes.
let a = TypesetPreview.Request(text: "# Card", cardURL: nil, portrait: false, fontSize: 9, dotGrid: false, engine: .typst, wantsDocument: false, margin: 27)
var b = a; b.margin = 18
precondition(a != b && !b.sameSettings(as: a), "a margin change is a new layout, not a text edit")

// A narrow-margin card really typesets (Typst), with more room for text.
if NotebauerTypesetter.isAvailable(.typst) {
    defaults.set(CardMargin.narrow.rawValue, forKey: CardMargin.key)
    let card = NotebauerTypesetter.prepare("# Narrow margins\n\nMore words fit on each line of the card.", cardURL: nil, links: false)
    guard case .success(let pdf) = NotebauerTypesetter.render([card], layout: .card(portrait: false, fontSize: 9, dotGrid: false), engine: .typst) else { fatalError("typeset failed") }
    precondition(PDFDocument(data: pdf)?.pageCount == 1)
}
print("Card margins: 2/8, 3/8, 4/8 in reach the page, drawings' width and the preview; narrow cards typeset")
