import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Folders

    func rememberOpenFile(_ url: URL?) {
        var map = (try? JSONSerialization.jsonObject(with: Data(openFilesStore.utf8))) as? [String: String] ?? [:]
        map[cardMode] = url?.path
        if let data = try? JSONSerialization.data(withJSONObject: map), let json = String(data: data, encoding: .utf8) { openFilesStore = json }
    }

    /// At launch, reconnect each restored draft to the file it came from. Unsaved edits are
    /// kept (and autosaved into that same file); a file that vanished leaves a plain draft.
    /// A draft is put back only over the file exactly as Notebauer last saved it. If the file
    /// changed since, or the draft is another card's, the file opens as it is on disk and the
    /// draft is kept in Recovered Drafts, so neither version is lost.
    func reattachOpenFiles() {
        guard let map = (try? JSONSerialization.jsonObject(with: Data(openFilesStore.utf8))) as? [String: String] else { return }
        let lastSaved = DraftReattach.digests(from: openFileDigestsStore)
        var recovered: [(card: URL, draft: URL)] = []
        for (mode, path) in map where fileURLs[mode] == nil {
            let url = URL(fileURLWithPath: path)
            guard let data = try? Data(contentsOf: url), let disk = try? decodeMarkdown(data) else { continue }
            let draft = draftContents(mode)
            if DraftReattach.decide(draft: draft, disk: disk, diskData: data, lastSaved: lastSaved[mode]) == .keepDisk {
                guard showDiskVersion(disk, in: mode) else { continue }
                if !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                   let kept = try? DraftReattach.preserve(draft, for: url) {
                    recovered.append((url, kept))
                }
            }
            fileURLs[mode] = url
            diskSnapshots[mode] = data
            newDraftBaselines.removeValue(forKey: mode)
            switch mode {
            case "markdown": savedMarkdownSnapshot = disk
            case "outline": savedOutlineSnapshot = OutlineDocument.fromMarkdown(disk)?.markdown ?? disk
            case "habits": savedHabitSnapshot = HabitTracker.fromMarkdown(disk)?.markdown ?? disk
            case "todos": savedTodoSnapshot = TodoList.fromMarkdown(disk)?.markdown ?? disk
            default: break
            }
        }
        if fileURL != nil {
            history.visit(fileURL!)
            if Data(currentDraftContents().utf8) != Data((currentDraftSnapshot() ?? "").utf8) {
                status = "Reopened \(fileURL!.lastPathComponent) with your unsaved changes."
                scheduleAutosave()
            } else {
                status = "Reopened \(fileURL!.lastPathComponent)."
            }
        }
        if !recovered.isEmpty { reportRecoveredDrafts(recovered) }
    }

    /// Replaces one editor mode's draft with the file's text from disk. False if that editor
    /// can't show this file (it no longer parses as an outline, tracker or to-do list).
    private func showDiskVersion(_ disk: String, in mode: String) -> Bool {
        switch mode {
        case "markdown": editor.discardUndoHistory(); text = disk
        case "outline": guard let value = OutlineDocument.fromMarkdown(disk) else { return false }; setOutline(value)
        case "habits": guard let value = HabitTracker.fromMarkdown(disk) else { return false }; setTracker(value)
        case "todos": guard let value = TodoList.fromMarkdown(disk) else { return false }; setTodo(value)
        default: return false
        }
        return true
    }

    private func reportRecoveredDrafts(_ recovered: [(card: URL, draft: URL)]) {
        let names = recovered.map { "“\($0.card.deletingPathExtension().lastPathComponent)”" }.joined(separator: ", ")
        status = "Opened \(names) as saved on disk; your earlier Notebauer draft is in Recovered Drafts."
        DispatchQueue.main.async {
            let alert = NSAlert()
            alert.messageText = recovered.count == 1 ? "\(names) changed outside Notebauer" : "Some cards changed outside Notebauer"
            alert.informativeText = "Notebauer opened the version on disk instead of writing over it. "
                + "The unsaved draft Notebauer had kept from last time is saved separately, in Recovered Drafts."
            alert.addButton(withTitle: "OK")
            alert.addButton(withTitle: "Show Recovered Draft")
            if alert.runModal() == .alertSecondButtonReturn {
                NSWorkspace.shared.activateFileViewerSelecting(recovered.map(\.draft))
            }
        }
    }

    /// If no notes folder is set (or it no longer exists), create ~/Documents/Notebauer with a
    /// folder for each card type and use it.
    func ensureDefaultVault() {
        var isDirectory = ObjCBool(false)
        let configured = notesFolder.isEmpty ? saveFolder : notesFolder
        if !configured.isEmpty, FileManager.default.fileExists(atPath: configured, isDirectory: &isDirectory), isDirectory.boolValue { return }
        guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
        let oldVault = documents.appendingPathComponent("Kaster", isDirectory: true)
        let hasOldVault = FileManager.default.fileExists(atPath: oldVault.path, isDirectory: &isDirectory) && isDirectory.boolValue
        let vault = hasOldVault ? oldVault : documents.appendingPathComponent("Notebauer", isDirectory: true)
        do {
            for mode in NotebauerMode.creatable { try NotebauerVault.ensureFolder(vault.appendingPathComponent(mode.folder, isDirectory: true)) }
            notesFolder = vault.path
            if !saveFolder.isEmpty && !FileManager.default.fileExists(atPath: saveFolder) { saveFolder = vault.path }
            sidebarRefreshToken = UUID()
            status = configured.isEmpty ? "Using the slip box at \(vault.path)." : "Your notes folder was missing; Notebauer now uses \(vault.path)."
        } catch {
            status = "Could not open \(vault.path): \(error.localizedDescription)"
        }
    }

    /// Right-click "New Card Here": a card of the preferred type that saves into that folder.
    func newCardHere(_ path: String) {
        guard let root = vaultRoot else { return }
        // In Exposition's folder (or one inside it): a new manuscript there.
        if let subfolder = Self.manuscriptSubfolder(path) { newManuscript(in: subfolder); return }
        // In a card-type folder (Zettel, Research, Quick…), a card of that type; elsewhere the usual type.
        let top = path.split(separator: "/").first.map(String.init) ?? ""
        let mode = NotebauerMode.creatable.first { $0.folder.caseInsensitiveCompare(top) == .orderedSame } ?? preferredNewCardType
        guard newNotebauerCard(mode) else { return }
        newCardFolder = path.isEmpty ? root : root.appendingPathComponent(path, isDirectory: true)
        status = "New \(notebauerMode.title) card in \(path.isEmpty ? "your notes folder" : path). Type a title; it saves itself."
    }

    /// Saves a dragged order as `order:` 10, 20, 30… in each card's frontmatter.
    func saveManualOrder(_ urls: [URL]) {
        var changed = 0
        var others: [CardWrite] = []
        for (index, url) in urls.enumerated() {
            let value = String((index + 1) * 10)
            if let current = fileURL, NotebauerPathList.key(current) == NotebauerPathList.key(url), cardMode == "markdown" {
                guard NotebauerFrontmatter.value("order", in: text) != value, let updated = NotebauerFrontmatter.setting("order", to: value, in: text) else { continue }
                text = updated
                _ = saveMarkdown(automatic: true)
                changed += 1
                continue
            }
            guard let content = try? String(contentsOf: url, encoding: .utf8), NotebauerFrontmatter.value("order", in: content) != value,
                  let updated = NotebauerFrontmatter.setting("order", to: value, in: content) else { continue }
            others.append(CardWrite(url: url, text: updated, original: content))
        }
        do {
            // The other cards' order changes as one change: all of them or none.
            if !others.isEmpty { try cardChanges.write(others, summary: "Save the order of \(urls.count) cards"); changed += others.count }
            status = changed == 0 ? "Order unchanged." : "Saved the new card order."
        } catch { status = "Could not save the card order: \(error.localizedDescription)" }
        sidebarRefreshToken = UUID()
    }

    /// Cards dropped on a theme in the sidebar take it: the #tag goes first among their tags (a
    /// card's first tag is its theme), or on its own line when they have none.
    func setTheme(_ theme: String, on urls: [URL]) {
        var changed = 0
        var others: [CardWrite] = []
        for url in urls {
            if let current = fileURL, NotebauerPathList.key(current) == NotebauerPathList.key(url), cardMode == "markdown" {
                guard let updated = CardSyntax.settingTheme(theme, in: text) else { continue }
                text = updated
                _ = saveMarkdown(automatic: true)
                changed += 1
                continue
            }
            guard let content = try? String(contentsOf: url, encoding: .utf8), let updated = CardSyntax.settingTheme(theme, in: content) else { continue }
            others.append(CardWrite(url: url, text: updated, original: content))
        }
        do {
            if !others.isEmpty { try cardChanges.write(others, summary: "Add #\(theme) to \(others.count) card\(others.count == 1 ? "" : "s")"); changed += others.count }
            status = changed == 0 ? "Already in \(theme)." : "Added #\(theme) to \(changed) card\(changed == 1 ? "" : "s")."
        } catch { status = "Could not add #\(theme): \(error.localizedDescription)" }
        sidebarRefreshToken = UUID()
    }

    /// Sets (or clears) cards' colour label (`color:` in their metadata).
    func setColor(_ label: CardLabel?, on urls: [URL]) {
        var changed = 0
        var others: [CardWrite] = []
        for url in urls {
            if let current = fileURL, NotebauerPathList.key(current) == NotebauerPathList.key(url), cardMode == "markdown" {
                guard let updated = NotebauerFrontmatter.setting("color", to: label?.rawValue, in: text), updated != text else { continue }
                text = updated
                _ = saveMarkdown(automatic: true)
                changed += 1
                continue
            }
            guard let content = try? String(contentsOf: url, encoding: .utf8),
                  let updated = NotebauerFrontmatter.setting("color", to: label?.rawValue, in: content), updated != content else { continue }
            others.append(CardWrite(url: url, text: updated, original: content))
        }
        do {
            if !others.isEmpty { try cardChanges.write(others, summary: "Colour \(others.count) card\(others.count == 1 ? "" : "s")"); changed += others.count }
            if changed > 0 { status = label == nil ? "Colour removed." : "Coloured \(changed) card\(changed == 1 ? "" : "s")." }
        } catch { status = "Could not change the colour: \(error.localizedDescription)" }
        sidebarRefreshToken = UUID()
    }

    func askForName(_ title: String, message: String, initial: String) -> String? {
        let field = NSTextField(string: initial); field.frame.size.width = 300
        let alert = NSAlert(); alert.messageText = title; alert.informativeText = message
        alert.accessoryView = field; alert.addButton(withTitle: "OK"); alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        let name = NotebauerVault.cleanTitle(field.stringValue)
        return name.isEmpty ? nil : name
    }

    func createFolder(inside parentPath: String) {
        guard let root = vaultRoot else { return }
        guard let name = askForName("New Folder", message: parentPath.isEmpty ? "Create a folder in your notes folder." : "Create a folder inside \(parentPath).", initial: "") else { return }
        let url = root.appendingPathComponent(parentPath, isDirectory: true).appendingPathComponent(name, isDirectory: true)
        guard !FileManager.default.fileExists(atPath: url.path) else { status = "A folder named \(name) already exists there."; return }
        do { try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true); sidebarRefreshToken = UUID(); status = "Created folder \(name)." }
        catch { status = "Could not create the folder: \(error.localizedDescription)" }
    }

    /// Opens a Finder panel inside the vault (or the selected folder) where "New Folder"
    /// works as in Finder; the folder you make or pick appears in the sidebar.
    func makeFolderInFinder(inside path: String) {
        guard let root = vaultRoot else { return }
        let start = path.isEmpty ? root : root.appendingPathComponent(path, isDirectory: true)
        let panel = NSOpenPanel()
        panel.canChooseFiles = false; panel.canChooseDirectories = true; panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.directoryURL = start
        panel.prompt = "Done"
        panel.message = "Make a folder with New Folder (⇧⌘N), or pick one. Folders inside your notes folder appear in the sidebar."
        let response = panel.runModal()
        sidebarRefreshToken = UUID()
        guard response == .OK, let url = panel.url else { return }
        if let relative = NotebauerVault.relativePath(of: url, in: root) {
            status = relative.isEmpty ? "Notes folder selected." : "Folder ready: \(relative)."
        } else {
            status = "\(url.lastPathComponent) is outside your notes folder, so it won't appear in the sidebar."
        }
    }

    func renameFolder(_ path: String) {
        guard let root = vaultRoot else { return }
        let old = root.appendingPathComponent(path, isDirectory: true)
        guard let name = askForName("Rename Folder", message: "Cards inside keep their names; links that use the folder path are updated.", initial: old.lastPathComponent) else { return }
        relocateFolder(from: old, to: old.deletingLastPathComponent().appendingPathComponent(name, isDirectory: true))
    }

    /// Drops in the sidebar: cards use the guarded card move; folders move with their contents.
    func moveSidebarItem(_ url: URL, to destination: URL) {
        var isDirectory = ObjCBool(false)
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else { return }
        // Manuscripts moving (into, out of or within Exposition): save the open one first, and
        // let it follow the move.
        let manuscripts = vaultRoot.map { root in Exposition.contains(url, in: root) || Exposition.contains(destination.appendingPathComponent("x"), in: root) } ?? false
        // A card (or folder of cards) dragged into Exposition becomes a manuscript: say so first.
        if let root = vaultRoot, !Exposition.contains(url, in: root), Exposition.contains(destination.appendingPathComponent("x"), in: root),
           !confirmConversion([url]) { return }
        if manuscripts, !manuscript.flush() { status = manuscript.problem; return }
        if manuscripts, let current = fileURL, current.standardizedFileURL == url.standardizedFileURL || Exposition.inside(current, url) {
            guard flushExistingDraft() else { return }
        }
        let target = destination.appendingPathComponent(url.lastPathComponent, isDirectory: isDirectory.boolValue)
        if isDirectory.boolValue { relocateFolder(from: url, to: target) }
        else { moveSidebarNote(url, to: destination) }
        if manuscripts, FileManager.default.fileExists(atPath: target.path) {
            followManuscriptMove(from: url, to: target)
            detachCardEditor(ifInside: target)
        }
    }

    /// Cards → Exposition manuscripts (right-click Convert): moved into Exposition's folder, the
    /// first opened there. Their text doesn't change; drag one back to a folder to make it a card.
    func convertToManuscripts(_ urls: [URL]) {
        guard let root = vaultRoot, !urls.isEmpty else { return }
        let shelf = root.resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent(Exposition.directory, isDirectory: true)
        do { try NotebauerVault.ensureFolder(shelf) } catch { status = "Couldn't make Exposition's folder: \(error.localizedDescription)"; return }
        ConversionGate.approved = Date()   // asked for by name: no warning
        var converted: [URL] = []
        for url in urls where !Exposition.contains(url, in: root) {
            moveSidebarItem(url, to: shelf)
            let target = shelf.appendingPathComponent(url.lastPathComponent)
            if FileManager.default.fileExists(atPath: target.path) { converted.append(target) }
        }
        ConversionGate.approved = nil
        guard let first = converted.first else { return }
        library.refreshManuscripts()
        let isFolder = (try? first.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true
        if isFolder { enterExposition() } else { enterExposition(first) }
        status = converted.count == 1 ? "“\(first.deletingPathExtension().lastPathComponent)” is now an Exposition manuscript\(isFolder ? " folder" : "")." : "\(converted.count) cards are now Exposition manuscripts."
    }

    /// Asks before cards become manuscripts by being dragged into Exposition (unless turned off).
    func confirmConversion(_ urls: [URL]) -> Bool {
        if UserDefaults.standard.bool(forKey: Self.skipConversionWarningKey) { return true }
        // One question per drag, however many cards it carries.
        if let approved = ConversionGate.approved, Date().timeIntervalSince(approved) < 2 { return true }
        let name = urls.count == 1 ? "“\(urls[0].deletingPathExtension().lastPathComponent)”" : "\(urls.count) items"
        let alert = NSAlert()
        alert.messageText = "Convert \(name) to Exposition?"
        alert.informativeText = "It becomes a manuscript: it leaves your cards (the card list, boards, stacks and search) and opens in Exposition as a document. Its text doesn't change. Drag it back to a folder to make it a card again."
        alert.addButton(withTitle: "Convert")
        alert.addButton(withTitle: "Cancel")
        alert.showsSuppressionButton = true
        alert.suppressionButton?.title = "Don't remind me again"
        guard alert.runModal() == .alertFirstButtonReturn else { return false }
        if alert.suppressionButton?.state == .on { UserDefaults.standard.set(true, forKey: Self.skipConversionWarningKey) }
        ConversionGate.approved = Date()
        return true
    }
    static let skipConversionWarningKey = "kasterSkipExpositionConversionWarning"

    /// The card editor lets go of a card that has just become a manuscript (Exposition edits it now).
    private func detachCardEditor(ifInside place: URL) {
        guard let current = fileURL, current.standardizedFileURL == place.standardizedFileURL || Exposition.inside(current, place) else { return }
        editor.discardUndoHistory()
        text = ""; fileURL = nil; savedMarkdownSnapshot = nil; branchSaveFolder = nil
        history.detach()
    }

    /// A manuscript (or a folder of them) moved or renamed: the open one, its tab and its place
    /// in the folder's order follow it.
    func followManuscriptMove(from old: URL, to new: URL) {
        ManuscriptOrder.renamed(from: old, to: new)
        manuscript.relocate(from: old, to: new)
        rememberMovedManuscriptTab(from: old, to: new)
        library.refreshManuscripts()
    }

    /// A moved manuscript keeps its tab.
    private func rememberMovedManuscriptTab(from old: URL, to new: URL) {
        guard let folder = manuscript.folder, Exposition.inside(old, folder) else { return }
        let oldName = manuscript.relative(old)
        let names = manuscriptTabNames.split(separator: "\n").map(String.init)
        guard names.contains(oldName) else { return }
        manuscriptTabNames = names.filter { $0 != oldName }.joined(separator: "\n")
        if Exposition.inside(new, folder) { rememberManuscriptTab(new) }
    }

    func relocateFolder(from old: URL, to new: URL) {
        guard let root = vaultRoot else { return }
        let oldPath = old.resolvingSymlinksInPath().standardizedFileURL.path
        let newPath = new.standardizedFileURL.path
        guard oldPath != newPath else { return }
        guard !(newPath + "/").hasPrefix(oldPath + "/") else { status = "A folder can't move inside itself."; return }
        guard NotebauerVault.relativePath(of: old, in: root) != nil, NotebauerVault.relativePath(of: new, in: root) != nil else { status = "Folders can only move within your notes folder."; return }
        guard !FileManager.default.fileExists(atPath: newPath) else { status = "\(new.lastPathComponent) already exists there."; return }
        guard flushExistingDraft() else { return }
        do {
            autosaveTask?.cancel()
            let updated = try cardChanges.moveFolder(old, to: new, root: root)
            func moved(_ url: URL) -> URL? {
                let path = url.resolvingSymlinksInPath().standardizedFileURL.path
                guard path.hasPrefix(oldPath + "/") else { return nil }
                return URL(fileURLWithPath: newPath + path.dropFirst(oldPath.count))
            }
            reloadOpenCards(updated.filter { moved($0) == nil })
            if let current = fileURL, let destination = moved(current) { adoptMovedCurrentCard(from: current, to: destination, content: text) }
            openTabs = openTabs.map { moved($0) ?? $0 }
            for index in linkedTabs.indices { if let destination = moved(linkedTabs[index].url) { linkedTabs[index].url = destination } }
            if Exposition.contains(old, in: root) || Exposition.contains(new, in: root) { followManuscriptMove(from: old, to: new) }
            sidebarRefreshToken = UUID()
            status = "Moved folder to \(NotebauerVault.relativePath(of: new, in: root) ?? new.lastPathComponent)" + (updated.isEmpty ? "." : "; updated links in \(updated.count) card\(updated.count == 1 ? "" : "s").")
        } catch {
            status = "Could not move the folder: \(error.localizedDescription)"
            let alert = NSAlert(); alert.messageText = "Could not move the folder"; alert.informativeText = error.localizedDescription; alert.runModal()
        }
    }

    // MARK: Files dragged in from Finder

    /// Moves notes from Finder into `folder` (nil = the open card's folder) and PDFs or images into
    /// Attachments, as one vault change. Links to the attachments, and `[[links]]` to the notes
    /// when `linkNotes` (a drop on the editor), go into the open card at `location` or the cursor.
    @discardableResult
    func importDroppedFiles(_ urls: [URL], into folder: URL?, linkNotes: Bool = false, at location: Int? = nil) -> Bool {
        guard let root = vaultRoot?.resolvingSymlinksInPath().standardizedFileURL else {
            status = "Choose a notes folder before dragging files in."; return false
        }
        let destination = folder ?? fileURL?.deletingLastPathComponent() ?? root
        guard VaultImport.isInside(destination, root) else { status = "Notes can only be moved into your notes folder."; return false }
        // Cards already in the vault (dragged from the sidebar onto the text) are linked, not moved.
        let vaultCards = linkNotes ? urls.filter { VaultImport.isInside($0, root) && $0.pathExtension.lowercased() == "md" } : []
        // PDFs and books already in the vault (dragged from the library onto the text) are linked too.
        let vaultReadables = linkNotes ? urls.filter { VaultImport.isInside($0, root) && ReaderLinks.isReadable($0.path) } : []
        let plan = VaultImport.plan(urls.filter { !vaultReadables.contains($0) }, into: destination, root: root)
        guard !plan.items.isEmpty || !vaultCards.isEmpty || !vaultReadables.isEmpty else { status = plan.message.isEmpty ? "Nothing to move in." : plan.message; return false }
        if plan.items.isEmpty {
            insertDropLinks(vaultReadables.map { VaultImport.link(to: $0, from: fileURL, root: root) } + vaultCards.map { "[[\($0.deletingPathExtension().lastPathComponent)]]" }, at: location)
            let count = vaultCards.count + vaultReadables.count
            status = count == 1 ? "Link inserted." : "\(count) links inserted."
            return true
        }
        do {
            try cardChanges.changes.apply(plan.change)
        } catch {
            status = "Could not move the files in: \(error.localizedDescription)"
            let alert = NSAlert(); alert.messageText = "Could not move the files into Notebauer"; alert.informativeText = error.localizedDescription; alert.runModal()
            return false
        }
        sidebarRefreshToken = UUID()
        var links = plan.attachments.map { VaultImport.link(to: $0.to, from: fileURL, root: root) }
        if linkNotes { links += (plan.notes.map(\.to) + vaultCards).map { "[[\($0.deletingPathExtension().lastPathComponent)]]" } }
        insertDropLinks(links, at: location)
        status = plan.message
        return true
    }

    /// Inserts dropped files' links into the open card (main editor only), at `location` or the cursor.
    private func insertDropLinks(_ links: [String], at location: Int?) {
        guard !links.isEmpty, cardMode == "markdown", fileURL != nil, besidePanes.focused == nil, !isExposition, let view = editor.view else { return }
        if let location { view.setSelectedRange(NSRange(location: min(location, (view.string as NSString).length), length: 0)) }
        editor.insert(links.joined(separator: " "))
    }
}

/// When moving cards into Exposition was last approved (so one drag of many cards asks once).
@MainActor enum ConversionGate { static var approved: Date? }
