import SwiftUI
import AppKit

extension ContentView {
    @discardableResult func enterExposition(_ file: URL? = nil) -> Bool {
        guard let root = vaultRoot else { status = "Choose a vault before opening Exposition."; return false }
        guard isExposition || flushExistingDraft() else { return false }
        guard manuscript.enter(vault: root) else { status = manuscript.problem; return false }
        if let file, !manuscript.open(file) { status = manuscript.problem; return false }
        library.watch(folder: root.path)
        if !library.loading && library.loadedFolder != root.resolvingSymlinksInPath().standardizedFileURL.path { library.scan(folder: root.path) }
        besidePanes.focus(nil)
        showsReferences = false
        isExposition = true
        status = ""
        focusManuscript()
        return true
    }

    @discardableResult func leaveExposition() -> Bool {
        guard manuscript.flush() else { return false }
        isExposition = false
        besidePanes.focus(nil)
        return true
    }

    func focusManuscript() {
        besidePanes.focus(nil)
        DispatchQueue.main.async {
            if let view = manuscriptEditor.view { view.window?.makeFirstResponder(view) }
        }
    }

    func newManuscript() {
        guard manuscript.flush() else { return }
        manuscriptEditor.discardUndoHistory()
        manuscript.newManuscript()
        status = ""
        focusManuscript()
    }

    func toggleWritingFocus() {
        withAnimation(KasterMotion.pane) { showStack.toggle() }
        if !showStack { focusManuscript() }
    }

    func showExpositionBoard() {
        boardWindowRequest = nil
        withAnimation(KasterMotion.pane) { openResearchTab("board") }
        focusManuscript()
    }

    var expositionWorkspace: some View {
        VStack(spacing: 0) {
            HStack(spacing: 14) {
                // One button, three steps: Library and card list → card list only → just the writing.
                Button(action: cycleSidebars) { Image(systemName: sidebarCycleIcon).frame(width: 20) }
                    .buttonStyle(.borderless).foregroundStyle(.secondary)
                    .help(sidebarCycleHelp + " (⌃⌘1)")
                modePicker(labels: true)
                artifactsMenu
                Divider().frame(height: 16)
                Menu {
                    Button("New Manuscript", action: newManuscript)
                    if !manuscript.files.isEmpty { Divider() }
                    ForEach(manuscript.files, id: \.self) { file in
                        Button { openManuscriptTab(file) } label: {
                            if manuscript.file == file { Label(file.deletingPathExtension().lastPathComponent, systemImage: "checkmark") }
                            else { Text(file.deletingPathExtension().lastPathComponent) }
                        }
                    }
                    Divider()
                    Button("Show Exposition Folder in Finder") { if let folder = manuscript.folder { NSWorkspace.shared.open(folder) } }
                } label: { Label(manuscript.title, systemImage: "doc.text") }
                    .help("Choose a manuscript").accessibilityLabel("Manuscripts")
                Spacer(minLength: 4)
                Button { withAnimation(KasterMotion.pane) { showOutline.toggle() } } label: { Image(systemName: "sidebar.left") }
                    .help(showOutline ? "Hide the outline" : "Show the outline")
                Button { withAnimation(KasterMotion.pane) { showStack.toggle() } } label: { Image(systemName: "sidebar.right") }
                    .help(showStack ? "Hide the research pane" : "Show the research pane: the section's stack of cards")
                Button(action: showExpositionBoard) {
                    Label("Board", systemImage: "rectangle.split.2x1")
                }.help("Show this manuscript's board (one pile per section)")
                Menu {
                    Button("Find a Card…") { showQuickOpen = true }
                    Button("Open File Beside…", action: openFile)
                    Button("Open Board Beside", action: showExpositionBoard)
                    Divider()
                    Button("Insert Card Link…") { focusManuscript(); showNotes = true }
                    Button("Cite Zotero Source…") { focusManuscript(); showZotero = true }
                } label: { Label("References", systemImage: "books.vertical") }
                if expositionBoardOpen || !besidePanes.groups.isEmpty {
                    Button(action: toggleWritingFocus) {
                        Image(systemName: showsReferences ? "text.alignleft" : "rectangle.split.2x1")
                    }.help(showsReferences ? "Focus on manuscript" : "Show reference panes")
                    .accessibilityLabel(showsReferences ? "Focus on manuscript" : "Show reference panes")
                }
                Menu {
                    Button("Save Manuscript") { _ = manuscript.flush() }.keyboardShortcut("s")
                    Button("Save a Copy") { _ = manuscript.flush(copy: true) }
                    Divider()
                    Button("Save PDF", action: savePDFBesideCard)
                    Button("Print Manuscript…", action: printCards)
                } label: { Image(systemName: "ellipsis.circle") }.accessibilityLabel("Manuscript actions")
            }
            .menuStyle(.borderlessButton).buttonStyle(.borderless)
            .padding(.leading, 84).padding(.trailing, 14).frame(height: 40 * chromeScale)
            // Manuscripts as tabs: drag one out to write it in its own window.
            EditorTabBar(tabs: manuscriptEditorTabs, currentID: manuscript.file.map(KasterPathList.key) ?? "draft", focused: true,
                         onSelect: { tab in if let url = tab.url { openManuscriptTab(url) } },
                         onClose: { tab in if let url = tab.url { closeManuscriptTab(url) } else if let last = manuscriptTabs.last { openManuscriptTab(last) } },
                         onNew: newManuscript, newLabel: "New Manuscript",
                         onTearOff: { url, point in tearOffManuscript(url, at: point) },
                         onDropWindow: { returnTorn($0) })
            .onChange(of: manuscript.file) { file in if let file { rememberManuscriptTab(file) } }
            HStack(alignment: .top, spacing: 0) {
                // Your cards stay at hand: the same Library and card list as the card window.
                if showNotesSidebar || showLibraryPane { cardSidebar }
                expositionPanes
            }
            Divider()
            HStack(spacing: 10) {
                Text("Exposition").fontWeight(.semibold)
                Spacer()
                if !manuscript.problem.isEmpty {
                    Text(manuscript.problem).lineLimit(2)
                    Button("Save a Copy") { _ = manuscript.flush(copy: true) }.buttonStyle(.borderless)
                } else if !status.isEmpty { Text(status).lineLimit(1) }
                WritingWordCount(text: manuscript.text)
                if manuscript.saved { Label("Autosaved", systemImage: "checkmark.circle") }
            }.font(.system(size: 10 * chromeScale)).foregroundStyle(.secondary).padding(.horizontal, 12).frame(minHeight: 25 * chromeScale)
        }
    }

