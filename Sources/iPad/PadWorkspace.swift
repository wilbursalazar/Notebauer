import SwiftUI
import UIKit

/// What the iPad window knows and does: the library, the open cards, and the card actions
/// (new card, Continue/Branch, following links, renaming a card when its title changes, moving,
/// colouring, Trash). Every write goes through Kaster's journaled vault changes, as on the Mac.
@MainActor
final class PadWorkspace: ObservableObject {
    let library = LibraryStore()
    let manuscript = Exposition()
    /// The open card's vault path (without ".md"); setting it opens that card.
    @Published var openPath: String? { didSet { if openPath != oldValue { syncMain() } } }
    /// A second card open beside the first (Open Beside).
    @Published var besidePath: String? { didSet { if besidePath != oldValue { syncBeside() } } }
    @Published private(set) var main: PadCardSession?
    @Published private(set) var beside: PadCardSession?
    @Published var status = ""
    /// Bumped to bring the detail screen forward on iPhone when tapping what's already open.
    @Published var detailRequest = 0
    @Published var showQuickOpen = false
    /// The PDF being read (beside the card, or filling the window when `readerExpanded`).
    @Published var reader: ReaderModel?
    @Published var readerExpanded = false
    @Published var showPDFPicker = false
    @Published var citationRequest: PadCitationRequest?
    @Published var cardChoice: PadCardChoice?
    /// Every board in the vault (.kaster-boards.json), shared by Boards, stacks and Exposition.
    @Published var boards: [NamedBoard] = []
    @Published var boardsVersion = 0
    @Published var boardSelection: UUID?
    /// What the sidebar shows.
    @Published var place: PadPlace? = .all
    /// Where Exposition's browser is: "" = its top, "My Book/Part One" inside.
    @Published var expositionPlace = ""
    /// Each manuscript section's research stack.
    let stacks = ExpositionStacks()
    /// Cards waiting to become manuscripts, until the person says yes (dragged into Exposition).
    @Published var pendingConversion: PadConversion?
    /// A web page being clipped (Clip a Web Page, or a link sent to Kaster).
    @Published var clipping: PadClipDraft?
    /// Bumped when favourites, recents or the last print change, so lists redraw.
    @Published var listVersion = 0
    private(set) var root: URL?

    var changes: VaultChanges { VaultChanges(journalFolder: VaultChanges.defaultJournal) }

    func open(vault path: String) {
        guard !path.isEmpty else { return }
        let url = URL(fileURLWithPath: path, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        root = url
        _ = changes.recoverInterrupted()
        library.watch(folder: url.path)
        library.scan(folder: url.path)
        manuscript.enter(vault: url)
        loadBoards()
    }

    // MARK: Open cards

    /// The file for a vault path: from the library, or straight from disk for a card the library
    /// hasn't picked up yet (one just made).
    func url(forPath path: String) -> URL? {
        if let card = library.index.card(path: path) { return card.url.resolvingSymlinksInPath().standardizedFileURL }
        guard let root else { return nil }
        let url = root.appendingPathComponent(path + ".md")
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    private func syncMain() {
        if let main, main.path == openPath { return }
        main?.save(rename: false)
        guard let path = openPath, let root, let url = url(forPath: path) else { main = nil; return }
        if let beside, beside.path == path { main = beside; besidePath = nil; return }
        main = PadCardSession(url: url, root: root, workspace: self)
        remember(url)
    }

    private func syncBeside() {
        if let beside, beside.path == besidePath { return }
        beside?.save(rename: false)
        guard let path = besidePath, path != openPath, let root, let url = url(forPath: path) else { beside = nil; return }
        beside = PadCardSession(url: url, root: root, workspace: self)
    }

    /// A session's file moved: its path follows, without reopening it.
    func followedMove(of session: PadCardSession) {
        if session === main { openPath = session.path }
        if session === beside { besidePath = session.path }
    }

    /// Saves both open cards (before switching, printing or a library action).
    @discardableResult func saveOpenCards() -> Bool {
        let a = main?.save(rename: false) ?? true
        let b = beside?.save(rename: false) ?? true
        return a && b
    }

    /// The open card as card changes see it (Core's guard against changing a card with unsaved edits).
    var openCards: PadOpenCards { PadOpenCards(workspace: self) }

    func mutations(title: String? = nil) -> CardMutationService {
        CardMutationService(cards: openCards, prompts: PadPrompts(title: title))
    }

    func session(for url: URL) -> PadCardSession? {
        [main, beside].compactMap { $0 }.first { SidebarFileActions.sameFile($0.url, url) }
    }

    // MARK: Favourites and recents (the same settings as the Mac)

    private var favoritesStore: String {
        get { UserDefaults.standard.string(forKey: "kasterFavorites") ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: "kasterFavorites"); listVersion += 1 }
    }
    private var recentsStore: String {
        get { UserDefaults.standard.string(forKey: "kasterRecents") ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: "kasterRecents"); listVersion += 1 }
    }
    var lastPrint: Date {
        get { Date(timeIntervalSince1970: UserDefaults.standard.double(forKey: "kasterLastPrint")) }
        set { UserDefaults.standard.set(newValue.timeIntervalSince1970, forKey: "kasterLastPrint"); listVersion += 1 }
    }

