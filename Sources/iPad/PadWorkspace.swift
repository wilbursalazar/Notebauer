import SwiftUI
import UIKit

/// What the iPad window knows and does: the library, the open card, and the card actions
/// (new card, Continue/Branch, following links, renaming a card when its title changes). Every
/// write goes through Notebauer's journaled vault changes, as on the Mac.
@MainActor
final class PadWorkspace: ObservableObject {
    let library = LibraryStore()
    let manuscript = Exposition()
    @Published var openPath: String?
    /// A second card open beside the first (Open Beside).
    @Published var besidePath: String?
    @Published var status = ""
    @Published var showQuickOpen = false
    /// The PDF being read (beside the card, or filling the window when `readerExpanded`).
    @Published var reader: ReaderModel?
    @Published var readerExpanded = false
    @Published var showPDFPicker = false
    @Published var citationRequest: PadCitationRequest?
    @Published var cardChoice: PadCardChoice?
    private(set) var root: URL?

    var changes: VaultChanges { VaultChanges(journalFolder: VaultChanges.defaultJournal) }

    func open(vault path: String) {
        guard !path.isEmpty else { return }
        root = URL(fileURLWithPath: path, isDirectory: true)
        library.watch(folder: path)
        library.scan(folder: path)
        if let root { manuscript.enter(vault: root) }
    }

    // MARK: Files dropped in from the Files app

