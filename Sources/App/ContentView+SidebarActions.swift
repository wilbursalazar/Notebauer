import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Sidebar file actions

    /// The folder the library (sidebar, backlinks, index) reads.
    var libraryFolder: String { notesFolder.isEmpty ? saveFolder : notesFolder }

    var sidebarRoot: URL? {
        let folder = notesFolder.isEmpty ? saveFolder : notesFolder
        return folder.isEmpty ? nil : URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
    }

    func sidebarError(_ error: Error) {
        status = error.localizedDescription
        let alert = NSAlert(); alert.messageText = "Could not change note"; alert.informativeText = status; alert.runModal()
    }

    /// The open cards as CardMutationService sees them, read fresh after every prompt.
    private struct EditorCards: OpenCardState {
        let root: () -> URL?
        let mode: () -> String
        let urls: () -> [String: URL]
        let disk: () -> Data?
        let draft: () -> String
        let saved: () -> String?
        let save: () -> Bool
        let pause: () -> Void
        var vaultRoot: URL? { root() }
        var activeMode: String { mode() }
        var openURLs: [String: URL] { urls() }
        var activeDiskSnapshot: Data? { disk() }
        var activeDraft: String { draft() }
        var activeSaved: String? { saved() }
        func saveActiveCard() -> Bool { save() }
        func pauseAutosave() { pause() }
    }

    private struct SidebarPrompts: CardActionPrompts {
        func confirmDuplicateWithoutID() -> Bool {
            let alert = NSAlert(); alert.messageText = "Duplicate without the card ID?"
            alert.informativeText = "The copy will not keep this note's ID, so the two cards do not have the same identifier. The original stays unchanged."
            alert.addButton(withTitle: "Duplicate"); alert.addButton(withTitle: "Cancel")
            return alert.runModal() == .alertFirstButtonReturn
        }
        func newTitle(current: String) -> String? {
            let field = NSTextField(string: current); field.frame.size.width = 320
            let alert = NSAlert(); alert.messageText = "Rename card"
            alert.informativeText = "Changes the card's title and filename together and updates links to it. Links with their own label keep the label."
            alert.accessoryView = field; alert.addButton(withTitle: "Rename"); alert.addButton(withTitle: "Cancel")
            alert.window.initialFirstResponder = field
            return alert.runModal() == .alertFirstButtonReturn ? field.stringValue : nil
        }
        func confirmTrash(_ url: URL, closesOpenCard: Bool) -> Bool {
            let alert = NSAlert(); alert.messageText = "Move this note to Trash?"
            alert.informativeText = "\(url.lastPathComponent) will move to the macOS Trash. Links to this note may no longer work." + (closesOpenCard ? " The open note will close." : "")
            alert.addButton(withTitle: "Move to Trash"); alert.addButton(withTitle: "Cancel")
            return alert.runModal() == .alertFirstButtonReturn
        }
    }

    var cardChanges: CardMutationService {
        CardMutationService(
            cards: EditorCards(root: { sidebarRoot }, mode: { cardMode }, urls: { fileURLs }, disk: { diskSnapshots[cardMode] },
                               draft: { currentDraftContents() }, saved: { currentDraftSnapshot() },
                               save: { flushExistingDraft() }, pause: { autosaveTask?.cancel(); renameTask?.cancel() }),
            prompts: SidebarPrompts())
    }

    func revealSidebarNote(_ url: URL) {
        guard let root = sidebarRoot, CardGraph.canOpen(url, in: root) else { status = "This note is no longer available. Refresh and try again."; return }
        NSWorkspace.shared.activateFileViewerSelecting([url])
    }

    func copySidebarPath(_ url: URL) {
        guard let root = sidebarRoot, CardGraph.canOpen(url, in: root) else { status = "This note is no longer available. Refresh and try again."; return }
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(url.path, forType: .string) { status = "Copied note path." }
        else { status = "Could not copy the note path." }
    }

    func duplicateSidebarNote(_ url: URL) {
        do {
            guard let copy = try cardChanges.duplicate(url) else { return }
            sidebarRefreshToken = UUID(); status = "Created \(copy.lastPathComponent)."
        } catch { sidebarError(error) }
    }

    func renameSidebarNote(_ url: URL) {
        do {
            guard let renamed = try cardChanges.rename(url) else { return }
            if renamed.wasActive {
                adoptMovedCurrentCard(from: url, to: renamed.to, content: renamed.text)
                linkRequestID = UUID()
            } else {
                for index in linkedTabs.indices where linkedTabs[index].url.standardizedFileURL == url.standardizedFileURL { linkedTabs[index].url = renamed.to }
                let key = url.resolvingSymlinksInPath().standardizedFileURL
                if let index = openTabs.firstIndex(where: { $0.resolvingSymlinksInPath().standardizedFileURL == key }) { openTabs[index] = renamed.to }
                history.rename(url, to: renamed.to); sidebarRefreshToken = UUID()
            }
            reloadOpenCards(renamed.updatedLinks + [renamed.to])
            status = "Renamed to “\(renamed.title)”" + (renamed.updatedLinks.isEmpty ? "." : "; updated links in \(renamed.updatedLinks.count) card\(renamed.updatedLinks.count == 1 ? "" : "s").")
        } catch { scheduleAutosave(); sidebarError(error) }
    }

    func moveSidebarNote(_ url: URL, to folder: URL) {
        do {
            guard let moved = try cardChanges.move(url, to: folder) else { return }
            if moved.wasActive { fileURL = moved.to; linkRequestID = UUID() }
            for index in linkedTabs.indices where linkedTabs[index].url.standardizedFileURL == url.standardizedFileURL { linkedTabs[index].url = moved.to }
            history.rename(url, to: moved.to)
            sidebarRefreshToken = UUID()
            reloadOpenCards(moved.updatedLinks)
            status = moved.to == url ? "This note is already in that folder." : "Moved \(url.lastPathComponent) to \(folder.lastPathComponent)" + (moved.updatedLinks.isEmpty ? "." : "; updated links in \(moved.updatedLinks.count) card\(moved.updatedLinks.count == 1 ? "" : "s").")
        } catch { scheduleAutosave(); sidebarError(error) }
    }

    func trashSidebarNote(_ url: URL) {
        do {
            guard let trashed = try cardChanges.trash(url) else { return }
            if let mode = trashed.activeMode { clearDiscardedDraft(mode); history.detach(); linkRequestID = UUID() }
            for tab in linkedTabs where tab.url.standardizedFileURL == url.standardizedFileURL { closeLinkedTab(tab.id) }
            history.remove(url); sidebarRefreshToken = UUID(); status = "Moved \(url.lastPathComponent) to Trash."
        } catch { scheduleAutosave(); sidebarError(error) }
    }
}
