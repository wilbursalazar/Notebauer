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
        showsReferences.toggle()
        if !showsReferences { focusManuscript() }
        else if besidePanes.groups.isEmpty && !expositionBoardOpen { showQuickOpen = true }
    }

    func showExpositionBoard() {
        boardWindowRequest = nil
        expositionBoardOpen = true
        expositionBoardSelected = true
        showsReferences = true
        focusManuscript()
    }

    var expositionWorkspace: some View {
        VStack(spacing: 0) {
            HStack(spacing: 14) {
                artifactsMenu
                Divider().frame(height: 16)
                Menu {
                    Button("New Manuscript", action: newManuscript)
                    if !manuscript.files.isEmpty { Divider() }
                    ForEach(manuscript.files, id: \.self) { file in
                        Button {
                            if manuscript.open(file) { manuscriptEditor.discardUndoHistory(); status = ""; focusManuscript() }
                        } label: {
                            if manuscript.file == file { Label(file.deletingPathExtension().lastPathComponent, systemImage: "checkmark") }
                            else { Text(file.deletingPathExtension().lastPathComponent) }
                        }
                    }
                    Divider()
                    Button("Show Exposition Folder in Finder") { if let folder = manuscript.folder { NSWorkspace.shared.open(folder) } }
                } label: { Label(manuscript.title, systemImage: "doc.text") }
                    .help("Choose a manuscript").accessibilityLabel("Manuscripts")
                Spacer(minLength: 4)
                Button(action: showExpositionBoard) {
                    Label("Board", systemImage: "rectangle.split.2x1")
                }.help("Show a board beside the manuscript")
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
            Divider()
            WorkspaceSplitView(arrangement: .editorLeft,
                               editorOnly: !showsReferences || (!expositionBoardOpen && besidePanes.groups.isEmpty)) {
                // Bear-like long-form writing: the column widens with the text size, so lines keep
                // the chosen length (Settings ▸ Workspaces ▸ Exposition).
                let width = (ExpositionStyle.Width(rawValue: expositionWidth) ?? .medium).points
                MarkdownEditor(text: Binding(get: { manuscript.text }, set: manuscript.edit), editor: manuscriptEditor,
                               onFollowLink: followManuscriptLink, textScale: EditorTextScale.clamped(expositionTextScale),
                               typography: ExpositionStyle.typography(face: expositionFace, spacing: expositionSpacing),
                               onZotero: { showZotero = true })
                    .frame(maxWidth: (width + 56) * EditorTextScale.clamped(expositionTextScale) * chromeScale)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(paneBackground)
                    .background(PaneClickArea { _ in besidePanes.focus(nil) })
            } preview: { expositionReferencePane }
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

    private func followManuscriptLink(_ target: CardLinkTarget) {
        switch CardLinkNavigation.resolve(target, folder: vaultRoot, currentFile: manuscript.file) {
        case .current(let fragment):
            if let range = CardLinkNavigation.headingRange(fragment, in: manuscript.text) { manuscriptEditor.reveal(range) }
        case .note(let url, let fragment):
            if url.standardizedFileURL == manuscript.file?.standardizedFileURL, let fragment {
                if let range = CardLinkNavigation.headingRange(fragment, in: manuscript.text) { manuscriptEditor.reveal(range) }
            } else { _ = openLinkedTab(url, fragment: fragment, in: besidePanes.focused) }
        case .external(let url): _ = NSWorkspace.shared.open(url)
        case .failure(let message): status = message
        }
    }
}
