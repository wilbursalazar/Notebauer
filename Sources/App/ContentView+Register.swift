import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Index (replaces the keyword register)

    /// Every index card, A–Z.
    var indexSubjects: [LibraryCard] { NotebauerIndex.subjects(in: library.index) }

    /// Register.md lines still waiting to become index cards.
    var registerConversion: NotebauerIndex.Conversion? {
        guard let root = vaultRoot, let text = try? String(contentsOf: KeywordRegister.url(in: root), encoding: .utf8) else { return nil }
        return NotebauerIndex.conversion(registerText: text, root: root, index: library.index)
    }

    /// Applies a journaled change, then refreshes the library and any open editors on those files.
    @discardableResult func applyIndexChange(_ change: VaultChange, files: [URL]) -> Bool {
        do {
            try VaultChanges(journalFolder: VaultChanges.defaultJournal).apply(change)
        } catch {
            status = error.localizedDescription
            return false
        }
        library.refresh(files: files, folder: libraryFolder)
        reloadOpenCards(files)
        sidebarRefreshToken = UUID()
        return true
    }

    /// Right-click → Add to Index…: pick a subject (or type a new one); the card is listed on it.
    func addToIndex(_ url: URL) {
        guard let root = vaultRoot else { status = "Choose a notes folder first."; return }
        guard let card = library.card(for: url) else { status = "Save the card first, then add it to the Index."; return }
        let subjects = indexSubjects
        let field = NSComboBox(frame: NSRect(x: 0, y: 0, width: 300, height: 26))
        field.addItems(withObjectValues: subjects.map(\.title))
        field.completes = true
        field.stringValue = NotebauerTypesetter.firstTag(in: card.content).map { $0.capitalized } ?? ""
        let alert = NSAlert()
        alert.messageText = "Add “\(card.title)” to the Index"
        alert.informativeText = "Choose a subject, or type a new one. The subject's index card will list this card."
        alert.accessoryView = field; alert.addButton(withTitle: "Add"); alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let subject = NotebauerVault.cleanTitle(field.stringValue)
        guard !subject.isEmpty else { return }
        let link = CardifyNote.shortestLink(for: card.path, among: library.index.cards.map(\.path))
        if let existing = subjects.first(where: { $0.title.caseInsensitiveCompare(subject) == .orderedSame }) {
            // The subject card is open with unsaved edits: add the line in the editor instead.
            if fileURL.map({ NotebauerPathList.key($0) }) == NotebauerPathList.key(existing.url), cardMode == "markdown" {
                text = NotebauerIndex.adding(link, to: text)
                status = "Added to “\(existing.title)”."
                return
            }
            let updated = NotebauerIndex.adding(link, to: existing.content)
            guard updated != existing.content else { status = "“\(card.title)” is already under “\(existing.title)”."; return }
            let change = VaultChange(summary: "Add \(card.title) to \(existing.title)",
                                     steps: [.update(existing.url.standardizedFileURL.path, from: Data(existing.content.utf8), to: Data(updated.utf8))])
            if applyIndexChange(change, files: [existing.url]) { status = "Added to “\(existing.title)” in the Index." }
            return
        }
        guard let name = NotebauerVault.filename(mode: .quick, id: nil, title: subject) else { return }
        let folder = root.appendingPathComponent(NotebauerIndex.folder, isDirectory: true)
        let target = NotebauerVault.uniqueURL(in: folder, filename: name)
        let change = VaultChange(summary: "New index card \(subject)", steps: [
            .makeFolder(folder.standardizedFileURL.path),
            .write(target.standardizedFileURL.path, Data(NotebauerIndex.markdown(subject: subject, links: [link]).utf8)),
        ])
        if applyIndexChange(change, files: [target]) { status = "New subject “\(subject)” in the Index, listing \(card.title)." }
    }

    /// New Subject…: an empty index card in Index/, opened for writing.
    func newIndexSubject() {
        guard let root = vaultRoot else { status = "Choose a notes folder first."; return }
        guard let subject = askForName("New Subject", message: "A subject you want to find again, e.g. “Atomicity”. Its index card lists the cards about it.", initial: "") else { return }
        if let existing = indexSubjects.first(where: { $0.title.caseInsensitiveCompare(subject) == .orderedSame }) { _ = loadFile(existing.url); return }
        guard let name = NotebauerVault.filename(mode: .quick, id: nil, title: subject) else { return }
        let folder = root.appendingPathComponent(NotebauerIndex.folder, isDirectory: true)
        let target = NotebauerVault.uniqueURL(in: folder, filename: name)
        let change = VaultChange(summary: "New index card \(subject)", steps: [
            .makeFolder(folder.standardizedFileURL.path),
            .write(target.standardizedFileURL.path, Data(NotebauerIndex.markdown(subject: subject, links: []).utf8)),
        ])
        if applyIndexChange(change, files: [target]) { _ = loadFile(target); status = "New subject “\(subject)”. Link the cards about it." }
    }

    /// Print Index: every subject's index card, A–Z, as one stack (links show card numbers).
    func printIndex() {
        let urls = indexSubjects.map(\.url)
        guard !urls.isEmpty else { status = "The Index has no subjects yet."; return }
        printBatch(urls, label: "in the Index")
    }

    /// Shows what converting Register.md would do, then does it as one journaled change.
    func convertRegister() {
        guard let root = vaultRoot, let conversion = registerConversion, !conversion.isEmpty,
              let registerText = try? String(contentsOf: KeywordRegister.url(in: root), encoding: .utf8) else { return }
        let created = conversion.creates.map { "• New: \($0.subject)" }
        let merged = conversion.merges.map { "• Added to existing: \($0.subject)" }
        let list = (created + merged).prefix(30).joined(separator: "\n") + ((created.count + merged.count) > 30 ? "\n…" : "")
        let alert = NSAlert()
        alert.messageText = "Turn the register into index cards?"
        alert.informativeText = "\(list)\n\nNew index cards go in the Index folder. Register.md then moves to the Trash (restore it from there if needed)."
        alert.addButton(withTitle: "Convert"); alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        guard flushExistingDraft() else { return }
        let files = conversion.creates.map(\.url) + conversion.merges.map(\.url) + [conversion.register]
        if applyIndexChange(NotebauerIndex.change(for: conversion, registerText: registerText), files: files) {
            status = "The register is now \(conversion.creates.count + conversion.merges.count) index card\(conversion.creates.count + conversion.merges.count == 1 ? "" : "s")."
        }
    }

    /// After Notebauer rewrote files on disk (e.g. link updates), shows the new text in any editor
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
    /// `keepTyping`: the move finished after a pause, so the editor may hold newer typing than
    /// the file; keep it (it saves to the new file as usual).
    func adoptMovedCurrentCard(from oldURL: URL, to newURL: URL, content: String, keepTyping: Bool = false) {
        editor.clearPendingSelection()
        if content != text && !keepTyping { text = content }
        savedMarkdownSnapshot = content
        diskSnapshots["markdown"] = Data(content.utf8)
        fileURL = newURL
        retargetOpenCard(from: oldURL, to: newURL)
    }

    func retargetOpenCard(from oldURL: URL, to newURL: URL) {
        history.rename(oldURL, to: newURL)
        for index in linkedTabs.indices where linkedTabs[index].url.standardizedFileURL == oldURL.standardizedFileURL { linkedTabs[index].url = newURL }
        if let index = openTabs.firstIndex(where: { NotebauerPathList.key($0) == NotebauerPathList.key(oldURL) }) { openTabs[index] = newURL }
        sidebarRefreshToken = UUID()
    }

    /// Follow a changed first line only after the draft has been safely saved.
    func followSavedTitle(_ url: URL, content: String) {
        guard NotebauerFrontmatter.value("kaster_filename", in: content) == "automatic", let root = vaultRoot,
              NotebauerVault.relativePath(of: url, in: root) != nil,
              let name = NotebauerVault.generatedFilename(for: url, content: content),
              !NotebauerVault.matchesGeneratedName(url, name: name) else { return }
        let target = NotebauerVault.uniqueURL(in: url.deletingLastPathComponent(), filename: name, excluding: url)
        // Finding the links to update reads every card, so it runs in the background and the
        // rename lands a moment later; typing carries on meanwhile. One rename per card at a time:
        // a newer title is followed when it's done.
        let key = NotebauerPathList.key(url)
        guard !TitleRenames.inFlight.contains(key) else { TitleRenames.again.insert(key); return }
        TitleRenames.inFlight.insert(key)
        let summary = "Rename card to \(name)"
        DispatchQueue.global(qos: .userInitiated).async {
            let plan = CardMutationService.planRelocation(url, text: nil, to: target, root: root, summary: summary)
            DispatchQueue.main.async {
                TitleRenames.inFlight.remove(key)
                let followAgain = TitleRenames.again.remove(key) != nil
                // The file moved or another card took the name meanwhile: leave it for the next save.
                let caseOnly = target.path.lowercased() == url.path.lowercased()
                guard FileManager.default.fileExists(atPath: url.path), caseOnly || !FileManager.default.fileExists(atPath: target.path) else { return }
                do {
                    let affected = try cardChanges.apply(plan)
                    let saved = try String(contentsOf: target, encoding: .utf8)
                    if fileURL?.standardizedFileURL == url.standardizedFileURL {
                        adoptMovedCurrentCard(from: url, to: target, content: saved, keepTyping: true)
                    } else {
                        retargetOpenCard(from: url, to: target)
                    }
                    reloadOpenCards(affected + [target])
                    library.refresh(files: [url, target] + affected, folder: libraryFolder)
                    sidebarRefreshToken = UUID()
                    status = "Saved \(target.lastPathComponent)."
                    if followAgain { followSavedTitle(target, content: saved) }
                } catch { status = "Card saved. Could not rename its file: \(error.localizedDescription)" }
            }
        }
    }

    /// Where a new card saves itself: its type's folder, named from the first line the author wrote.
    /// Artifacts use the folder chosen for that artifact (asked once when `prompting`).
    func autoTarget(prompting: Bool) -> URL? {
        var folder: URL?
        var name: String?
        if cardMode == "markdown" && !showDebate {
            guard let root = vaultRoot else { return nil }
            if let uid = NotebauerFrontmatter.value("uid", in: text),
               let same = library.index.card(uid: uid) {
                return same.url
            }
            let template = newDraftBaselines["markdown"].flatMap { String(data: $0, encoding: .utf8) } ?? ""
            guard let first = NoteEditing.firstLine(in: text, template: template) else { return nil }
            name = NotebauerVault.filename(mode: .quick, id: nil, title: first) ?? "Untitled.md"
            folder = newCardFolder ?? root.appendingPathComponent(notebauerMode.folder, isDirectory: true)
        } else if cardMode == "habits" || cardMode == "todos" {
            let artifact: NotebauerArtifact = cardMode == "habits" ? .habits : .todos
            folder = artifactFolder(artifact, prompting: prompting)
            let title = cardMode == "habits" ? tracker.title : todo.title
            name = NotebauerVault.filename(mode: .quick, id: nil, title: title)
        } else {
            return nil
        }
        guard let folder, let name else { return nil }
        do { try NotebauerVault.ensureFolder(folder) } catch { status = "Could not create \(folder.lastPathComponent): \(error.localizedDescription)"; return nil }
        return NotebauerVault.uniqueURL(in: folder, filename: name)
    }

    func artifactFolderPath(_ artifact: NotebauerArtifact) -> String {
        switch artifact {
        case .habits: return habitsFolder
        case .todos: return todosFolder
        case .debates: return debatesFolder
        }
    }

    /// Each artifact type asks once where its files live (suggesting a folder in the vault).
    func artifactFolder(_ artifact: NotebauerArtifact, prompting: Bool) -> URL? {
        let stored = artifactFolderPath(artifact)
        if !stored.isEmpty { return URL(fileURLWithPath: stored, isDirectory: true) }
        guard prompting else { return nil }
        let panel = NSOpenPanel()
        panel.canChooseFiles = false; panel.canChooseDirectories = true; panel.canCreateDirectories = true
        panel.prompt = "Use This Folder"
        panel.message = "Choose where \(artifact.title) files are kept. You can change this later in Settings."
        if let root = vaultRoot {
            let suggested = NotebauerArtifact.defaultFolder(artifact, in: root)
            try? NotebauerVault.ensureFolder(suggested)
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

    func openArtifact(_ artifact: NotebauerArtifact) {
        switch artifact {
        case .habits: switchMode(to: "habits")
        case .todos: switchMode(to: "todos")
        case .debates:
            switchMode(to: "markdown")
            if cardMode == "markdown" { showDebate = true }
            if debatesFolder.isEmpty { _ = artifactFolder(.debates, prompting: true) }
        }
    }

}

/// Title renames running in the background (main thread only), by card path.
enum TitleRenames {
    static var inFlight = Set<String>()
    /// Cards saved again with a new title while their rename ran.
    static var again = Set<String>()
}
