import Foundation
import Combine

/// Manuscripts are plain UTF-8 documents. Their filenames stay stable as their opening paragraphs change.
final class Exposition: ObservableObject {
    static let directory = "Workspaces/Exposition"
    @Published private(set) var text = ""
    @Published private(set) var file: URL?
    @Published private(set) var files: [URL] = []
    @Published private(set) var problem = ""
    @Published var showsOutline = true
    @Published var showsStacks = false
    @Published private(set) var activeHeading: Int?
    private var cachedSectionText: String?
    private var cachedSections: [ExpositionSection] = []
    var sections: [ExpositionSection] {
        if cachedSectionText != text {
            cachedSections = ExpositionSection.headings(in: text)
            cachedSectionText = text
        }
        return cachedSections
    }
    var activeSection: ExpositionSection? { sections.first { $0.heading.location == activeHeading } ?? sections.first }
    var publicationText: String { ExpositionSection.publicationText(text) }

    func selectSection(at offset: Int) {
        let headings = sections
        let next = (headings.last { $0.start <= offset } ?? headings.first)?.heading.location
        if activeHeading != next { activeHeading = next }
    }

    private func resetSectionSelection() {
        activeHeading = sections.first?.heading.location
        showsStacks = sections.contains { !$0.stacks.isEmpty }
    }
    private(set) var folder: URL?
    private var baseline = Data()
    private var pending: DispatchWorkItem?
    private let defaults: UserDefaults
    private var lastKey: String { "kaster.manuscript.last." + (folder?.path ?? "") }
    private var recoveryKey: String { "kaster.manuscript.recovery." + (folder?.path ?? "") }

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }
    var title: String { file?.deletingPathExtension().lastPathComponent ?? "Untitled manuscript" }
    var saved: Bool { file != nil && !dirty && problem.isEmpty }
    private var dirty: Bool { Data(text.utf8) != baseline }

    static func contains(_ url: URL, in root: URL) -> Bool {
        KasterVault.relativePath(of: url, in: root)?.hasPrefix(directory + "/") == true
    }

    @discardableResult func enter(vault: URL) -> Bool {
        let next = vault.resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent(Self.directory, isDirectory: true)
        if folder == next { refresh(); return true }
        guard flush() else { return false }
        do {
            try KasterVault.ensureFolder(next)
            folder = next
            reset()
            refresh()
            if let recovery = defaults.dictionary(forKey: recoveryKey), let draft = recovery["text"] as? String {
                if let name = recovery["name"] as? String, name == (name as NSString).lastPathComponent {
                    file = next.appendingPathComponent(name)
                }
                baseline = recovery["baseline"] as? Data ?? Data()
                text = draft
                resetSectionSelection()
                problem = "Recovered unsaved writing. Save a copy if the file changed."
            } else if let name = defaults.string(forKey: lastKey), let last = files.first(where: { $0.lastPathComponent == name }) {
                _ = open(last)
            }
            return true
        } catch { problem = error.localizedDescription; return false }
    }

    func refresh() {
        guard let folder else { return }
        do {
            let urls = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey], options: .skipsHiddenFiles)
            let list = urls.filter {
                let info = try? $0.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
                return $0.pathExtension.lowercased() == "md" && info?.isRegularFile == true && info?.isSymbolicLink != true
            }.map { folder.appendingPathComponent($0.lastPathComponent) }
             .sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
            if files != list { files = list }
            if let file, !dirty, let data = try CardFiles.diskContents(at: file), data != baseline {
                text = try CardFiles.decodeMarkdown(data); baseline = data; problem = ""; resetSectionSelection()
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
                let name = copy ? title + " (copy)" : (NoteEditing.firstLine(in: publicationText) ?? "Manuscript")
                target = KasterVault.uniqueURL(in: folder, filename: KasterVault.filename(mode: .quick, id: nil, title: name) ?? "Manuscript.md")
            }
            let bytes = Data(text.utf8)
            if file == target && !copy {
                var coordination: NSError?
                var result: Result<Void, Error>?
                NSFileCoordinator().coordinate(writingItemAt: target, options: [], error: &coordination) { url in
                    result = Result {
                        guard try CardFiles.diskContents(at: url) == self.baseline else {
                            throw CocoaError(.fileWriteFileExists, userInfo: [NSLocalizedDescriptionKey: "The manuscript changed outside Kaster. Save a copy to keep your edits."])
                        }
                        try bytes.write(to: url, options: .atomic)
                    }
                }
                if let coordination { throw coordination }
                guard let result else { throw CocoaError(.fileWriteUnknown) }
                try result.get()
            } else { try bytes.write(to: target, options: .withoutOverwriting) }
            file = target; baseline = bytes; problem = ""
            defaults.set(target.lastPathComponent, forKey: lastKey)
            defaults.removeObject(forKey: recoveryKey)
            if !files.contains(target) { refresh() }
            return true
        } catch {
            problem = error.localizedDescription
            var recovery: [String: Any] = ["text": text, "baseline": baseline]
            recovery["name"] = file?.lastPathComponent
            defaults.set(recovery, forKey: recoveryKey)
            return false
        }
    }

    @discardableResult func open(_ url: URL) -> Bool {
        guard url.deletingLastPathComponent().resolvingSymlinksInPath().standardizedFileURL.path == folder?.path,
              url.pathExtension.lowercased() == "md", flush() else { return false }
        do {
            guard let data = try CardFiles.diskContents(at: url) else { throw CocoaError(.fileReadNoSuchFile) }
            let content = try CardFiles.decodeMarkdown(data)
            file = url; text = content; baseline = data; problem = ""; resetSectionSelection()
            defaults.set(url.lastPathComponent, forKey: lastKey)
            return true
        } catch { problem = error.localizedDescription; return false }
    }

    func newManuscript() {
        guard flush() else { return }
        reset()
        defaults.removeObject(forKey: lastKey)
    }

    private func reset() { file = nil; text = ""; baseline = Data(); problem = ""; resetSectionSelection() }
}