    // MARK: Manuscript tabs

    var manuscriptTabs: [URL] {
        guard let folder = manuscript.folder else { return [] }
        return manuscriptTabNames.split(separator: "\n").map { folder.appendingPathComponent(String($0)) }
            .filter { FileManager.default.fileExists(atPath: $0.path) }
    }

    var manuscriptEditorTabs: [EditorTab] {
        var tabs = manuscriptTabs.map { EditorTab(url: $0, title: $0.deletingPathExtension().lastPathComponent) }
        if let file = manuscript.file, !tabs.contains(where: { $0.url?.standardizedFileURL == file.standardizedFileURL }) {
            tabs.append(EditorTab(url: file, title: manuscript.title))
        }
        if manuscript.file == nil { tabs.append(EditorTab(url: nil, title: manuscript.title)) }
        return tabs
    }

    func rememberManuscriptTab(_ url: URL) {
        let name = url.lastPathComponent
        var names = manuscriptTabNames.split(separator: "\n").map(String.init)
        guard !names.contains(name) else { return }
        names.append(name)
        manuscriptTabNames = names.joined(separator: "\n")
    }

    func removeManuscriptTab(_ url: URL) {
        manuscriptTabNames = manuscriptTabNames.split(separator: "\n").map(String.init)
            .filter { $0 != url.lastPathComponent }.joined(separator: "\n")
    }

    /// Opens a manuscript in its tab (or brings its own window forward, if it's torn off).
    func openManuscriptTab(_ url: URL) {
        if let torn = tornManuscript(for: url) { bringForward(torn.id); return }
        guard manuscript.file?.standardizedFileURL != url.standardizedFileURL else { focusManuscript(); return }
        if manuscript.open(url) { manuscriptEditor.discardUndoHistory(); status = ""; rememberManuscriptTab(url); focusManuscript() }
        else { status = manuscript.problem }
    }

    /// Closes a manuscript's tab; the tab beside it opens (or a new, empty manuscript).
    func closeManuscriptTab(_ url: URL) {
        let tabs = manuscriptTabs
        let index = tabs.firstIndex { $0.standardizedFileURL == url.standardizedFileURL } ?? tabs.count
        removeManuscriptTab(url)
        guard manuscript.file?.standardizedFileURL == url.standardizedFileURL else { return }
        let remaining = manuscriptTabs
        if let next = remaining.indices.contains(max(0, index - 1)) ? remaining[max(0, index - 1)] : remaining.first {
            if manuscript.open(next) { manuscriptEditor.discardUndoHistory() }
        } else {
            guard manuscript.flush() else { return }
            manuscriptEditor.discardUndoHistory()
            manuscript.newManuscript()
        }
    }

    // MARK: Outline │ writing │ research

