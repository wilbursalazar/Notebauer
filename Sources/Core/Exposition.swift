import Foundation
import Combine

/// Manuscripts are plain UTF-8 documents. Their filenames stay stable as their opening paragraphs change.
final class Exposition: ObservableObject {
    static let directory = "Workspaces/Exposition"
    @Published private(set) var text = ""
    @Published private(set) var file: URL?
    @Published private(set) var files: [URL] = []
    @Published private(set) var problem = ""
    private(set) var folder: URL?
    private var baseline = Data()
    private var pending: DispatchWorkItem?
    /// Where an unsaved new manuscript will be saved (nil = Exposition's top folder).
    private var newFolder: URL?
    private let defaults: UserDefaults
    private var lastKey: String { "kaster.manuscript.last." + (folder?.path ?? "") }
    private var recoveryKey: String { "kaster.manuscript.recovery." + (folder?.path ?? "") }

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }
    var title: String { file?.deletingPathExtension().lastPathComponent ?? "Untitled manuscript" }
    var saved: Bool { file != nil && !dirty && problem.isEmpty }
    private var dirty: Bool { Data(text.utf8) != baseline }

    static func contains(_ url: URL, in root: URL) -> Bool {
        NotebauerVault.relativePath(of: url, in: root)?.hasPrefix(directory + "/") == true
    }

    @discardableResult func enter(vault: URL, restoring: Bool = true) -> Bool {
        let next = vault.resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent(Self.directory, isDirectory: true)
        if folder == next { refresh(); return true }
        guard flush() else { return false }
        do {
            try NotebauerVault.ensureFolder(next)
            folder = next
            reset()
            refresh()
            if !restoring {
                // A second window on the same manuscripts: it opens its own file.
            } else if let recovery = defaults.dictionary(forKey: recoveryKey), let draft = recovery["text"] as? String {
                if let name = recovery["name"] as? String, Self.safeRelative(name) {
                    file = next.appendingPathComponent(name)
                }
                baseline = recovery["baseline"] as? Data ?? Data()
                text = draft
                problem = "Recovered unsaved writing. Save a copy if the file changed."
            } else if let name = defaults.string(forKey: lastKey), let last = files.first(where: { relative($0) == name }) {
                _ = open(last)
            }
            return true
        } catch { problem = error.localizedDescription; return false }
    }

    func refresh() {
        guard let folder else { return }
        do {
            let list = Self.scan(folder).files
            if files != list { files = list }
            if let file, !dirty, let data = try CardFiles.diskContents(at: file), data != baseline {
                text = try CardFiles.decodeMarkdown(data); baseline = data; problem = ""
            }
        } catch { problem = error.localizedDescription }
    }

    func edit(_ value: String) {
        guard value != text else { return }
        text = value
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in _ = self?.flush() }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.65, execute: work)
    }

    @discardableResult func flush(copy: Bool = false) -> Bool {
        pending?.cancel(); pending = nil
        guard dirty || copy else { return true }
        guard let folder else { return false }
        do {
            let target: URL
            if let file, !copy { target = file } else {
                let name = copy ? title + " (copy)" : (NoteEditing.firstLine(in: text) ?? "Manuscript")
                // A new manuscript goes in the folder it was started in; a copy beside its original.
                let place = copy ? (file?.deletingLastPathComponent() ?? folder) : (newFolder ?? folder)
                try NotebauerVault.ensureFolder(place)
                target = NotebauerVault.uniqueURL(in: place, filename: NotebauerVault.filename(mode: .quick, id: nil, title: name) ?? "Manuscript.md")
            }
            let bytes = Data(text.utf8)
            if file == target && !copy {
                var coordination: NSError?
                var result: Result<Void, Error>?
                NSFileCoordinator().coordinate(writingItemAt: target, options: [], error: &coordination) { url in
                    result = Result {
                        guard try CardFiles.diskContents(at: url) == self.baseline else {
                            throw CocoaError(.fileWriteFileExists, userInfo: [NSLocalizedDescriptionKey: "The manuscript changed outside Notebauer. Save a copy to keep your edits."])
                        }
                        try bytes.write(to: url, options: .atomic)
                    }
                }
                if let coordination { throw coordination }
                guard let result else { throw CocoaError(.fileWriteUnknown) }
                try result.get()
            } else { try bytes.write(to: target, options: .withoutOverwriting) }
            file = target; baseline = bytes; problem = ""; newFolder = nil
            defaults.set(relative(target), forKey: lastKey)
            defaults.removeObject(forKey: recoveryKey)
            if !files.contains(target) { refresh() }
            return true
        } catch {
            problem = error.localizedDescription
            var recovery: [String: Any] = ["text": text, "baseline": baseline]
            recovery["name"] = file.map(relative)
            defaults.set(recovery, forKey: recoveryKey)
            return false
        }
    }

    @discardableResult func open(_ url: URL) -> Bool {
        guard let folder, Self.inside(url, folder), url.pathExtension.lowercased() == "md", flush() else { return false }
        do {
            guard let data = try CardFiles.diskContents(at: url) else { throw CocoaError(.fileReadNoSuchFile) }
            let content = try CardFiles.decodeMarkdown(data)
            file = url; text = content; baseline = data; problem = ""; newFolder = nil
            defaults.set(relative(url), forKey: lastKey)
            return true
        } catch { problem = error.localizedDescription; return false }
    }

    /// A new, empty manuscript; it's saved (named after its first line) in `subfolder` of
    /// Exposition's folder ("Book/Part One"), or at the top when nil.
    func newManuscript(in subfolder: String? = nil) {
        guard flush() else { return }
        reset()
        if let subfolder, !subfolder.isEmpty, Self.safeRelative(subfolder), let folder {
            newFolder = folder.appendingPathComponent(subfolder, isDirectory: true)
        }
        defaults.removeObject(forKey: lastKey)
    }

    /// The folder a new manuscript will be saved in, relative to Exposition's ("" = the top).
    var newManuscriptFolder: String {
        guard let newFolder, let folder else { return "" }
        return NotebauerVault.relativePath(of: newFolder, in: folder) ?? ""
    }

    private func reset() { file = nil; text = ""; baseline = Data(); problem = ""; newFolder = nil }

    /// A file's path inside Exposition's folder ("Book/Chapter 1.md").
    func relative(_ url: URL) -> String {
        guard let folder else { return url.lastPathComponent }
        return NotebauerVault.relativePath(of: url, in: folder) ?? url.lastPathComponent
    }

    /// Its name to show: the path inside Exposition's folder without ".md" ("Book/Chapter 1").
    func displayName(_ url: URL) -> String {
        let path = relative(url)
        return path.lowercased().hasSuffix(".md") ? String(path.dropLast(3)) : path
    }

    /// A file or folder was moved (in the sidebar): the open manuscript follows it.
    func relocate(from old: URL, to new: URL) {
        let oldPath = old.resolvingSymlinksInPath().standardizedFileURL.path
        func moved(_ url: URL) -> URL? {
            let path = url.resolvingSymlinksInPath().standardizedFileURL.path
            if path == oldPath { return new }
            guard path.hasPrefix(oldPath + "/") else { return nil }
            return URL(fileURLWithPath: new.standardizedFileURL.path + path.dropFirst(oldPath.count))
        }
        if let current = file, let destination = moved(current) {
            file = destination
            if let folder, Self.inside(destination, folder) { defaults.set(relative(destination), forKey: lastKey) }
        }
        if let place = newFolder, let destination = moved(place) { newFolder = destination }
        refresh()
    }

    // MARK: The manuscripts on disk

    /// A relative path that stays inside the folder (no "..", not absolute).
    static func safeRelative(_ path: String) -> Bool {
        !path.isEmpty && !path.hasPrefix("/") && !path.split(separator: "/").contains("..")
    }

    static func inside(_ url: URL, _ folder: URL) -> Bool {
        let path = url.resolvingSymlinksInPath().standardizedFileURL.path
        let base = folder.resolvingSymlinksInPath().standardizedFileURL.path
        return path.hasPrefix(base.hasSuffix("/") ? base : base + "/")
    }

    /// Every manuscript (Markdown file) under `folder`, in subfolders too, and every subfolder
    /// (relative paths, empty ones included), each sorted by name. Hidden files and links are skipped.
    static func scan(_ folder: URL) -> (files: [URL], folders: [String]) {
        let base = folder.resolvingSymlinksInPath().standardizedFileURL
        let keys: [URLResourceKey] = [.isRegularFileKey, .isDirectoryKey, .isSymbolicLinkKey, .isPackageKey]
        guard let walk = FileManager.default.enumerator(at: base, includingPropertiesForKeys: keys,
                                                         options: [.skipsHiddenFiles, .skipsPackageDescendants], errorHandler: { _, _ in true }) else { return ([], []) }
        let prefix = base.path.hasSuffix("/") ? base.path : base.path + "/"
        var files: [URL] = [], folders: [String] = []
        for case let url as URL in walk {
            guard let info = try? url.resourceValues(forKeys: Set(keys)) else { continue }
            if info.isSymbolicLink == true { if info.isDirectory == true { walk.skipDescendants() }; continue }
            let path = url.standardizedFileURL.path
            guard path.hasPrefix(prefix) else { continue }
            let relative = String(path.dropFirst(prefix.count))
            if info.isDirectory == true, info.isPackage != true { folders.append(relative) }
            else if info.isRegularFile == true, url.pathExtension.lowercased() == "md" { files.append(base.appendingPathComponent(relative)) }
        }
        let byName: (String, String) -> Bool = { $0.localizedStandardCompare($1) == .orderedAscending }
        return (files.sorted { byName(String($0.path.dropFirst(prefix.count)), String($1.path.dropFirst(prefix.count))) }, folders.sorted(by: byName))
    }

    /// The manuscripts of a vault as library rows (for the sidebar's Exposition list; the
    /// library itself leaves them out), and Exposition's subfolders.
    static func catalog(vault root: URL) -> (cards: [LibraryCard], folders: [String]) {
        let base = root.resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent(directory, isDirectory: true)
        let found = scan(base)
        let cards = found.files.map { url -> LibraryCard in
            let inside = NotebauerVault.relativePath(of: url, in: base) ?? url.lastPathComponent
            let path = directory + "/" + String(inside.dropLast(url.pathExtension.count + 1))
            let content = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
            return LibraryCard(url: url, path: path, title: url.deletingPathExtension().lastPathComponent, cardID: nil, content: content)
        }
        return (cards, found.folders)
    }
}

