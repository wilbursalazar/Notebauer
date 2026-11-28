import SwiftUI
import AppKit

/// Pulling cards and books out of the main window into windows of their own, and putting them back.
extension ContentView {
    // MARK: Pulling out

    /// A tab from the main editor's tab bar.
    func tearOffMainTab(_ url: URL, at point: CGPoint?) {
        let key = NotebauerPathList.key(url)
        if fileURL.map(NotebauerPathList.key) == key {
            guard flushExistingDraft() else { return }
            if let current = editorTabs.first(where: { $0.url.map(NotebauerPathList.key) == key }) { closeTab(current) }
            // The main editor must have moved to another card first (it can't share one draft).
            guard fileURL.map(NotebauerPathList.key) != key else { status = "Couldn't move this card to its own window."; return }
        } else {
            openTabs.removeAll { NotebauerPathList.key($0) == key }
        }
        tearOffCard(url, at: point)
    }

    /// A tab from a pane beside the main editor.
    func tearOffSideTab(_ url: URL, group: UUID, at point: CGPoint?) {
        guard let doc = linkedTabs.first(where: { NotebauerPathList.key($0.url) == NotebauerPathList.key(url) }), flushSide(doc.id) else { return }
        besidePanes.close(doc.id, in: group)
        if !besidePanes.groups.contains(where: { $0.id == group }) { sideEditors.removeValue(forKey: group) }
        openTornCard(doc.id, at: point)
    }

    private func tearOffCard(_ url: URL, at point: CGPoint?) {
        let key = NotebauerPathList.key(url)
        if let doc = linkedTabs.first(where: { NotebauerPathList.key($0.url) == key }) {
            for group in besidePanes.groups where group.tabs.contains(doc.id) { besidePanes.close(doc.id, in: group.id) }
            openTornCard(doc.id, at: point)
            return
        }
        do {
            let content = try CardFiles.decodeMarkdown(Data(contentsOf: url))
            let doc = LinkedCardTab(url: url, content: content, savedContent: content)
            linkedTabs.append(doc)
            openTornCard(doc.id, at: point)
        } catch { status = "Could not open the card: \(error.localizedDescription)" }
    }

    private func openTornCard(_ doc: UUID, at point: CGPoint?) {
        if let existing = tornOff.first(where: { $0.cardTab == doc }) { bringForward(existing.id); return }
        let window = TornOffWindow(kind: .card(doc), origin: point)
        tornEditors[window.id] = EditorState()
        tornOff.append(window)
        status = "Moved to its own window. Drag its tab onto the tab bar to put it back."
    }

    /// The Reader beside the card (or a book) into its own window.
    func tearOffReader(_ model: ReaderModel, at point: CGPoint?) {
        if let existing = tornOff.first(where: { $0.reader === model }) { bringForward(existing.id); return }
        if reader === model { reader = nil; readerExpanded = false }
        tornOff.append(TornOffWindow(kind: .reader(model), origin: point))
    }

    /// Brings a torn-off window to the front (again, if asked twice).
    func bringForward(_ id: UUID) {
        raiseTorn = nil
        DispatchQueue.main.async { raiseTorn = id }
    }

    /// A book already open in its own window, if any (opening it again brings that window forward).
    func tornReader(for file: URL) -> TornOffWindow? {
        tornOff.first { $0.reader?.source.pdf.standardizedFileURL == file.standardizedFileURL }
    }

    /// A manuscript tab into its own window (outline, writing and stacks).
    func tearOffManuscript(_ url: URL, at point: CGPoint?) {
        guard let root = vaultRoot else { return }
        if let existing = tornOff.first(where: { $0.manuscript?.model.file?.standardizedFileURL == url.standardizedFileURL }) { bringForward(existing.id); return }
        if manuscript.file?.standardizedFileURL == url.standardizedFileURL {
            guard manuscript.flush() else { return }
            closeManuscriptTab(url)
        } else {
            removeManuscriptTab(url)
        }
        guard let torn = TornManuscript(root: root, file: url) else { status = "Couldn't open the manuscript in its own window."; return }
        tornOff.append(TornOffWindow(kind: .manuscript(torn), origin: point))
    }

    /// A manuscript already open in its own window, if any.
    func tornManuscript(for file: URL) -> TornOffWindow? {
        tornOff.first { $0.manuscript?.model.file?.standardizedFileURL == file.standardizedFileURL }
    }

    // MARK: Putting back

