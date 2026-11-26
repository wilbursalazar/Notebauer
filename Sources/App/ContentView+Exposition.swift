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
        showsReferences = manuscript.showsStacks
        isExposition = true
        status = ""
        focusManuscript()
        return true
    }

    @discardableResult func leaveExposition() -> Bool {
        guard manuscript.flush() else { return false }
        isExposition = false
        manuscriptEditor.onSelectionChange = nil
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
        else if besidePanes.groups.isEmpty && !expositionBoardOpen && !manuscript.showsStacks { showQuickOpen = true }
    }

    func showExpositionBoard() {
        boardWindowRequest = nil
        manuscript.showsStacks = false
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
                            if manuscript.open(file) { manuscriptEditor.discardUndoHistory(); showsReferences = manuscript.showsStacks; status = ""; focusManuscript() }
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
                Button { manuscript.showsOutline.toggle() } label: { Image(systemName: "list.bullet.indent") }.help("Toggle Outline")
                Button { manuscript.showsStacks = true; showsReferences = true; focusManuscript() } label: {
                    Label("Stacks", systemImage: "square.stack")
                }.help("Show research for the active section")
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
                if manuscript.showsStacks || expositionBoardOpen || !besidePanes.groups.isEmpty {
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
            HStack(spacing: 0) {
                if manuscript.showsOutline { expositionOutline; Divider() }
                WorkspaceSplitView(arrangement: .editorLeft,
                               editorOnly: !showsReferences || (!manuscript.showsStacks && !expositionBoardOpen && besidePanes.groups.isEmpty)) {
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
            }
            Divider()
            HStack(spacing: 10) {
                Text("Exposition").fontWeight(.semibold)
                Spacer()
                if !manuscript.problem.isEmpty {
                    Text(manuscript.problem).lineLimit(2)
                    Button("Save a Copy") { _ = manuscript.flush(copy: true) }.buttonStyle(.borderless)
                } else if !status.isEmpty { Text(status).lineLimit(1) }
                WritingWordCount(text: manuscript.publicationText)
                if manuscript.saved { Label("Autosaved", systemImage: "checkmark.circle") }
            }.font(.system(size: 10 * chromeScale)).foregroundStyle(.secondary).padding(.horizontal, 12).frame(minHeight: 25 * chromeScale)
        }
        .onAppear {
            manuscriptEditor.onSelectionChange = { offset in manuscript.selectSection(at: offset) }
        }
        .onDisappear { manuscriptEditor.onSelectionChange = nil }
    }

    private var expositionOutline: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Outline").font(.headline)
                Spacer()
                Button { addExpositionSection(childOf: nil) } label: { Image(systemName: "plus") }.help("Add Section")
            }.padding(8)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) {
                    ForEach(manuscript.sections) { section in
                        Button {
                            manuscript.selectSection(at: section.heading.location)
                            manuscript.showsStacks = true
                            showsReferences = true
                            manuscriptEditor.reveal(NSRange(location: section.heading.location, length: 0))
                        } label: {
                            HStack(spacing: 4) {
                                Text(section.title).lineLimit(2)
                                Spacer(minLength: 2)
                                if !section.stacks.isEmpty { Image(systemName: "folder").font(.caption) }
                            }.padding(.vertical, 5).padding(.leading, CGFloat(section.level - 1) * 10 + 6)
                                .padding(.trailing, 5)
                                .background(manuscript.activeSection == section ? Color(nsColor: NSColor.controlAccentColor.withAlphaComponent(0.14)) : Color.clear)
                        }.buttonStyle(.plain)
                        .contextMenu {
                            Button("Attach Folder…") { manuscript.selectSection(at: section.heading.location); attachExpositionFolder() }
                            Button("Rename Section…") { renameExpositionSection(section) }
                            if section.level < 6 { Button("Add Subsection…") { addExpositionSection(childOf: section) } }
                            Button("Move Earlier") { moveExpositionSection(section, earlier: true) }
                            Button("Move Later") { moveExpositionSection(section, earlier: false) }
                        }
                    }
                }
            }
            if manuscript.sections.isEmpty {
                Text("Add a section or use Markdown headings in your draft.").font(.caption).foregroundStyle(.secondary).padding(8)
            }
        }.frame(width: 180 * chromeScale)
    }

    private func applySectionEdit(_ edit: (range: NSRange, replacement: String), expected: String) -> Bool {
        let result = (expected as NSString).replacingCharacters(in: edit.range, with: edit.replacement)
        guard manuscript.text == expected,
              manuscriptEditor.replace([edit], expected: expected), manuscript.text == result else {
            status = "The manuscript changed. Try again."; return false
        }
        return true
    }

    private func addExpositionSection(childOf parent: ExpositionSection?) {
        let expected = manuscript.text
        guard let name = askForName("New Section", message: "Section title", initial: ""),
              !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              name.rangeOfCharacter(from: .newlines) == nil else { return }
        let level = parent.map { min(6, $0.level + 1) } ?? 1
        let headings = ExpositionSection.headings(in: expected)
        let source = expected as NSString
        let location = parent.flatMap { p in headings.first { $0.start > p.start && $0.level <= p.level }?.start } ?? source.length
        let newline = ExpositionSection.newline(in: expected)
        let separator = location == 0 ? "" : newline + newline
        let marker = ExpositionSection.metadata(UUID(), stacks: [])
        let addition = separator + marker + newline + String(repeating: "#", count: level) + " " + name + newline + newline
        if applySectionEdit((NSRange(location: location, length: 0), addition), expected: expected) {
            let target = location + ((separator + marker + newline) as NSString).length
            manuscript.selectSection(at: target)
            manuscriptEditor.selectWhenReady(range: NSRange(location: target, length: 0), text: manuscript.text)
        }
    }

    private func renameExpositionSection(_ section: ExpositionSection) {
        let expected = manuscript.text
        guard let name = askForName("Rename Section", message: "Section title", initial: section.title),
              !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              name.rangeOfCharacter(from: .newlines) == nil else { return }
        _ = applySectionEdit((section.heading, String(repeating: "#", count: section.level) + " " + name), expected: expected)
    }

    private func moveExpositionSection(_ section: ExpositionSection, earlier: Bool) {
        let expected = manuscript.text
        guard let edit = ExpositionSection.siblingMove(section, earlier: earlier, in: expected) else { return }
        if applySectionEdit(edit, expected: expected), let id = section.anchor,
           let moved = manuscript.sections.first(where: { $0.anchor == id }) {
            manuscript.selectSection(at: moved.heading.location)
            manuscriptEditor.selectWhenReady(range: NSRange(location: moved.heading.location, length: 0), text: manuscript.text)
        }
    }

    private func attachExpositionFolder() {
        guard let root = vaultRoot, let section = manuscript.activeSection else { status = "Add a manuscript heading first."; return }
        let expected = manuscript.text
        let file = manuscript.file
        let panel = NSOpenPanel()
        panel.title = "Attach Research Folder"
        panel.directoryURL = root
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = true
        guard panel.runModal() == .OK else { return }
        guard manuscript.text == expected, manuscript.file == file, vaultRoot == root else { status = "The manuscript changed. Try again."; return }
        let folders = Set(SidebarFolders.paths(in: root))
        let paths = panel.urls.compactMap { KasterVault.relativePath(of: $0, in: root) }
        guard paths.count == panel.urls.count, paths.allSatisfy({ folders.contains($0) }) else {
            status = "Choose folders in the current Library."; return
        }
        do {
            var ids = section.stacks
            for path in paths {
                let id = try BoardFiles.openFolder(path, in: root)
                if !ids.contains(id) { ids.append(id) }
            }
            if applySectionEdit(section.attachmentEdit(stacks: ids, in: expected), expected: expected) {
                if let heading = manuscript.sections.first(where: { $0.stacks == ids && $0.start == section.start }) {
                    manuscript.selectSection(at: heading.heading.location)
                }
                manuscript.showsStacks = true; showsReferences = true
                _ = manuscript.flush()
            }
        } catch { status = error.localizedDescription }
    }

    /// Use the card's actual citation and locator. No retyping or guessing a source.
    private func insertExpositionCitation(_ source: FootnoteSource) {
        guard let view = manuscriptEditor.view, view.string == manuscript.text else {
            status = "Place the cursor in the manuscript first."; return
        }
        let caret = NSMaxRange(view.selectedRange())
        guard !manuscript.sections.contains(where: {
            NSLocationInRange(caret, $0.heading) || ($0.marker.map { NSLocationInRange(caret, $0) } ?? false)
        }) else { status = "Place the cursor in the prose, not the heading."; return }
        let label = ZoteroFootnote.nextLabel(in: view.string)
        view.undoManager?.beginUndoGrouping()
        view.insertText("[^\(label)]", replacementRange: NSRange(location: caret, length: 0))
        let after = view.selectedRange()
        let appendix = ZoteroFootnote.appendix(label: label, citation: source.text, to: view.string)
        view.insertText(appendix, replacementRange: NSRange(location: (view.string as NSString).length, length: 0))
        view.undoManager?.endUndoGrouping()
        view.setSelectedRange(after)
        view.scrollRangeToVisible(after)
        focusManuscript()
        status = "Footnote \(label) added."
    }

    private func detachExpositionStack(_ id: UUID) {
        guard let section = manuscript.activeSection else { return }
        let expected = manuscript.text
        if applySectionEdit(section.attachmentEdit(stacks: section.stacks.filter { $0 != id }, in: expected), expected: expected) {
            _ = manuscript.flush()
        }
    }

    @ViewBuilder private var expositionReferencePane: some View {
        VStack(spacing: 0) {
            if manuscript.showsStacks, let root = vaultRoot {
                HStack(spacing: 12) {
                    Text("Stacks").fontWeight(.semibold)
                    if expositionBoardOpen { Button("Board") { manuscript.showsStacks = false; expositionBoardSelected = true } }
                    if !besidePanes.groups.isEmpty { Button("Cards") { manuscript.showsStacks = false; expositionBoardSelected = false } }
                    Spacer()
                }.buttonStyle(.plain).padding(.horizontal, 12).frame(height: 32 * chromeScale)
                Divider()
                if let section = manuscript.activeSection {
                    ExpositionStacksView(root: root, library: library, settings: printSettings, ids: section.stacks,
                                         attach: attachExpositionFolder, detach: detachExpositionStack,
                                         open: { card in
                                             if openInFocusedPane(card.url) { manuscript.showsStacks = false; expositionBoardSelected = false }
                                         }, insertLink: { card in
                                             focusManuscript(); manuscriptEditor.insert(CardifyNote(path: card.path).wikiLink)
                                         }, cite: insertExpositionCitation).id(root)
                } else {
                    Text("Add a Markdown heading to associate research.").foregroundStyle(.secondary).padding()
                }
            } else {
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