/// The order of the manuscripts and folders in one of Exposition's folders, as you arranged
/// them: a hidden ".kaster-order" file there, one name per line, so the manuscripts themselves
/// stay plain text. Names it doesn't list (new ones) follow, by name; with no file, it's by name.
/// A book made from a folder later reads its chapters in this order.
enum ManuscriptOrder {
    static let filename = ".kaster-order"

    static func read(_ folder: URL) -> [String] {
        guard let text = try? String(contentsOf: folder.appendingPathComponent(filename), encoding: .utf8) else { return [] }
        return text.split(whereSeparator: \.isNewline).map(String.init).filter { !$0.isEmpty }
    }

    static func write(_ names: [String], in folder: URL) throws {
        let text = names.joined(separator: "\n") + "\n"
        try Data(text.utf8).write(to: folder.appendingPathComponent(filename), options: .atomic)
    }

    /// A file or folder renamed in place keeps its place in the order.
    static func renamed(from old: URL, to new: URL) {
        let folder = old.deletingLastPathComponent()
        guard folder.standardizedFileURL.path == new.deletingLastPathComponent().standardizedFileURL.path else { return }
        let saved = read(folder)
        guard let index = saved.firstIndex(of: old.lastPathComponent) else { return }
        var names = saved
        names[index] = new.lastPathComponent
        try? write(names, in: folder)
    }

