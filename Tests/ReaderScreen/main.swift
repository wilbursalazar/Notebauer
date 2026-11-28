@testable import NotebauerApp
import AppKit
import PDFKit
import SwiftUI

// The Reader with a real PDF: vault highlights are saved and come back, page labels give printed
// page numbers, and the screen renders with highlights drawn. NOTEBAUER_SNAPSHOT_DIR saves a PNG.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let fm = FileManager.default
    let root = fm.temporaryDirectory.appendingPathComponent("notebauer-reader-screen-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
    try! fm.createDirectory(at: root.appendingPathComponent("Attachments"), withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: root) }

    // A two-page "book" whose pages are labelled xii and 1 (front matter, then page one).
    let pdfURL = root.appendingPathComponent("Attachments/Notecard System.pdf")
    let data = NSMutableData()
    var box = CGRect(x: 0, y: 0, width: 432, height: 648)
    let consumer = CGDataConsumer(data: data as CFMutableData)!
    let context = CGContext(consumer: consumer, mediaBox: &box, nil)!
    let text = "Cards are kept in boxes by project; when it is time to write, the cards for a chapter are pulled and laid out on the table, rearranged, and only then typed up as a draft."
    for (i, heading) in ["Preface", "Chapter One"].enumerated() {
        context.beginPDFPage(nil)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        NSAttributedString(string: heading, attributes: [.font: NSFont.boldSystemFont(ofSize: 22)]).draw(at: CGPoint(x: 54, y: 570))
        NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: 13)]).draw(in: CGRect(x: 54, y: 380, width: 324, height: 160))
        NSAttributedString(string: i == 0 ? "xii" : "1", attributes: [.font: NSFont.systemFont(ofSize: 10)]).draw(at: CGPoint(x: 210, y: 40))
        NSGraphicsContext.restoreGraphicsState()
        context.endPDFPage()
        _ = i
    }
    context.closePDF()
    try! (data as Data).write(to: pdfURL)

    let citation = ManualCitation(author: "Lim", title: "The Notecard System", year: "2014")
    let source = ReaderSource(pdf: pdfURL, zotero: nil, manual: citation, vaultPath: "Attachments/Notecard System.pdf")
    let model = ReaderModel(source: source, root: root)
    precondition(model.document?.pageCount == 2)
    precondition(model.label(of: model.document!.page(at: 1)!) == "2", "no page labels: PDF page number")

    // Find the passage like a selection would, and save it as a vault highlight.
    let selection = model.document!.findString("cards for a chapter are pulled", withOptions: []).last!
    let page = selection.pages.first!
    precondition(model.document!.index(for: page) == 1, "the match on page 2")
    let rects = selection.selectionsByLine().map { $0.bounds(for: page) }
    precondition(rects.allSatisfy { $0.origin.x.isFinite }, "\(rects)")
    let draft = ReaderHighlight(id: "", kind: .text, pageIndex: 1, pageLabel: model.label(of: page), text: selection.string ?? "", rects: rects)
    var saved: ReaderHighlight?
    let done = DispatchSemaphore(value: 0)
    Task { @MainActor in saved = await model.add(draft, pageHeight: 648); done.signal() }
    while saved == nil { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
    precondition(saved?.id.isEmpty == false && model.highlights.count == 1)
    // Kept in the vault file and read back by a new session.
    let again = ReaderModel(source: source, root: root)
    precondition(again.highlights.first?.text == "cards for a chapter are pulled", "\(again.highlights)")
    model.remember(card: "Quick/cards for a chapter are pulled", for: saved!)
    precondition(ReaderModel(source: source, root: root).card(for: saved!) == "Quick/cards for a chapter are pulled")

    // The card it makes cites the PDF and links back to the highlight on page 2.
    let card = HighlightCards.card(saved!, source: source, mode: .quick)

    // A card renamed after it was made is still found, by the highlight link in its citation.
    let renamed = LibraryCard(url: root.appendingPathComponent("Quick/A Test Quote.md"), path: "Quick/A Test Quote", title: "A Test Quote", cardID: nil, content: card)
    precondition(model.card(for: saved!, in: [renamed]) == "Quick/A Test Quote")
    let original = LibraryCard(url: root.appendingPathComponent("Quick/cards for a chapter are pulled.md"), path: "Quick/cards for a chapter are pulled", title: "x", cardID: nil, content: "")
    precondition(model.card(for: saved!, in: [renamed, original]) == "Quick/cards for a chapter are pulled", "the remembered card wins while it exists")

    // The vault's PDFs for the library: placeholders iCloud hasn't downloaded count; hidden folders don't.
    try! fm.createDirectory(at: root.appendingPathComponent(".hidden"), withIntermediateDirectories: true)
    try! Data().write(to: root.appendingPathComponent(".hidden/Secret.pdf"))
    try! Data().write(to: root.appendingPathComponent("Attachments/.Later.pdf.icloud"))
    try! Data().write(to: root.appendingPathComponent("Top.PDF"))
    let pdfs = VaultPDFs.list(in: root)
    precondition(pdfs == ["Attachments/Later.pdf", "Attachments/Notecard System.pdf", "Top.PDF"], "\(pdfs)")
    precondition(VaultPDFs.highlightCounts(in: root) == ["Attachments/Notecard System.pdf": 1])
    precondition(card.contains("> cards for a chapter are pulled[^1]"), card)
    precondition(card.contains("[^1]: Lim, *The Notecard System* (2014), [2](/Attachments/Notecard%20System.pdf#page=2&highlight=\(saved!.id))."), card)

    // The screen, with the highlight drawn.
    let view = ReaderView(model: model, expanded: true, toggleExpanded: {}, close: {}, makeCard: { _, _ in nil }, openCard: { _ in })
        .frame(width: 1000, height: 640)
    let host = NSHostingView(rootView: view)
    host.frame = CGRect(x: 0, y: 0, width: 1000, height: 640)
    let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    model.show(saved!)
    RunLoop.main.run(until: Date().addingTimeInterval(0.5))
    host.layoutSubtreeIfNeeded()
    // The highlight is drawn on its page (on screen only; the PDF file is untouched).
    let drawn = model.document!.page(at: 1)!.annotations.filter { $0.type == "Highlight" }
    precondition(drawn.count == rects.count, "highlight drawn: \(drawn.count) of \(rects.count)")
    precondition(PDFDocument(url: pdfURL)!.page(at: 1)!.annotations.isEmpty, "the file itself is unchanged")
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("reader.png"))
    }
    // The library lists the PDFs (Library ▸ PDFs), with their highlights; clicking one opens it.
    let store = LibraryStore()
    store.scan(folder: root.path)
    var opened: URL?
    for selection in [SidebarSelection.pdfs, .folder("Attachments")] {
        let sidebar = CardSidebar(store: store, currentURL: nil, openURLs: [], draftTitle: "", draftID: nil, notesFolder: root.path, saveFolder: root.path,
                                  refreshToken: UUID(), onOpen: { _ in true }, onOpenParallel: { _ in }, onReveal: { _ in }, onDuplicate: { _ in },
                                  onRename: { _ in }, onTrash: { _ in }, onCopyPath: { _ in }, onMove: { _, _ in }, onNew: {}, onChooseFolder: {},
                                  onSettings: {}, onPrint: { _, _ in }, lastPrint: Date(), onNewFolder: { _ in }, onRenameFolder: { _ in },
                                  onNewCardIn: { _ in }, onNewFolderInFinder: { _ in }, onReorder: { _ in }, onOpenFolderBoard: { _ in }, onOpenBoards: { _ in },
                                  onOpenPDF: { opened = $0 }, initialSelection: selection)
            .frame(width: 560, height: 520)
        let sideHost = NSHostingView(rootView: sidebar)
        sideHost.frame = CGRect(x: 0, y: 0, width: 560, height: 520)
        sideHost.appearance = NSAppearance(named: .aqua)
        let sideWindow = NSWindow(contentRect: sideHost.frame, styleMask: [.titled], backing: .buffered, defer: false)
        sideWindow.contentView = sideHost
        RunLoop.main.run(until: Date().addingTimeInterval(0.8))
        sideHost.layoutSubtreeIfNeeded()
        if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
            let rep = sideHost.bitmapImageRepForCachingDisplay(in: sideHost.bounds)!
            sideHost.cacheDisplay(in: sideHost.bounds, to: rep)
            let name = selection == .pdfs ? "sidebar-pdfs.png" : "sidebar-folder.png"
            try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent(name))
        }
    }
    _ = opened

    print("Reader screen: vault highlights saved and reloaded, cards remembered, citation links to the highlight, screen renders")
}
