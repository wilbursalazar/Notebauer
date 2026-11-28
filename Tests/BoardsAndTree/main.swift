@testable import NotebauerCore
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
let printed = NotebauerTypesetter.prepare("[[Initial]]", links: false, linkTitles: index.linkTitles)
precondition(printed.markdown.contains("New title"))
precondition(NoteEditing.firstLine(in: "\nPlain text\n# Later") == "Plain text")
precondition(NoteEditing.firstLine(in: "---\nuid: abc\n---\n# Heading") == "Heading")
precondition(NoteEditing.firstLine(in: NotebauerMode.research.template, template: NotebauerMode.research.template) == nil)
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
if NotebauerTypesetter.isAvailable(.typst) {
    let size = CGSize(width: 595, height: 842)
    let card = NotebauerTypesetter.prepare("Document on A4", links: false)
    guard case .success(let data) = NotebauerTypesetter.render([card], layout: .document(fontSize: 11, paper: size), engine: .typst),
          let pdf = PDFDocument(data: data), let page = pdf.page(at: 0) else { fatalError("Missing document PDF") }
    precondition(page.bounds(for: .mediaBox).size == size)
}
for kind in CardDiagram.Kind.allCases {
    var diagram = CardDiagram(kind)
    diagram.values = kind == .quadrants ? ["Receipts","Archives","Memory","Letters"] : ["Reading","Evidence","Writing"]
    precondition(CardDiagram.at(12, in: diagram.markdown)?.0 == diagram)
    if NotebauerTypesetter.isAvailable(.typst) {
        let body = NotebauerTypesetter.prepare(diagram.markdown, links: false)
        switch NotebauerTypesetter.render([body], layout: .card(portrait: false, fontSize: 9, dotGrid: false), engine: .typst) {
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
precondition(NotebauerVault.displayTitle(for: oldTitleURL, text: "test") == "test")
precondition(NotebauerVault.filenamePolicy(for: oldTitleURL, previous: "# Column Column Column") == "automatic")
precondition(NotebauerVault.filenamePolicy(for: oldTitleURL, previous: "# A different title") == "explicit")
precondition(NotebauerVault.generatedFilename(for: oldTitleURL, content: "test") == "test.md")
print("Board layers, named piles, legacy boards, and replacement first-line titles passed")

// A folder board reopens by path and retains the arrangement while its Library membership changes.
for folder in ["Reading/Nested", "Reading list", "Other"] {
    try FileManager.default.createDirectory(at: root.appendingPathComponent(folder), withIntermediateDirectories: true)
}
func currentIndex() -> LibraryIndex { LibraryIndex(snapshot: LibrarySnapshot.load(folder: root)!, root: root) }
try put("Reading/First", "---\nuid: pin-first\n---\n# First")
try put("Reading/Nested/Second", "# Second")
try put("Reading list/Elsewhere", "# Elsewhere")
let liveID = try BoardFiles.openFolder("Reading", in: root)
let reopened = try BoardFiles.openFolder("Reading", in: root)
precondition(reopened == liveID)
var live = try BoardFiles.read(boardURL).first { $0.id == liveID }!
live.syncFolder(with: currentIndex())
precondition(Set(live.pins.map(\.path)) == ["Reading/First", "Reading/Nested/Second"])
let firstPin = live.pins.first { $0.path == "Reading/First" }!.id
let movedPoint = CGPoint(x: 177, y: 544)
live.pins[live.pins.firstIndex { $0.id == firstPin }!].position = movedPoint
live.piles.append(pile)
live.move(firstPin, before: nil)
live.put(firstPin, in: pile.id)
try FileManager.default.moveItem(at: root.appendingPathComponent("Reading/First.md"), to: root.appendingPathComponent("Reading/Renamed.md"))
try put("Reading/New", "# New")
live.syncFolder(with: currentIndex())
precondition(live.pins.map(\.path) == ["Reading/Nested/Second", "Reading/Renamed", "Reading/New"])
precondition(live.pins[1].id == firstPin && live.pins[1].pileID == pile.id && live.pins[1].position == movedPoint)
let unchanged = live
live.syncFolder(with: currentIndex())
precondition(live == unchanged)
try FileManager.default.moveItem(at: root.appendingPathComponent("Reading/Renamed.md"), to: root.appendingPathComponent("Other/Renamed.md"))
try FileManager.default.removeItem(at: root.appendingPathComponent("Reading/New.md"))
live.syncFolder(with: currentIndex())
precondition(live.pins.map(\.path) == ["Reading/Nested/Second"])
let emptyID = try BoardFiles.openFolder("Reading/Nested", in: root)
let folderMove = (from: root.appendingPathComponent("Reading"), to: root.appendingPathComponent("Renamed Folder"))
let followFolder = try BoardFiles.following([], in: root, folderMove: folderMove)!
try VaultChanges(journalFolder: journal).apply(VaultChange(summary: "Rename a board folder", steps: [.move(folderMove.from.path, folderMove.to.path), followFolder]))
let afterMove = try BoardFiles.read(boardURL)
precondition(afterMove.first { $0.id == liveID }?.sourceFolder == "Renamed Folder")
precondition(afterMove.first { $0.id == emptyID }?.sourceFolder == "Renamed Folder/Nested")
precondition(afterMove.first { $0.id == b.id }?.sourceFolder == nil)
print("Live folder board membership, reopen, nested folder rename and pile preservation passed")

// A folder board whose folder was deleted in Finder is hidden from the board menu, not erased;
// it comes back if the folder does.
let goneFolder = root.appendingPathComponent("Gone Folder", isDirectory: true)
try FileManager.default.createDirectory(at: goneFolder, withIntermediateDirectories: true)
let goneID = try BoardFiles.openFolder("Gone Folder", in: root)
let beforeDelete = try BoardFiles.read(boardURL)
precondition(BoardFiles.available(beforeDelete, in: root).contains { $0.id == goneID })
try FileManager.default.removeItem(at: goneFolder)
let afterDelete = try BoardFiles.read(boardURL)
precondition(afterDelete.contains { $0.id == goneID }, "the board's layout is kept")
let offered = BoardFiles.available(afterDelete, in: root)
precondition(!offered.contains { $0.id == goneID }, "a deleted folder's board is not offered")
precondition(offered.contains { $0.id == b.id }, "hand-made boards are always offered")
try FileManager.default.createDirectory(at: goneFolder, withIntermediateDirectories: true)
let afterReturn = try BoardFiles.read(boardURL)
precondition(BoardFiles.available(afterReturn, in: root).contains { $0.id == goneID })
print("Boards for deleted folders are hidden and return with the folder")
