@testable import KasterCore
import Foundation
import PDFKit

let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: root) }
func put(_ name: String, _ body: String) throws {
    try Data(body.utf8).write(to: root.appendingPathComponent(name + ".md"))
}
try put("Initial", "---\ncard_id: 21\nuid: abc12345\n---\n# New title\n")
try put("Child", "---\ncard_id: 21/1\n---\n# Child\n")
try put("Branch", "---\ncard_id: 21/1a\n---\n# Branch\n")
try put("Sibling", "---\ncard_id: 21/2\n---\n# Sibling\n")
let index = LibraryIndex(snapshot: LibrarySnapshot.load(folder: root)!, root: root)
let tree = CardTree(index.cards(in: .zettel))
let child = index.card(path: "Child")!
precondition(tree.destination(from: child, direction: .parent)?.path == "Initial")
precondition(tree.destination(from: child, direction: .next)?.path == "Sibling")
precondition(tree.destination(from: child, direction: .child)?.path == "Branch")
precondition(tree.destination(from: child, direction: .previous) == nil)
precondition(CardSyntax.WikiTarget("Initial").displayTitle(index.linkTitles) == "New title")
precondition(CardSyntax.WikiTarget("Initial#Evidence|My label").displayTitle(index.linkTitles) == "My label")
let printed = KasterTypesetter.prepare("[[Initial]]", links: false, linkTitles: index.linkTitles)
precondition(printed.markdown.contains("New title"))
precondition(NoteEditing.firstLine(in: "\nPlain text\n# Later") == "Plain text")
precondition(NoteEditing.firstLine(in: "---\nuid: abc\n---\n# Heading") == "Heading")
precondition(NoteEditing.firstLine(in: KasterMode.research.template, template: KasterMode.research.template) == nil)
let boardURL = BoardFiles.url(root)
var b = NamedBoard(name: "Chapter")
let a = BoardPin(uid: "abc12345", path: "Initial", position: CGPoint(x: 100,y: 0))
let c = BoardPin(uid: nil, path: "Child", position: .zero)
b.pins = [a,c]
precondition(b.readingOrder.map(\.id) == [c.id,a.id])
b.move(c.id, before: a.id)
try BoardFiles.save([b], replacing: [], at: boardURL)
let loaded = try BoardFiles.read(boardURL)
precondition(loaded == [b] && loaded[0].pins[1].card(in: index)?.title == "New title")
do { try BoardFiles.save([], replacing: [], at: boardURL); fatalError("Stale board write succeeded") } catch {}
let renamed = root.appendingPathComponent("Renamed child.md")
let old = root.appendingPathComponent("Child.md")
let boardMove = try BoardFiles.following([(old, renamed)], in: root)!
let journal = root.appendingPathComponent(".test-journal")
try VaultChanges(journalFolder: journal).apply(VaultChange(summary: "Move a pinned card", steps: [.move(old.path, renamed.path), boardMove]))
let movedIndex = LibraryIndex(snapshot: LibrarySnapshot.load(folder: root)!, root: root)
let updatedBoard = try BoardFiles.read(boardURL)[0]
precondition(updatedBoard.pins[0].card(in: movedIndex)?.path == "Renamed child")
let source = ZoteroSource(key: "ABCD1234", library: "personal", pdf: nil, cite: "Eco, How to Write a Thesis")
let line = "Source: " + ZoteroFootnote.citation(source, page: "42")
try put("Reading source", line)
let sources = FootnoteBibliography.collect(LibrarySnapshot.load(folder: root)!.cards)
precondition(sources.contains { $0.zotero?.key == source.key })
let citation = FootnoteSources.parse(line).first!
precondition(citation.zotero?.key == source.key && citation.page == "42")
precondition(FootnoteSources.apply(FootnoteSources.removing(label: citation.label, in: line), to: line).isEmpty)
if KasterTypesetter.isAvailable(.typst) {
    let size = CGSize(width: 595, height: 842)
    let card = KasterTypesetter.prepare("Document on A4", links: false)
    guard case .success(let data) = KasterTypesetter.render([card], layout: .document(fontSize: 11, paper: size), engine: .typst),
          let pdf = PDFDocument(data: data), let page = pdf.page(at: 0) else { fatalError("Missing document PDF") }
    precondition(page.bounds(for: .mediaBox).size == size)
}
for kind in CardDiagram.Kind.allCases {
    var diagram = CardDiagram(kind)
    diagram.values = kind == .quadrants ? ["Receipts","Archives","Memory","Letters"] : ["Reading","Evidence","Writing"]
    precondition(CardDiagram.at(12, in: diagram.markdown)?.0 == diagram)
    if KasterTypesetter.isAvailable(.typst) {
        let body = KasterTypesetter.prepare(diagram.markdown, links: false)
        switch KasterTypesetter.render([body], layout: .card(portrait: false, fontSize: 9, dotGrid: false), engine: .typst) {
        case .success(let data):
            let pdf = PDFDocument(data: data)!
            precondition(pdf.pageCount == 1 && diagram.values.allSatisfy { pdf.string?.contains($0) == true }, "\(kind): \(pdf.string ?? "")")
        case .failure(let err): fatalError("\(kind): \(err)")
        }
    }
}
print("Board persistence, ordered navigation, titles, citations, first-line filenames and diagram printing passed")

var piled = NamedBoard(name: "Manuscript")
piled.pins = [a, c]
let pile = BoardPile(title: "Evidence", position: CGPoint(x: 300, y: 200))
piled.piles.append(pile)
piled.raise(a.id)
piled.put(a.id, in: pile.id)
piled.put(c.id, in: pile.id)
precondition(piled.topCard(in: pile.id)?.id == c.id)
piled.raise(a.id)
precondition(piled.topCard(in: pile.id)?.id == a.id)
precondition(piled.readingOrder.map(\.id) == [a.id, c.id] && piled.pins.map(\.id) == [a.id, c.id])
precondition(try! JSONDecoder().decode(NamedBoard.self, from: JSONEncoder().encode(piled)) == piled)
piled.unstack(pile.id)
precondition(piled.piles.isEmpty && piled.pins.allSatisfy { $0.pileID == nil })
let legacyBoard = #"{"id":"\#(UUID())","name":"Old board","pins":[],"freeform":true,"snap":false}"#
precondition(try! JSONDecoder().decode(NamedBoard.self, from: Data(legacyBoard.utf8)).piles.isEmpty)
let oldTitleURL = root.appendingPathComponent("Column Column Column.md")
precondition(KasterVault.displayTitle(for: oldTitleURL, text: "test") == "test")
precondition(KasterVault.filenamePolicy(for: oldTitleURL, previous: "# Column Column Column") == "automatic")
precondition(KasterVault.filenamePolicy(for: oldTitleURL, previous: "# A different title") == "explicit")
precondition(KasterVault.generatedFilename(for: oldTitleURL, content: "test") == "test.md")
print("Board layers, named piles, legacy boards, and replacement first-line titles passed")