    /// `names` in the saved order; the rest after them, by name.
    static func arrange(_ names: [String], saved: [String]) -> [String] {
        let present = Set(names)
        var seen = Set<String>()
        let listed = saved.filter { present.contains($0) && seen.insert($0).inserted }
        let rest = names.filter { !seen.contains($0) }.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        return listed + rest
    }

    /// The order after moving `moved` just before `before` (nil = to the end).
    static func moving(_ moved: [String], before: String?, in order: [String]) -> [String] {
        let set = Set(moved)
        var result = order.filter { !set.contains($0) }
        let index = before.flatMap { b in set.contains(b) ? nil : result.firstIndex(of: b) } ?? result.count
        result.insert(contentsOf: moved, at: index)
        return result
    }

    /// The folders and manuscripts directly in `folder` (a path inside Exposition's, "" = the
    /// top), folders first, each group in the saved order.
    static func contents(of folder: String, folders: [String], manuscripts: [LibraryCard], base: URL) -> (folders: [String], manuscripts: [LibraryCard]) {
        let prefix = folder.isEmpty ? "" : folder + "/"
        let childFolders = folders.filter { $0.hasPrefix(prefix) && !$0.dropFirst(prefix.count).isEmpty && !$0.dropFirst(prefix.count).contains("/") }
        let inside = Exposition.directory + "/" + prefix
        let childCards = manuscripts.filter { $0.path.hasPrefix(inside) && !$0.path.dropFirst(inside.count).contains("/") }
        let saved = read(folder.isEmpty ? base : base.appendingPathComponent(folder, isDirectory: true))
        let folderOrder = arrange(childFolders.map { ($0 as NSString).lastPathComponent }, saved: saved)
        let cardOrder = arrange(childCards.map(\.url.lastPathComponent), saved: saved)
        let cardsByName = Dictionary(childCards.map { ($0.url.lastPathComponent, $0) }, uniquingKeysWith: { a, _ in a })
        return (folderOrder.map { prefix + $0 }, cardOrder.compactMap { cardsByName[$0] })
    }
}
