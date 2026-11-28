@testable import NotebauerApp
import Foundation

// A board card's drawing is kept by what it prints: its text with the numbers and titles of the
// cards it links to, its orientation, the print settings and its images. Unrelated changes reuse it.
let source = "# Argument\n\nSee [[Evidence]]."
let settings = BoardPrintSettings(size: 9, dots: false, portrait: false, engine: .typst, color: .black)
func key(_ titles: [String: String], _ settings: BoardPrintSettings, source: String = source, portrait: Bool = false) -> String {
    BoardImageCache.key(NotebauerTypesetter.prepare(source, links: false, linkTitles: titles), portrait: portrait, settings: settings)
}

let first = key(["name:evidence": "Original"], settings)
precondition(key(["name:evidence": "Original", "name:another": "Unrelated"], settings) == first, "another card's title doesn't redraw this one")
precondition(key(["name:evidence": "New title"], settings) != first, "a linked card's new title redraws")
precondition(key(["name:evidence": "Original"], settings, source: source + " More.") != first, "an edit redraws")
precondition(key(["name:evidence": "Original"], settings, portrait: true) != first, "orientation redraws")
var changed = settings
changed.themeRight.toggle()
precondition(key(["name:evidence": "Original"], changed) != first, "print settings redraw")

// Images: a newer image file redraws even though the text is the same.
var illustrated = NotebauerTypesetter.prepare(source, links: false, linkTitles: ["name:evidence": "Original"])
illustrated.images = ["figure.png": URL(fileURLWithPath: "/tmp/figure.png")]
let old = BoardImageCache.key(illustrated, portrait: false, settings: settings, imageDates: ["100"])
precondition(old != first && BoardImageCache.key(illustrated, portrait: false, settings: settings, imageDates: ["200"]) != old)

// Drawing a card that prints exactly as before does no work (no typesetting, no new data).
let card = LibraryCard(url: URL(fileURLWithPath: "/vault/Argument.md"), path: "Argument", title: "Argument", cardID: nil, content: source)
let current = BoardImageCache.key(NotebauerTypesetter.prepare(source, cardURL: card.url, links: false, themes: settings.themes,
                                                          linkNumbers: LibraryIndex.empty.linkNumbers, linkTitles: LibraryIndex.empty.linkTitles),
                                 portrait: false, settings: settings)
let unchanged = BoardImages.draw(card, settings: settings, index: .empty, unless: current)
precondition(unchanged?.key == current && unchanged?.data == nil, "an unchanged card isn't redrawn")

// The refresh setting: only Refresh (⌘R) by default; a delay redraws after a pause in typing.
UserDefaults.standard.removeObject(forKey: BoardImages.delayKey)
precondition(BoardImages.refreshDelay == 0)
UserDefaults.standard.set(5.0, forKey: BoardImages.delayKey)
precondition(BoardImages.refreshDelay == 5)
UserDefaults.standard.removeObject(forKey: BoardImages.delayKey)

print("Board drawings are kept by what they print; unrelated changes reuse them; unchanged cards aren't redrawn")
