import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Following links and side-by-side tabs

    func followLink(_ target: CardLinkTarget) {
        // A card's footnote page link (or any vault PDF link) opens Kaster's Reader at the highlight.
        if case .url(let raw) = target, openReaderLink(raw) { return }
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
                case .external(let url) where url.isFileURL && ReaderLinks.isReadable(url.path):
                    openVaultReader(url)
                case .external(let url):
                    if NSWorkspace.shared.open(url) { status = "Opened link." }
                    else { linkError("Could not open this link.") }
                case .current(let fragment):
                    guard cardMode == "markdown" else { linkError("Heading links are not available in the outline editor."); return }
                    showHeading(fragment)
                case .note(let url, let fragment):
                    if sourceFile?.standardizedFileURL == url.standardizedFileURL, let fragment { showHeading(fragment) }
                    else if let root = vaultRoot, Exposition.contains(url, in: root) { openManuscriptLink(url, heading: fragment) }
                    else { openLinkedTab(url, fragment: fragment) }
                }
            }
        }
    }
    /// The title on a folded pane's spine: its selected card (nil = the main editor's card).
    func paneTitle(_ group: UUID?) -> String {
        guard let group else { return currentCardTitle }
        guard let selected = besidePanes.groups.first(where: { $0.id == group })?.selected,
              let tab = linkedTabs.first(where: { $0.id == selected }) else { return "Card" }
        return tab.title
    }
    var focusedSideCard: LinkedCardTab? {
        guard let group = besidePanes.groups.first(where: { $0.id == besidePanes.focused }) else { return nil }
        return linkedTabs.first { $0.id == group.selected }
    }

    @discardableResult func openInFocusedPane(_ url: URL, pickedFile: Bool = false,
                                               validating validate: (() -> Bool)? = nil) -> Bool {
        if let root = vaultRoot, Exposition.contains(url, in: root) {
            guard validate?() ?? true else { return false }
            return enterExposition(url)
        }
        if isExposition {
            guard validate?() ?? true else { return false }
            return openLinkedTab(url, in: besidePanes.focused, replacing: besidePanes.focused != nil, pickedFile: pickedFile)
        }
        guard let group = besidePanes.focused else { return loadFile(url, validating: validate) }
        guard validate?() ?? true else { status = "This file is no longer available."; return false }
        return openLinkedTab(url, in: group, replacing: true, pickedFile: pickedFile)
    }

    @discardableResult func openLinkedTab(_ url: URL, fragment: String? = nil, in group: UUID? = nil,
                       split: Bool = false, fromTab: Bool = false, replacing: Bool = false,
                       pickedFile: Bool = false) -> Bool {
        if let root = vaultRoot, Exposition.contains(url, in: root) { return enterExposition(url) }
        let key = KasterPathList.key(url)
        let old = besidePanes.groups.first { $0.id == group }?.selected
        if replacing, let old, let previous = linkedTabs.first(where: { $0.id == old }),
           KasterPathList.key(previous.url) != key, !flushSide(old) { return false }
        let existing = linkedTabs.first { KasterPathList.key($0.url) == key }
        let document: LinkedCardTab
        if let existing {
            if let fragment, CardLinkNavigation.headingRange(fragment, in: sideContent(existing)) == nil {
                linkError("The linked heading was not found."); return false
            }
            document = existing
        } else {
            let content: String
            if pickedFile || (fromTab && editorTabs.contains(where: { $0.id == key })) {
                do { content = try CardFiles.decodeMarkdown(Data(contentsOf: url)) }
                catch { status = "Could not open card: \(error.localizedDescription)"; return false }
            } else {
                switch CardNavigation.readLinked(url, vault: libraryFolder, fragment: fragment) {
                case .failure(let problem): linkError(problem.message); return false
                case .success(let result): content = result
                }
            }
            document = LinkedCardTab(url: url, content: content, savedContent: content)
            linkedTabs.append(document)
        }
        if isExposition { showsReferences = true; expositionBoardSelected = false }
        if !split, let target = group ?? besidePanes.groups.first?.id {
            besidePanes.select(document.id, in: target, replacing: replacing)
            if let old, !besidePanes.contains(old) { closeLinkedTab(old) }
        } else {
            if besidePanes.groups.isEmpty { inspectorWithPanes = false }
            let newGroup = besidePanes.split(document.id, after: group)
            sideEditors[newGroup] = EditorState()
        }
        status = "Opened \(document.title) beside."
        return true
    }

    func sharedMode(_ tab: LinkedCardTab) -> String? {
        fileURLs.first { KasterPathList.key($0.value) == KasterPathList.key(tab.url) }?.key
    }

    func sideContent(_ tab: LinkedCardTab) -> String {
        sharedMode(tab).map(draftContents) ?? tab.content
    }

    func setSideContent(_ value: String, id: UUID) {
        guard let i = linkedTabs.firstIndex(where: { $0.id == id }) else { return }
        if let mode = sharedMode(linkedTabs[i]) {
            guard mode == "markdown", value != text else { return }
            text = value
        } else {
            guard linkedTabs[i].content != value else { return }
            linkedTabs[i].content = value
        }
        sideSaves[id]?.cancel()
        sideSaves[id] = Task { @MainActor in
            do { try await Task.sleep(nanoseconds: 800_000_000) } catch { return }
            _ = flushSide(id)
        }
    }

    @discardableResult func flushSide(_ id: UUID) -> Bool {
        sideSaves.removeValue(forKey: id)?.cancel()
        guard let i = linkedTabs.firstIndex(where: { $0.id == id }) else { return true }
        let tab = linkedTabs[i]
        if let mode = sharedMode(tab) {
            guard mode == "markdown", text != savedMarkdownSnapshot else { return true }
            let original = cardMode
            cardMode = mode
            defer { cardMode = original }
            return saveMarkdown(automatic: true)
        }
        guard tab.content != tab.savedContent else { return true }
        let markdown = (try? OpenedCard.read(tab.url).mode) == "markdown"
        let request = CardSaveRequest(kind: "markdown", currentURL: tab.url, automatic: true,
                                      notesFolder: notesFolder, saveFolder: saveFolder, checksIDs: CardMetadata.parse(tab.content).id != nil,
                                      expectedDisk: Data(tab.savedContent.utf8), savedContent: tab.savedContent,
                                      trackCardFilename: markdown && DebateNotes.parse(tab.savedContent).role == nil)
        let prompts = SavePrompts(locate: { _ in nil }, content: { tab.content }, automatic: { _ in nil },
                                  choose: { _ in nil }, report: { _ in })
        switch CardStore().save(request, prompts: prompts).outcome {
        case .saved(_, _, let saved, _):
            linkedTabs[i].content = saved; linkedTabs[i].savedContent = saved
            library.refresh(files: [tab.url], folder: libraryFolder)
            if request.trackCardFilename { followSavedTitle(tab.url, content: saved) }
            return true
        case .unchanged: return true
        case .failed(let reason): status = reason; return false
        case .cancelled: return false
        }
    }

    func closeSide(_ id: UUID, in group: UUID) {
        guard flushSide(id) else { return }
        besidePanes.close(id, in: group)
        if !besidePanes.groups.contains(where: { $0.id == group }) { sideEditors.removeValue(forKey: group) }
        if !besidePanes.contains(id) { closeLinkedTab(id) }
    }

    func closeLinkedTab(_ id: UUID) {
        sideSaves.removeValue(forKey: id)?.cancel()
        for group in besidePanes.groups where group.tabs.contains(id) {
            besidePanes.close(id, in: group.id)
            if group.tabs.count == 1 { sideEditors.removeValue(forKey: group.id) }
        }
        linkedTabs.removeAll { $0.id == id }
        if selectedLinkedTab == id { selectedLinkedTab = nil }
    }

    @ViewBuilder func sidePane(_ group: BesidePanes.Group) -> some View {
        if let doc = linkedTabs.first(where: { $0.id == group.selected }), let paneEditor = sideEditors[group.id] {
            let docs = group.tabs.compactMap { id in linkedTabs.first { $0.id == id } }
            let tabs = docs.map { EditorTab(url: $0.url, title: KasterVault.displayTitle(for: $0.url, text: sideContent($0))) }
            let active = EditorTab(url: doc.url, title: doc.title)
            SideEditorPane(content: Binding(get: { sideContent(linkedTabs.first { $0.id == doc.id } ?? doc) },
                                            set: { setSideContent($0, id: doc.id) }),
                           tab: active, tabs: tabs, focused: besidePanes.focused == group.id, writable: sharedMode(doc).map { $0 == "markdown" } ?? true,
                           select: { tab in if let d = docs.first(where: { $0.url == tab.url }) { besidePanes.select(d.id, in: group.id) } },
                           close: { tab in if let d = docs.first(where: { $0.url == tab.url }) { closeSide(d.id, in: group.id) } },
                           add: { sidePicker = group },
                           beside: { openLinkedTab($0, in: group.id, split: true, fromTab: true) },
                           makeMain: { url in
                               if let d = docs.first(where: { $0.url == url }), (!isExposition || leaveExposition()), loadFile(url) { closeSide(d.id, in: group.id); besidePanes.focus(nil) }
                           },
                           follow: { target in followLinkFromTab(target, source: doc, group: group.id) }, editor: paneEditor,
                           tearOff: { url, point in tearOffSideTab(url, group: group.id, at: point) })
                .id(doc.id).background(paneBackground)
        }
    }

    func followLinkFromTab(_ target: CardLinkTarget, source: LinkedCardTab, group: UUID? = nil) {
        if case .url(let raw) = target, openReaderLink(raw) { return }
        let folderPath = CardNavigation.linkFolder(notesFolder: notesFolder, saveFolder: saveFolder)
        let folder = folderPath.isEmpty ? nil : URL(fileURLWithPath: folderPath, isDirectory: true)
        let result = CardLinkNavigation.resolve(target, folder: folder, currentFile: source.url)
        switch result {
        case .failure(let message): linkError(message)
        case .external(let url) where url.isFileURL && ReaderLinks.isReadable(url.path):
            openVaultReader(url)
        case .external(let url):
            if !NSWorkspace.shared.open(url) { linkError("Could not open this link.") }
        case .current(let fragment):
            if CardLinkNavigation.headingRange(fragment, in: sideContent(source)) == nil { linkError("The linked heading was not found.") }
        case .note(let url, let fragment): openLinkedTab(url, fragment: fragment, in: group)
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
