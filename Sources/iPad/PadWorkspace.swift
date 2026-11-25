import SwiftUI

/// What the iPad window knows and does: the library, the open card, and the card actions
/// (new card, Continue/Branch, following links, renaming a card when its title changes). Every
/// write goes through Kaster's journaled vault changes, as on the Mac.
@MainActor
final class PadWorkspace: ObservableObject {
    let library = LibraryStore()
    let manuscript = Exposition()
    @Published var openPath: String?
    /// A second card open beside the first (Open Beside).
    @Published var besidePath: String?
    @Published var status = ""
    @Published var showQuickOpen = false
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
        guard let root, let path = KasterVault.relativePath(of: url, in: root) else { return }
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
    func newCard(_ mode: KasterMode, id given: String? = nil, title: String = "Untitled") {
        guard let root else { status = "Choose a notes folder first."; return }
        let id = mode == .zettel ? (given ?? LuhmannIDs.nextTopLevel(existing: existingIDs())) : nil
        var text = mode.template.replacingOccurrences(of: "# \n", with: "# \(title)\n", options: [], range: mode.template.range(of: "# \n"))
        if mode == .quick { text = "# \(title)" }
        if let id, let withID = NoteEditing.setID(id, in: text) { text = withID }
        let folder = root.appendingPathComponent(mode.folder, isDirectory: true)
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
}
