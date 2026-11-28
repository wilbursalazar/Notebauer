import SwiftUI

/// One open card: its text, its file, saving and the live typeset preview. The workspace keeps
/// one for the main card and one for a card open beside it, so library actions (rename, move,
/// Trash, colour…) can save the open card first, as on the Mac.
///
/// Saves go through Notebauer's journaled vault changes as a guarded update, so an edit made
/// meanwhile on the Mac (arriving through iCloud) is never overwritten: the save stops and says
/// so instead. When the title changes, the file is renamed to match and links to it follow.
@MainActor
final class PadCardSession: ObservableObject, Identifiable {
    let id = UUID()
    let root: URL
    @Published private(set) var url: URL
    @Published var text = "" {
        didSet { if loaded, text != oldValue { edited() } }
    }
    @Published private(set) var pdf: Data?
    @Published private(set) var previewError = ""
    /// The bytes last read from or written to the file.
    private(set) var baseline = Data()
    private(set) var loaded = false
    /// True while the card on disk changed elsewhere and this copy can't be saved over it.
    @Published private(set) var conflict = false
    weak var workspace: PadWorkspace?
    private var saveTask: Task<Void, Never>?
    private var renderTask: Task<Void, Never>?
    private var renderGeneration = 0

    init(url: URL, root: URL, workspace: PadWorkspace) {
        self.url = url
        self.root = root
        self.workspace = workspace
        load()
    }

    /// The card's vault path without ".md", as the library names it.
    var path: String? { NotebauerVault.relativePath(of: url, in: root).map { ($0 as NSString).deletingPathExtension } }
    var title: String { NotebauerVault.displayTitle(for: url, text: text) }
    var cardID: String? { CardMetadata.parse(text).id }
    var mode: NotebauerMode { NotebauerMode.infer(url: url, root: root, text: text) }
    var dirty: Bool { loaded && Data(text.utf8) != baseline }
    var portrait: Bool { PadCardSession.isPortrait(text) }

    nonisolated static func isPortrait(_ content: String) -> Bool {
        guard let value = NotebauerFrontmatter.value("orientation", in: content)?.lowercased() else {
            return UserDefaults.standard.bool(forKey: "portrait")
        }
        return value == "portrait"
    }

    // MARK: Loading and saving

    func load() {
        do {
            let data = try CardFiles.diskContents(at: url) ?? Data()
            loaded = false
            text = try CardFiles.decodeMarkdown(data)
            baseline = data
            loaded = true
            conflict = false
            render()
        } catch { workspace?.status = "Couldn't open this card: \(error.localizedDescription)" }
    }

    /// Reads the card again if it changed on disk and has no unsaved edits here.
    func reloadIfChangedOnDisk() {
        guard loaded, !dirty, let data = try? CardFiles.diskContents(at: url), data != baseline else { return }
        load()
    }

    private func edited() {
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(900))
            guard !Task.isCancelled else { return }
            self?.save(rename: true)
        }
        scheduleRender()
    }

    func pauseAutosave() { saveTask?.cancel() }

    /// Saves now. With `rename`, a changed title renames the file (and links follow). False when
    /// the save failed (the status line says why).
    @discardableResult func save(rename: Bool) -> Bool {
        guard loaded else { return true }
        saveTask?.cancel()
        let next = Data(text.utf8)
        if next != baseline {
            let change = VaultChange(summary: "Edit “\(url.deletingPathExtension().lastPathComponent)”",
                                     steps: [.update(url.path, from: baseline, to: next)])
            do {
                try VaultChanges(journalFolder: VaultChanges.defaultJournal).apply(change)
                baseline = next
                conflict = false
                workspace?.library.refresh(files: [url], folder: root.path)
            } catch {
                conflict = true
                workspace?.status = "Not saved: this card changed elsewhere (perhaps on your Mac). Use Reload to see the latest."
                return false
            }
        }
        if rename, let moved = workspace?.renameToTitle(url, text: text) { adopt(moved) }
        return true
    }

    /// The card's file moved (renamed or moved by a library action): follow it.
    func adopt(_ moved: URL, text newText: String? = nil) {
        url = moved
        if let newText {
            loaded = false
            text = newText
            baseline = Data(newText.utf8)
            loaded = true
        }
        workspace?.followedMove(of: self)
    }

    /// Replaces the text with what's on disk now, dropping this copy's unsaved edits.
    func discardAndReload() { load() }

    // MARK: Preview

    private func scheduleRender() {
        renderTask?.cancel()
        renderTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            self?.render()
        }
    }

    func render() {
        let source = text, cardURL = url
        let defaults = UserDefaults.standard
        let layout = TypesetLayout.card(portrait: portrait, fontSize: defaults.object(forKey: "fontSize") as? Double ?? 9,
                                        dotGrid: defaults.bool(forKey: "dotGrid"))
        let color = PrintColor.stored(defaults.string(forKey: "kasterPrintMode") ?? "")
        let index = workspace?.library.index
        renderGeneration += 1
        let generation = renderGeneration
        Task.detached(priority: .userInitiated) {
            let card = NotebauerTypesetter.prepare(source, cardURL: cardURL, links: false,
                                                linkNumbers: index?.linkNumbers, linkTitles: index?.linkTitles ?? [:])
            let result = NotebauerTypesetter.render([card], layout: layout, engine: .typst, color: color)
            await MainActor.run { [weak self] in
                guard let self, generation == self.renderGeneration else { return }
                switch result {
                case .success(let data): self.pdf = data; self.previewError = ""
                case .failure(let error): self.previewError = error.localizedDescription
                }
            }
        }
    }

    // MARK: Edits from menus

    /// Sets (or clears) one metadata field, as the editor's own edit (undoable by typing again).
    func setField(_ key: String, to value: String?) {
        guard let updated = NotebauerFrontmatter.setting(key, to: value, in: text), updated != text else { return }
        text = updated
    }
}
