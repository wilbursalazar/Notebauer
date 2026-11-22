import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Keyword register

    /// The keyword register (RegisterService), or nil without a notes folder.
    var register: RegisterService? { vaultRoot.map { RegisterService(root: $0) } }
    var registerEntries: [KeywordRegister.Entry] { register?.entries() ?? [] }
    /// Cards marked as index cards that no keyword points to yet.
    var indexCardsNotInRegister: [LibraryCard] { register?.indexCardsNotInRegister(index: library.index) ?? [] }
    func ensureRegisterFile(_ root: URL) { RegisterService(root: root).ensureFile() }

    /// True while Register.md is the open card with edits not yet saved.
    var registerHasUnsavedEdits: Bool {
        guard let url = register?.url else { return false }
        return fileURL.map { $0.standardizedFileURL == url.standardizedFileURL } == true && savedMarkdownSnapshot != text
    }

    /// Shows the result of a register change: refreshes it in the library and open editors.
    @discardableResult func applyRegisterUpdate(_ update: RegisterService.Update) -> Bool {
        switch update {
        case .unchanged: return false
        case .written:
            if let url = register?.url { library.refresh(files: [url], folder: libraryFolder); reloadOpenCards([url]) }
            return true
        case .refused(let message), .failed(let message):
            status = message
            return false
        }
    }

    func updateRegister(_ change: (String) -> String) {
        guard let register else { status = "Choose a notes folder first."; return }
        applyRegisterUpdate(register.update(openWithUnsavedEdits: registerHasUnsavedEdits, change))
    }

    func addToRegister(_ url: URL) {
        guard let card = library.card(for: url) else { status = "Save the card first, then add it to the register."; return }
        guard let register else { status = "Choose a notes folder first."; return }
        let field = NSTextField(string: RegisterService.suggestedKeyword(for: card)); field.frame.size.width = 300
        let alert = NSAlert(); alert.messageText = "Add “\(card.title)” to the register"
        alert.informativeText = "Keyword for this entry card. A keyword usually points to 1–3 cards where a line of thought begins."
        alert.accessoryView = field; alert.addButton(withTitle: "Add"); alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let keyword = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !keyword.isEmpty else { return }
        let update = register.add(card, keyword: keyword, index: library.index, openWithUnsavedEdits: registerHasUnsavedEdits)
        applyRegisterUpdate(update)
        if case .refused = update { return } else if case .failed = update { return }
        let count = max(register.entryCount(keyword), 1)
        status = "Added to “\(keyword)” in the register" + (count > KeywordRegister.suggestedLinks ? " (\(count) entries; consider a hub card)." : ".")
    }

    func importIndexCardsToRegister() {
        guard let register else { status = "Choose a notes folder first."; return }
        let (update, count) = register.importIndexCards(index: library.index, openWithUnsavedEdits: registerHasUnsavedEdits)
        applyRegisterUpdate(update)
        if case .refused = update { return } else if case .failed = update { return }
        status = "Added \(count) index card\(count == 1 ? "" : "s") to the register."
    }

    func printRegister() {
        let pages = register?.printPages(index: library.index) ?? []
        guard !pages.isEmpty else { return }
        let cards = pages.map { KasterTypesetter.prepare($0, cardURL: nil, links: false) }
        let layout = TypesetLayout.card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        guard KasterTypesetter.isAvailable(engine), case .success(let data) = KasterTypesetter.render(cards, layout: layout, engine: engine, color: PrintColor.stored(printMode)) else {
            status = "Could not typeset the register."; return
        }
        if runPrint(data) { status = "Sent \(pages.count) register card\(pages.count == 1 ? "" : "s") to the printer." }
    }

    /// After Kaster rewrote files on disk (e.g. link updates), shows the new text in any editor
    /// holding one of them without unsaved edits, so a later save doesn't see a conflict.
    func reloadOpenCards(_ files: [URL]) {
        let keys = Set(files.map { $0.resolvingSymlinksInPath().standardizedFileURL.path })
        func changed(_ url: URL) -> String? {
            guard keys.contains(url.resolvingSymlinksInPath().standardizedFileURL.path),
                  let data = try? Data(contentsOf: url) else { return nil }
            let disk = String(decoding: data, as: UTF8.self)
            return Data(disk.utf8) == data ? disk : nil
        }
        if cardMode == "markdown", let current = fileURL, let saved = savedMarkdownSnapshot, saved == text,
           let disk = changed(current), disk != text {
            adoptMovedCurrentCard(from: current, to: current, content: disk)
        }
        for index in linkedTabs.indices where linkedTabs[index].content == linkedTabs[index].savedContent {
            if let disk = changed(linkedTabs[index].url), disk != linkedTabs[index].content {
                linkedTabs[index].savedContent = disk
                linkedTabs[index].content = disk
            }
        }
    }

    /// Keeps the editor, tabs and history pointed at a card whose file just moved.
    func adoptMovedCurrentCard(from oldURL: URL, to newURL: URL, content: String) {
        editor.clearPendingSelection()
        if content != text { text = content }
        savedMarkdownSnapshot = content
        diskSnapshots["markdown"] = Data(content.utf8)
        fileURL = newURL
        history.rename(oldURL, to: newURL)
        for index in linkedTabs.indices where linkedTabs[index].url.standardizedFileURL == oldURL.standardizedFileURL { linkedTabs[index].url = newURL }
        if let index = openTabs.firstIndex(where: { KasterPathList.key($0) == KasterPathList.key(oldURL) }) { openTabs[index] = newURL }
        sidebarRefreshToken = UUID()
    }

    /// Where a new card saves itself: its type's folder, named from its ID and title.
    /// Artifacts use the folder chosen for that artifact (asked once when `prompting`).
    func autoTarget(prompting: Bool) -> URL? {
        var folder: URL?
        var name: String?
        if cardMode == "markdown" && !showDebate {
            guard let root = vaultRoot else { return nil }
            if let uid = KasterFrontmatter.value("uid", in: text),
               let same = library.index.card(uid: uid) {
                return same.url
            }
            name = KasterVault.filename(mode: kasterMode, id: CardMetadata.parse(text).id, title: NoteEditing.title(in: text))
            folder = newCardFolder ?? root.appendingPathComponent(kasterMode.folder, isDirectory: true)
        } else if cardMode == "habits" || cardMode == "todos" {
            let artifact: KasterArtifact = cardMode == "habits" ? .habits : .todos
            folder = artifactFolder(artifact, prompting: prompting)
            let title = cardMode == "habits" ? tracker.title : todo.title
            name = KasterVault.filename(mode: .quick, id: nil, title: title)
        } else {
            return nil
        }
        guard let folder, let name else { return nil }
        do { try KasterVault.ensureFolder(folder) } catch { status = "Could not create \(folder.lastPathComponent): \(error.localizedDescription)"; return nil }
        return KasterVault.uniqueURL(in: folder, filename: name)
    }

    func artifactFolderPath(_ artifact: KasterArtifact) -> String {
        switch artifact {
        case .habits: return habitsFolder
        case .todos: return todosFolder
        case .debates: return debatesFolder
        }
    }

    /// Each artifact type asks once where its files live (suggesting a folder in the vault).
    func artifactFolder(_ artifact: KasterArtifact, prompting: Bool) -> URL? {
        let stored = artifactFolderPath(artifact)
        if !stored.isEmpty { return URL(fileURLWithPath: stored, isDirectory: true) }
        guard prompting else { return nil }
        let panel = NSOpenPanel()
        panel.canChooseFiles = false; panel.canChooseDirectories = true; panel.canCreateDirectories = true
        panel.prompt = "Use This Folder"
        panel.message = "Choose where \(artifact.title) files are kept. You can change this later in Settings."
        if let root = vaultRoot {
            let suggested = KasterArtifact.defaultFolder(artifact, in: root)
            try? KasterVault.ensureFolder(suggested)
            panel.directoryURL = suggested
        }
        guard panel.runModal() == .OK, let url = panel.url else { return nil }
        switch artifact {
        case .habits: habitsFolder = url.path
        case .todos: todosFolder = url.path
        case .debates: debatesFolder = url.path
        }
        return url
    }

    func openArtifact(_ artifact: KasterArtifact) {
        switch artifact {
        case .habits: switchMode(to: "habits")
        case .todos: switchMode(to: "todos")
        case .debates:
            switchMode(to: "markdown")
            if cardMode == "markdown" { showDebate = true }
            if debatesFolder.isEmpty { _ = artifactFolder(.debates, prompting: true) }
        }
    }

    /// After a title change settles, rename the file to match and update links to it.
    func scheduleTitleRename() {
        renameTask?.cancel()
        guard cardMode == "markdown", !showDebate, let root = vaultRoot, let current = fileURL else { return }
        guard let relative = KasterVault.relativePath(of: current, in: root),
              let first = relative.split(separator: "/").first,
              let mode = KasterMode.allCases.first(where: { $0.folder.caseInsensitiveCompare(String(first)) == .orderedSame }) else { return }
        guard let expected = KasterVault.filename(mode: mode, id: CardMetadata.parse(text).id, title: NoteEditing.title(in: text)),
              expected != current.lastPathComponent else { return }
        renameTask = Task { @MainActor in
            do { try await Task.sleep(nanoseconds: 2_000_000_000) } catch { return }
            guard !Task.isCancelled, fileURL == current, let saved = savedMarkdownSnapshot, Data(saved.utf8) == Data(text.utf8) else { return }
            let target = KasterVault.uniqueURL(in: current.deletingLastPathComponent(), filename: expected, excluding: current)
            guard target.lastPathComponent != current.lastPathComponent else { return }
            do {
                let updated = try cardChanges.relocate(current, text: nil, to: target, root: root, summary: "Rename \(current.lastPathComponent) to \(target.lastPathComponent)")
                adoptMovedCurrentCard(from: current, to: target, content: text)
                reloadOpenCards(updated)
                status = "Renamed to \(target.lastPathComponent)" + (updated.isEmpty ? "." : "; updated links in \(updated.count) card\(updated.count == 1 ? "" : "s").")
            } catch {
                status = "Could not rename the file: \(error.localizedDescription)"
            }
        }
    }
}