    private var expositionPanes: some View {
        ManuscriptPanes(manuscript: manuscript, editor: manuscriptEditor, library: library, stacks: expositionStacks, root: vaultRoot,
                        showOutline: $showOutline, showStack: $showStack, rightTab: $expositionRightTab,
                        extraTabs: ["board"] + (besidePanes.groups.isEmpty ? [] : ["cards"]),
                        followLink: followManuscriptLink,
                        openCard: { card in
                            if openLinkedTab(card.url, split: besidePanes.groups.isEmpty) { withAnimation(KasterMotion.pane) { expositionRightTab = "cards" } }
                        },
                        onStatus: { status = $0 }, onZotero: { showZotero = true }, onFocus: { besidePanes.focus(nil) },
                        onBoardTab: { if let board = expositionStacks.board?.id { boardID = board } }) { tab in
            if tab == "board", let root = vaultRoot {
                BoardView(root: root, library: library, settings: printSettings, selection: $boardID,
                          embedded: true) { _ = openInFocusedPane($0) }.id(root)
            } else {
                expositionReferencePane
            }
        }
    }

    func openResearchTab(_ tab: String) {
        expositionRightTab = tab
        if tab == "board", let board = expositionStacks.board?.id { boardID = board }
        showStack = true
    }

    @ViewBuilder private var expositionReferencePane: some View {
        VStack(spacing: 0) {
            if expositionBoardOpen {
                let boardActive = expositionBoardSelected || besidePanes.groups.isEmpty
                HStack(spacing: 12) {
                    Button("Board") { expositionBoardSelected = true; focusManuscript() }
                        .fontWeight(boardActive ? .semibold : .regular)
                    Button {
                        expositionBoardOpen = false
                        if besidePanes.groups.isEmpty { showsReferences = false; focusManuscript() }
                    } label: { Image(systemName: "xmark") }.accessibilityLabel("Close board tab")
                    if !besidePanes.groups.isEmpty {
                        Divider().frame(height: 14)
                        Button("Cards") { expositionBoardSelected = false }
                            .fontWeight(boardActive ? .regular : .semibold)
                    }
                    Spacer()
                }.buttonStyle(.plain).padding(.horizontal, 12).frame(height: 32 * chromeScale)
                Divider()
            }
            if expositionBoardOpen && (expositionBoardSelected || besidePanes.groups.isEmpty), let root = vaultRoot {
                BoardView(root: root, library: library, settings: printSettings, selection: $boardID,
                          embedded: true) { _ = openInFocusedPane($0) }.id(root)
            } else if let first = besidePanes.groups.first {
                EditorPaneRow(groups: Array(besidePanes.groups.dropFirst()),
                              focused: besidePanes.focused == first.id ? nil : besidePanes.focused,
                              focus: { besidePanes.focus($0 ?? first.id) },
                              title: { paneTitle($0 ?? first.id) },
                              main: {
                    sidePane(first).id(first.id)
                        .background(PaneClickArea { _ in besidePanes.focus(first.id) })
                }, side: sidePane)
            }
        }
    }

    /// A card opens beside the manuscript, in the cards pane (in its open tab, or a new tab).
    @discardableResult func openCardBeside(_ url: URL, fragment: String? = nil, newTab: Bool = false) -> Bool {
        let group = besidePanes.focused ?? besidePanes.groups.first?.id
        guard openLinkedTab(url, fragment: fragment, in: group, split: group == nil, replacing: group != nil && !newTab) else { return false }
        withAnimation(KasterMotion.pane) { showStack = true; expositionRightTab = "cards" }
        return true
    }

    /// [[Manuscript]] or [[Manuscript#Chapter 2]] from any card: the manuscript opens in
    /// Exposition, at that heading (with its stack beside it).
    func openManuscriptLink(_ url: URL, heading: String?) {
        guard enterExposition() else { return }
        openManuscriptTab(url)
        guard let heading else { return }
        DispatchQueue.main.async {
            guard let range = CardLinkNavigation.headingRange(heading, in: manuscript.text) else { status = "The linked heading was not found."; return }
            manuscriptEditor.selectWhenReady(range: NSRange(location: NSMaxRange(range), length: 0), text: manuscript.text)
        }
    }

    private func followManuscriptLink(_ target: CardLinkTarget) {
        switch CardLinkNavigation.resolve(target, folder: vaultRoot, currentFile: manuscript.file) {
        case .current(let fragment):
            if let range = CardLinkNavigation.headingRange(fragment, in: manuscript.text) { manuscriptEditor.reveal(range) }
        case .note(let url, let fragment):
            if url.standardizedFileURL == manuscript.file?.standardizedFileURL, let fragment {
                if let range = CardLinkNavigation.headingRange(fragment, in: manuscript.text) { manuscriptEditor.reveal(range) }
            } else if let root = vaultRoot, Exposition.contains(url, in: root) {
                openManuscriptLink(url, heading: fragment)
            } else {
                // A click shows the card in the cards pane beside the writing (in the tab open
                // there); ⌘-click opens it in a new tab, keeping that one.
                openCardBeside(url, fragment: fragment, newTab: LinkCompletionTextView.followingInNewTab)
            }
        case .external(let url): _ = NSWorkspace.shared.open(url)
        case .failure(let message): status = message
        }
    }
}
