import SwiftUI
import AppKit
import PDFKit
import UniformTypeIdentifiers

extension ContentView {
    // MARK: Showing the Reader

    /// The Reader beside the card (in the preview pane).
    @ViewBuilder func readerPane(_ model: ReaderModel) -> some View {
        if readerExpanded {
            // The Reading workspace covers the window; keep the pane quiet underneath.
            Color.clear
        } else {
            readerScreen(model, expanded: false).background(paneBackground)
        }
    }

    /// The PDF Reader or the book reader (EPUB), with the same actions.
    @ViewBuilder func readerScreen(_ model: ReaderModel, expanded: Bool) -> some View {
        let toggle = { readerExpanded = !expanded }
        if model.source.isBook {
            BookReaderView(model: model, expanded: expanded, toggleExpanded: toggle, close: closeReader,
                           makeCard: { highlight, image in readerMakeCard(highlight, image: image, model: model) },
                           openCard: openReaderCard, cards: library.snapshot.cards,
                           onNewWindow: { tearOffReader(model, at: $0) })
        } else {
            ReaderView(model: model, expanded: expanded, toggleExpanded: toggle, close: closeReader,
                       makeCard: { highlight, image in readerMakeCard(highlight, image: image, model: model) },
                       openCard: openReaderCard, cards: library.snapshot.cards,
                       onNewWindow: { tearOffReader(model, at: $0) })
        }
    }

    /// The Reading workspace: the PDF fills the writing area, with the cards made from it alongside.
    func readingWorkspace(_ model: ReaderModel) -> some View {
        HStack(spacing: 0) {
            readerScreen(model, expanded: true)
            Divider()
            ReaderCardStrip(model: model, library: library, open: openReaderCard)
                .frame(width: 260)
        }
        .background(paneBackground)
    }

    func closeReader() {
        reader = nil
        readerExpanded = false
    }

    private func openReaderCard(_ path: String) {
        guard let root = vaultRoot else { return }
        let url = root.appendingPathComponent(path + ".md")
        readerExpanded = false
        _ = openInFocusedPane(url)
    }

    private func show(_ model: ReaderModel, page: Int?, highlight: String?) {
        reader = model
        if !besidePanes.groups.isEmpty { inspectorWithPanes = true }
        if page != nil || highlight != nil {
            Task { @MainActor in
                await model.load()
                model.show(page: page, highlight: highlight)
            }
        }
    }

    // MARK: Opening PDFs

    /// A Zotero source's PDF (from the Zotero picker's Read button, or a card's footnote link).
    func openZoteroReader(_ source: ZoteroSource, page: Int? = nil, highlight: String? = nil) {
        guard let root = vaultRoot else { status = "Choose a notes folder before reading."; return }
        guard let file = ZoteroPageOpener.localFile(for: source) else {
            status = "Couldn't find this PDF or EPUB in Zotero's storage folder."
            if let url = source.selectURL { NSWorkspace.shared.open(url) }
            return
        }
        if let current = reader, current.source.pdf == file { show(current, page: page, highlight: highlight); return }
        if let torn = tornReader(for: file), let model = torn.reader { bringForward(torn.id); model.show(page: page, highlight: highlight); return }
        show(ReaderModel(source: ReaderSource(pdf: file, zotero: source, manual: nil, vaultPath: nil), root: root), page: page, highlight: highlight)
        status = "Reading \(source.cite)."
    }

