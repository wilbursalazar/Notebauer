@testable import NotebauerCore
import Foundation

// Reader → cards: highlights become cards with a real footnote citation and page that links back
// to the highlight; vault PDFs keep their citation and highlights in .kaster-reader.json; Zotero
// highlights round-trip through Zotero's annotation JSON.
let zotero = ZoteroSource(key: "ITEM1234", library: "personal", pdf: "ATT56789", cite: "Lim, *The Notecard System*")
let source = ReaderSource(pdf: URL(fileURLWithPath: "/tmp/lim.pdf"), zotero: zotero, manual: nil, vaultPath: nil)
let passage = "Cards are kept in boxes by project; when it is time to write, the cards for a chapter are pulled and laid out. More words follow here."
let highlight = ReaderHighlight(id: "ANNO0001", kind: .text, pageIndex: 47, pageLabel: "42", text: passage,
                                rects: [CGRect(x: 72, y: 500, width: 400, height: 12)])

// Titles: first words, whole words, no trailing punctuation, ≤ 60 characters.
let title = HighlightCards.title(from: passage)
precondition(title == "Cards are kept in boxes by project; when it is time to", title)
precondition(title.count <= 60)
precondition(HighlightCards.title(from: "  ") == "Highlight")
// Line-end hyphenation in PDF text is rejoined in the quote.
precondition(HighlightCards.quote("index-\ncards are\nmovable") == "> indexcards are movable")

// Citation: Zotero style + printed page, and the page link opens the highlight itself.
let citation = HighlightCards.citation(for: source, highlight: highlight)
precondition(citation.contains("[Lim, \\*The Notecard System\\*](zotero://select/library/items/ITEM1234)") || citation.contains("[Lim, *The Notecard System*](zotero://select/library/items/ITEM1234)"), citation)
precondition(citation.contains("zotero://open-pdf/library/items/ATT56789?annotation=ANNO0001&page=42"), citation)

// Quick card (the default), Research and Zettel shapes.
let quick = HighlightCards.card(highlight, source: source, mode: .quick)
precondition(quick.hasPrefix("# Cards are kept in boxes by project; when it is time to\n\n> Cards are kept"), quick)
precondition(quick.contains("laid out. More words follow here.[^1]\n\n[^1]: "), quick)
let research = HighlightCards.card(highlight, source: source, mode: .research)
precondition(research.contains("## Quotation\n\n> Cards") && research.contains("## Response\n\n"), research)
let zettel = HighlightCards.card(highlight, source: source, mode: .zettel)
precondition(zettel.contains("## Related cards"))
precondition(HighlightCardMode(rawValue: "quick")?.mode == .quick && HighlightCardMode.zettel.mode == .zettel)

// Figure highlights put the image on the card, with the same citation.
let figure = ReaderHighlight(id: "ANNO0002", kind: .area, pageIndex: 10, pageLabel: "5", text: "", rects: [CGRect(x: 0, y: 0, width: 10, height: 10)])
let figureCard = HighlightCards.card(figure, source: source, mode: .quick, image: "![](../Attachments/fig.png)")
precondition(figureCard.hasPrefix("# Figure from Lim, *The Notecard System*, 5\n\n![](../Attachments/fig.png)[^1]"), figureCard)

// Vault PDFs: the citation entered once, and a link back into the vault PDF at the highlight.
let manual = ManualCitation(author: "Ahrens", title: "How to Take Smart Notes", year: "2017")
precondition(manual.markdown == "Ahrens, *How to Take Smart Notes* (2017)")
let vaultSource = ReaderSource(pdf: URL(fileURLWithPath: "/v/Attachments/Smart Notes.pdf"), zotero: nil, manual: manual, vaultPath: "Attachments/Smart Notes.pdf")
let vaultHighlight = ReaderHighlight(id: "H-1", kind: .text, pageIndex: 3, pageLabel: "iv", text: "Write permanent notes.", rects: [])
let vaultCitation = HighlightCards.citation(for: vaultSource, highlight: vaultHighlight)
precondition(vaultCitation == "Ahrens, *How to Take Smart Notes* (2017), [iv](/Attachments/Smart%20Notes.pdf#page=4&highlight=H-1).", vaultCitation)