    func isFavorite(_ card: LibraryCard) -> Bool {
        let key = KasterPathList.key(card.url)
        return KasterPathList.decode(favoritesStore).contains(key)
    }
    func toggleFavorite(_ cards: [LibraryCard]) {
        let adding = !cards.allSatisfy(isFavorite)
        var list = KasterPathList.decode(favoritesStore)
        for card in cards {
            let key = KasterPathList.key(card.url)
            list.removeAll { $0 == key }
            if adding { list.append(key) }
        }
        favoritesStore = KasterPathList.encode(list)
    }
    var favoriteCards: [LibraryCard] {
        let keys = Set(KasterPathList.decode(favoritesStore))
        return library.snapshot.cards.filter { keys.contains(KasterPathList.key($0.url)) }
    }
    var recentCards: [LibraryCard] {
        KasterPathList.decode(recentsStore).compactMap { library.index.card(for: URL(fileURLWithPath: $0)) }
    }
    private func remember(_ url: URL) { recentsStore = KasterPathList.pushRecent(url, into: recentsStore) }
    var unprintedCards: [LibraryCard] {
        let since = lastPrint
        return library.snapshot.cards.filter { (library.modified[$0.path] ?? .distantPast) > since }
    }

    // MARK: Library actions

    private func report(_ error: Error, _ what: String) {
        status = "Couldn't \(what): \(error.localizedDescription)"
    }
    private func rescan() { if let root { library.scan(folder: root.path) } }

    /// Renames a card: heading and filename together; links to it follow.
    func rename(_ card: LibraryCard, to title: String) {
        let url = card.url
        let open = session(for: url)
        if let open, open !== main { besidePath = nil }
        do {
            guard let renamed = try mutations(title: title).rename(url) else { return }
            if let main, SidebarFileActions.sameFile(main.url, url) { main.adopt(renamed.to, text: renamed.text) }
            reloadOpen(renamed.updatedLinks)
            rescan()
            status = "Renamed to “\(renamed.title)”" + linkNote(renamed.updatedLinks)
        } catch { report(error, "rename the card") }
    }

    func duplicate(_ card: LibraryCard) {
        do {
            guard let copy = try mutations().duplicate(card.url) else { return }
            rescan(); status = "Created \(copy.lastPathComponent)."
        } catch { report(error, "duplicate the card") }
    }

