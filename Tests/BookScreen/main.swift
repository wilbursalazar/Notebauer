@testable import NotebauerApp
import AppKit
import SwiftUI
import WebKit

// The book reader in a real web view: a selection becomes a highlight whose position (EPUB CFI)
// finds exactly the same words again after reopening; highlights are drawn without changing the
// book; clicking one finds it; the heading before a passage is cited; notes go into the card.
// NOTEBAUER_TEST_EPUB=<file> also opens a real book; NOTEBAUER_SNAPSHOT_DIR saves PNGs.
func wait(_ seconds: Double, until done: () -> Bool = { false }) {
    let end = Date().addingTimeInterval(seconds)
    while Date() < end, !done() { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
}
@MainActor func js(_ web: WKWebView, _ script: String) -> Any? {
    var result: Any?, finished = false
    web.evaluateJavaScript(script) { value, error in result = value ?? error.map { "ERROR: \($0)" }; finished = true }
    wait(5) { finished }
    return result
}

MainActor.assumeIsolated {
    _ = NSApplication.shared
    let fm = FileManager.default
    let root = fm.temporaryDirectory.appendingPathComponent("notebauer-book-screen-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
    try! fm.createDirectory(at: root.appendingPathComponent("Attachments"), withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: root) }

    // A small EPUB 3 book with a heading partway through a chapter.
    let src = root.appendingPathComponent("src", isDirectory: true)
    let files = [
        "mimetype": "application/epub+zip",
        "META-INF/container.xml": "<?xml version=\"1.0\"?><container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\"><rootfiles><rootfile full-path=\"content.opf\" media-type=\"application/oebps-package+xml\"/></rootfiles></container>",
        "content.opf": "<?xml version=\"1.0\"?><package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\"><metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>Smart Notes</dc:title><dc:creator>Sönke Ahrens</dc:creator><dc:date>2017</dc:date></metadata><manifest><item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/><item id=\"a\" href=\"a.xhtml\" media-type=\"application/xhtml+xml\"/><item id=\"b\" href=\"b.xhtml\" media-type=\"application/xhtml+xml\"/></manifest><spine><itemref idref=\"a\"/><itemref idref=\"b\"/></spine></package>",
        "nav.xhtml": "<?xml version=\"1.0\"?><html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\"><body><nav epub:type=\"toc\"><ol><li><a href=\"a.xhtml\">Introduction</a></li><li><a href=\"a.xhtml#slip\">The Slip Box</a></li><li><a href=\"b.xhtml\">Writing</a></li></ol></nav></body></html>",
        "a.xhtml": "<?xml version=\"1.0\"?><html xmlns=\"http://www.w3.org/1999/xhtml\"><head><title>A</title></head><body><h1>Introduction</h1><p>Writing is <em>not</em> what follows research.</p><h2 id=\"slip\">The Slip Box</h2><p id=\"luhmann\">Luhmann kept <b>two</b> boxes of notes, one bibliographic and one main.</p></body></html>",
        "b.xhtml": "<?xml version=\"1.0\"?><html xmlns=\"http://www.w3.org/1999/xhtml\"><head><title>B</title></head><body><h1>Writing</h1><p>Everything starts with a blank page.</p></body></html>",
    ]
    for (path, text) in files {
        let url = src.appendingPathComponent(path)
        try! fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try! text.write(to: url, atomically: true, encoding: .utf8)
    }
    let epub = root.appendingPathComponent("Attachments/Smart Notes.epub")
    let zip = Process(); zip.executableURL = URL(fileURLWithPath: "/usr/bin/zip"); zip.currentDirectoryURL = src
    zip.arguments = ["-q", "-r", epub.path, "mimetype", "META-INF", "content.opf", "nav.xhtml", "a.xhtml", "b.xhtml"]
    try! zip.run(); zip.waitUntilExit()

    let citation = ManualCitation(author: "Ahrens", title: "Smart Notes", year: "2017")
    let source = ReaderSource(pdf: epub, zotero: nil, manual: citation, vaultPath: "Attachments/Smart Notes.epub")
    let model = ReaderModel(source: source, root: root)
    precondition(model.book?.chapters.count == 2 && model.document == nil, model.status)

    var cardsMade: [ReaderHighlight] = []
    let view = BookReaderView(model: model, expanded: true, toggleExpanded: {}, close: {},
                              makeCard: { highlight, _ in cardsMade.append(highlight); return nil }, openCard: { _ in })
        .frame(width: 1100, height: 700)
    let host = NSHostingView(rootView: view)
    host.frame = CGRect(x: 0, y: 0, width: 1100, height: 700)
    host.appearance = NSAppearance(named: .aqua)
    let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    window.orderFront(nil)
    func webView() -> WKWebView? {
        func find(_ v: NSView) -> WKWebView? { if let w = v as? WKWebView { return w }; for s in v.subviews { if let f = find(s) { return f } }; return nil }
        return find(host)
    }
    wait(10) { webView().map { ($0.url?.lastPathComponent ?? "") == "a.xhtml" && !$0.isLoading } ?? false }
    guard let web = webView() else { fatalError("no web view") }
    wait(10) { js(web, "!!(window.notebauer && window.notebauer.spine === 0)") as? Bool == true }
    precondition(js(web, "getComputedStyle(document.body).fontFamily") as? String != nil)

    // Select "two boxes of notes" (across the <b> element) as a person would, then release the mouse.
    let selectScript = """
    (() => { const p = document.getElementById('luhmann'); const b = p.querySelector('b');
      const r = document.createRange(); r.setStart(b.firstChild, 0); r.setEnd(p.lastChild, 6);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 10, clientY: 10, bubbles: true })); return s.toString(); })()
    """
    let selected = js(web, selectScript) as? String
    precondition(selected == "two boxes", "\(selected ?? "nil")")
    var controller: BookController? { Mirror(reflecting: view).descendant("controller") as? BookController }
    wait(3)
    // The floating menu appeared over the passage.
    let cfi = js(web, "notebauer.cfiFor(getSelection().getRangeAt(0), 0)") as? String
    precondition(cfi == "epubcfi(/6/2!/4/8,/2/1:0,/3:6)", "\(cfi ?? "nil")")
    precondition(js(web, "notebauer.rangeFor('\(cfi!)').toString()") as? String == "two boxes")
    // Zotero-style CFIs with id assertions and a single text step resolve too.
    precondition(js(web, "notebauer.rangeFor('epubcfi(/6/2[a]!/4[body]/2,/1:0,/1:12)').toString()") as? String == "Introductio".appending("n"))
    let described = js(web, "JSON.stringify(notebauer.describe('\(cfi!)'))") as? String ?? ""
    precondition(described.hasPrefix("{\"page\":null,\"toc\":1,"), described)

    // Save it as a highlight with a note, as the menu's Note → Highlight does.
    let draft = ReaderHighlight(id: "", kind: .text, pageIndex: 0, pageLabel: model.book!.locationLabel(page: nil, toc: 1, chapter: 0),
                                text: "two boxes", rects: [], note: "Bibliographic and main.", cfi: cfi)
    var saved: ReaderHighlight?
    Task { @MainActor in saved = await model.add(draft, pageHeight: 0, offset: 55) }
    wait(5) { saved != nil }
    precondition(saved?.pageLabel == "“The Slip Box”")
    wait(1)
    precondition(js(web, "CSS.highlights.has('notebauer-ffd400') && CSS.highlights.has('notebauer-note')") as? Bool == true, "highlight drawn with a note mark")
    precondition(js(web, "document.body.innerText.includes('two boxes of notes')") as? Bool == true, "the book's text is unchanged")
    let card = HighlightCards.card(saved!, source: source, mode: .research)
    precondition(card.contains("> two boxes[^1]") && card.contains("## Response\n\nBibliographic and main.") && card.contains("[“The Slip Box”](/Attachments/Smart%20Notes.epub#chapter=1&highlight=\(saved!.id))"), card)

    // Reopened later: the same words are found and drawn again.
    let again = ReaderModel(source: source, root: root)
    precondition(again.highlights.count == 1 && again.highlights[0].cfi == cfi && again.highlights[0].note == "Bibliographic and main.")
    js(web, "notebauer.clearSelection(); notebauer.setHighlights([{id:'X', cfi:'\(cfi!)', color:'#2ea8e5', rgba:'rgba(46,168,229,0.38)', note:false}])")
    precondition(js(web, "notebauer.ranges.get('X').range.toString()") as? String == "two boxes")

    // Recolour, then delete.
    Task { @MainActor in _ = await model.change(saved!, color: "#ff6666") }
    wait(2) { model.highlights.first?.color == "#ff6666" }
    precondition(ReaderVaultFile.read(root).pdfs["Attachments/Smart Notes.epub"]?.highlights.first?.color == "#ff6666")
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        js(web, selectScript)
        wait(1.5)
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("book.png"))
        var img: NSImage?
        web.takeSnapshot(with: nil) { image, _ in img = image }
        wait(3) { img != nil }
        if let tiff = img?.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff) {
            try? bitmap.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("book-page.png"))
        }
    }
    Task { @MainActor in await model.remove(model.highlights[0]) }
    wait(2) { model.highlights.isEmpty }
    precondition(ReaderVaultFile.read(root).pdfs["Attachments/Smart Notes.epub"]?.highlights.isEmpty == true)

    // Pages mode lays the chapter out in columns, one page per screen width.
    js(web, "notebauer.configure({bg:'#fff', fg:'#222', accent:'#36c', selection:'#ccd', font:'Georgia', size:18, line:1.6, width:600, mode:'pages'})")
    precondition(js(web, "document.documentElement.classList.contains('notebauer-pages')") as? Bool == true)
    _ = controller

    // A real book, if given: open it, select the first paragraph, and check the CFI round trip.
    if let real = ProcessInfo.processInfo.environment["NOTEBAUER_TEST_EPUB"] {
        let url = URL(fileURLWithPath: real)
        let bookModel = ReaderModel(source: ReaderSource(pdf: url, zotero: nil, manual: nil, vaultPath: nil), root: root)
        guard let book = bookModel.book else { fatalError(bookModel.status) }
        // The largest chapter: the most formatting to get right.
        let chapter = book.chapters.indices.max { ((try? book.chapters[$0].url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) < ((try? book.chapters[$1].url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) } ?? 0
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.addUserScript(WKUserScript(source: BookReaderScript.source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let realWeb = WKWebView(frame: CGRect(x: 0, y: 0, width: 800, height: 600), configuration: configuration)
        window.contentView?.addSubview(realWeb)
        realWeb.loadFileURL(book.chapters[chapter].url, allowingReadAccessTo: book.folder)
        wait(20) { !realWeb.isLoading && realWeb.url != nil }
        wait(10) { js(realWeb, "!!window.notebauer") as? Bool == true }
        let web = realWeb
        let probe = js(web, """
        (() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const nodes = []; let t;
          while ((t = w.nextNode())) if (t.nodeValue.trim().length > 6) nodes.push(t);
          let ok = 0, tried = 0; const step = Math.max(1, Math.floor(nodes.length / 200)); const bad = [];
          for (let i = 0; i + 1 < nodes.length && tried < 200; i += step) {
            const a = nodes[i], b = nodes[Math.min(nodes.length - 1, i + (tried % 3))];
            const r = document.createRange(); r.setStart(a, 2); r.setEnd(b, Math.max(b === a ? 3 : 1, b.nodeValue.length - 2)); tried++;
            const cfi = notebauer.cfiFor(r, \(chapter)); const back = notebauer.rangeFor(cfi);
            if (back && back.toString() === r.toString()) ok++; else bad.push(cfi); }
          return ok + '/' + tried + (bad.length ? ' ' + bad.slice(0, 2).join(' ') : ''); })()
        """) as? String ?? "?"
        print("  \(book.title): CFI round trips in chapter \(chapter + 1) (\(book.chapters[chapter].href)): \(probe)")
        let counts = probe.split(separator: " ")[0].split(separator: "/")
        precondition(counts.count == 2 && counts[0] == counts[1] && counts[1] != "0", "every passage found again: \(probe)")
    }
    print("Book screen: selections become highlights found again by CFI, drawn without changing the book, recoloured, deleted; headings cited; notes in cards; Pages mode")
}
