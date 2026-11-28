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

    /// The orientation of the card being previewed: its own `orientation:` line, else the last
    /// one chosen. Habit trackers and other artifacts follow the last choice.
    var portrait: Bool {
        if let linked = activeLinkedTab { return Self.isPortrait(linked.content, fallback: lastPortrait) }
        guard cardMode == "markdown" else { return lastPortrait }
        return Self.isPortrait(text, fallback: lastPortrait)
    }

    /// Choosing an orientation stores it in the card (so it stays per card) and remembers it
    /// as the starting orientation for new cards.
    func setPortrait(_ value: Bool) {
        lastPortrait = value
        let word = value ? "portrait" : "landscape"
        if let id = activeLinkedTab?.id, let index = linkedTabs.firstIndex(where: { $0.id == id }) {
            if let updated = NotebauerFrontmatter.setting("orientation", to: word, in: sideContent(linkedTabs[index])) { setSideContent(updated, id: id) }
            return
        }
        guard cardMode == "markdown", let updated = NotebauerFrontmatter.setting("orientation", to: word, in: text), updated != text else { return }
        text = updated
    }

    /// A card's own orientation (`orientation:` in its frontmatter), else the last one chosen.
    static func isPortrait(_ content: String, fallback: Bool) -> Bool {
        guard let value = NotebauerFrontmatter.value("orientation", in: content)?.lowercased() else { return fallback }
        return value == "portrait"
    }

    /// Prints the cards, each in its own orientation. A print job has one paper orientation,
    /// so a mixed batch prints as two jobs: landscape cards, then portrait cards.
    func printBatch(_ urls: [URL], label: String) {
        guard !urls.isEmpty else {
            let alert = NSAlert(); alert.messageText = "No cards to print"
            alert.informativeText = label == "changed since your last print" ? "Every card has been printed since it last changed." : "There are no cards here yet."
            alert.runModal(); return
        }
        guard flushExistingDraft() else { return }
        var landscape: [URL] = [], portraitCards: [URL] = []
        for url in urls {
            let content = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
            if Self.isPortrait(content, fallback: lastPortrait) { portraitCards.append(url) } else { landscape.append(url) }
        }
        let groups = [(landscape, false), (portraitCards, true)].filter { !$0.0.isEmpty }
        var printed = 0
        for (group, isPortrait) in groups {
            guard let count = printGroup(group, portrait: isPortrait) else { break }
            printed += count
        }
        if printed > 0 {
            let jobs = groups.count > 1 ? " in two jobs (landscape, then portrait)" : ""
            status = "Printed \(printed) \(printed == 1 ? "card" : "cards")\(label.isEmpty ? "" : " " + label)\(jobs)."
        }
    }

    /// Typesets cards of one orientation as one job (one card per page) and prints it.
    /// Returns how many were printed, or nil if the job was cancelled or failed.
    private func printGroup(_ urls: [URL], portrait: Bool) -> Int? {
        var cards: [TypesetCard] = []
        var unreadable: [String] = []
        for url in urls {
            if let content = try? String(contentsOf: url, encoding: .utf8) {
                var card = NotebauerTypesetter.prepare(content, cardURL: url, links: false, linkNumbers: library.index.linkNumbers, linkTitles: library.index.linkTitles)
                if CardScanCode.printsCodes { card.scanCode = CardScanCode.payload(forCard: content).flatMap(CardScanCode.matrix(for:)) }
                cards.append(card)
            } else { unreadable.append(url.lastPathComponent) }
        }
        guard !cards.isEmpty else { status = "Could not read those cards."; return nil }
        status = "Typesetting \(cards.count) cards…"
        let layout = TypesetLayout.card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        var data: Data?
        if NotebauerTypesetter.isAvailable(engine) {
            switch NotebauerTypesetter.render(cards, layout: layout, engine: engine, color: PrintColor.stored(printMode)) {
            case .success(let pdf): data = pdf
            case .failure(let failure):
                let alert = NSAlert()
                alert.messageText = "Some cards couldn't be typeset"
                alert.informativeText = "\(failure.localizedDescription)\n\nPrint the batch with the basic renderer instead?"
                alert.addButton(withTitle: "Use Basic Renderer"); alert.addButton(withTitle: "Cancel")
                guard alert.runModal() == .alertFirstButtonReturn else { status = "Batch print cancelled."; return nil }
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
        guard let data else { status = "Could not prepare cards."; return nil }
        guard runPrint(data, portrait: portrait) else { status = "Batch print cancelled."; return nil }
        if !unreadable.isEmpty { status = "Skipped \(unreadable.count) unreadable file(s)." }
        return cards.count
    }

    // Printing is Notebauer's core loop; cards autosave, so Print is the one prominent action.
    /// One Print button: the panel chooses what (this card, cards changed since the last print,
    /// a folder), the ink, and printer or PDF.
    @ViewBuilder var printButton: some View {
        let label = Label("Print", systemImage: "printer.fill").labelStyle(.titleAndIcon)
        if AppearancePreference.palette(for: storedAppearance) != nil {
            Button { showPrintPanel = true } label: { label }.fixedSize().buttonStyle(ThemePrimaryButtonStyle(accent: windowAccent)).help("Print or save a PDF (⌘P)")
        } else {
            Button { showPrintPanel = true } label: { label }.fixedSize().buttonStyle(.borderedProminent).controlSize(.regular).help("Print or save a PDF (⌘P)")
        }
    }

    var printPanel: some View {
        let folders = Array(Set(library.snapshot.cards.map { ($0.path as NSString).deletingLastPathComponent }.filter { !$0.isEmpty }))
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        return PrintPanel(current: isExposition ? manuscript.title : currentCardTitle, changedCount: unprintedCardURLs().count, folders: folders,
                          printMode: $printMode,
                          printCurrent: printCards, savePDF: savePDFBesideCard,
                          printChanged: { printBatch(unprintedCardURLs(), label: "changed since your last print") },
                          printFolder: { folder in
                              let urls = library.snapshot.cards.filter { $0.path.hasPrefix(folder + "/") }
                                  .sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }.map(\.url)
                              printBatch(urls, label: "in \((folder as NSString).lastPathComponent)")
                          })
    }

    /// Writes Card.pdf next to Card.md (same folder, same name), typeset as it prints.
    func savePDFBesideCard() {
        if isExposition, !manuscript.flush() { return }
        guard let url = isExposition ? manuscript.file : fileURL else {
            if isExposition { status = "Write some text before saving a PDF."; return }
            if saveMarkdown(), fileURL != nil { savePDFBesideCard() } else { exportPDF() }
            return
        }
        guard isExposition || flushExistingDraft(), let data = outputPDF() else { status = "Could not create the PDF."; return }
        let pdf = url.deletingPathExtension().appendingPathExtension("pdf")
        do {
            try data.write(to: pdf, options: .atomic)
            status = "Saved \(pdf.lastPathComponent)."
        } catch { status = "Could not save the PDF: \(error.localizedDescription)" }
    }
    func exportPDF() {
        guard let data = outputPDF() else { status = cardMode == "habits" ? "Shorten the heading to create a PDF." : "Could not create PDF."; return }
        let start = notesFolder.isEmpty ? saveFolder : notesFolder
        let panel = NSSavePanel(); if !start.isEmpty { panel.directoryURL = URL(fileURLWithPath: start, isDirectory: true) }; panel.allowedContentTypes = [.pdf]; panel.nameFieldStringValue = (fileURL?.deletingPathExtension().lastPathComponent ?? "Index Card") + ".pdf"
        if panel.runModal() == .OK, let url = panel.url {
            do { try data.write(to: url, options: .atomic); status = "Exported \(url.lastPathComponent)." }
            catch { status = "Could not export: \(error.localizedDescription)" }
        }
    }
    func printCards() {
        guard let data = outputPDF(forPrinting: true) else { status = cardMode == "habits" ? "Shorten the heading to print." : "Could not prepare cards."; return }
        if runPrint(data) { status = "Sent \(isExposition ? manuscript.title : currentCardTitle) to the printer." }
    }

    @discardableResult
    func runPrint(_ data: Data, portrait: Bool? = nil) -> Bool {
        guard let pdf = PDFDocument(data: data), let page = pdf.page(at: 0) else { status = "Could not prepare cards."; return false }
        let size = page.bounds(for: .mediaBox).size
        let portrait = portrait ?? (size.height >= size.width)
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.paperSize = NSSize(width: min(size.width, size.height), height: max(size.width, size.height))
        info.orientation = portrait ? .portrait : .landscape
        info.leftMargin = 0; info.rightMargin = 0; info.topMargin = 0; info.bottomMargin = 0
        info.horizontalPagination = .clip; info.verticalPagination = .clip
        info.isHorizontallyCentered = false; info.isVerticallyCentered = false
        guard let operation = pdf.printOperation(for: info, scalingMode: .pageScaleNone, autoRotate: false) else {
            status = "Could not prepare the print job."
            return false
        }
        let printed = operation.run()
        if printed && !isExposition { lastPrintTime = Date().timeIntervalSince1970 }
        return printed
    }
}


