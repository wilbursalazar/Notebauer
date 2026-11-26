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
            Divider()
            expositionPanes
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

    // MARK: Outline │ writing │ research

    /// The manuscript's outline on the left, the writing centred, and the current section's stack
    /// of cards (or the manuscript's board, or cards opened beside) on the right.
    private var expositionPanes: some View {
        let sections = outlineCache.sections(for: manuscript.text)
        let current = ManuscriptOutline.section(at: expositionCaret, in: sections)
        return GeometryReader { geometry in
            let rightWide = expositionRightTab != "stack"
            let rightWidth = rightWide ? max(360, geometry.size.width * 0.42) : 290
            HStack(spacing: 0) {
                if showOutline {
                    ExpositionOutline(sections: sections, current: current?.key, select: goToSection)
                        .frame(width: 210)
                        .transition(.move(edge: .leading).combined(with: .opacity))
                    Divider()
                }
                // Bear-like long-form writing: a centred column that widens with the text size, so
                // lines keep the chosen length (Settings ▸ Workspaces ▸ Exposition).
                let width = (ExpositionStyle.Width(rawValue: expositionWidth) ?? .medium).points
                MarkdownEditor(text: Binding(get: { manuscript.text }, set: manuscript.edit), editor: manuscriptEditor,
                               onFollowLink: followManuscriptLink, textScale: EditorTextScale.clamped(expositionTextScale),
                               typography: ExpositionStyle.typography(face: expositionFace, spacing: expositionSpacing),
                               onZotero: { showZotero = true },
                               columnWidth: width * EditorTextScale.clamped(expositionTextScale) * chromeScale)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(paneBackground)
                    .background(PaneClickArea { _ in besidePanes.focus(nil) })
                if showStack {
                    Divider()
                    researchPane(current)
                        .frame(width: rightWidth)
                        .transition(.move(edge: .trailing).combined(with: .opacity))
                }
            }
            .animation(KasterMotion.pane, value: rightWide)
        }
        .onReceive(NotificationCenter.default.publisher(for: NSTextView.didChangeSelectionNotification)) { note in
            guard let view = note.object as? NSTextView, view === manuscriptEditor.view else { return }
            let location = view.selectedRange().location
            if location != expositionCaret { expositionCaret = location }
        }
        .onChange(of: sections.map(\.key)) { _ in syncStacks() }
        .onChange(of: manuscript.file) { _ in syncStacks() }
        .onAppear { syncStacks() }
        .sheet(isPresented: $attachingStack) {
            if let current {
                ExpositionAttachSheet(section: current.title, cards: library.snapshot.cards,
                                      attached: Set(expositionStacks.cards(for: current.key, index: library.index).map(\.path))) { cards in
                    expositionStacks.attach(cards, to: current.key)
                }
            }
        }
    }

    @ViewBuilder private func researchPane(_ current: ManuscriptSection?) -> some View {
        VStack(spacing: 0) {
            let tabs = ["stack"] + ["board"] + (besidePanes.groups.isEmpty ? [] : ["cards"])
            Picker("", selection: Binding(get: { tabs.contains(expositionRightTab) ? expositionRightTab : "stack" },
                                          set: { tab in withAnimation(KasterMotion.pane) { openResearchTab(tab) } })) {
                Text("Stack").tag("stack")
                Text("Board").tag("board")
                if !besidePanes.groups.isEmpty { Text("Cards").tag("cards") }
            }
            .pickerStyle(.segmented).labelsHidden().padding(.horizontal, 10).padding(.top, 8)
            switch tabs.contains(expositionRightTab) ? expositionRightTab : "stack" {
            case "board":
                if let root = vaultRoot {
                    BoardView(root: root, library: library, settings: printSettings, selection: $boardID,
                              embedded: true) { _ = openInFocusedPane($0) }.id(root)
                }
            case "cards":
                expositionReferencePane
            default:
                ExpositionStack(section: current, cards: expositionStacks.cards(for: current?.key, index: library.index),
                                insert: insertStackCard, cite: citeStackCard,
                                open: { _ = openLinkedTab($0.url, split: besidePanes.groups.isEmpty); expositionRightTab = "cards" },
                                remove: { card in if let key = current?.key { expositionStacks.detach(card.path, from: key) } },
                                attach: { attachingStack = true },
                                drop: { urls in attachDropped(urls, to: current) })
            }
            if !expositionStacks.problem.isEmpty {
                Text(expositionStacks.problem).font(.caption).foregroundStyle(.red).padding(8)
            }
        }
    }

    func openResearchTab(_ tab: String) {
        expositionRightTab = tab
        if tab == "board", let board = expositionStacks.board?.id { boardID = board }
        showStack = true
    }

    private func syncStacks() {
        guard let root = vaultRoot else { return }
        expositionStacks.sync(root: root, manuscript: manuscript.file, title: manuscript.title,
                              sections: outlineCache.sections(for: manuscript.text))
    }

    /// Jumps to a section: the cursor goes to the end of its heading, the heading near the top.
    private func goToSection(_ section: ManuscriptSection) {
        let end = NSMaxRange(section.range)
        manuscriptEditor.reveal(NSRange(location: end, length: 0))
        expositionCaret = end
        if let view = manuscriptEditor.view, let manager = view.layoutManager, let container = view.textContainer,
           let clip = view.enclosingScrollView?.contentView {
            let glyphs = manager.glyphRange(forCharacterRange: section.range, actualCharacterRange: nil)
            let rect = manager.boundingRect(forGlyphRange: glyphs, in: container)
            let target = NSPoint(x: clip.bounds.minX, y: max(-clip.contentInsets.top, rect.minY + view.textContainerOrigin.y - 60))
            NSAnimationContext.runAnimationGroup { context in
                context.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.2
                clip.animator().setBoundsOrigin(target)
            }
            view.enclosingScrollView?.reflectScrolledClipView(clip)
        }
    }

    private func insertStackCard(_ card: LibraryCard) {
        let text = manuscript.text
        let result = ManuscriptInsertion.inserting(card: card.content, into: text, at: expositionCaret)
        if manuscriptEditor.replace(result.edits, expected: text) {
            manuscriptEditor.reveal(NSRange(location: result.caret, length: 0))
            status = "Inserted “\(card.title)”."
        }
    }

    private func citeStackCard(_ card: LibraryCard) {
        let text = manuscript.text
        let result = ManuscriptInsertion.citing(card: card.content, path: card.path, into: text, at: expositionCaret)
        if manuscriptEditor.replace(result.edits, expected: text) {
            manuscriptEditor.reveal(NSRange(location: result.caret, length: 0))
            status = "Cited “\(card.title)”."
        }
    }

    private func attachDropped(_ urls: [URL], to section: ManuscriptSection?) {
        guard let section else { return }
        let cards = urls.compactMap { library.index.card(for: $0) }
        guard !cards.isEmpty else { status = "Only cards from your notes folder can join a stack."; return }
        expositionStacks.attach(cards, to: section.key)
        status = cards.count == 1 ? "Added “\(cards[0].title)” to \(section.title)." : "Added \(cards.count) cards to \(section.title)."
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
            } else if openLinkedTab(url, fragment: fragment, in: besidePanes.focused) {
                withAnimation(KasterMotion.pane) { showStack = true; expositionRightTab = "cards" }
            }
        case .external(let url): _ = NSWorkspace.shared.open(url)
        case .failure(let message): status = message
        }
    }
}
