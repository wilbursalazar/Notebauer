import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Card types and the vault

    var vaultRoot: URL? {
        let folder = notesFolder.isEmpty ? saveFolder : notesFolder
        return folder.isEmpty ? nil : URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
    }

    func placeCursorAfterTitleMarker() {
        let ns = text as NSString
        let marker = ns.range(of: "# ")
        guard marker.location != NSNotFound else { return }
        editor.selectWhenReady(range: NSRange(location: NSMaxRange(marker), length: 0), text: text)
    }

    /// ⌘N: a fresh card of the given type. Zettels get the next top-level Luhmann number.
    func newKasterCard(_ mode: KasterMode) {
        var discarded: [String] = []
        let modes = cardMode == "markdown" ? ["markdown"] : [cardMode, "markdown"]
        guard confirmReplaceDrafts(modes, discarded: &discarded) else { return }
        for discardedMode in discarded { clearDiscardedDraft(discardedMode) }
        cardMode = "markdown"; showDebate = false
        fileURL = nil; branchSaveFolder = nil; history.detach()
        editor.discardUndoHistory(); savedMarkdownSnapshot = nil
        kasterMode = mode; lastMode = mode.rawValue
        storedIDMode = mode.idMode.rawValue
        newCardFolder = nil
        var draft = KasterFrontmatter.ensuringUID(in: mode.template)
        if mode == .zettel {
            let existing = knownIDs(for: nil)
            let id = LuhmannIDs.nextTopLevel(existing: existing)
            if let updated = NoteEditing.addID(id, to: draft) { draft = updated }
            text = draft
            status = "New Zettel \(id). Type a title; it saves itself."
        } else {
            text = draft
            status = "New \(mode.title) card. Type a title; it saves itself."
        }
        newDraftBaselines["markdown"] = Data(text.utf8)
        placeCursorAfterTitleMarker()
    }

    /// Picking a type for the current card. Drafts just switch; saved cards move (with confirmation).
    func changeMode(_ mode: KasterMode) {
        guard mode != kasterMode else { return }
        if fileURL == nil {
            let untouched = newDraftBaselines["markdown"].map { $0 == Data(text.utf8) } ?? false
            if untouched {
                let title = NoteEditing.title(in: text)
                newKasterCard(mode)
                if !title.isEmpty { text = NoteEditing.setTitle(title, in: text) }
                return
            }
            kasterMode = mode; lastMode = mode.rawValue; storedIDMode = mode.idMode.rawValue
            if mode == .zettel, CardMetadata.parse(text).id == nil {
                let existing = knownIDs(for: nil)
                if let updated = NoteEditing.addID(LuhmannIDs.nextTopLevel(existing: existing), to: text) { text = updated }
            }
            return
        }
        relocateCurrentCard(to: mode, parentID: nil)
    }

    /// Moves the open, saved card into another type's folder (Promote), giving a Zettel its ID,
    /// renaming the file to match and updating every link to it.
    func relocateCurrentCard(to mode: KasterMode, parentID: String?, confirm: Bool = true) {
        guard cardMode == "markdown", let root = vaultRoot, let oldURL = fileURL else { return }
        guard flushExistingDraft() else { return }
        var newText = KasterFrontmatter.ensuringUID(in: text)
        var id = CardMetadata.parse(text).id
        do {
            if mode == .zettel && id == nil {
                let existing = try BranchIDs.existing(in: scanRoots(for: oldURL))
                let assigned = try parentID.map { try LuhmannIDs.branch(of: $0, existing: existing) } ?? LuhmannIDs.nextTopLevel(existing: existing)
                guard let updated = NoteEditing.addID(assigned, to: newText) else { relocationFailed("Kaster could not add an ID to this card's metadata."); return }
                newText = updated; id = assigned
            }
            // Quick cards often have their title only in the filename; carry it into a heading.
            var title = NoteEditing.title(in: newText).trimmingCharacters(in: .whitespaces)
            if title.isEmpty {
                title = KasterVault.displayTitle(for: oldURL, text: newText)
                if !title.isEmpty { newText = NoteEditing.setTitle(title, in: newText) }
            }
            guard let name = KasterVault.filename(mode: mode, id: id, title: title) else { relocationFailed("Give the card a title first: start it with a line like “# My idea”."); return }
            let folder = root.appendingPathComponent(mode.folder, isDirectory: true)
            let target = KasterVault.uniqueURL(in: folder, filename: name, excluding: oldURL)
            if confirm {
                let alert = NSAlert()
                alert.messageText = "Make this a \(mode.title) card?"
                alert.informativeText = "It moves to \(mode.folder)/\(target.lastPathComponent)" + (mode == .zettel && CardMetadata.parse(text).id == nil ? " with ID \(id ?? "")" : "") + ". Links to it are updated."
                alert.addButton(withTitle: "Move"); alert.addButton(withTitle: "Cancel")
                guard alert.runModal() == .alertFirstButtonReturn else { return }
            }
            autosaveTask?.cancel(); renameTask?.cancel()
            let updatedFiles = try cardChanges.relocate(oldURL, text: newText, to: target, root: root, summary: "Make “\(title)” a \(mode.title) card")
            adoptMovedCurrentCard(from: oldURL, to: target, content: newText)
            reloadOpenCards(updatedFiles)
            kasterMode = mode; storedIDMode = mode.idMode.rawValue; lastMode = mode.rawValue
            status = "Now a \(mode.title) card: \(target.lastPathComponent)" + (updatedFiles.isEmpty ? "." : "; updated links in \(updatedFiles.count) card\(updatedFiles.count == 1 ? "" : "s").")
        } catch {
            relocationFailed(error.localizedDescription)
        }
    }

    /// A change cut off by a crash or quit is finished or undone before anything else reads the
    /// vault, and the person is told which.
    func recoverInterruptedChanges() {
        let reports = VaultChanges(journalFolder: VaultChanges.defaultJournal).recoverInterrupted()
        guard !reports.isEmpty else { return }
        sidebarRefreshToken = UUID()
        status = reports.map(\.message).joined(separator: " ")
        let alert = NSAlert()
        alert.messageText = reports.count == 1 ? "An interrupted change was completed safely" : "Interrupted changes were completed safely"
        alert.informativeText = reports.map(\.message).joined(separator: "\n\n")
        alert.runModal()
    }

    func relocationFailed(_ reason: String) {
        status = "Could not move the card: \(reason)"
        let alert = NSAlert(); alert.messageText = "Could not move the card"; alert.informativeText = reason; alert.runModal()
    }

    func createCardFromLink(_ raw: String) {
        guard let root = vaultRoot else { linkError("Choose a notes folder so Kaster knows where to create this card."); return }
        guard let card = CardNavigation.cardForMissingLink(raw, root: root) else { linkError("This link has no card name."); return }
        guard !card.exists else { _ = loadFile(card.url); return }
        guard flushExistingDraft() else { return }
        do {
            try CardNavigation.createQuickCard(at: card.url, title: card.title)
            sidebarRefreshToken = UUID()
            if loadFile(card.url) { status = "Created Quick card \(card.url.lastPathComponent) from the link." }
        } catch { linkError("Could not create the card: \(error.localizedDescription)") }
    }

    // MARK: Switching vaults
    func chooseNotesFolder() {
        let panel = NSOpenPanel(); panel.canChooseFiles = false; panel.canChooseDirectories = true; panel.canCreateDirectories = true
        panel.prompt = "Use as Vault"
        if panel.runModal() == .OK, let url = panel.url { switchVault(to: url.path) }
    }

    /// Vaults used before, newest first, that still exist.
    var recentVaults: [String] {
        let listed = KasterPathList.decode(recentVaultsStore)
        let all = (notesFolder.isEmpty ? [] : [notesFolder]) + listed.filter { $0 != notesFolder }
        return Array(all.filter { FileManager.default.fileExists(atPath: $0) }.prefix(8))
    }

    /// Changes the notes folder (vault), saving the open card first, and remembers it.
    func switchVault(to path: String) {
        guard path != notesFolder else { return }
        guard flushExistingDraft() else { return }
        if !notesFolder.isEmpty { rememberVault(notesFolder) }
        notesFolder = path
        rememberVault(path)
        sidebarRefreshToken = UUID()
        status = "Vault: \((path as NSString).lastPathComponent)"
    }
    func rememberVault(_ path: String) {
        recentVaultsStore = KasterPathList.encode(Array(([path] + KasterPathList.decode(recentVaultsStore).filter { $0 != path }).prefix(8)))
    }
}