    /// A PDF in the vault. Asks for its author, title and year the first time.
    func openVaultReader(_ url: URL, page: Int? = nil, highlight: String? = nil) {
        guard let root = vaultRoot else { status = "Choose a notes folder first."; return }
        guard let path = NotebauerVault.relativePath(of: url, in: root) else {
            // A file from elsewhere (Desktop, Apple Books): offer to copy it into the vault.
            let alert = NSAlert()
            alert.messageText = "Add “\(url.lastPathComponent)” to your notes folder?"
            alert.informativeText = "Notebauer keeps a copy in Attachments so its highlights and cards stay with your vault. The original stays where it is."
            alert.addButton(withTitle: "Copy and Open")
            alert.addButton(withTitle: "Cancel")
            guard alert.runModal() == .alertFirstButtonReturn, let copy = addReadables([url]).first else { return }
            openVaultReader(copy, page: page, highlight: highlight)
            return
        }
        if let current = reader, current.source.pdf.standardizedFileURL == url.standardizedFileURL { show(current, page: page, highlight: highlight); return }
        if let torn = tornReader(for: url), let model = torn.reader { bringForward(torn.id); model.show(page: page, highlight: highlight); return }
        var citation = ReaderVaultFile.read(root).pdfs[path]?.citation
        if citation == nil {
            // A book suggests its own author, title and year.
            let suggested = ReaderLinks.isBook(url.path) ? (try? EPUBBook.open(url))?.suggestedCitation : nil
            guard let entered = askCitation(for: url, suggested: suggested) else { return }
            citation = entered
            var file = ReaderVaultFile.read(root)
            let previous = try? Data(contentsOf: ReaderVaultFile.url(root))
            var entry = file.pdfs[path] ?? .init()
            entry.citation = entered
            file.pdfs[path] = entry
            try? file.save(to: root, previous: previous, changes: VaultChanges(journalFolder: VaultChanges.defaultJournal))
        }
        show(ReaderModel(source: ReaderSource(pdf: url, zotero: nil, manual: citation, vaultPath: path), root: root), page: page, highlight: highlight)
    }

    /// Opens the Reader for a link like a card's footnote page link. True when it was a Reader link.
    func openReaderLink(_ raw: String) -> Bool {
        guard let target = ReaderLinks.parse(raw) else { return false }
        switch target.pdf {
        case .vault(let path):
            guard let root = vaultRoot else { return false }
            openVaultReader(root.appendingPathComponent(path), page: target.page, highlight: target.highlight)
            return true
        case .zotero(let attachment, let library):
            // Book page numbers in Zotero links are printed pages; the reader matches them to PDF pages.
            let style = ZoteroStyle.current(stored: UserDefaults.standard.string(forKey: ZoteroStyle.key) ?? "")
            let zoteroLibrary = library == "personal" ? ZoteroLibrary.personal : ZoteroLibrary(id: library, name: library)
            status = "Opening in the Reader…"
            Task { @MainActor in
                guard let source = await ZoteroService().source(forAttachment: attachment, in: zoteroLibrary, style: style) else {
                    if let url = ZoteroPageOpener.resolve(raw) { NSWorkspace.shared.open(url) }
                    status = "Opened in Zotero."
                    return
                }
                let pageNumber = target.page.flatMap { printed -> Int? in
                    guard let file = ZoteroPageOpener.localFile(for: source), !ReaderLinks.isBook(file.path), let document = PDFDocument(url: file) else { return printed }
                    return ZoteroPageOpener.pageIndex(label: String(printed), in: document).map { $0 + 1 } ?? printed
                }
                openZoteroReader(source, page: pageNumber, highlight: target.highlight)
            }
            return true
        }
    }

    /// Copies PDFs or EPUBs into Attachments (originals untouched); returns the copies.
    @discardableResult
    func addReadables(_ urls: [URL]) -> [URL] {
        guard let root = vaultRoot else { status = "Choose a notes folder first."; return [] }
        do {
            let plan = try VaultImport.copyReadables(urls, root: root)
            guard !plan.copies.isEmpty else { status = "Only PDFs and EPUBs can be added to Media."; return [] }
            try cardChanges.changes.apply(plan.change)
            sidebarRefreshToken = UUID()
            status = plan.copies.count == 1 ? "Added \(plan.copies[0].lastPathComponent) to Attachments." : "Added \(plan.copies.count) files to Attachments."
            return plan.copies
        } catch {
            let alert = NSAlert(); alert.messageText = "Couldn't add the file"; alert.informativeText = error.localizedDescription; alert.runModal()
            return []
        }
    }