// Links back parse for both kinds.
let link = ReaderLinks.parse("zotero://open-pdf/library/items/ATT56789?annotation=ANNO0001&page=42")
precondition(link == ReaderLinks.Target(pdf: .zotero(attachment: "ATT56789", library: "personal"), page: 42, highlight: "ANNO0001"))
precondition(ReaderLinks.parse("/Attachments/Smart%20Notes.pdf#page=4&highlight=H-1") == ReaderLinks.Target(pdf: .vault("Attachments/Smart Notes.pdf"), page: 4, highlight: "H-1"))
precondition(ReaderLinks.parse("zotero://select/library/items/X") == nil && ReaderLinks.parse("/Zettel/Card.md") == nil)

// The vault file: citations and highlights, saved through the journal, guarded against edits made meanwhile.
let fm = FileManager.default
let root = fm.temporaryDirectory.appendingPathComponent("notebauer-reader-\(UUID().uuidString)", isDirectory: true)
try fm.createDirectory(at: root, withIntermediateDirectories: true)
defer { try? fm.removeItem(at: root) }
let changes = VaultChanges(journalFolder: root.appendingPathComponent(".journal"))
var file = ReaderVaultFile.read(root)
precondition(file.pdfs.isEmpty)
file.pdfs["Attachments/Smart Notes.pdf"] = .init(citation: manual, highlights: [vaultHighlight])
try file.save(to: root, previous: nil, changes: changes)
let reread = ReaderVaultFile.read(root)
precondition(reread.pdfs["Attachments/Smart Notes.pdf"]?.citation == manual)
precondition(reread.pdfs["Attachments/Smart Notes.pdf"]?.highlights.first?.text == "Write permanent notes.")
// Someone else changed the file meanwhile: a save from the old copy is refused, nothing lost.
let before = try Data(contentsOf: ReaderVaultFile.url(root))
try Data("{\"pdfs\":{}}".utf8).write(to: ReaderVaultFile.url(root))
var stale = reread; stale.pdfs["Other.pdf"] = .init()
do { try stale.save(to: root, previous: before, changes: changes); fatalError("stale save should be refused") } catch {}
let untouched = try String(contentsOf: ReaderVaultFile.url(root), encoding: .utf8)
precondition(untouched == "{\"pdfs\":{}}")

// Zotero annotation JSON both ways.
let item = ZoteroAnnotations.item(for: highlight, attachment: "ATT56789", pageHeight: 792)
precondition(item["itemType"] as? String == "annotation" && item["parentItem"] as? String == "ATT56789")
precondition(item["annotationType"] as? String == "highlight" && item["annotationText"] as? String == passage)
precondition(item["annotationPageLabel"] as? String == "42")
precondition(item["annotationSortIndex"] as? String == "00047|000000|00280", "\(item["annotationSortIndex"] ?? "")")
let back = ZoteroAnnotations.highlights(from: [["data": item.merging(["key": "ANNO0001"]) { a, _ in a }]])
precondition(back.count == 1 && back[0].id == "ANNO0001" && back[0].pageIndex == 47 && back[0].pageLabel == "42")
precondition(back[0].rects.first.map { abs($0.minX - 72) < 0.01 && abs($0.width - 400) < 0.01 } == true)
let areaItem = ZoteroAnnotations.item(for: figure, attachment: "ATT56789", pageHeight: 792)
precondition(areaItem["annotationType"] as? String == "image" && areaItem["annotationText"] == nil)
print("Reader: highlight cards (Quick, Research, Zettel, figures), citations with page links to the highlight, vault file, Zotero annotations")
