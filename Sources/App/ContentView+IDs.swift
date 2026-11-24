import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Card IDs, templates and related cards

    /// IDs already in use, for suggesting a new one. Uses the library index when it covers every
    /// folder that would be scanned; saving still checks the disk before a new ID is written.
    func knownIDs(for file: URL?) -> Set<String> { (try? knownIDs(throwingFor: file)) ?? [] }
    func knownIDs(throwingFor file: URL?) throws -> Set<String> {
        let roots = scanRoots(for: file)
        if roots.count == 1, !library.loadedFolder.isEmpty,
           roots[0].resolvingSymlinksInPath().standardizedFileURL.path == library.loadedFolder {
            return library.index.ids
        }
        return try BranchIDs.existing(in: roots)
    }
    /// Card IDs for this card: folders to check, style changes and new IDs (CardIDService).
    var cardIDs: CardIDService {
        CardIDService(notesFolder: notesFolder, saveFolder: saveFolder,
                      timestampStyle: TimestampDateStyle(rawValue: timestampDateStyle) ?? .sortable, timestampIncludeTime: timestampIncludeTime)
    }
    func scanRoots(for file: URL? = nil) -> [URL] { cardIDs.scanRoots(for: file) }
    func selectIDMode(_ mode: IDMode) {
        guard mode != idMode else { return }
        let debate = DebateNotes.parse(text)
        let isDebateCard = showDebate || debate.role != nil || debate.primary != nil || !debate.projects.isEmpty || !debate.related.isEmpty
        switch cardIDs.changeStyle(to: mode, text: text, fileURL: fileURL, isDebateCard: isDebateCard) {
        case .keepText(let message):
            storedIDMode = mode.rawValue
            if let message { status = message }
        case .refuse(let message, let alert):
            status = message
            if alert { let panel = NSAlert(); panel.messageText = "Can't check card IDs"; panel.informativeText = message; panel.runModal() }
        case .replace(let updated, let id, let confirm):
            if let confirm {
                let alert = NSAlert()
                alert.messageText = confirm.message
                alert.informativeText = confirm.details(style: mode)
                alert.addButton(withTitle: "Replace ID")
                alert.addButton(withTitle: "Keep Current ID")
                guard alert.runModal() == .alertFirstButtonReturn else {
                    status = "Kept the current card ID and ID style."
                    return
                }
            }
            text = updated; storedIDMode = mode.rawValue
            status = "\(mode.rawValue) ID added: \(id)."
        }
    }
    @discardableResult func ensureID() -> Bool {
        switch cardIDs.ensureID(text: text, style: idMode, fileURL: fileURL) {
        case .unchanged: return true
        case .added(let updated, let message): text = updated; status = message; return true
        case .failed(let message): status = message; return false
        }
    }
    func insertTemplate(_ template: InlineTemplate) {
        switchMode(to: "markdown")
        let originalLength = (text as NSString).length
        let originalOffset = editor.view?.selectedRange().location ?? originalLength
        if template == .index {
            guard let marked = IndexCardMetadata.marking(text) else { status = "Could not mark this card as an index. Check its frontmatter."; return }
            text = marked
        }
        if idMode != .titleOnly && !ensureID() { return }
        let offset = max(0, originalOffset + (text as NSString).length - originalLength)
        let result = template.inserting(in: text, at: offset)
        text = result.text; status = "\(template.rawValue) template inserted."
        DispatchQueue.main.async {
            guard let view = editor.view else { return }
            view.setSelectedRange(NSRange(location: min(result.cursor, (view.string as NSString).length), length: 0))
            view.window?.makeFirstResponder(view)
        }
    }
    func markIndexCard() {
        guard let marked = IndexCardMetadata.marking(text) else { status = "Could not mark this card as an index. Check its frontmatter."; return }
        text = marked
        status = "Marked as an index card. Save to update the library."
    }
    func ideaFromCurrent() {
        if fileURL == nil {
            let alert = NSAlert(); alert.messageText = "Save this card before creating an idea?"
            alert.informativeText = "The new idea links to the saved card."
            alert.addButton(withTitle: "Save…"); alert.addButton(withTitle: "Cancel")
            guard alert.runModal() == .alertFirstButtonReturn, saveMarkdown() else { return }
        } else if !flushExistingDraft() { return }
        guard let parentURL = fileURL else { return }
        let root = notesFolder.isEmpty ? nil : URL(fileURLWithPath: notesFolder, isDirectory: true).standardizedFileURL.path
        let path = parentURL.deletingPathExtension().standardizedFileURL.path
        let fullLink = root != nil && path.hasPrefix(root! + "/") ? String(path.dropFirst(root!.count + 1)) : parentURL.deletingPathExtension().lastPathComponent
        let link = CardifyNote.shortestLink(for: fullLink, among: library.snapshot.cards.map(\.path))
        guard CardifyNote(path: link).canLink else { status = "The saved card's filename cannot be used in an Obsidian link."; return }
        do {
            let newID: String?
            if idMode == .titleOnly { newID = nil }
            else { newID = cardIDs.newID(idMode, existing: try BranchIDs.existing(in: scanRoots(for: parentURL))) }
            editor.discardUndoHistory()
            text = CardMetadata.frontmatter(newID ?? "") + "# Idea\n\n\n\n## Related cards\n\n- [[\(link)]] — develops this card.\n"
            branchSaveFolder = parentURL.deletingLastPathComponent(); fileURL = nil; savedMarkdownSnapshot = nil; history.detach()
            status = "New idea created. Save it when ready."
        } catch { status = "Could not create an idea: \(error.localizedDescription)" }
    }
    func relatedFromCurrent(continuation: Bool) {
        if CardMetadata.parse(text).id == nil && idMode != .titleOnly && !ensureID() { return }
        guard let parentID = CardMetadata.parse(text).id ?? fileURL.flatMap({ BranchIDs.filenameID(for: $0) }) else {
            status = "Add a card ID before branching."; return
        }
        if fileURL == nil {
            let alert = NSAlert(); alert.messageText = "Save this card before branching?"
            alert.informativeText = "The new card links to the saved parent, so save your current changes first."
            alert.addButton(withTitle: "Save…"); alert.addButton(withTitle: "Cancel")
            guard alert.runModal() == .alertFirstButtonReturn, saveMarkdown() else { return }
        } else if !flushExistingDraft() { return }
        guard let parentURL = fileURL else { return }
        createRelatedDraft(parentID: parentID, parentURL: parentURL, continuation: continuation)
    }

    func branchFromRibbon(continuation: Bool) {
        guard let side = focusedSideCard else { relatedFromCurrent(continuation: continuation); return }
        guard flushSide(side.id), let saved = linkedTabs.first(where: { $0.id == side.id }) else { return }
        guard let id = CardMetadata.parse(sideContent(saved)).id ?? BranchIDs.filenameID(for: saved.url) else {
            status = "Add a card ID before branching."; return
        }
        if cardMode != "markdown" { switchMode(to: "markdown") }
        guard cardMode == "markdown", confirmReplaceDraft() else { return }
        besidePanes.focus(nil)
        createRelatedDraft(parentID: id, parentURL: saved.url, continuation: continuation)
    }

    private func createRelatedDraft(parentID: String, parentURL: URL, continuation: Bool) {
        do {
            let existing = try knownIDs(throwingFor: parentURL)
            let childID = try (continuation ? LuhmannIDs.continuation(of: parentID, existing: existing) : LuhmannIDs.branch(of: parentID, existing: existing))
            let root = notesFolder.isEmpty ? nil : URL(fileURLWithPath: notesFolder, isDirectory: true).standardizedFileURL.path
            let path = parentURL.deletingPathExtension().standardizedFileURL.path
            let fullLink = root != nil && path.hasPrefix(root! + "/") ? String(path.dropFirst(root!.count + 1)) : parentURL.deletingPathExtension().lastPathComponent
            let link = CardifyNote.shortestLink(for: fullLink, among: library.snapshot.cards.map(\.path))
            guard !link.contains(where: { "[]|#^\n\r".contains($0) }) else { status = "The parent filename cannot be used in an Obsidian link."; return }
            let relation = continuation ? "continues this card" : "branches from this card"
            editor.discardUndoHistory()
            text = KasterFrontmatter.ensuringUID(in: CardMetadata.frontmatter(childID) + "# \n\nRelated: [[\(link)]] — \(relation).\n")
            branchSaveFolder = parentURL.deletingLastPathComponent(); fileURL = nil; savedMarkdownSnapshot = nil; history.detach()
            kasterMode = .zettel; storedIDMode = IDMode.luhmann.rawValue
            newDraftBaselines["markdown"] = Data(text.utf8)
            placeCursorAfterTitleMarker()
            status = "\(continuation ? "Continuation" : "Branch") \(childID) created. The parent is unchanged."
        } catch { status = "Could not create branch: \(error.localizedDescription)" }
    }
}