    /// Media ▸ Add…: pick PDFs or EPUBs from anywhere; copies go into Attachments and the first opens.
    func chooseReadablesToAdd() {
        guard vaultRoot != nil else { status = "Choose a notes folder first."; return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf] + [UTType(filenameExtension: "epub")].compactMap { $0 }
        panel.allowsMultipleSelection = true
        panel.message = "Choose PDFs or EPUBs to add. Notebauer copies them into Attachments; the originals stay where they are."
        panel.prompt = "Add"
        guard panel.runModal() == .OK, !panel.urls.isEmpty else { return }
        guard let root = vaultRoot else { return }
        let inside = panel.urls.filter { NotebauerVault.relativePath(of: $0, in: root) != nil }
        let added = addReadables(panel.urls.filter { NotebauerVault.relativePath(of: $0, in: root) == nil })
        if let first = (added + inside).first { openVaultReader(first) }
    }

    /// File ▸ Open in Reader…: pick a PDF or EPUB in the vault.
    func chooseVaultPDF() {
        guard let root = vaultRoot else { status = "Choose a notes folder first."; return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf] + [UTType(filenameExtension: "epub")].compactMap { $0 }
        panel.directoryURL = root.appendingPathComponent(VaultImport.attachmentsFolder)
        panel.message = "Choose a PDF or EPUB to read. One from outside your notes folder is copied into Attachments first."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        openVaultReader(url)
    }

    private func askCitation(for url: URL, suggested: ManualCitation? = nil) -> ManualCitation? {
        let alert = NSAlert()
        alert.messageText = "How should cards cite this PDF?"
        alert.informativeText = "Notebauer keeps this with your vault and uses it for every card from \(url.lastPathComponent)."
        let author = NSTextField(string: suggested?.author ?? ""), title = NSTextField(string: suggested?.title ?? url.deletingPathExtension().lastPathComponent),
            year = NSTextField(string: suggested?.year ?? "")
        author.placeholderString = "Author (e.g. Ahrens)"; title.placeholderString = "Title"; year.placeholderString = "Year"
        let stack = NSStackView(views: [author, title, year])
        stack.orientation = .vertical; stack.alignment = .leading; stack.spacing = 6
        for field in [author, title, year] { field.widthAnchor.constraint(equalToConstant: 280).isActive = true }
        stack.frame = NSRect(x: 0, y: 0, width: 280, height: 84)
        alert.accessoryView = stack
        alert.addButton(withTitle: "Open")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = author
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        return ManualCitation(author: author.stringValue, title: title.stringValue, year: year.stringValue)
    }

    // MARK: Highlight → card

    /// Makes the card for a highlight (Settings ▸ Reader decides the kind), opens it, and returns
    /// its vault path. Figure highlights save their image in Attachments first.
    func readerMakeCard(_ highlight: ReaderHighlight, image: Data?, model: ReaderModel) -> String? {
        guard let root = vaultRoot?.resolvingSymlinksInPath().standardizedFileURL else { return nil }
        let setting = HighlightCardMode(rawValue: UserDefaults.standard.string(forKey: HighlightCardMode.key) ?? "") ?? .quick
        var mode = setting.mode
        if setting == .ask {
            let alert = NSAlert()
            alert.messageText = "Make which card?"
            alert.addButton(withTitle: "Quick Card")
            alert.addButton(withTitle: "Research Card")
            alert.addButton(withTitle: "Numbered Card")
            alert.addButton(withTitle: "Cancel")
            switch alert.runModal() {
            case .alertFirstButtonReturn: mode = .quick
            case .alertSecondButtonReturn: mode = .research
            case .alertThirdButtonReturn: mode = .zettel
            default: return nil
            }
        }
        var id: String?
        if mode == .zettel {
            var parent = model.entry.zettelParent
            if parent == nil {
                guard let chosen = askParent(suggested: CardMetadata.parse(text).id) else { return nil }
                parent = chosen
                model.rememberZettelParent(chosen)
            }
            id = model.nextZettelID(parent: parent!)
        }
        let cardURL: URL
        do { cardURL = try model.makeCard(highlight, image: image, mode: mode, id: id) }
        catch { model.status = "Couldn't make the card: \(error.localizedDescription)"; return nil }
        library.refresh(files: [cardURL], folder: root.path)
        // Open it to write the response (the Reader stays beside it).
        if !readerExpanded, flushExistingDraft() { _ = loadFile(cardURL) }
        return NotebauerVault.relativePath(of: cardURL, in: root).map { ($0 as NSString).deletingPathExtension }
    }