    /// Notes (.md, .txt) move into `folder`, PDFs and images into Attachments, as on the Mac
    /// (Core's VaultImport). Items from Files arrive as copies, so the original stays in Files.
    func importDropped(_ providers: [NSItemProvider], into folder: String) {
        guard let root else { return }
        let destination = folder.isEmpty ? root : root.appendingPathComponent(folder, isDirectory: true)
        let staging = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-drop-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        let group = DispatchGroup()
        let lock = NSLock()
        var staged: [URL] = []
        for provider in providers {
            guard let type = provider.registeredTypeIdentifiers.first else { continue }
            group.enter()
            _ = provider.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
                defer { group.leave() }
                guard let url else { return }
                let copy = staging.appendingPathComponent(provider.suggestedName.map { name in
                    url.pathExtension.isEmpty || (name as NSString).pathExtension == url.pathExtension ? name : name + "." + url.pathExtension
                } ?? url.lastPathComponent)
                if (try? FileManager.default.copyItem(at: url, to: copy)) != nil { lock.lock(); staged.append(copy); lock.unlock() }
            }
        }
        group.notify(queue: .main) { [weak self] in
            guard let self else { return }
            let plan = VaultImport.plan(staged, into: destination, root: root)
            guard !plan.items.isEmpty else { self.status = plan.message.isEmpty ? "Nothing to add." : plan.message; return }
            do {
                try self.changes.apply(plan.change)
                self.library.scan(folder: root.path)
                self.status = plan.message.replacingOccurrences(of: "Moved", with: "Added")
            } catch { self.status = "Couldn't add the files: \(error.localizedDescription)" }
            try? FileManager.default.removeItem(at: staging)
        }
    }

    var linkTitles: [String] { library.snapshot.cards.map { ($0.path as NSString).lastPathComponent } }

    /// Opens a card file, refreshing the library first if it's new to it.
    func open(_ url: URL) {
        guard let root, let path = NotebauerVault.relativePath(of: url, in: root) else { return }
        let key = (path as NSString).deletingPathExtension
        if library.snapshot.cards.contains(where: { $0.path == key }) { openPath = key; return }
        library.refresh(files: [url], folder: root.path)
        openPath = key
    }

    // MARK: Links

    func follow(_ target: String, from card: URL) {
        guard let root else { return }
        switch CardLinkNavigation.resolve(.wiki(target), folder: root, currentFile: card) {
        case .note(let url, _): open(url)
        case .failure(let message) where message == "The linked note was not found.":
            // As on the Mac, a link to a card that doesn't exist yet creates it as a Quick card.
            guard let made = CardNavigation.cardForMissingLink(target, root: root) else { status = message; return }
            if made.exists { open(made.url); return }
            create(at: made.url, text: "# \(made.title)\n\n", summary: "Create “\(made.title)”")
        case .failure(let message): status = message
        default: break
        }
    }

    // MARK: New cards

    func existingIDs() -> Set<String> {
        guard let root else { return [] }
        return (try? BranchIDs.existing(in: [root])) ?? []
    }

    /// A new card of this type; Zettel cards get the next free top-level number (or `id`).
    func newCard(_ mode: NotebauerMode, id given: String? = nil, title: String = "Untitled") {
        guard let root else { status = "Choose a notes folder first."; return }
        let id = mode == .zettel ? (given ?? LuhmannIDs.nextTopLevel(existing: existingIDs())) : nil
        var text = mode.template.replacingOccurrences(of: "# \n", with: "# \(title)\n", options: [], range: mode.template.range(of: "# \n"))
        if mode == .quick { text = "# \(title)" }
        if let id, let withID = NoteEditing.setID(id, in: text) { text = withID }
        let folder = root.appendingPathComponent(mode.folder, isDirectory: true)
        var name = NotebauerVault.filename(mode: mode, id: id, title: title) ?? "\(title).md"
        var n = 2
        while FileManager.default.fileExists(atPath: folder.appendingPathComponent(name).path) {
            name = NotebauerVault.filename(mode: mode, id: id, title: "\(title) \(n)") ?? "\(title) \(n).md"; n += 1
        }
        create(at: folder.appendingPathComponent(name), text: text, summary: "New \(mode.title) card")
    }

    /// Continue (next card at the same level) or Branch (one level deeper) from a Zettel card.
    func newZettel(from text: String, branch: Bool) {
        guard let parent = CardMetadata.parse(text).id else { status = "Give this card an ID first (Continue and Branch follow Luhmann IDs)."; return }
        do {
            let existing = existingIDs()
            let id = branch ? try LuhmannIDs.branch(of: parent, existing: existing) : try LuhmannIDs.continuation(of: parent, existing: existing)
            newCard(.zettel, id: id)
            status = branch ? "Branched \(id) from \(parent)." : "Continued \(parent) with \(id)."
        } catch { status = "Couldn't work out the next ID after \(parent)." }
    }

    private func create(at url: URL, text: String, summary: String) {
        let folder = url.deletingLastPathComponent()
        var steps: [VaultChange.Step] = []
        if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
        steps.append(.write(url.path, Data(text.utf8)))
        do {
            try changes.apply(VaultChange(summary: summary, steps: steps))
            open(url)
        } catch { status = "Couldn't create the card: \(error.localizedDescription)" }
    }

    // MARK: Renaming with the title

    /// After a save: if the card's title changed, rename its file to match (keeping its ID), and
    /// update links to it across the vault — one journaled change. Returns the new location.
    func renameToTitle(_ url: URL, text: String) -> URL? {
        guard let root else { return nil }
        let title = NotebauerVault.displayTitle(for: nil, text: text)
        guard !title.isEmpty, title != "Untitled card" else { return nil }
        let mode = NotebauerMode.infer(url: url, root: root, text: text)
        guard let name = NotebauerVault.filename(mode: mode, id: CardMetadata.parse(text).id, title: title),
              name != url.lastPathComponent else { return nil }
        let destination = url.deletingLastPathComponent().appendingPathComponent(name)
        guard !FileManager.default.fileExists(atPath: destination.path) else { return nil }
        let plan = CardMutationService.planRelocation(url, text: text, to: destination, root: root, summary: "Rename “\(url.lastPathComponent)” to “\(name)”")
        do {
            try changes.apply(NotebauerVault.change(plan.summary, writes: plan.writes, moves: plan.moves))
            library.scan(folder: root.path)
            if !plan.others.isEmpty { status = "Renamed; updated links in \(plan.others.count) card\(plan.others.count == 1 ? "" : "s")." }
            return destination
        } catch {
            status = "Couldn't rename the card to match its title."
            return nil
        }
    }

    // MARK: The Reader

    func closeReader() {
        reader = nil
        readerExpanded = false
    }

    /// Opens a card by its vault path (without ".md"), e.g. from the Reader's highlight list.
    func openCard(path: String) {
        guard let root else { return }
        readerExpanded = false
        open(root.appendingPathComponent(path + ".md"))
    }

    /// The PDFs in the vault (including ones iCloud hasn't downloaded yet), as vault paths.
    func vaultPDFs() -> [String] {
        guard let root else { return [] }
        let fm = FileManager.default
        guard let walker = fm.enumerator(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsPackageDescendants]) else { return [] }
        var found = Set<String>()
        for case let url as URL in walker {
            var name = url.lastPathComponent
            if (try? url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                if name.hasPrefix(".") { walker.skipDescendants() }
                continue
            }
            if name.hasPrefix("."), name.hasSuffix(".icloud") { name = String(name.dropFirst().dropLast(".icloud".count)) }
            guard name.lowercased().hasSuffix(".pdf"),
                  let folder = NotebauerVault.relativePath(of: url.deletingLastPathComponent(), in: root) else { continue }
            found.insert(folder.isEmpty || folder == "." ? name : folder + "/" + name)
        }
        return found.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// Reads a PDF in the vault, asking for its citation the first time.
    func openVaultPDF(_ url: URL, page: Int? = nil, highlight: String? = nil) {
        guard let root, let path = NotebauerVault.relativePath(of: url, in: root) else {
            status = "Only PDFs inside your notes folder open in the Reader."; return
        }
        if let current = reader, current.source.pdf.standardizedFileURL == url.standardizedFileURL {
            current.show(page: page, highlight: highlight); return
        }
        status = "Opening \(url.lastPathComponent)…"
        Task { @MainActor in
            guard await Self.download(url) else { status = "iCloud hasn't downloaded \(url.lastPathComponent) yet. Try again in a moment."; return }
            status = ""
            if let citation = ReaderVaultFile.read(root).pdfs[path]?.citation {
                show(ReaderModel(source: ReaderSource(pdf: url, zotero: nil, manual: citation, vaultPath: path), root: root), page: page, highlight: highlight)
            } else {
                citationRequest = PadCitationRequest(url: url, page: page, highlight: highlight)
            }
        }
    }

    /// The citation sheet's answer: keep it with the vault, then open the PDF.
    func provideCitation(_ citation: ManualCitation?, for request: PadCitationRequest) {
        citationRequest = nil
        guard let citation, let root, let path = NotebauerVault.relativePath(of: request.url, in: root) else { return }
        var file = ReaderVaultFile.read(root)
        let previous = try? Data(contentsOf: ReaderVaultFile.url(root))
        var entry = file.pdfs[path] ?? .init()
        entry.citation = citation
        file.pdfs[path] = entry
        do { try file.save(to: root, previous: previous, changes: changes) }
        catch { status = "Couldn't save the citation: \(error.localizedDescription)"; return }
        show(ReaderModel(source: ReaderSource(pdf: request.url, zotero: nil, manual: citation, vaultPath: path), root: root),
             page: request.page, highlight: request.highlight)
    }

    private func show(_ model: ReaderModel, page: Int?, highlight: String?) {
        reader = model
        guard model.document != nil else { status = "Couldn't read this PDF."; reader = nil; return }
        if page != nil || highlight != nil {
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(250))   // let the PDF view lay out first
                model.show(page: page, highlight: highlight)
            }
        }
    }

    /// A PDF picked in Files: read it in place when it's already in the vault, else copy it into
    /// Attachments first (the original stays in Files).
    func readFromFiles(_ picked: URL) {
        guard let root else { return }
        let scoped = picked.startAccessingSecurityScopedResource()
        defer { if scoped { picked.stopAccessingSecurityScopedResource() } }
        if NotebauerVault.relativePath(of: picked, in: root) != nil { openVaultPDF(picked); return }
        guard let data = try? Data(contentsOf: picked) else { status = "Couldn't read that PDF."; return }
        let folder = root.appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true)
        let base = picked.deletingPathExtension().lastPathComponent
        var destination = folder.appendingPathComponent(picked.lastPathComponent)
        var n = 2
        while FileManager.default.fileExists(atPath: destination.path) { destination = folder.appendingPathComponent("\(base) \(n).pdf"); n += 1 }
        var steps: [VaultChange.Step] = []
        if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
        steps.append(.write(destination.path, data))
        do {
            try changes.apply(VaultChange(summary: "Add “\(destination.lastPathComponent)”", steps: steps))
            openVaultPDF(destination)
        } catch { status = "Couldn't add the PDF: \(error.localizedDescription)" }
    }

    /// Waits for iCloud to download a file (a coordinated read does that), off the main thread.
    private static func download(_ url: URL) async -> Bool {
        await Task.detached(priority: .userInitiated) {
            var ok = false
            var error: NSError?
            NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &error) { real in
                ok = FileManager.default.isReadableFile(atPath: real.path)
            }
            return ok
        }.value
    }

    /// A Markdown link tapped in a card: a highlight's page link opens the Reader there; web
    /// links open in Safari; other vault files open as cards or in the Reader.
    func openLink(_ raw: String, from card: URL) {
        guard let root else { return }
        if let target = ReaderLinks.parse(raw) {
            switch target.pdf {
            case .vault(let path):
                openVaultPDF(root.appendingPathComponent(path), page: target.page, highlight: target.highlight)
            case .zotero:
                // Zotero's library lives on the Mac; hand the link to Zotero for iPad if it's installed.
                guard let url = URL(string: raw) else { return }
                UIApplication.shared.open(url) { [weak self] opened in
                    if !opened { self?.status = "This highlight is in Zotero on your Mac. On iPad, the Reader opens PDFs in your notes folder." }
                }
            }
            return
        }
        if let url = URL(string: raw), let scheme = url.scheme?.lowercased(), scheme != "file" {
            UIApplication.shared.open(url); return
        }
        let pieces = raw.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
        let path = String(pieces[0]).removingPercentEncoding ?? String(pieces[0])
        guard !path.isEmpty else { return }
        let base = path.hasPrefix("/") ? root : card.deletingLastPathComponent()
        let file = base.appendingPathComponent(path.hasPrefix("/") ? String(path.dropFirst()) : path).standardizedFileURL
        switch file.pathExtension.lowercased() {
        case "pdf": openVaultPDF(file)
        case "md", "markdown", "txt": open(file)
        default: status = "Notebauer can't open \(file.lastPathComponent) here."
        }
    }

    /// Makes the card for a highlight. Settings ▸ Reader decides the kind; "Ask" and a numbered
    /// card's first branch ask through `cardChoice`, which calls back here with the answer.
    func makeCard(_ highlight: ReaderHighlight, image: Data?, model: ReaderModel, mode chosen: NotebauerMode? = nil, parent given: String? = nil) {
        guard let root else { return }
        let setting = HighlightCardMode(rawValue: UserDefaults.standard.string(forKey: HighlightCardMode.key) ?? "") ?? .quick
        if chosen == nil, setting == .ask {
            cardChoice = PadCardChoice(highlight: highlight, image: image, model: model, step: .kind); return
        }
        let mode = chosen ?? setting.mode
        var id: String?
        if mode == .zettel {
            if let given { model.rememberZettelParent(given) }
            guard let parent = given ?? model.entry.zettelParent else {
                let suggested = openPath.flatMap { path in library.snapshot.cards.first { $0.path == path }?.cardID } ?? ""
                cardChoice = PadCardChoice(highlight: highlight, image: image, model: model, step: .parent(suggested: suggested)); return
            }
            id = model.nextZettelID(parent: parent)
        }
        do {
            let url = try model.makeCard(highlight, image: image, mode: mode, id: id)
            library.refresh(files: [url], folder: root.path)
            // Open it to write the response; the Reader stays beside it.
            if !readerExpanded { open(url) }
        } catch { model.status = "Couldn't make the card: \(error.localizedDescription)" }
    }
}
