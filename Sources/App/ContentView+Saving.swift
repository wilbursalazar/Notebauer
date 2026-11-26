import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Drafts, opening and saving

    var pageCount: Int {
        if typesetSource != nil && typeset.cardPDF != nil { return typeset.pageCount }
        return activePDF.flatMap { PDFDocument(data: $0)?.pageCount } ?? 0
    }
    // Check the active draft before any action that replaces it.
    func confirmReplaceDraft(hidden: Bool = false) -> Bool {
        var discarded: [String] = []
        return confirmReplaceDrafts([cardMode], hidden: hidden, discarded: &discarded)
    }
    /// One editor mode's draft, and its text as last saved.
    func draftContents(_ mode: String) -> String {
        mode == "habits" ? tracker.markdown : mode == "todos" ? todo.markdown : mode == "outline" ? outline.markdown : text
    }
    func savedDraft(_ mode: String) -> String? {
        mode == "habits" ? savedHabitSnapshot : mode == "todos" ? savedTodoSnapshot : mode == "outline" ? savedOutlineSnapshot : savedMarkdownSnapshot
    }

    /// Copies made outside Kaster carry their original's permanent uid; each gets its own (the
    /// oldest card keeps it). A copy open with unsaved edits waits until it has been saved.
    func repairDuplicateUIDs() {
        let fixes = UIDRepair.fixes(index: library.index, created: library.created, modified: library.modified)
        guard !fixes.isEmpty else { return }
        let ready = fixes.filter { fix in
            !fileURLs.contains { mode, url in KasterPathList.key(url) == KasterPathList.key(fix.url) && savedDraft(mode) != draftContents(mode) }
        }
        guard !ready.isEmpty else { return }
        do {
            try cardChanges.write(ready.map { CardWrite(url: $0.url, text: $0.newText, original: $0.original) }, summary: "Give copied cards their own permanent ID")
            reloadOpenCards(ready.map(\.url))
            library.refresh(files: ready.map(\.url), folder: libraryFolder)
            status = UIDRepair.message(ready)
        } catch { status = "Could not give copied cards their own ID: \(error.localizedDescription)" }
    }

    func currentDraftContents() -> String {
        cardMode == "habits" ? tracker.markdown : cardMode == "todos" ? todo.markdown : cardMode == "outline" ? outline.markdown : text
    }
    func currentDraftSnapshot() -> String? {
        cardMode == "habits" ? savedHabitSnapshot : cardMode == "todos" ? savedTodoSnapshot : cardMode == "outline" ? savedOutlineSnapshot : savedMarkdownSnapshot
    }
    func currentDraftInitial() -> String {
        cardMode == "habits" ? HabitTracker().markdown : cardMode == "todos" ? TodoList().markdown : cardMode == "outline" ? OutlineDocument().markdown : ""
    }
    func flushExistingDraft(automatic: Bool = false) -> Bool {
        guard fileURL != nil else {
            guard cardMode == "markdown", autoTarget(prompting: false) != nil else { return true }
            return saveMarkdown(automatic: automatic)
        }
        guard Data(currentDraftContents().utf8) != Data((currentDraftSnapshot() ?? currentDraftInitial()).utf8) else { return true }
        return automatic ? saveMarkdown(automatic: true) : saveMarkdown()
    }
    // When opening a different card type, both drafts can be unsaved. EditorDrafts asks
    // once and applies the same Save/Discard/Cancel choice to both.
    func confirmReplaceDrafts(_ modes: [String], hidden: Bool = false, discarded: inout [String]) -> Bool {
        if modes.contains(cardMode), fileURL == nil, cardMode == "markdown", autoTarget(prompting: false) != nil {
            guard saveMarkdown(automatic: true) else { return false }
        }
        guard let chosen = drafts.confirmReplacing(modes, hidden: hidden) else { discarded = []; return false }
        discarded = chosen
        return true
    }

    /// The editor's per-mode drafts as EditorDrafts sees them.
    private struct DraftState: EditorDraftState {
        let mode: () -> String
        let contentsOf: (String) -> String
        let savedOf: (String) -> String?
        let baselineOf: (String) -> Data?
        let urlOf: (String) -> URL?
        let saveMode: (String, Bool) -> Bool
        let clearMode: (String) -> Void
        let showCard: (OpenedCard) -> Void
        var activeMode: String { mode() }
        func contents(_ mode: String) -> String { contentsOf(mode) }
        func saved(_ mode: String) -> String? { savedOf(mode) }
        func baseline(_ mode: String) -> Data? { baselineOf(mode) }
        func initial(_ mode: String) -> String {
            mode == "habits" ? HabitTracker().markdown : mode == "todos" ? TodoList().markdown : mode == "outline" ? OutlineDocument().markdown : ""
        }
        func fileURL(_ mode: String) -> URL? { urlOf(mode) }
        func save(_ mode: String, quietHistory: Bool) -> Bool { saveMode(mode, quietHistory) }
        func clear(_ mode: String) { clearMode(mode) }
        func show(_ card: OpenedCard) { showCard(card) }
    }

    private struct DraftQuestion: DraftPrompts {
        func saveDrafts(_ unsaved: [String], hidden: Bool) -> DraftChoice {
            // Diagnostics run in an empty test vault: never wait on a question nobody can answer.
            if ProcessInfo.processInfo.environment["KASTER_CLICK_PROBE"] != nil { return .discard }
            let alert = NSAlert()
            if unsaved.count == 1 {
                let kind = unsaved[0] == "habits" ? "habit" : unsaved[0] == "todos" ? "to-do" : unsaved[0] == "outline" ? "outline" : "research"
                alert.messageText = "Save changes to your \(kind) draft?"
                alert.informativeText = hidden ? "The existing \(kind) draft will be replaced." : "Your current draft will be replaced or left behind."
            } else {
                alert.messageText = "Save changes to your drafts?"
                alert.informativeText = "There are \(unsaved.count) unsaved drafts involved. Save or discard them before opening this card."
            }
            alert.addButton(withTitle: "Save…")
            alert.addButton(withTitle: "Discard")
            alert.addButton(withTitle: "Cancel")
            switch alert.runModal() {
            case .alertFirstButtonReturn: return .save
            case .alertSecondButtonReturn: return .discard
            default: return .cancel
            }
        }
    }

    var drafts: EditorDrafts {
        EditorDrafts(state: DraftState(
            mode: { cardMode },
            contentsOf: { draftContents($0) },
            savedOf: { savedDraft($0) },
            baselineOf: { newDraftBaselines[$0] },
            urlOf: { fileURLs[$0] },
            saveMode: { mode, quiet in
                let previous = cardMode
                cardMode = mode
                defer { cardMode = previous }
                let wasSuppressed = suppressHistorySave
                if quiet { suppressHistorySave = true }
                defer { suppressHistorySave = wasSuppressed }
                return saveMarkdown()
            },
            clearMode: { clearDiscardedDraft($0) },
            showCard: { card in
                cardMode = card.mode
                if let saved = card.outline { setOutline(saved); savedOutlineSnapshot = saved.markdown }
                else if let saved = card.habit { setTracker(saved); savedHabitSnapshot = saved.markdown }
                else if let saved = card.todo { setTodo(saved); savedTodoSnapshot = saved.markdown }
                else { editor.discardUndoHistory(); text = card.text; savedMarkdownSnapshot = card.text }
                fileURL = card.url; diskSnapshots[card.mode] = card.data; newDraftBaselines.removeValue(forKey: card.mode)
                branchSaveFolder = nil
            }),
            prompts: DraftQuestion())
    }
    func clearDiscardedDraft(_ mode: String) {
        let previousMode = cardMode
        cardMode = mode
        if mode == "habits" { setTracker(HabitTracker()); savedHabitSnapshot = nil }
        else if mode == "todos" { setTodo(TodoList()); savedTodoSnapshot = nil }
        else if mode == "outline" { setOutline(OutlineDocument()); savedOutlineSnapshot = nil }
        else { editor.discardUndoHistory(); text = ""; savedMarkdownSnapshot = nil }
        fileURL = nil; branchSaveFolder = nil
        cardMode = previousMode
    }
    func useResearch(_ content: String, append: Bool) -> Bool {
        let originalMode = cardMode
        let changingMode = originalMode != "markdown"
        var discarded: [String] = []
        if changingMode {
            let modes = append ? [originalMode] : [originalMode, "markdown"]
            guard confirmReplaceDrafts(modes, discarded: &discarded) else { return false }
        } else if !append {
            guard confirmReplaceDrafts(["markdown"], discarded: &discarded) else { return false }
        }
        for mode in discarded where mode != "markdown" { clearDiscardedDraft(mode) }
        cardMode = "markdown"
        if append { text += (text.isEmpty ? "" : "\n\n") + content }
        else { editor.discardUndoHistory(); text = content; fileURL = nil; branchSaveFolder = nil; savedMarkdownSnapshot = nil }
        if !append { history.detach() }
        else if changingMode { if let fileURL { history.visit(fileURL) } else { history.detach() } }
        status = "Research card ready."
        return true
    }
    func openFile() {
        let panel = NSOpenPanel(); panel.allowedContentTypes = [.plainText]; panel.allowsMultipleSelection = false
        if panel.runModal() == .OK, let url = panel.url { openInFocusedPane(url, pickedFile: true) }
    }
    func navigateHistory(back: Bool) {
        guard let target = back ? history.backTarget : history.forwardTarget else { return }
        traversingHistory = true
        let opened = loadFile(target)
        traversingHistory = false
        guard opened else { return }
        let committed = back ? history.commitBack(to: target) : history.commitForward(to: target)
        if !committed { history.visit(target) }
    }
    @discardableResult
    func loadFile(_ url: URL, validating validate: (() -> Bool)? = nil) -> Bool {
        if let root = vaultRoot, Exposition.contains(url, in: root) {
            guard validate?() ?? true else { return false }
            return enterExposition(url)
        }
        var destination = url
        if let side = linkedTabs.first(where: { KasterPathList.key($0.url) == KasterPathList.key(url) }) {
            guard flushSide(side.id), let saved = linkedTabs.first(where: { $0.id == side.id }) else { return false }
            destination = saved.url
        }
        switch drafts.open(destination, validating: validate) {
        case .opened:
            status = "Opened \(destination.lastPathComponent)."
            if !traversingHistory { history.visit(destination) }
            return true
        case .cancelled:
            return false
        case .failed(let message):
            status = message
            return false
        }
    }
    func chooseFolder() {
        let panel = NSOpenPanel(); panel.canChooseFiles = false; panel.canChooseDirectories = true; panel.canCreateDirectories = true
        if panel.runModal() == .OK, let url = panel.url { saveFolder = url.path; status = "Default save folder: \(url.path)" }
    }
    var preferredNewCardType: KasterMode {
        KasterMode.newCardType(preference: newCardType, lastUsed: lastMode)
    }

    func newDefaultCard() {
        newKasterCard(preferredNewCardType)
    }

    func newCard() {
        if cardMode == "markdown" && !showDebate {
            // With a folder open in the card list, the new card goes in that folder.
            if let folder = sidebarFolder, let root = vaultRoot,
               FileManager.default.fileExists(atPath: root.appendingPathComponent(folder, isDirectory: true).path) {
                newCardHere(folder)
            } else {
                newDefaultCard()
            }
            return
        }
        guard confirmReplaceDraft() else { return }
        fileURL = nil; branchSaveFolder = nil; history.detach()
        if cardMode == "habits" { savedHabitSnapshot = nil; setTracker(HabitTracker()); status = "New draft." }
        else if cardMode == "todos" { savedTodoSnapshot = nil; setTodo(TodoList()); status = "New draft." }
        else if cardMode == "outline" { savedOutlineSnapshot = nil; setOutline(OutlineDocument()); status = "New draft." }
        else {
            editor.discardUndoHistory()
            savedMarkdownSnapshot = nil
            if let defaults = WorkflowPreference.defaults(for: newCardWorkflow) {
                storedIDMode = defaults.idMode.rawValue
                text = defaults.template?.markdown ?? ""
            } else { text = "" }
            if idMode != .titleOnly { _ = ensureID() } else { status = "New draft." }
        }
        newDraftBaselines[cardMode] = Data(currentDraftContents().utf8)
    }
    func newResearchCard(template: InlineTemplate?, mode: IDMode) {
        var discarded: [String] = []
        let modes = cardMode == "markdown" ? ["markdown"] : [cardMode, "markdown"]
        guard confirmReplaceDrafts(modes, discarded: &discarded) else { return }
        for discardedMode in discarded { clearDiscardedDraft(discardedMode) }
        cardMode = "markdown"
        fileURL = nil; branchSaveFolder = nil; history.detach()
        editor.discardUndoHistory(); savedMarkdownSnapshot = nil
        storedIDMode = mode.rawValue
        text = template?.markdown ?? ""
        if mode != .titleOnly { _ = ensureID() } else { status = "New draft." }
        newDraftBaselines["markdown"] = Data(text.utf8)
    }
    // A normal Save updates the note already open; Save As is the only path
    // that presents a destination panel for an existing note.
    /// Saves the open card through CardStore; this view only answers its questions and shows the result.
    func saveMarkdown(saveAs: Bool = false, automatic: Bool = false) -> Bool {
        autosaveTask?.cancel()
        let mode = cardMode
        let currentURL = fileURL
        let request = CardSaveRequest(
            kind: mode, currentURL: currentURL, saveAs: saveAs, automatic: automatic,
            notesFolder: notesFolder, saveFolder: saveFolder,
            checksIDs: idMode != .titleOnly || CardMetadata.parse(text).id != nil,
            typeFolder: mode == "habits" ? "Habit" : mode == "todos" ? "To Do" : mode == "markdown" && showDebate ? "Debate" : nil,
            branchFolder: branchSaveFolder, expectedDisk: diskSnapshots[mode], savedContent: currentDraftSnapshot(),
            trackCardFilename: mode == "markdown" && !showDebate)
        let prompts = SavePrompts(
            locate: { message in
                let alert = NSAlert(); alert.messageText = "Locate notes folder"; alert.informativeText = message
                alert.addButton(withTitle: "Choose Notes Folder…"); alert.addButton(withTitle: "Cancel")
                guard alert.runModal() == .alertFirstButtonReturn else { return nil }
                let panel = NSOpenPanel(); panel.canChooseFiles = false; panel.canChooseDirectories = true
                return panel.runModal() == .OK ? panel.url?.path : nil
            },
            content: {
                if mode == "markdown" && currentURL == nil && idMode != .titleOnly && !ensureID() { return nil }
                return currentDraftContents()
            },
            automatic: { autoTarget(prompting: $0) },
            choose: { folder in
                let panel = NSSavePanel()
                if let folder { panel.directoryURL = folder }
                panel.allowedContentTypes = [.init(filenameExtension: "md")!]
                panel.nameFieldStringValue = suggestedFilename(for: currentURL)
                return panel.runModal() == .OK ? panel.url : nil
            },
            report: { message in
                let alert = NSAlert(); alert.messageText = "Could not save card"; alert.informativeText = message; alert.runModal()
            })
        let result = CardStore().save(request, prompts: prompts)
        if result.notesFolder != notesFolder { notesFolder = result.notesFolder; status = "ID and notes folder: \(result.notesFolder)" }
        switch result.outcome {
        case .cancelled:
            return false
        case .failed(let message):
            status = message
            return false
        case .unchanged(let url, let data):
            fileURL = url; diskSnapshots[mode] = data
            status = automatic ? "Changes saved." : "Saved \(url.lastPathComponent)."
            return true
        case .saved(let url, let data, let content, _):
            fileURL = url; diskSnapshots[mode] = data; newDraftBaselines.removeValue(forKey: mode)
            if mode == "habits" { savedHabitSnapshot = content }
            else if mode == "todos" { savedTodoSnapshot = content }
            else if mode == "outline" { savedOutlineSnapshot = content }
            else { savedMarkdownSnapshot = content; if text != content { text = content } }
            if !suppressHistorySave { history.saveCurrent(url) }
            branchSaveFolder = nil
            // Update just this card in the library instead of rescanning every file.
            // A brand-new card does a full scan so the sidebar can reveal it in its folder.
            if currentURL == nil { sidebarRefreshToken = UUID() } else { library.refresh(files: [url], folder: libraryFolder) }
            status = automatic ? (currentURL == nil ? "Saved as \(url.lastPathComponent)." : "Changes saved.") : "Saved \(url.lastPathComponent)."
            if currentURL == nil && mode == "markdown" { lastMode = kasterMode.rawValue }
            if let i = linkedTabs.firstIndex(where: { KasterPathList.key($0.url) == KasterPathList.key(url) }) {
                linkedTabs[i].content = content; linkedTabs[i].savedContent = content
            }
            if request.trackCardFilename { followSavedTitle(url, content: content) }
            return true
        }
    }

    struct SavePrompts: CardSavePrompts {
        let locate: (String) -> String?
        let content: () -> String?
        let automatic: (Bool) -> URL?
        let choose: (URL?) -> URL?
        let report: (String) -> Void
        func locateNotesFolder(message: String) -> String? { locate(message) }
        func finalContent() -> String? { content() }
        func automaticDestination(prompting: Bool) -> URL? { automatic(prompting) }
        func chooseDestination(startingIn folder: URL?) -> URL? { choose(folder) }
        func reportFailure(_ message: String) { report(message) }
    }

    /// The filename offered in the Save panel for a card without a file yet.
    func suggestedFilename(for currentURL: URL?) -> String {
        if let currentURL { return currentURL.lastPathComponent }
        let debate = cardMode == "markdown" ? DebateNotes.parse(text) : nil
        let useIDInFilename = idMode != .titleOnly || debate?.role == .aff || debate?.role == .def || debate?.primary != nil
        switch cardMode {
        case "markdown" where !showDebate: return (NoteEditing.firstLine(in: text).flatMap { KasterVault.filename(mode: .quick, id: nil, title: $0) }) ?? "Untitled.md"
        case "markdown": return NoteEditing.filename(id: useIDInFilename ? CardMetadata.parse(text).id : nil, title: NoteEditing.title(in: text))
        case "todos": return NoteEditing.filename(id: nil, title: todo.title)
        case "outline": return NoteEditing.filename(id: CardMetadata.parse(outline.markdown).id, title: outline.title)
        default: return "Weekly Habits.md"
        }
    }

    func diskContents(at url: URL) throws -> Data? { try CardFiles.diskContents(at: url) }
    func decodeMarkdown(_ data: Data) throws -> String { try CardFiles.decodeMarkdown(data) }

    func scheduleAutosave() {
        autosaveTask?.cancel()
        let mode = cardMode
        guard let target = fileURL else {
            // Save a new card once it contains authored text.
            let snapshot = currentDraftContents()
            autosaveTask = Task { @MainActor in
                do { try await Task.sleep(nanoseconds: 900_000_000) } catch { return }
                guard !Task.isCancelled, cardMode == mode, fileURL == nil, Data(currentDraftContents().utf8) == Data(snapshot.utf8),
                      autoTarget(prompting: false) != nil else { return }
                _ = saveMarkdown(automatic: true)
            }
            return
        }
        let current = mode == "habits" ? tracker.markdown : mode == "todos" ? todo.markdown : mode == "outline" ? outline.markdown : text
        let saved = mode == "habits" ? savedHabitSnapshot : mode == "todos" ? savedTodoSnapshot : mode == "outline" ? savedOutlineSnapshot : savedMarkdownSnapshot
        guard let saved, Data(current.utf8) != Data(saved.utf8) else { return }
        autosaveTask = Task { @MainActor in
            do { try await Task.sleep(nanoseconds: 800_000_000) } catch { return }
            guard !Task.isCancelled, cardMode == mode, fileURL == target else { return }
            let latest = mode == "habits" ? tracker.markdown : mode == "todos" ? todo.markdown : mode == "outline" ? outline.markdown : text
            guard Data(latest.utf8) == Data(current.utf8) else { return }
            _ = saveMarkdown(automatic: true)
        }
    }
}
