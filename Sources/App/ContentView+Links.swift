import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Following links and side-by-side tabs

    func followLink(_ target: CardLinkTarget) {
        // A Zotero source clicked in the preview: open the cited page (matched to the PDF's page labels).
        if case .url(let raw) = target, raw.lowercased().hasPrefix("zotero://") {
            // Footnote links: book page → PDF page via the PDF's own page labels.
            if let url = ZoteroPageOpener.resolve(raw), NSWorkspace.shared.open(url) { status = "Opened in Zotero."; return }
        }
        let folderPath = CardNavigation.linkFolder(notesFolder: notesFolder, saveFolder: saveFolder, debateFile: showDebate ? fileURL : nil)
        let folder = folderPath.isEmpty ? nil : URL(fileURLWithPath: folderPath, isDirectory: true)
        let sourceFile = fileURL
        let sourceMode = cardMode
        guard sourceMode == "markdown" || sourceMode == "outline" else { return }
        let sourceText = currentDraftContents()
        let requestID = UUID(); linkRequestID = requestID
        status = "Opening link…"
        DispatchQueue.global(qos: .userInitiated).async {
            let result = CardLinkNavigation.resolve(target, folder: folder, currentFile: sourceFile)
            DispatchQueue.main.async {
                let activeFolder = CardNavigation.linkFolder(notesFolder: notesFolder, saveFolder: saveFolder, debateFile: showDebate ? fileURL : nil)
                guard requestID == linkRequestID, cardMode == sourceMode, !showDebateBrowser, fileURL == sourceFile,
                      activeFolder == folderPath else { return }
                guard Data(currentDraftContents().utf8) == Data(sourceText.utf8) else { status = "Link not opened because the card changed."; return }
                switch result {
                case .failure(let message):
                    // A link to a card that doesn't exist yet creates it (as a Quick card).
                    if case .wiki(let raw) = target, message == "The linked note was not found." { createCardFromLink(raw) }
                    else { linkError(message) }
                case .external(let url):
                    if NSWorkspace.shared.open(url) { status = "Opened link." }
                    else { linkError("Could not open this link.") }
                case .current(let fragment):
                    guard cardMode == "markdown" else { linkError("Heading links are not available in the outline editor."); return }
                    showHeading(fragment)
                case .note(let url, let fragment):
                    if sourceFile?.standardizedFileURL == url.standardizedFileURL, let fragment { showHeading(fragment) }
                    else { openLinkedTab(url, fragment: fragment) }
                }
            }
        }
    }
    func openLinkedTab(_ url: URL, fragment: String? = nil) {
        switch CardNavigation.readLinked(url, vault: notesFolder.isEmpty ? saveFolder : notesFolder, fragment: fragment) {
        case .failure(let problem): linkError(problem.message)
        case .success(let content):
            linkedTabs.removeAll(where: { $0.url.standardizedFileURL == url.standardizedFileURL })
            guard fileURL.map({ KasterPathList.key($0) }) != KasterPathList.key(url) else { status = "That card is already open in the main editor."; return }
            let tab = LinkedCardTab(url: url, content: content, savedContent: content)
            linkedTabs.append(tab); sideTab = tab.id
            status = "Opened \(tab.title) beside the current card."
        }
    }
    /// A binding to one side card that stays safe after the card is closed.
    func sideBinding(_ initial: LinkedCardTab) -> Binding<LinkedCardTab> {
        Binding(
            get: { linkedTabs.first(where: { $0.id == initial.id }) ?? initial },
            set: { updated in
                if let index = linkedTabs.firstIndex(where: { $0.id == updated.id }) { linkedTabs[index] = updated }
            })
    }
    func closeLinkedTab(_ id: UUID) {
        linkedTabs.removeAll(where: { $0.id == id })
        if selectedLinkedTab == id { selectedLinkedTab = nil }
        if sideTab == id { sideTab = linkedTabs.last?.id }
    }
    func followLinkFromTab(_ target: CardLinkTarget, source: LinkedCardTab) {
        let folderPath = CardNavigation.linkFolder(notesFolder: notesFolder, saveFolder: saveFolder)
        let folder = folderPath.isEmpty ? nil : URL(fileURLWithPath: folderPath, isDirectory: true)
        let result = CardLinkNavigation.resolve(target, folder: folder, currentFile: source.url)
        switch result {
        case .failure(let message): linkError(message)
        case .external(let url):
            if !NSWorkspace.shared.open(url) { linkError("Could not open this link.") }
        case .current(let fragment):
            if CardLinkNavigation.headingRange(fragment, in: source.content) == nil { linkError("The linked heading was not found.") }
        case .note(let url, let fragment): openLinkedTab(url, fragment: fragment)
        }
    }
    func showHeading(_ fragment: String) {
        guard let range = CardLinkNavigation.headingRange(fragment, in: text) else { linkError("The linked heading was not found."); return }
        editor.selectWhenReady(range: range, text: text)
        status = "Opened heading: \(fragment)."
    }
    func linkError(_ message: String) {
        status = message
        let alert = NSAlert(); alert.messageText = "Can't open link"; alert.informativeText = message; alert.addButton(withTitle: "OK"); alert.runModal()
    }
}