    /// Moves cards into a folder of the vault ("" = the vault itself); links to them follow.
    func move(_ cards: [LibraryCard], toFolder folder: String) {
        guard let root else { return }
        let destination = folder.isEmpty ? root : root.appendingPathComponent(folder, isDirectory: true)
        if !FileManager.default.fileExists(atPath: destination.path) { try? FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true) }
        var moved = 0, links: [URL] = []
        for card in cards {
            if let open = session(for: card.url), open !== main { besidePath = nil }
            do {
                guard let result = try mutations().move(card.url, to: destination), result.to != result.from else { continue }
                if let main, SidebarFileActions.sameFile(main.url, card.url) { main.adopt(result.to) }
                moved += 1; links += result.updatedLinks
            } catch { report(error, "move \(card.title)"); break }
        }
        reloadOpen(links)
        rescan()
        if moved > 0 { status = "Moved \(moved == 1 ? "1 card" : "\(moved) cards") to \(folder.isEmpty ? "your notes folder" : (folder as NSString).lastPathComponent)" + linkNote(links) }
    }

    /// Moves cards to the Trash (iCloud Drive's Recently Deleted). Never empties it.
    func trash(_ cards: [LibraryCard]) {
        var count = 0
        for card in cards {
            if let open = session(for: card.url) {
                if open === beside { besidePath = nil }
            }
            do {
                guard try mutations().trash(card.url) != nil else { continue }
                if let main, SidebarFileActions.sameFile(main.url, card.url) { openPath = nil }
                count += 1
            } catch { report(error, "move \(card.title) to the Trash"); break }
        }
        rescan()
        if count > 0 { status = "Moved \(count == 1 ? "1 card" : "\(count) cards") to the Trash." }
    }

    /// Sets (or clears) cards' colour label (`color:` in their metadata).
    func setColor(_ label: CardLabel?, on cards: [LibraryCard]) {
        writeCards(cards, summary: label == nil ? "Remove colour" : "Colour cards") { _, text in
            KasterFrontmatter.setting("color", to: label?.rawValue, in: text)
        }
        status = label == nil ? "Colour removed." : "Coloured \(cards.count == 1 ? "the card" : "\(cards.count) cards")."
    }

    /// Saves a dragged order as `order:` 10, 20, 30… in each card's metadata, as on the Mac.
    func saveManualOrder(_ cards: [LibraryCard]) {
        var values: [String: String] = [:]
        for (i, card) in cards.enumerated() { values[card.path] = String((i + 1) * 10) }
        writeCards(cards, summary: "Save the order of \(cards.count) cards") { card, text in
            guard let value = values[card.path], KasterFrontmatter.value("order", in: text) != value else { return nil }
            return KasterFrontmatter.setting("order", to: value, in: text)
        }
        status = "Saved the new card order."
    }

    /// Rewrites several cards' text as one change (all or none). The open cards change in their
    /// editors instead, so nothing typed there is lost.
    func writeCards(_ cards: [LibraryCard], summary: String, _ transform: (LibraryCard, String) -> String?) {
        var writes: [CardWrite] = []
        for card in cards {
            if let open = session(for: card.url) {
                if let updated = transform(card, open.text), updated != open.text { open.text = updated; open.save(rename: false) }
                continue
            }
            guard let content = try? String(contentsOf: card.url, encoding: .utf8),
                  let updated = transform(card, content), updated != content else { continue }
            writes.append(CardWrite(url: card.url, text: updated, original: content))
        }
        guard !writes.isEmpty else { return }
        do {
            try changes.apply(KasterVault.change(summary, writes: writes, moves: []))
            library.refresh(files: writes.map(\.url), folder: root?.path ?? "")
        } catch { report(error, summary.lowercased()) }
    }

    private func linkNote(_ links: [URL]) -> String {
        links.isEmpty ? "." : "; updated links in \(links.count) card\(links.count == 1 ? "" : "s")."
    }

    /// Cards whose links a change rewrote: an open one reads its file again.
    private func reloadOpen(_ urls: [URL]) {
        for url in urls { session(for: url)?.reloadIfChangedOnDisk() }
    }

    // MARK: Folders

    func newFolder(named raw: String, inside parent: String) {
        guard let root else { return }
        let name = KasterVault.cleanTitle(raw)
        guard !name.isEmpty else { return }
        let url = root.appendingPathComponent(parent, isDirectory: true).appendingPathComponent(name, isDirectory: true)
        guard !FileManager.default.fileExists(atPath: url.path) else { status = "A folder named \(name) already exists there."; return }
        do {
            try changes.apply(VaultChange(summary: "New folder “\(name)”", steps: [.makeFolder(url.path)]))
            rescan(); status = "Created folder \(name)."
        } catch { report(error, "create the folder") }
    }

    func renameFolder(_ path: String, to raw: String) {
        guard let root else { return }
        let name = KasterVault.cleanTitle(raw)
        guard !name.isEmpty else { return }
        let old = root.appendingPathComponent(path, isDirectory: true)
        moveFolder(old, to: old.deletingLastPathComponent().appendingPathComponent(name, isDirectory: true))
    }

    /// Moves (or renames) a folder with everything in it; links and boards follow.
    func moveFolder(_ old: URL, to new: URL) {
        guard let root else { return }
        let oldPath = old.standardizedFileURL.path, newPath = new.standardizedFileURL.path
        guard oldPath != newPath else { return }
        guard !(newPath + "/").hasPrefix(oldPath + "/") else { status = "A folder can't move inside itself."; return }
        guard !FileManager.default.fileExists(atPath: newPath) else { status = "\(new.lastPathComponent) already exists there."; return }
        guard saveOpenCards() else { return }
        do {
            let updated = try mutations().moveFolder(old, to: new, root: root)
            func moved(_ url: URL) -> URL? {
                let path = url.standardizedFileURL.path
                guard path.hasPrefix(oldPath + "/") else { return nil }
                return URL(fileURLWithPath: newPath + path.dropFirst(oldPath.count))
            }
            if let main, let to = moved(main.url) { main.adopt(to) }
            if let beside, let to = moved(beside.url) { beside.adopt(to) }
            if Exposition.contains(old, in: root) || Exposition.contains(new, in: root) {
                ManuscriptOrder.renamed(from: old, to: new)
                manuscript.relocate(from: old, to: new)
                library.refreshManuscripts()
            }
            reloadOpen(updated)
            rescan()
            status = "Moved folder to \(KasterVault.relativePath(of: new, in: root) ?? new.lastPathComponent)" + linkNote(updated)
        } catch { report(error, "move the folder") }
    }

    /// A new card of the usual type in a folder: in a card-type folder (Zettel, Research…) that type.
    func newCard(inFolder path: String) {
        let top = path.split(separator: "/").first.map(String.init) ?? ""
        let mode = KasterMode.creatable.first { $0.folder.caseInsensitiveCompare(top) == .orderedSame } ?? preferredNewCardType
        newCard(mode, folder: path)
    }

    var preferredNewCardType: KasterMode {
        KasterMode.newCardType(preference: UserDefaults.standard.string(forKey: KasterMode.newCardTypeKey) ?? "",
                               lastUsed: UserDefaults.standard.string(forKey: "kasterLastMode") ?? "")
    }

    // MARK: Files dropped in from the Files app

    /// Notes (.md, .txt) move into `folder`, PDFs and images into Attachments, as on the Mac
    /// (Core's VaultImport). Items from Files arrive as copies, so the original stays in Files.
    func importDropped(_ providers: [NSItemProvider], into folder: String) {
        guard let root else { return }
        let destination = folder.isEmpty ? root : root.appendingPathComponent(folder, isDirectory: true)
        let staging = FileManager.default.temporaryDirectory.appendingPathComponent("kaster-drop-\(UUID().uuidString)", isDirectory: true)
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
        let url = url.resolvingSymlinksInPath().standardizedFileURL
        guard let root, let path = KasterVault.relativePath(of: url, in: root) else { return }
        let key = (path as NSString).deletingPathExtension
        if library.index.card(path: key) != nil { openPath = key; return }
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
    func newCard(_ mode: KasterMode, id given: String? = nil, title: String = "Untitled", folder place: String? = nil) {
        guard let root else { status = "Choose a notes folder first."; return }
        UserDefaults.standard.set(mode.rawValue, forKey: "kasterLastMode")
        let id = mode == .zettel ? (given ?? LuhmannIDs.nextTopLevel(existing: existingIDs())) : nil
        var text = mode.template.replacingOccurrences(of: "# \n", with: "# \(title)\n", options: [], range: mode.template.range(of: "# \n"))
        if mode == .quick { text = "# \(title)" }
        if let id, let withID = NoteEditing.setID(id, in: text) { text = withID }
        let folder = root.appendingPathComponent(place ?? mode.folder, isDirectory: true)
        var name = KasterVault.filename(mode: mode, id: id, title: title) ?? "\(title).md"
        var n = 2
        while FileManager.default.fileExists(atPath: folder.appendingPathComponent(name).path) {
            name = KasterVault.filename(mode: mode, id: id, title: "\(title) \(n)") ?? "\(title) \(n).md"; n += 1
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
        let title = KasterVault.displayTitle(for: nil, text: text)
        guard !title.isEmpty, title != "Untitled card" else { return nil }
        let mode = KasterMode.infer(url: url, root: root, text: text)
        guard let name = KasterVault.filename(mode: mode, id: CardMetadata.parse(text).id, title: title),
              name != url.lastPathComponent else { return nil }
        let destination = url.deletingLastPathComponent().appendingPathComponent(name)
        guard !FileManager.default.fileExists(atPath: destination.path) else { return nil }
        let plan = CardMutationService.planRelocation(url, text: text, to: destination, root: root, summary: "Rename “\(url.lastPathComponent)” to “\(name)”")
        do {
            try changes.apply(KasterVault.change(plan.summary, writes: plan.writes, moves: plan.moves))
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
                  let folder = KasterVault.relativePath(of: url.deletingLastPathComponent(), in: root) else { continue }
            found.insert(folder.isEmpty || folder == "." ? name : folder + "/" + name)
        }
        return found.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// Reads a PDF in the vault, asking for its citation the first time.
    func openVaultPDF(_ url: URL, page: Int? = nil, highlight: String? = nil) {
        guard let root, let path = KasterVault.relativePath(of: url, in: root) else {
            status = "Only PDFs inside your notes folder open in the Reader."; return
        }
        if let current = reader, current.source.pdf.standardizedFileURL == url.standardizedFileURL {
            current.show(page: page, highlight: highlight); detailRequest += 1; return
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
        guard let citation, let root, let path = KasterVault.relativePath(of: request.url, in: root) else { return }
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
        if KasterVault.relativePath(of: picked, in: root) != nil { openVaultPDF(picked); return }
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
            UIApplication.shared.open(url) { [weak self] opened in
                guard !opened else { return }
                self?.status = scheme == "zotero" ? "This is a Zotero link. Install Zotero for iPad (and sign in to sync your library) to open it."
                    : "Couldn't open \(url.absoluteString)."
            }
            return
        }
        let pieces = raw.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
        let path = String(pieces[0]).removingPercentEncoding ?? String(pieces[0])
        guard !path.isEmpty else { return }
        let base = path.hasPrefix("/") ? root : card.deletingLastPathComponent()
        let file = base.appendingPathComponent(path.hasPrefix("/") ? String(path.dropFirst()) : path).standardizedFileURL
        switch file.pathExtension.lowercased() {
        case "pdf": openVaultPDF(file)
        case "md", "markdown", "txt": open(file)
        default: status = "Kaster can't open \(file.lastPathComponent) here."
        }
    }

    /// Makes the card for a highlight. Settings ▸ Reader decides the kind; "Ask" and a numbered
    /// card's first branch ask through `cardChoice`, which calls back here with the answer.
    func makeCard(_ highlight: ReaderHighlight, image: Data?, model: ReaderModel, mode chosen: KasterMode? = nil, parent given: String? = nil) {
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