    func returnTorn(_ id: UUID) {
        guard let item = tornOff.first(where: { $0.id == id }) else { return }
        switch item.kind {
        case .card(let doc):
            guard let tab = linkedTabs.first(where: { $0.id == doc }), flushSide(doc) else { return }
            let url = tab.url
            dropTorn(id)
            if !besidePanes.contains(doc) { closeLinkedTab(doc) }
            besidePanes.focus(nil)
            if !isExposition || leaveExposition() { _ = loadFile(url) }
        case .reader(let model):
            dropTorn(id)
            reader = model
            readerExpanded = false
            if !besidePanes.groups.isEmpty { inspectorWithPanes = true }
        case .manuscript(let torn):
            guard torn.model.flush(), let file = torn.model.file else { return }
            dropTorn(id)
            if isExposition {
                if manuscript.open(file) { manuscriptEditor.discardUndoHistory(); rememberManuscriptTab(file) }
            } else {
                _ = enterExposition(file)
            }
        }
        EditorWindowCoordinator.shared.showExistingWindow()
    }

    /// The window was closed: save its card and let it go.
    func closedTorn(_ id: UUID) {
        guard let item = tornOff.first(where: { $0.id == id }) else { return }
        if let doc = item.cardTab {
            _ = flushSide(doc)
            if !besidePanes.contains(doc) { closeLinkedTab(doc) }
        }
        if let torn = item.manuscript { _ = torn.model.flush() }
        dropTorn(id)
    }

    private func dropTorn(_ id: UUID) {
        tornOff.removeAll { $0.id == id }
        tornEditors.removeValue(forKey: id)
    }

    // MARK: What each window shows

    func tornTitle(_ item: TornOffWindow) -> String {
        switch item.kind {
        case .card(let doc): return linkedTabs.first { $0.id == doc }.map { NotebauerVault.displayTitle(for: $0.url, text: sideContent($0)) } ?? "Card"
        case .reader(let model): return model.source.title
        case .manuscript(let torn): return torn.model.title
        }
    }

    func tornContent(_ item: TornOffWindow) -> AnyView {
        let body: AnyView
        switch item.kind {
        case .card(let doc):
            if let tab = linkedTabs.first(where: { $0.id == doc }), let editor = tornEditors[item.id] {
                body = AnyView(TornCardWindow(
                    content: Binding(get: { sideContent(linkedTabs.first { $0.id == doc } ?? tab) }, set: { setSideContent($0, id: doc) }),
                    title: NotebauerVault.displayTitle(for: tab.url, text: sideContent(tab)), windowID: item.id,
                    writable: sharedMode(tab).map { $0 == "markdown" } ?? true, editor: editor,
                    follow: { target in followLinkFromTab(target, source: tab) },
                    moveToMain: { returnTorn(item.id) }))
            } else {
                body = AnyView(Color.clear)
            }
        case .manuscript(let torn):
            body = AnyView(TornManuscriptWindow(
                torn: torn, manuscript: torn.model, library: library, root: vaultRoot, windowID: item.id,
                followLink: { target in
                    if case .note(let url, _) = CardLinkNavigation.resolve(target, folder: vaultRoot, currentFile: torn.model.file),
                       openInFocusedPane(url) { EditorWindowCoordinator.shared.showExistingWindow() }
                },
                openCard: { card in if openInFocusedPane(card.url) { EditorWindowCoordinator.shared.showExistingWindow() } },
                moveToMain: { returnTorn(item.id) }))
        case .reader(let model):
            body = AnyView(VStack(spacing: 0) {
                TornWindowHeader(title: model.source.title, systemImage: model.source.isBook ? "book.closed" : "doc.richtext",
                                 windowID: item.id, moveToMain: { returnTorn(item.id) })
                tornReaderScreen(model, window: item.id)
            })
        }
        return AnyView(body
            .tint(windowAccent)
            .preferredColorScheme(AppearancePreference.colorScheme(for: storedAppearance))
            .environment(\.notebauerWindowAccent, windowAccent)
            .environment(\.cardTitleTable, .init(generation: library.generation, table: library.index.linkNumbers, titles: library.index.linkTitles))
            .background(AppearancePreference.backdrop(for: storedAppearance)))
    }

    @ViewBuilder private func tornReaderScreen(_ model: ReaderModel, window: UUID) -> some View {
        let close = { closedTorn(window) }
        let back = { returnTorn(window) }
        if model.source.isBook {
            BookReaderView(model: model, expanded: true, toggleExpanded: back, close: close,
                           makeCard: { highlight, image in readerMakeCard(highlight, image: image, model: model) },
                           openCard: openTornReaderCard, cards: library.snapshot.cards)
        } else {
            ReaderView(model: model, expanded: true, toggleExpanded: back, close: close,
                       makeCard: { highlight, image in readerMakeCard(highlight, image: image, model: model) },
                       openCard: openTornReaderCard, cards: library.snapshot.cards)
        }
    }

    /// A card opened from a torn-off Reader opens in the main window.
    private func openTornReaderCard(_ path: String) {
        guard let root = vaultRoot else { return }
        if openInFocusedPane(root.appendingPathComponent(path + ".md")) { EditorWindowCoordinator.shared.showExistingWindow() }
    }
}