/// Print (⌘P): what to print, the ink, then Print (the Mac's print dialog, which can also save a
/// PDF) or Save PDF next to the card.
struct PrintPanel: View {
    enum Scope: Hashable { case current, changed, folder }
    let current: String
    let changedCount: Int
    let folders: [String]
    @Binding var printMode: String
    let printCurrent: () -> Void
    let savePDF: () -> Void
    let printChanged: () -> Void
    let printFolder: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var scope = Scope.current
    @State private var folder = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Print").font(.headline)
            Picker("What", selection: $scope) {
                Text("This card: \(current)").lineLimit(1).tag(Scope.current)
                Text("Cards changed since your last print (\(changedCount))").tag(Scope.changed)
                Text("All cards in a folder").tag(Scope.folder)
            }
            .pickerStyle(.radioGroup)
            if scope == .folder {
                Picker("Folder", selection: $folder) {
                    ForEach(folders, id: \.self) { Text($0).tag($0) }
                }
                .onAppear { if folder.isEmpty { folder = folders.first ?? "" } }
            }
            Picker("Ink", selection: $printMode) {
                ForEach(PrintColor.allCases) { mode in Text(mode.title).tag(mode.rawValue) }
            }
            .pickerStyle(.segmented)
            .help("Black only: pure black ink, images in grayscale. Color: black text, purple links, color images.")
            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                if scope == .current {
                    Button("Save PDF") { dismiss(); DispatchQueue.main.async(execute: savePDF) }
                        .help("Save a PDF next to the card's Markdown file (⇧⌘E)")
                }
                Button("Print…") {
                    dismiss()
                    DispatchQueue.main.async {
                        switch scope {
                        case .current: printCurrent()
                        case .changed: printChanged()
                        case .folder: if !folder.isEmpty { printFolder(folder) }
                        }
                    }
                }
                .keyboardShortcut(.defaultAction)
                .disabled((scope == .changed && changedCount == 0) || (scope == .folder && folders.isEmpty))
            }
        }
        .padding(20)
        .frame(width: 420)
    }
}
