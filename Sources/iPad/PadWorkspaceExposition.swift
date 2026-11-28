import SwiftUI

/// Exposition's manuscripts and folders, as on the Mac: browsing like Finder, the order you
/// arrange (a hidden ".kaster-order" file in each folder), moving, renaming and the Trash.
extension PadWorkspace {
    /// Exposition's folder in the vault.
    var expositionFolder: URL? { root?.appendingPathComponent(Exposition.directory, isDirectory: true) }

    func expositionURL(_ place: String) -> URL? {
        guard let base = expositionFolder else { return nil }
        return place.isEmpty ? base : base.appendingPathComponent(place, isDirectory: true)
    }

    /// What's directly in an Exposition folder: its folders, then its manuscripts, as arranged.
    func manuscriptContents(_ place: String) -> (folders: [String], manuscripts: [LibraryCard]) {
        guard let base = expositionFolder else { return ([], []) }
        return ManuscriptOrder.contents(of: place, folders: library.manuscriptFolders, manuscripts: library.manuscripts, base: base)
    }

    /// Saves the order shown in a folder (folders and manuscripts by file name).
    func saveManuscriptOrder(_ names: [String], in place: String) {
        guard let folder = expositionURL(place) else { return }
        do { try ManuscriptOrder.write(names, in: folder) } catch { status = "Couldn't save the order: \(error.localizedDescription)" }
        library.refreshManuscripts()
        listVersion += 1
    }

    func newManuscript(in place: String) {
        manuscript.newManuscript(in: place.isEmpty ? nil : place)
        self.place = .exposition
    }

    func newManuscriptFolder(named raw: String, in place: String) {
        let name = NotebauerVault.cleanTitle(raw)
        guard !name.isEmpty, let parent = expositionURL(place) else { return }
        let url = parent.appendingPathComponent(name, isDirectory: true)
        guard !FileManager.default.fileExists(atPath: url.path) else { status = "A folder named \(name) already exists there."; return }
        do {
            try changes.apply(VaultChange(summary: "New folder “\(name)”", steps: [.makeFolder(url.path)]))
            library.refreshManuscripts()
            status = "Created folder \(name)."
        } catch { status = "Couldn't create the folder: \(error.localizedDescription)" }
    }

    /// Moves manuscripts or folders into an Exposition folder; the open manuscript follows.
    func moveManuscriptItems(_ urls: [URL], into place: String) {
        guard let destination = expositionURL(place) else { return }
        guard manuscript.flush() else { status = manuscript.problem; return }
        var moved = 0
        for url in urls {
            let target = destination.appendingPathComponent(url.lastPathComponent)
            guard url.deletingLastPathComponent().standardizedFileURL != destination.standardizedFileURL else { continue }
            guard !(destination.standardizedFileURL.path + "/").hasPrefix(url.standardizedFileURL.path + "/") else { status = "A folder can't move inside itself."; continue }
            guard !FileManager.default.fileExists(atPath: target.path) else { status = "\(url.lastPathComponent) already exists there."; continue }
            do {
                try changes.apply(NotebauerVault.change("Move “\(url.lastPathComponent)”", writes: [], moves: [(from: url, to: target)]))
                manuscript.relocate(from: url, to: target)
                moved += 1
            } catch { status = "Couldn't move \(url.lastPathComponent): \(error.localizedDescription)" }
        }
        library.refreshManuscripts()
        if moved > 0 { status = "Moved \(moved == 1 ? urls[0].deletingPathExtension().lastPathComponent : "\(moved) items") to \(place.isEmpty ? "Exposition" : (place as NSString).lastPathComponent)." }
    }

