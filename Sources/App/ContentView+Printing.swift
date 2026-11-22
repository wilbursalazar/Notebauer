import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Printing and PDF export

    func unprintedCardURLs() -> [URL] {
        let since = Date(timeIntervalSince1970: lastPrintTime)
        return library.snapshot.cards.filter { (library.modified[$0.path] ?? .distantPast) > since }
            .sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
            .map(\.url)
    }

    /// Typesets the cards as one job (one card per page) and opens a single print dialog.
    func printBatch(_ urls: [URL], label: String) {
        guard !urls.isEmpty else {
            let alert = NSAlert(); alert.messageText = "No cards to print"
            alert.informativeText = label == "changed since your last print" ? "Every card has been printed since it last changed." : "There are no cards here yet."
            alert.runModal(); return
        }
        guard flushExistingDraft() else { return }
        var cards: [TypesetCard] = []
        var unreadable: [String] = []
        for url in urls {
            if let content = try? String(contentsOf: url, encoding: .utf8) {
                cards.append(KasterTypesetter.prepare(content, cardURL: url, links: false))
            } else { unreadable.append(url.lastPathComponent) }
        }
        guard !cards.isEmpty else { status = "Could not read those cards."; return }
        status = "Typesetting \(cards.count) cards…"
        let layout = TypesetLayout.card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        var data: Data?
        if KasterTypesetter.isAvailable(engine) {
            switch KasterTypesetter.render(cards, layout: layout, engine: engine, color: PrintColor.stored(printMode)) {
            case .success(let pdf): data = pdf
            case .failure(let failure):
                let alert = NSAlert()
                alert.messageText = "Some cards couldn't be typeset"
                alert.informativeText = "\(failure.localizedDescription)\n\nPrint the batch with the basic renderer instead?"
                alert.addButton(withTitle: "Use Basic Renderer"); alert.addButton(withTitle: "Cancel")
                guard alert.runModal() == .alertFirstButtonReturn else { status = "Batch print cancelled."; return }
            }
        }
        if data == nil {
            let merged = PDFDocument()
            for url in urls {
                guard let content = try? String(contentsOf: url, encoding: .utf8),
                      let pdfData = CardDocument(text: content, portrait: portrait, fontSize: fontSize, dotGrid: dotGrid).pdf(),
                      let doc = PDFDocument(data: pdfData) else { continue }
                for index in 0..<doc.pageCount { if let page = doc.page(at: index) { merged.insert(page, at: merged.pageCount) } }
            }
            data = merged.dataRepresentation()
        }
        guard let data else { status = "Could not prepare cards."; return }
        if runPrint(data) {
            status = "Printed \(cards.count) \(cards.count == 1 ? "card" : "cards")\(label.isEmpty ? "" : " " + label)." + (unreadable.isEmpty ? "" : " Skipped \(unreadable.count) unreadable file(s).")
        } else {
            status = "Batch print cancelled."
        }
    }

    // Printing is Kaster's core loop; cards autosave, so Print is the one prominent action.
    @ViewBuilder var printButton: some View {
        let label = Label("Print", systemImage: "printer.fill").labelStyle(.titleAndIcon)
        if let palette = AppearancePreference.palette(for: storedAppearance) {
            Button(action: printCards) { label }.fixedSize().buttonStyle(ThemePrimaryButtonStyle(palette: palette)).help("Print this card (⌘P)")
        } else {
            Button(action: printCards) { label }.fixedSize().buttonStyle(.borderedProminent).controlSize(.regular).help("Print this card (⌘P)")
        }
    }

    /// Writes Card.pdf next to Card.md (same folder, same name), typeset as it prints.
    func savePDFBesideCard() {
        guard let url = fileURL else {
            if saveMarkdown(), fileURL != nil { savePDFBesideCard() } else { exportPDF() }
            return
        }
        guard flushExistingDraft(), let data = outputPDF() else { status = "Could not create the PDF."; return }
        let pdf = url.deletingPathExtension().appendingPathExtension("pdf")
        do {
            try data.write(to: pdf, options: .atomic)
            status = "Saved \(pdf.lastPathComponent) next to the card."
        } catch { status = "Could not save the PDF: \(error.localizedDescription)" }
    }
    func exportPDF() {
        guard let data = outputPDF() else { status = cardMode == "habits" ? "Shorten the heading to create a PDF." : "Could not create PDF."; return }
        let panel = NSSavePanel(); if !saveFolder.isEmpty { panel.directoryURL = URL(fileURLWithPath: saveFolder, isDirectory: true) }; panel.allowedContentTypes = [.pdf]; panel.nameFieldStringValue = (fileURL?.deletingPathExtension().lastPathComponent ?? "Index Card") + ".pdf"
        if panel.runModal() == .OK, let url = panel.url {
            do { try data.write(to: url, options: .atomic); status = "Exported \(url.lastPathComponent)." }
            catch { status = "Could not export: \(error.localizedDescription)" }
        }
    }
    func printCards() {
        guard let data = outputPDF() else { status = cardMode == "habits" ? "Shorten the heading to print." : "Could not prepare cards."; return }
        if runPrint(data) { status = "Sent \(currentCardTitle) to the printer." }
    }

    @discardableResult
    func runPrint(_ data: Data) -> Bool {
        guard let pdf = PDFDocument(data: data) else { status = "Could not prepare cards."; return false }
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.paperSize = NSSize(width: 216, height: 360)
        info.orientation = portrait ? .portrait : .landscape
        info.leftMargin = 0; info.rightMargin = 0; info.topMargin = 0; info.bottomMargin = 0
        info.horizontalPagination = .clip; info.verticalPagination = .clip
        info.isHorizontallyCentered = false; info.isVerticallyCentered = false
        guard let operation = pdf.printOperation(for: info, scalingMode: .pageScaleNone, autoRotate: false) else {
            status = "Could not prepare the print job."
            return false
        }
        let printed = operation.run()
        if printed { lastPrintTime = Date().timeIntervalSince1970 }
        return printed
    }
}
