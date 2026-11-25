import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Showing the Reader

    /// The Reader beside the card (in the preview pane).
    @ViewBuilder func readerPane(_ model: ReaderModel) -> some View {
        if readerExpanded {
            // The Reading workspace covers the window; keep the pane quiet underneath.
            Color.clear
        } else {
            ReaderView(model: model, expanded: false, toggleExpanded: { readerExpanded = true }, close: closeReader,
                       makeCard: { highlight, image in readerMakeCard(highlight, image: image, model: model) },
                       openCard: openReaderCard)
                .background(paneBackground)
        }
    }

    /// The Reading workspace: the PDF fills the writing area, with the cards made from it alongside.
    func readingWorkspace(_ model: ReaderModel) -> some View {
        HStack(spacing: 0) {
            ReaderView(model: model, expanded: true, toggleExpanded: { readerExpanded = false }, close: closeReader,
                       makeCard: { highlight, image in readerMakeCard(highlight, image: image, model: model) },
                       openCard: openReaderCard)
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
            status = "Couldn't find this PDF in Zotero's storage folder."
            if let url = source.selectURL { NSWorkspace.shared.open(url) }
            return
        }
        if let current = reader, current.source.pdf == file { show(current, page: page, highlight: highlight); return }
        show(ReaderModel(source: ReaderSource(pdf: file, zotero: source, manual: nil, vaultPath: nil), root: root), page: page, highlight: highlight)
        status = "Reading \(source.cite)."
    }

    /// A PDF in the vault. Asks for its author, title and year the first time.
    func openVaultReader(_ url: URL, page: Int? = nil, highlight: String? = nil) {
        guard let root = vaultRoot, let path = KasterVault.relativePath(of: url, in: root) else {
            status = "Only PDFs inside your notes folder open in the Reader."; return
        }
        if let current = reader, current.source.pdf.standardizedFileURL == url.standardizedFileURL { show(current, page: page, highlight: highlight); return }
        var citation = ReaderVaultFile.read(root).pdfs[path]?.citation
        if citation == nil {
            guard let entered = askCitation(for: url) else { return }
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
                    guard let file = ZoteroPageOpener.localFile(for: source), let document = PDFDocument(url: file) else { return printed }
                    return ZoteroPageOpener.pageIndex(label: String(printed), in: document).map { $0 + 1 } ?? printed
                }
                openZoteroReader(source, page: pageNumber, highlight: target.highlight)
            }
            return true
        }
    }

    /// File ▸ Open PDF in Reader…: pick a PDF in the vault.
    func chooseVaultPDF() {
        guard let root = vaultRoot else { status = "Choose a notes folder first."; return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.directoryURL = root.appendingPathComponent(VaultImport.attachmentsFolder)
        panel.message = "Choose a PDF in your notes folder to read (drag one into the sidebar first to add it)."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        openVaultReader(url)
    }

    private func askCitation(for url: URL) -> ManualCitation? {
        let alert = NSAlert()
        alert.messageText = "How should cards cite this PDF?"
        alert.informativeText = "Kaster keeps this with your vault and uses it for every card from \(url.lastPathComponent)."
        let author = NSTextField(string: ""), title = NSTextField(string: url.deletingPathExtension().lastPathComponent), year = NSTextField(string: "")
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
            id = try? LuhmannIDs.branch(of: parent!, existing: (try? BranchIDs.existing(in: [root])) ?? [])
        }
        let folder = root.appendingPathComponent(mode.folder, isDirectory: true)
        let title = highlight.kind == .area ? "Figure from \(model.source.title), \(highlight.pageLabel)" : HighlightCards.title(from: highlight.text)
        let cleanTitle = KasterVault.cleanTitle(title).isEmpty ? "Highlight" : KasterVault.cleanTitle(title)
        var name = KasterVault.filename(mode: mode, id: id, title: cleanTitle) ?? "\(cleanTitle).md"
        var n = 2
        while FileManager.default.fileExists(atPath: folder.appendingPathComponent(name).path) {
            name = KasterVault.filename(mode: mode, id: id, title: "\(cleanTitle) \(n)") ?? "\(cleanTitle) \(n).md"; n += 1
        }
        let cardURL = folder.appendingPathComponent(name)
        var steps: [VaultChange.Step] = []
        if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
        var imageLink: String?
        if let image {
            let attachments = root.appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true)
            if !FileManager.default.fileExists(atPath: attachments.path) { steps.append(.makeFolder(attachments.path)) }
            let base = KasterVault.cleanTitle("\(model.source.title) p\(highlight.pageLabel) figure")
            var imageURL = attachments.appendingPathComponent(base + ".png")
            var i = 2
            while FileManager.default.fileExists(atPath: imageURL.path) { imageURL = attachments.appendingPathComponent("\(base) \(i).png"); i += 1 }
            steps.append(.write(imageURL.path, image))
            imageLink = "!" + VaultImport.link(to: imageURL, from: cardURL, root: root)
        }
        var body = HighlightCards.card(highlight, source: model.source, mode: mode, title: cleanTitle, image: imageLink)
        if let id, let withID = NoteEditing.setID(id, in: body) { body = withID }
        steps.append(.write(cardURL.path, Data(body.utf8)))
        do {
            try VaultChanges(journalFolder: VaultChanges.defaultJournal).apply(VaultChange(summary: "Card from \(model.source.title), p. \(highlight.pageLabel)", steps: steps))
        } catch {
            model.status = "Couldn't make the card: \(error.localizedDescription)"
            return nil
        }
        library.refresh(files: [cardURL], folder: root.path)
        // Open it to write the response (the Reader stays beside it).
        if !readerExpanded, flushExistingDraft() { _ = loadFile(cardURL) }
        model.status = "Made \(id.map { "card \($0)" } ?? "a card"): \(cleanTitle)."
        return KasterVault.relativePath(of: cardURL, in: root).map { ($0 as NSString).deletingPathExtension }
    }

    private func askParent(suggested: String?) -> String? {
        let alert = NSAlert()
        alert.messageText = "Branch cards from this PDF under which card?"
        alert.informativeText = "Each highlight becomes the next card in that branch (for example 21/3a, 21/3b…). Kaster remembers it for this PDF."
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

/// The cards made from the PDF being read, beside the Reading workspace.
struct ReaderCardStrip: View {
    @ObservedObject var model: ReaderModel
    @ObservedObject var library: LibraryStore
    let open: (String) -> Void

    var body: some View {
        let cards = (model.entry.cards ?? [:]).values.sorted()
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