    /// Renames a manuscript or folder in place; it keeps its place in the order.
    func renameManuscriptItem(_ url: URL, to raw: String) {
        let clean = NotebauerVault.cleanTitle(raw)
        guard !clean.isEmpty else { return }
        let isFolder = (try? url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true
        let target = url.deletingLastPathComponent().appendingPathComponent(isFolder ? clean : clean + ".md", isDirectory: isFolder)
        guard target.standardizedFileURL != url.standardizedFileURL else { return }
        guard !FileManager.default.fileExists(atPath: target.path) else { status = "\(target.lastPathComponent) already exists there."; return }
        guard manuscript.flush() else { status = manuscript.problem; return }
        do {
            try changes.apply(NotebauerVault.change("Rename “\(url.lastPathComponent)”", writes: [], moves: [(from: url, to: target)]))
            ManuscriptOrder.renamed(from: url, to: target)
            manuscript.relocate(from: url, to: target)
            library.refreshManuscripts()
            if isFolder, let base = expositionFolder, let old = NotebauerVault.relativePath(of: url, in: base),
               expositionPlace == old || expositionPlace.hasPrefix(old + "/") {
                expositionPlace = (NotebauerVault.relativePath(of: target, in: base) ?? "") + expositionPlace.dropFirst(old.count)
            }
            status = "Renamed to “\(clean)”."
        } catch { status = "Couldn't rename it: \(error.localizedDescription)" }
    }

    /// Moves a manuscript or folder to the Trash (iCloud Drive's Recently Deleted). Never empties it.
    func trashManuscriptItem(_ url: URL) {
        guard manuscript.flush() else { status = manuscript.problem; return }
        let openInside = manuscript.file.map { $0.standardizedFileURL == url.standardizedFileURL || Exposition.inside($0, url) } ?? false
        do {
            try changes.apply(VaultChange(summary: "Move “\(url.lastPathComponent)” to the Trash", steps: [.trash(url.path)]))
        } catch { status = "Couldn't move it to the Trash: \(error.localizedDescription)"; return }
        if openInside { manuscript.newManuscript() }
        manuscript.refresh()
        library.refreshManuscripts()
        status = "Moved “\(url.deletingPathExtension().lastPathComponent)” to the Trash."
    }

    // MARK: Section stacks

    /// Finds (or makes) the open manuscript's board and a stack for each section.
    func syncStacks(sections: [ManuscriptSection]) {
        guard let root else { return }
        stacks.libraryCards = library.snapshot.cards
        stacks.libraryIndex = library.index
        stacks.sync(root: root, manuscript: manuscript.file, title: manuscript.title, sections: sections)
        loadBoards()
    }

    /// A passage of the manuscript becomes a Research card in its section's stack, linking back.
    func makeCard(fromPassage passage: String, section: ManuscriptSection?) {
        guard let root, !passage.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        let title = ManuscriptCards.title(for: passage)
        let folder = root.appendingPathComponent(NotebauerMode.research.folder, isDirectory: true)
        do {
            try NotebauerVault.ensureFolder(folder)
            let url = NotebauerVault.uniqueURL(in: folder, filename: NotebauerVault.filename(mode: .research, id: nil, title: title) ?? "Passage.md")
            let content = ManuscriptCards.content(passage: passage, title: title, manuscript: manuscript.title, section: section?.title)
            try changes.apply(VaultChange(summary: "Make “\(title)”", steps: [.write(url.path, Data(content.utf8))]))
            if let key = section?.key, let path = NotebauerVault.relativePath(of: url, in: root) { stacks.attachNew(path: path, to: key) }
            library.refresh(files: [url], folder: root.path)
            status = section.map { "Made “\(title)” in \($0.title)’s stack." } ?? "Made the card “\(title)” in Research."
        } catch { status = "Couldn’t make the card: \(error.localizedDescription)" }
    }

    /// The manuscript as a document PDF, at the region's paper size (Letter or A4).
    func manuscriptPDF() async -> Result<Data, Error> {
        let source = manuscript.text
        let file = manuscript.file
        let paper = Locale.current.region?.identifier == "US" || Locale.current.region?.identifier == "CA"
            ? CGSize(width: 612, height: 792) : CGSize(width: 595, height: 842)
        let index = library.index
        return await Task.detached(priority: .userInitiated) {
            let card = NotebauerTypesetter.prepare(source, cardURL: file, links: false, linkNumbers: index.linkNumbers, linkTitles: index.linkTitles)
            return NotebauerTypesetter.render([card], layout: .document(fontSize: 11, paper: paper), engine: .typst).mapError { $0 as Error }
        }.value
    }
}

/// Cards (or folders of them) on their way into Exposition, waiting for a yes.
struct PadConversion: Identifiable {
    let id = UUID()
    let urls: [URL]
    let place: String
    var name: String {
        urls.count == 1 ? "“\(urls[0].deletingPathExtension().lastPathComponent)”" : "\(urls.count) items"
    }
}

extension PadWorkspace {
    static let skipConversionWarningKey = "kasterSkipExpositionConversionWarning"

    /// Cards dragged into Exposition: asks first (as on the Mac), unless that's been turned off.
    func requestConversion(_ urls: [URL], into place: String = "") {
        guard let root else { return }
        let cards = urls.filter { !Exposition.contains($0, in: root) }
        guard !cards.isEmpty else { return }
        if UserDefaults.standard.bool(forKey: Self.skipConversionWarningKey) { convertToManuscripts(cards, into: place) }
        else { pendingConversion = PadConversion(urls: cards, place: place) }
    }

    /// Cards → Exposition manuscripts (Convert to Exposition): moved into Exposition's folder
    /// (or one of its folders), the first opened there. Their text doesn't change; move one back
    /// to a card folder to make it a card again.
    func convertToManuscripts(_ urls: [URL], into place: String = "") {
        guard let root, let shelf = expositionURL(place) else { return }
        do { try NotebauerVault.ensureFolder(shelf) } catch { status = "Couldn't make Exposition's folder: \(error.localizedDescription)"; return }
        guard saveOpenCards(), manuscript.flush() else { return }
        var converted: [URL] = []
        for url in urls where !Exposition.contains(url, in: root) {
            let isFolder = (try? url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true
            let target = shelf.appendingPathComponent(url.lastPathComponent, isDirectory: isFolder)
            guard !FileManager.default.fileExists(atPath: target.path) else { status = "\(url.lastPathComponent) is already in Exposition."; continue }
            // A card open as a card lets go of it first: Exposition edits it from now on.
            let inside: (URL) -> Bool = { $0.standardizedFileURL == url.standardizedFileURL || Exposition.inside($0, url) }
            if let beside, inside(beside.url) { besidePath = nil }
            let wasOpen = main.map { inside($0.url) } ?? false
            if isFolder {
                moveFolder(url, to: target)
            } else {
                do { _ = try mutations().move(url, to: shelf) }
                catch { status = "Couldn't convert \(url.lastPathComponent): \(error.localizedDescription)"; continue }
            }
            if wasOpen { openPath = nil }
            if FileManager.default.fileExists(atPath: target.path) { converted.append(target) }
        }
        guard let first = converted.first else { return }
        library.scan(folder: root.path)
        library.refreshManuscripts()
        expositionPlace = place
        self.place = .exposition
        let isFolder = (try? first.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true
        if !isFolder { _ = manuscript.open(first) } else { manuscript.refresh() }
        status = converted.count == 1
            ? "“\(first.deletingPathExtension().lastPathComponent)” is now an Exposition manuscript\(isFolder ? " folder" : "")."
            : "\(converted.count) cards are now Exposition manuscripts."
    }
}
