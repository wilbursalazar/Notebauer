@testable import NotebauerCore
import Foundation

// The book reader's core: EPUB 3 and EPUB 2 books open (chapters, contents, printed pages,
// citation), highlights cite the printed page or the heading, notes go into cards, links to
// books parse, and renaming a PDF or EPUB carries every link and its highlights along.
let fm = FileManager.default
let work = fm.temporaryDirectory.appendingPathComponent("notebauer-book-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
try! fm.createDirectory(at: work, withIntermediateDirectories: true)
defer { try? fm.removeItem(at: work) }

func makeEPUB(_ name: String, files: [String: String]) -> URL {
    let folder = work.appendingPathComponent(name + "-src", isDirectory: true)
    for (path, text) in files {
        let url = folder.appendingPathComponent(path)
        try! fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try! text.write(to: url, atomically: true, encoding: .utf8)
    }
    let epub = work.appendingPathComponent(name + ".epub")
    let zip = Process()
    zip.executableURL = URL(fileURLWithPath: "/usr/bin/zip")
    zip.currentDirectoryURL = folder
    zip.arguments = ["-q", "-r", epub.path] + files.keys.sorted { $0 == "mimetype" ? true : $1 == "mimetype" ? false : $0 < $1 }
    try! zip.run(); zip.waitUntilExit()
    precondition(zip.terminationStatus == 0)
    return epub
}

let container = """
<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>
"""
let epub3 = makeEPUB("ahrens", files: [
    "mimetype": "application/epub+zip",
    "META-INF/container.xml": container,
    "OEBPS/content.opf": """
    <?xml version="1.0" encoding="UTF-8"?>
    <package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>How to Take Smart Notes</dc:title><dc:creator>Sönke Ahrens</dc:creator><dc:date>2017-02-24</dc:date></metadata>
    <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/></manifest>
    <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>
    """,
    "OEBPS/nav.xhtml": """
    <?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
    <nav epub:type="toc"><ol><li><a href="text/one.xhtml">Introduction</a><ol><li><a href="text/one.xhtml#slip">The Slip Box</a></li></ol></li>
    <li><a href="text/two%20b.xhtml">Everything You Need to Know</a></li></ol></nav>
    <nav epub:type="page-list"><ol><li><a href="text/one.xhtml#p1">1</a></li><li><a href="text/one.xhtml#p2">2</a></li><li><a href="text/two%20b.xhtml#p3">3</a></li></ol></nav>
    </body></html>
    """,
    "OEBPS/text/one.xhtml": "<html xmlns=\"http://www.w3.org/1999/xhtml\"><body><span id=\"p1\"/><h1>Introduction</h1><p>Writing is thinking.</p><span id=\"p2\"/><h2 id=\"slip\">The Slip Box</h2><p>Luhmann kept two boxes.</p></body></html>",
    "OEBPS/text/two b.xhtml": "<html xmlns=\"http://www.w3.org/1999/xhtml\"><body><span id=\"p3\"/><h1>Everything</h1><p>Notes.</p></body></html>",
    "OEBPS/style.css": "p { margin: 0 }",
])
let book = try! EPUBBook.open(epub3)
precondition(book.title == "How to Take Smart Notes" && book.author == "Sönke Ahrens" && book.year == "2017", "\(book.title) \(book.author) \(book.year)")
precondition(book.chapters.count == 2 && book.chapters[1].href == "text/two b.xhtml" && fm.fileExists(atPath: book.chapters[1].url.path), "\(book.chapters)")
precondition(book.toc.map(\.title) == ["Introduction", "The Slip Box", "Everything You Need to Know"], "\(book.toc)")
precondition(book.toc[1].chapter == 0 && book.toc[1].fragment == "slip" && book.toc[1].depth == 1)
precondition(book.pages.map(\.label) == ["1", "2", "3"] && book.pages[2].chapter == 1 && book.pages[1].fragment == "p2", "\(book.pages)")
precondition(book.locationLabel(page: 1, toc: 1, chapter: 0) == "2", "a printed page wins")
precondition(book.suggestedCitation == ManualCitation(author: "Ahrens", title: "How to Take Smart Notes", year: "2017"), "\(book.suggestedCitation)")
precondition(book.chapter(for: book.chapters[1].url) == 1)
precondition(try! EPUBBook.open(epub3).folder == book.folder, "the unpacked copy is reused")

// EPUB 2 (NCX) without page numbers: cite the heading before the passage.
let epub2 = makeEPUB("bible", files: [
    "mimetype": "application/epub+zip",
    "META-INF/container.xml": container,
    "OEBPS/content.opf": """
    <?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>Ignatius Catholic Study Bible</dc:title><dc:creator opf:role="aut">Hahn, Scott; Mitch, Curtis</dc:creator><dc:date>2018-12-21</dc:date></metadata>
    <manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="a" href="index_split_000.html" media-type="application/xhtml+xml"/>
    <item id="b" href="index_split_001.html" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="a"/><itemref idref="b"/></spine></package>
    """,
    "OEBPS/toc.ncx": """
    <?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
    <navPoint id="n1"><navLabel><text>The Gospel According to Matthew</text></navLabel><content src="index_split_000.html#m"/>
    <navPoint id="n2"><navLabel><text>Commentary on Matthew</text></navLabel><content src="index_split_001.html#c"/></navPoint></navPoint>
    </navMap></ncx>
    """,
    "OEBPS/index_split_000.html": "<html xmlns=\"http://www.w3.org/1999/xhtml\"><body><h2 id=\"m\">Matthew</h2><p>The book of the genealogy.</p></body></html>",
    "OEBPS/index_split_001.html": "<html xmlns=\"http://www.w3.org/1999/xhtml\"><body><p>Before.</p><h2 id=\"c\">Commentary</h2><p>1:1 book of the genealogy.</p></body></html>",
])
let bible = try! EPUBBook.open(epub2)
precondition(bible.toc.map(\.title) == ["The Gospel According to Matthew", "Commentary on Matthew"] && bible.toc[1].depth == 1, "\(bible.toc)")
precondition(bible.pages.isEmpty)
precondition(bible.locationLabel(page: nil, toc: 1, chapter: 1) == "“Commentary on Matthew”")
precondition(bible.locationLabel(page: nil, toc: nil, chapter: 1) == "“The Gospel According to Matthew”", "no heading yet in this chapter: the last one before it")
precondition(bible.suggestedCitation == ManualCitation(author: "Hahn and Mitch", title: "Ignatius Catholic Study Bible", year: "2018"))
if let real = ProcessInfo.processInfo.environment["NOTEBAUER_TEST_EPUB"] {
    let opened = try! EPUBBook.open(URL(fileURLWithPath: real))
    print("  \(opened.title) — \(opened.author) (\(opened.year)): \(opened.chapters.count) chapters, \(opened.toc.count) contents entries, \(opened.pages.count) printed pages")
    print("  first headings: \(opened.toc.prefix(4).map(\.title))")
}

// A highlight in a vault EPUB: the card cites the heading, links back by chapter, carries the note.
let source = ReaderSource(pdf: work.appendingPathComponent("Attachments/Bible.epub"), zotero: nil,
                          manual: bible.suggestedCitation, vaultPath: "Attachments/Bible.epub")
precondition(source.isBook)
var highlight = ReaderHighlight(id: "H1", kind: .text, pageIndex: 1, pageLabel: "“Commentary on Matthew”", text: "book of the genealogy", rects: [],
                                note: "Matthew opens like Genesis.", cfi: "epubcfi(/6/4!/4/6,/1:4,/1:25)")
let card = HighlightCards.card(highlight, source: source, mode: .quick)
precondition(card == "# book of the genealogy\n\n> book of the genealogy[^1]\n\nMatthew opens like Genesis.\n\n[^1]: Hahn and Mitch, *Ignatius Catholic Study Bible* (2018), [“Commentary on Matthew”](/Attachments/Bible.epub#chapter=2&highlight=H1).\n", card)
let research = HighlightCards.card(highlight, source: source, mode: .research)
precondition(research.contains("## Response\n\nMatthew opens like Genesis.\n\n[^1]:"), research)
highlight.note = "  "
precondition(!HighlightCards.card(highlight, source: source, mode: .quick).contains("  \n"), "a blank note adds nothing")
precondition(ReaderLinks.parse("/Attachments/Bible.epub#chapter=2&highlight=H1") == .init(pdf: .vault("Attachments/Bible.epub"), page: 2, highlight: "H1"))

// Zotero EPUB annotations: a CFI position and Zotero's EPUB sort index, both ways.
let zoteroHighlight = ReaderHighlight(id: "", kind: .text, pageIndex: 3, pageLabel: "“Commentary on Matthew”", text: "Christ", rects: [],
                                      color: "#2ea8e5", note: "Messiah", cfi: "epubcfi(/6/8!/4/2,/1:0,/1:6)")
let item = ZoteroAnnotations.item(for: zoteroHighlight, attachment: "EPUB1234", pageHeight: 0, offset: 1234)
precondition(item["annotationSortIndex"] as? String == "00003|00001234" && item["annotationComment"] as? String == "Messiah")
precondition(item["annotationPageLabel"] as? String == "", "a heading isn't a page label in Zotero")
precondition((item["annotationPosition"] as? String)?.contains("FragmentSelector") == true)
let back = ZoteroAnnotations.highlights(from: [["data": item.merging(["key": "ANNO9999"]) { a, _ in a }]])
precondition(back.count == 1 && back[0].cfi == "epubcfi(/6/8!/4/2,/1:0,/1:6)" && back[0].pageIndex == 3 && back[0].note == "Messiah" && back[0].rects.isEmpty, "\(back)")
let zsource = ReaderSource(pdf: URL(fileURLWithPath: "/tmp/b.epub"), zotero: ZoteroSource(key: "ITEM", pdf: "EPUB1234", cite: "Hahn and Mitch, *Ignatius Catholic Study Bible*"), manual: nil, vaultPath: nil)
var cited = zoteroHighlight; cited.id = "ANNO9999"
let zcite = HighlightCards.citation(for: zsource, highlight: cited)
precondition(zcite.contains("[“Commentary on Matthew”](zotero://open-pdf/library/items/EPUB1234?annotation=ANNO9999)"), zcite)

// Renaming a PDF: the file moves, links in cards follow (root, relative, page link, wiki), highlights move.
let root = work.appendingPathComponent("vault", isDirectory: true)
try! fm.createDirectory(at: root.appendingPathComponent("Attachments"), withIntermediateDirectories: true)
try! fm.createDirectory(at: root.appendingPathComponent("Quick"), withIntermediateDirectories: true)
let pdf = root.appendingPathComponent("Attachments/old name.pdf")
try! Data("%PDF".utf8).write(to: pdf)
let cardURL = root.appendingPathComponent("Quick/Card.md")
let text = "# Card\n\nSee [old name.pdf](../Attachments/old%20name.pdf) and ![[old name.pdf]].\n\n[^1]: Lim, [42](/Attachments/old%20name.pdf#page=42&highlight=H9).\n[other](../Attachments/other.pdf) [web](https://example.com/old%20name.pdf)\n"
try! text.write(to: cardURL, atomically: true, encoding: .utf8)
var readerFile = ReaderVaultFile()
readerFile.pdfs["Attachments/old name.pdf"] = .init(citation: ManualCitation(author: "Lim", title: "T", year: "2014"))
try! readerFile.encoded().write(to: ReaderVaultFile.url(root))
let libraryCard = LibraryCard(url: cardURL, path: "Quick/Card", title: "Card", cardID: nil, content: text)
let plan = try! AttachmentRename.plan(pdf, to: "Lim — Notecard System", root: root, cards: [libraryCard])
precondition(plan.destination.lastPathComponent == "Lim — Notecard System.pdf" && plan.cards == [cardURL])
try! VaultChanges(journalFolder: work.appendingPathComponent("journal")).apply(plan.change)
let after = try! String(contentsOf: cardURL, encoding: .utf8)
precondition(after.contains("[old name.pdf](../Attachments/Lim%20%E2%80%94%20Notecard%20System.pdf)"), after)
precondition(after.contains("![[Lim — Notecard System.pdf]]") && after.contains("(/Attachments/Lim%20%E2%80%94%20Notecard%20System.pdf#page=42&highlight=H9)"), after)
precondition(after.contains("[other](../Attachments/other.pdf)") && after.contains("https://example.com/old%20name.pdf"), "other links untouched")
precondition(!fm.fileExists(atPath: pdf.path) && fm.fileExists(atPath: plan.destination.path))
precondition(ReaderVaultFile.read(root).pdfs["Attachments/Lim — Notecard System.pdf"]?.citation?.author == "Lim" && ReaderVaultFile.read(root).pdfs["Attachments/old name.pdf"] == nil)
do { _ = try AttachmentRename.plan(plan.destination, to: "  ", root: root, cards: []); fatalError("empty name accepted") } catch {}
try! Data().write(to: root.appendingPathComponent("Attachments/taken.pdf"))
do { _ = try AttachmentRename.plan(plan.destination, to: "taken", root: root, cards: []); fatalError("name clash accepted") } catch {}
// Adding books: EPUBs dragged in from Finder count as attachments; Add… copies (originals stay),
// with unique names; the library lists PDFs and EPUBs together.
precondition(VaultImport.kind(of: URL(fileURLWithPath: "/tmp/Bible.EPUB")) == .attachment)
let outside = work.appendingPathComponent("Desktop", isDirectory: true)
try! fm.createDirectory(at: outside, withIntermediateDirectories: true)
try! fm.copyItem(at: epub2, to: outside.appendingPathComponent("Bible.epub"))
try! Data("%PDF".utf8).write(to: outside.appendingPathComponent("taken.pdf"))
try! Data("x".utf8).write(to: outside.appendingPathComponent("notes.txt"))
let copy = try! VaultImport.copyReadables([outside.appendingPathComponent("Bible.epub"), outside.appendingPathComponent("taken.pdf"), outside.appendingPathComponent("notes.txt")], root: root)
precondition(copy.copies.map(\.lastPathComponent) == ["Bible.epub", "taken 2.pdf"], "\(copy.copies)")
try! VaultChanges(journalFolder: work.appendingPathComponent("journal2")).apply(copy.change)
precondition(fm.fileExists(atPath: outside.appendingPathComponent("Bible.epub").path), "the original stays")
precondition(VaultPDFs.list(in: root).contains("Attachments/Bible.epub") && VaultPDFs.list(in: root).contains("Attachments/taken 2.pdf"), "\(VaultPDFs.list(in: root))")
precondition((try? EPUBBook.open(root.appendingPathComponent("Attachments/Bible.epub")))?.title == "Ignatius Catholic Study Bible")
print("Books: EPUB 3 and 2 open (contents, printed pages, citation), highlights cite page or heading with notes, Zotero EPUB annotations, renames carry links")
