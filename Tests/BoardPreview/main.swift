@testable import KasterApp
import Foundation

let source = "# Argument\n\nSee [[Evidence]]."
let settings = BoardPrintSettings(size: 9, dots: false, portrait: false, engine: .typst, color: .black)
func page(_ titles: [String: String], _ settings: BoardPrintSettings) -> BoardPageInput {
    let card = KasterTypesetter.prepare(source, links: false, linkTitles: titles)
    return BoardPageInput(source: source, card: card, settings: settings)
}

let first = page(["name:evidence": "Original"], settings)
precondition(page(["name:evidence": "Original", "name:another": "Unrelated"], settings).canReuse(first))
precondition(!page(["name:evidence": "New title"], settings).canReuse(first))
var changed = settings
changed.themeRight.toggle()
precondition(!page(["name:evidence": "Original"], changed).canReuse(first))
var illustrated = first.card
illustrated.images = ["figure.png": URL(fileURLWithPath: "/tmp/figure.png")]
let figure = BoardPageInput(source: source, card: illustrated, settings: settings)
precondition(!figure.canReuse(figure))
print("Board previews reuse unchanged pages and refresh linked titles, illustrations and settings")