    private func askParent(suggested: String?) -> String? {
        let alert = NSAlert()
        alert.messageText = "Branch cards from this PDF under which card?"
        alert.informativeText = "Each highlight becomes the next card in that branch (for example 21/3a, 21/3b…). Notebauer remembers it for this PDF."
        let field = NSTextField(string: suggested ?? "")
        field.placeholderString = "Card ID, e.g. 21/3"
        field.frame = NSRect(x: 0, y: 0, width: 200, height: 24)
        alert.accessoryView = field
        alert.addButton(withTitle: "Use This Card")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        let id = field.stringValue.trimmingCharacters(in: .whitespaces)
        return id.isEmpty ? nil : id
    }
}

extension ContentView {
    // MARK: PDFs and books in the library

    /// Inserts a link to a PDF or EPUB into the open card, at the cursor.
    func linkReadableInCard(_ url: URL) {
        guard let root = vaultRoot else { return }
        guard cardMode == "markdown", fileURL != nil, besidePanes.focused == nil, !isExposition else {
            status = "Open a card first, then insert the link."; return
        }
        editor.insert(VaultImport.link(to: url, from: fileURL, root: root))
        status = "Linked \(url.lastPathComponent)."
    }

    /// Renames a PDF or EPUB; links in cards and its highlights follow.
    func renameReadable(_ url: URL) {
        guard let root = vaultRoot else { return }
        let alert = NSAlert()
        alert.messageText = "Rename “\(url.lastPathComponent)”"
        alert.informativeText = "Links to it in your cards, and its highlights, follow the new name."
        let field = NSTextField(string: url.deletingPathExtension().lastPathComponent)
        field.frame = NSRect(x: 0, y: 0, width: 320, height: 24)
        alert.accessoryView = field
        alert.addButton(withTitle: "Rename")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        guard flushExistingDraft() else { return }
        do {
            let plan = try AttachmentRename.plan(url, to: field.stringValue, root: root, cards: library.snapshot.cards)
            try cardChanges.changes.apply(plan.change)
            reloadOpenCards(plan.cards)
            if let current = reader, current.source.pdf.standardizedFileURL == url.resolvingSymlinksInPath().standardizedFileURL { closeReader() }
            library.refresh(files: plan.cards, folder: root.path)
            sidebarRefreshToken = UUID()
            status = "Renamed to \(plan.destination.lastPathComponent)" + (plan.cards.isEmpty ? "." : "; updated links in \(plan.cards.count) card\(plan.cards.count == 1 ? "" : "s").")
        } catch {
            let failure = NSAlert(); failure.messageText = "Couldn't rename the file"; failure.informativeText = error.localizedDescription; failure.runModal()
        }
    }
}

/// The cards made from the PDF being read, beside the Reading workspace.
struct ReaderCardStrip: View {
    @ObservedObject var model: ReaderModel
    @ObservedObject var library: LibraryStore
    let open: (String) -> Void

    var body: some View {
        let cards = Array(Set(model.highlights.compactMap { model.card(for: $0, in: library.snapshot.cards) })).sorted()
        List {
            Section("Cards from this PDF (\(cards.count))") {
                if cards.isEmpty {
                    Text("Cards you make with ⌘E appear here.").font(.caption).foregroundStyle(.secondary)
                }
                ForEach(cards, id: \.self) { path in
                    let card = library.snapshot.cards.first { $0.path == path }
                    Button { open(path) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(card?.title ?? (path as NSString).lastPathComponent).lineLimit(2)
                            if let id = card?.cardID { Text(id).font(.caption.monospacedDigit()).foregroundStyle(.secondary) }
                        }
                    }.buttonStyle(.plain)
                }
            }
        }
        .listStyle(.sidebar)
    }
}
