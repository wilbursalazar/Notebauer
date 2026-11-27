import SwiftUI
import AppKit
import PDFKit
import CoreText

struct ResearchClip: Identifiable {
    let id = UUID()
    var header: String = ""
    var note: String = ""
    var source: String = ""
    static func from(_ url: URL) -> ResearchClip? {
        guard url.scheme == "cardifyresearch", url.host == "clip", let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        let items = components.queryItems ?? []
        func field(_ name: String) -> String { items.first { $0.name == name }?.value ?? "" }
        let source = field("source")
        guard let pageURL = URL(string: source), ["http", "https"].contains(pageURL.scheme?.lowercased() ?? ""), pageURL.host != nil else { return nil }
        return ResearchClip(header: field("title"), note: field("text"), source: source)
    }
    var markdown: String {
        let title = header.components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
        let note = note.trimmingCharacters(in: .whitespacesAndNewlines)
        let source = source.trimmingCharacters(in: .whitespacesAndNewlines)
        return "# " + (title.isEmpty ? "Research note" : title) + "\n\n" + note + "\n\nSource: " + source + "\n"
    }
}
struct ResearchEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State var clip: ResearchClip
    let onUse: (String, Bool) -> Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Research card").font(.title2.bold())
            TextField("Header", text: $clip.header)
            Text("Note").fontWeight(.medium)
            TextEditor(text: $clip.note).font(.system(size: 13)).border(Color.secondary.opacity(0.3)).frame(minHeight: 160)
            TextField("Source URL or citation", text: $clip.source)
            Text("Review the clip before adding it. Replacing the draft discards its current unsaved text.").font(.caption).foregroundStyle(.secondary)
            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                Button("Append to Draft") { if onUse(clip.markdown, true) { dismiss() } }
                Button("Replace Draft") { if onUse(clip.markdown, false) { dismiss() } }.buttonStyle(.borderedProminent).modifier(CharcoalPrimaryTint())
            }
        }.padding(22).frame(width: 560, height: 390)
    }
}

private struct EditorHeaderHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

struct LinkedCardTab: Identifiable {
    let id = UUID()
    var url: URL
    var content: String
    var savedContent: String = ""
    var title: String {
        KasterVault.displayTitle(for: url, text: content)
    }
}

struct ContentView: View {
    @AppStorage(EditorTextScale.key) private var storedZoom = 1.0
    var chromeScale: CGFloat { EditorTextScale.clamped(storedZoom) }
    /// The editor's card text. Reads are always exact; typing reaches the rest of the window
    /// after a short pause (see DraftText), so a keystroke doesn't re-lay-out everything.
    @StateObject var draftText = DraftText()
    var text: String {
        get { draftText.value }
        nonmutating set { draftText.set(newValue) }
    }
    /// For the editor: typed changes wait for a pause before views update.
    var typedText: Binding<String> { Binding(get: { draftText.value }, set: { draftText.typed($0) }) }
    /// For other editors of the same text (debates): changes show at once.
    var textBinding: Binding<String> { Binding(get: { draftText.value }, set: { draftText.set($0) }) }
    /// The orientation last chosen; a new card starts with it. Each card then keeps its own,
    /// as `orientation: portrait|landscape` in its frontmatter (see `portrait`).
    @AppStorage("portrait") var lastPortrait = false
    @AppStorage("fontSize") var fontSize = 9.0
    @AppStorage("dotGrid") var dotGrid = false
    // Read so the preview re-typesets when justification or hyphenation changes.
    @AppStorage(TextFlow.justifyKey) var justifyText = true
    @AppStorage(TextFlow.hyphenateKey) var hyphenateText = false
    @AppStorage(CardMargin.key) var cardMarginEighths = CardMargin.standard.rawValue
    @AppStorage("cardMode") var cardMode = "markdown"
    @AppStorage("habitDraft") var habitDraft = ""
    @AppStorage("todoDraft") var todoDraft = ""
    @AppStorage("outlineDraft") var outlineDraft = ""
    @State var tracker = HabitTracker()
    @State var todo = TodoList()
    @State var outline = OutlineDocument()
    @AppStorage("saveFolder") var saveFolder = ""
    @AppStorage("notesFolder") var notesFolder = ""
    @AppStorage("kasterRecentVaults") var recentVaultsStore = ""
    @AppStorage("autoTimestampID") var autoTimestampID = false
    @AppStorage("idMode") var storedIDMode = ""
    @AppStorage("timestampDateStyle") var timestampDateStyle = TimestampDateStyle.sortable.rawValue
    @AppStorage("timestampIncludeTime") var timestampIncludeTime = true
    @AppStorage("newCardWorkflow") var newCardWorkflow = WorkflowPreference.configured.rawValue
    @AppStorage("cardifyAppearance") var storedAppearance = AppearancePreference.system.rawValue
    @AppStorage("workspaceArrangement") var storedWorkspaceArrangement = WorkspaceArrangement.editorLeft.rawValue
    @AppStorage("showNotesSidebar") var showNotesSidebar = true      // the card list
    @AppStorage("kasterShowLibraryPane") var showLibraryPane = true  // smart lists, tags, folders
    @StateObject var editor = EditorState()
    /// The PDF open in the Reader (beside the card, or filling the window when expanded).
    @State var reader: ReaderModel?
    @State var readerExpanded = false
    @AppStorage("kasterShowFormatRow") var showFormatRow = true
    @AppStorage(ExpositionStyle.faceKey) var expositionFace = EditorTypography.Face.sans.rawValue
    @AppStorage(ExpositionStyle.widthKey) var expositionWidth = ExpositionStyle.Width.medium.rawValue
    @AppStorage(ExpositionStyle.spacingKey) var expositionSpacing = ExpositionStyle.Spacing.comfortable.rawValue
    @AppStorage(ExpositionStyle.textScaleKey) var expositionTextScale = 1.0
    @StateObject var manuscript = Exposition()
    @StateObject var manuscriptEditor = EditorState()
    @State var isExposition = false
    @State var showsReferences = false
    @State var expositionBoardOpen = false
    @State var expositionBoardSelected = false
    /// Exposition's outline and section stacks.
    @StateObject var expositionStacks = ExpositionStacks()
    @State var expositionCaret = 0
    @State var attachingStack = false
    @State var outlineCache = OutlineCache()
    @AppStorage("kasterExpositionOutline") var showOutline = true
    /// Manuscripts open as tabs in Exposition (file names in the Exposition folder, one per line).
    @AppStorage("kasterManuscriptTabs") var manuscriptTabNames = ""
    @AppStorage("kasterExpositionStack") var showStack = true
    /// The right pane: the section's stack, the manuscript's board, or cards opened beside.
    @State var expositionRightTab = "stack"
    /// The folder open in the card list (nil = a smart list): ⌘N makes the new card there.
    @State var sidebarFolder: String?
    @StateObject var library = LibraryStore()
    /// Held, not observed: new previews update only the views inside TypesetObserving, so a
    /// preview arriving on every keystroke doesn't rebuild the whole window.
    @State var typeset = TypesetPreview()
    @AppStorage("kasterTypesetEngine") var typesetEngine = TypesetEngine.typst.rawValue
    @AppStorage("kasterPreviewStyle") var previewStyle = PreviewStyle.card.rawValue
    @AppStorage("kasterLastPrint") var lastPrintTime = 0.0
    @AppStorage(KasterMode.newCardTypeKey) var newCardType = ""
    @AppStorage("kasterLastMode") var lastMode = KasterMode.zettel.rawValue
    @AppStorage("kasterPrintMode") var printMode = PrintColor.black.rawValue
    @AppStorage("kasterThemes") var themesEnabled = false
    /// "Print card numbers after links" (Settings → Cards); on by default.
    @AppStorage("kasterLinkNumbers") var linkNumbersOn = true
    @AppStorage("kasterThemeCorner") var themeCorner = "left"
    @AppStorage(AppearancePreference.accentKey) var accentHex = ""
    @AppStorage("kasterArtifactFolder.habits") var habitsFolder = ""
    @AppStorage("kasterArtifactFolder.todos") var todosFolder = ""
    @AppStorage("kasterArtifactFolder.debates") var debatesFolder = ""
    @State var kasterMode: KasterMode = .zettel
    @State var newCardFolder: URL?
    // Which file each editor mode had open, so a relaunch reconnects instead of treating
    // the restored draft as a brand-new card (which then collides with its own Card ID).
    @AppStorage("kasterOpenFiles") var openFilesStore = ""
    @AppStorage("kasterEditorMode") var editorMode = KasterEditorMode.live.rawValue
    @State var openTabs: [URL] = []
    @AppStorage("kasterLayoutMigrated") var kasterLayoutMigrated = false
    @State var fileURLs: [String: URL] = [:]
    @State var savedMarkdownSnapshot: String?
    @State var savedHabitSnapshot: String?
    @State var savedTodoSnapshot: String?
    @State var savedOutlineSnapshot: String?
    // Exact bytes-as-text read from disk, independent of a structured editor's canonical Markdown.
    /// Pending autosave and rename timers. Held in a box the window doesn't observe: restarting a
    /// timer at every pause in typing must not rebuild the whole window.
    final class Timers { var autosave: Task<Void, Never>?; var rename: Task<Void, Never>? }
    @State var timers = Timers()
    var autosaveTask: Task<Void, Never>? {
        get { timers.autosave }
        nonmutating set { timers.autosave = newValue }
    }
    @State var history = CardHistory()
    /// Sheets and panes showing, and what the editor tracks without drawing (ContentView+State).
    @State var panels = Panels()
    @State var books = EditorBookkeeping()
    @State var showDebate = false
    @State var linkedTabs: [LinkedCardTab] = []
    /// Cards and books pulled out into their own windows.
    @State var tornOff: [TornOffWindow] = []
    @State var tornEditors: [UUID: EditorState] = [:]
    @State var raiseTorn: UUID?
    @State var selectedLinkedTab: UUID?
    @State var besidePanes = BesidePanes()
    @State var inspectorWithPanes = false
    @State var sideEditors: [UUID: EditorState] = [:]
    @State var sidePicker: BesidePanes.Group?
    @State var research: ResearchClip?
    @State var status = "Draft saved on this Mac."
    @State var sidebarRefreshToken = UUID()
    @State var editorHeaderHeight: CGFloat = 100
    var fileURL: URL? {
        get { fileURLs[cardMode] }
        nonmutating set {
            fileURLs[cardMode] = newValue
            if newValue == nil { diskSnapshots.removeValue(forKey: cardMode); newDraftBaselines.removeValue(forKey: cardMode) }
        }
    }
    var branchSaveFolder: URL? {
        get { branchSaveFolders[cardMode] }
        nonmutating set { branchSaveFolders[cardMode] = newValue }
    }
    var card: CardDocument { CardDocument(text: text, portrait: portrait, fontSize: fontSize, dotGrid: dotGrid) }
    var idMode: IDMode { IDMode(rawValue: storedIDMode) ?? (autoTimestampID ? .timestamp : .titleOnly) }
    var outlineCard: CardDocument? {
        let source = outline.markdown
        let metadata = CardMetadata.parse(source)
        guard metadata.id != nil || !CardMetadata.hasNonemptyID(source) else { return nil }
        return CardDocument(text: outline.printMarkdown(cardID: metadata.id), portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
    }
    var activePDF: Data? {
        if cardMode == "habits" { return tracker.pdf(portrait: portrait, dotGrid: dotGrid, fontSize: fontSize) }
        if cardMode == "todos" { return CardDocument(text: todo.printMarkdown, portrait: portrait, fontSize: fontSize, dotGrid: dotGrid).pdf() }
        if cardMode == "outline" { return outlineCard?.pdf() }
        return card.pdf()
    }
    var previewPDF: Data? {
        if cardMode == "markdown" { return card.pdf(includeLinks: true) }
        if cardMode == "outline" { return outlineCard?.pdf(includeLinks: true) }
        return activePDF
    }
    var previewRevision: PDFPreviewRevision {
        PDFPreviewRevision(mode: cardMode, content: cardMode == "habits" ? tracker.markdown : cardMode == "todos" ? todo.printMarkdown : cardMode == "outline" ? outline.markdown : text, portrait: portrait, fontSize: fontSize, dotGrid: dotGrid, filePath: fileURL?.standardizedFileURL.path)
    }
    var activeLinkedTab: LinkedCardTab? {
        guard var tab = linkedTabs.first(where: { $0.id == selectedLinkedTab }) else { return nil }
        tab.content = sideContent(tab)
        return tab
    }
    var currentCardTitle: String {
        let title = cardMode == "habits" ? tracker.title : cardMode == "todos" ? todo.title : cardMode == "outline" ? outline.title : KasterVault.displayTitle(for: fileURL, text: text)
        return title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? (fileURL?.deletingPathExtension().lastPathComponent ?? "Untitled card") : title
    }
    var titlePlaceholder: String {
        guard showDebate else { return "Title" }
        switch DebateNotes.parse(text).role {
        case .project: return "Resolution question"
        case .aff: return "AFF point title"
        case .def: return "DEF point title"
        case .evidence: return "Evidence title"
        case .objection: return "Objection title"
        case .argument: return "Argument title"
        case .reply: return "Reply title"
        case nil: return "Title"
        }
    }
    func setTracker(_ value: HabitTracker) {
        tracker = value
        if let data = try? JSONEncoder().encode(value), let encoded = String(data: data, encoding: .utf8) { habitDraft = encoded }
    }
    func setTodo(_ value: TodoList) {
        todo = value
        if let data = try? JSONEncoder().encode(value), let encoded = String(data: data, encoding: .utf8) { todoDraft = encoded }
    }
    func setOutline(_ value: OutlineDocument) {
        outline = value
        if let data = try? JSONEncoder().encode(value), let encoded = String(data: data, encoding: .utf8) { outlineDraft = encoded }
    }
    func switchMode(to mode: String) {
        guard mode != cardMode else { return }
        var discarded: [String] = []
        guard confirmReplaceDrafts([cardMode], discarded: &discarded) else { return }
        for discardedMode in discarded { clearDiscardedDraft(discardedMode) }
        cardMode = mode
        if let fileURL { history.visit(fileURL) } else { history.detach() }
    }
    /// The Library and card list: beside the cards, and beside a manuscript in Exposition (so cards
    /// are always at hand to drag into a section or open beside the writing).
    var cardSidebar: some View {
            CardSidebar(store: library, currentURL: focusedSideCard?.url ?? fileURL, openURLs: Array(fileURLs.values),
                        draftTitle: focusedSideCard.map { KasterVault.displayTitle(for: $0.url, text: sideContent($0)) } ?? currentCardTitle,
                        draftID: focusedSideCard.map { CardMetadata.parse(sideContent($0)).id } ?? (cardMode == "markdown" ? CardMetadata.parse(text).id : cardMode == "outline" ? CardMetadata.parse(outline.markdown).id : nil),
                        notesFolder: notesFolder, saveFolder: saveFolder,
                        refreshToken: sidebarRefreshToken, onOpen: { url in
                            let folder = notesFolder.isEmpty ? saveFolder : notesFolder
                            guard !folder.isEmpty else { status = "Choose a notes folder before opening a sidebar note."; return false }
                            let root = URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
                            guard CardGraph.canOpen(url, in: root) else { return false }
                // Writing a manuscript: a card opens beside it, in the cards pane.
                if isExposition { return openCardBeside(url) }
                return openInFocusedPane(url, validating: { CardGraph.canOpen(url, in: root) })
                        }, onOpenParallel: { url in openLinkedTab(url, in: besidePanes.focused, split: true) }, onReveal: revealSidebarNote, onDuplicate: duplicateSidebarNote,
                        onRename: renameSidebarNote, onTrash: trashSidebarNote,
                        onCopyPath: copySidebarPath, onMove: { url, destination in moveSidebarItem(url, to: destination) },
                        onImport: { urls, destination in importDroppedFiles(urls, into: destination) }, onNew: newDefaultCard, onChooseFolder: chooseNotesFolder,
                        onSettings: { showSettings = true },
                        onPrint: { urls, label in printBatch(urls, label: label) },
                        lastPrint: Date(timeIntervalSince1970: lastPrintTime),
                        onNewFolder: createFolder, onRenameFolder: renameFolder,
                        onNewCardIn: newCardHere, onNewFolderInFinder: makeFolderInFinder, onReorder: saveManualOrder,
                        onOpenFolderBoard: openFolderBoard, onOpenBoards: { openBoards($0) }, onOpenRegister: { showRegister = true }, onOpenBibliography: { showBibliography = true },
                        onAddToRegister: { url in addToIndex(url) }, onOpenPDF: { openVaultReader($0) }, onLinkPDF: { linkReadableInCard($0) }, onRenamePDF: { renameReadable($0) }, onAddPDF: { chooseReadablesToAdd() }, onFolderChange: { sidebarFolder = $0 },
                        showLibrary: showLibraryPane, showList: showNotesSidebar,
                    onTag: { urls, theme in setTheme(theme, on: urls) })
    }

    private var cardWorkspace: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                // One button, three steps: Library and card list → card list only → just the writing.
                Button(action: cycleSidebars) { Image(systemName: sidebarCycleIcon).frame(width: 20) }
                    .buttonStyle(.borderless).foregroundStyle(.secondary)
                    .help(sidebarCycleHelp + " (⌃⌘1)")
                    .accessibilityLabel(sidebarCycleHelp)
                Text("Kaster").font(.system(size: 15 * chromeScale, weight: .semibold))
                    .foregroundColor(AppearancePreference.foreground(for: storedAppearance))
                HStack(spacing: 4) {
                    Button { navigateHistory(back: true) } label: { Image(systemName: "chevron.left") }
                        .help("Back to the previous card").keyboardShortcut("[", modifiers: .command).disabled(history.backTarget == nil)
                    Button { navigateHistory(back: false) } label: { Image(systemName: "chevron.right") }
                        .help("Forward to the next visited card").keyboardShortcut("]", modifiers: .command).disabled(history.forwardTarget == nil)
                }
                Spacer(minLength: 8)
                Button { showLibrary = true } label: { Image(systemName: "magnifyingglass") }
                    .help("Library: search every card and insert links")
                Menu {
                    Button("Named Boards…") { boardWindowRequest = UUID() }.disabled(vaultRoot == nil)
                    Button("Numbered Tree…") { showTree = true }
                    Divider()
                    ForEach(WorkspaceArrangement.allCases) { choice in
                        Button {
                            storedWorkspaceArrangement = choice.rawValue
                        } label: {
                            if WorkspaceArrangement.stored(storedWorkspaceArrangement) == choice {
                                Label(choice.title, systemImage: "checkmark")
                            } else {
                                Text(choice.title)
                            }
                        }
                    }
                    Divider()
                    Toggle("Show Library (⌃⌘1)", isOn: $showLibraryPane)
                    Toggle("Show Card List (⌃⌘2)", isOn: $showNotesSidebar)
                } label: { Image(systemName: "rectangle.split.3x1") }
                    .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Layout")
                Menu {
                    Button("Insert or Edit Diagram…", action: editDiagram).disabled(cardMode != "markdown" || activeLinkedTab != nil)
                    Button("New Card", action: newDefaultCard)
                    Button("Open Markdown…", action: openFile)
                    Button("Research Clipper…") { research = ResearchClip() }
                    Button("Mark as Index Card") { markIndexCard() }.disabled(cardMode != "markdown")
                    Button("Index…") { showRegister = true }.disabled(vaultRoot == nil)
                    Button("Add This Card to Index…") { if let url = fileURL { addToIndex(url) } }.disabled(fileURL == nil || cardMode != "markdown")
                    Button("New Linked Idea from Current…") { ideaFromCurrent() }.disabled(cardMode != "markdown")
                    Button("Save As…") { _ = saveMarkdown(saveAs: true) }
                    Divider()
                    Button("Export PDF…", action: exportPDF)
                    Button("Print Cards Changed Since Last Print…") { printBatch(unprintedCardURLs(), label: "changed since your last print") }
                        .disabled(notesFolder.isEmpty && saveFolder.isEmpty)
                    Divider()
                    Button("Choose Save Folder…", action: chooseFolder)
                    Button("Choose Notes Folder…", action: chooseNotesFolder)
                    Button("Organize Vault into Kaster Folders…") { if flushExistingDraft() { showMigration = true } }.disabled(vaultRoot == nil)
                    Divider()
                    Button("Settings…") { showSettings = true }
                } label: { Image(systemName: "ellipsis.circle") }
                    .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("File")
                Button { _ = saveMarkdown() } label: { EmptyView() }.keyboardShortcut("s").frame(width: 0, height: 0).opacity(0).accessibilityHidden(true)
                Picker("Print colors", selection: $printMode) {
                    ForEach(PrintColor.allCases) { mode in
                        Label(mode.title, systemImage: mode == .black ? "circle.lefthalf.filled" : "paintpalette").tag(mode.rawValue)
                    }
                }
                .pickerStyle(.menu).labelsHidden().fixedSize()
                .help("Black only: pure black ink for everything, images in grayscale. Color: black text, purple links, color images. The preview shows what will print.")
                Button(action: savePDFBesideCard) { Label("Save PDF", systemImage: "square.and.arrow.down").labelStyle(.titleAndIcon) }
                    .fixedSize().help("Save a PDF of this card next to its Markdown file")
                printButton
            }
            .buttonStyle(.borderless)
            .font(.system(size: 14 * chromeScale))
            .padding(.leading, 84).padding(.trailing, 16 * chromeScale).frame(height: 40 * chromeScale)
            Divider().overlay(alignment: .bottom) {
                if let focus = AppearancePreference.focusAccent(for: storedAppearance, mode: showDebate && cardMode == "markdown" ? "debate" : cardMode) {
                    Rectangle().fill(focus.opacity(0.75)).frame(height: 2)
                }
            }
            HStack(alignment: .top, spacing: 0) {
                if showNotesSidebar || showLibraryPane {
                    cardSidebar
                }
                VStack(spacing: 0) {
                sharedRibbon
                Divider()
                WorkspaceSplitView(arrangement: WorkspaceArrangement.stored(storedWorkspaceArrangement),
                                   editorOnly: !besidePanes.groups.isEmpty && !inspectorWithPanes, editor: {
                EditorPaneRow(groups: besidePanes.groups, focused: besidePanes.focused, focus: { id in
                    if besidePanes.focused != id { besidePanes.focus(id) }
                }, title: paneTitle, main: {
                VStack(spacing: 0) {
                DraftObserving(typing: draftText.typing) {
                EditorTabBar(tabs: editorTabs, currentID: fileURL.map(KasterPathList.key) ?? "draft",
                             focused: besidePanes.focused == nil,
                             onSelect: { tab in
                                 besidePanes.focus(nil)
                                 if let url = tab.url, tab.id != fileURL.map(KasterPathList.key) { _ = loadFile(url) }
                             },
                             onClose: closeTab, onNew: newCard,
                             onBeside: { openLinkedTab($0, split: true, fromTab: true) },
                             onInspector: besidePanes.groups.isEmpty ? nil : { inspectorWithPanes.toggle() },
                             onTearOff: { url, point in tearOffMainTab(url, at: point) },
                             onDropWindow: { returnTorn($0) })
                }
                GeometryReader { editorGeometry in
                VStack(alignment: .leading) {
                    if cardMode == "markdown" && showDebate {
                    ScrollView(.vertical) {
                    VStack(alignment: .leading) {
                        DebatePanel(text: textBinding, showBrowser: $panels.debateBrowser, currentURL: fileURL, onOpen: { url in loadFile(url) }, onNew: { draft, parent in
                            guard confirmReplaceDraft() else { return false }
                            let info = DebateNotes.parse(draft)
                            var prepared = draft
                            if let parent = parent {
                                guard CardGraph.canOpen(parent.url, in: parent.root),
                                      let latest = try? String(contentsOf: parent.url, encoding: .utf8),
                                      DebateNotes.parse(latest).valid,
                                      DebateNotes.parse(latest).role == parent.expectedRole,
                                      (!CardMetadata.hasNonemptyID(latest) || CardMetadata.parse(latest).id != nil),
                                      DebateIDs.parentID(in: latest, at: parent.url) == parent.expectedID else {
                                    status = "This parent changed. Refresh the argument map and try again."
                                    let alert = NSAlert(); alert.messageText = "Can't create this card"; alert.informativeText = status; alert.runModal()
                                    return false
                                }
                                if info.role != .aff && info.role != .def, let parentID = parent.expectedID {
                                    do {
                                        var roots = scanRoots(for: fileURL)
                                        if !roots.contains(where: { $0.resolvingSymlinksInPath().standardizedFileURL == parent.root }) { roots.append(parent.root) }
                                        let existing = try DebateIDs.existing(in: roots)
                                        guard let result = DebateIDs.prepareChild(draft, parentID: parentID, existing: existing) else {
                                            status = "Could not prepare the connected card's ID. Check its metadata."
                                            let alert = NSAlert(); alert.messageText = "Can't create this card"; alert.informativeText = status; alert.runModal()
                                            return false
                                        }
                                        prepared = result
                                    } catch {
                                        status = "Could not check debate IDs: \(error.localizedDescription)"
                                        let alert = NSAlert(); alert.messageText = "Can't create this card"; alert.informativeText = status; alert.runModal()
                                        return false
                                    }
                                }
                            }
                            if info.role == .aff || info.role == .def {
                                do {
                                    var roots = scanRoots(for: fileURL)
                                    if let root = parent?.root, !roots.contains(where: { $0.resolvingSymlinksInPath().standardizedFileURL == root }) { roots.append(root) }
                                    let existing = try DebateIDs.existing(in: roots)
                                    guard let result = DebateIDs.prepare(draft, existing: existing) else {
                                        status = "Could not prepare an AFF/DEF ID. Check the card metadata."
                                        let alert = NSAlert(); alert.messageText = "Can't create this point"; alert.informativeText = status; alert.runModal()
                                        return false
                                    }
                                    prepared = result
                                } catch {
                                    status = "Could not check debate IDs: \(error.localizedDescription)"
                                    let alert = NSAlert(); alert.messageText = "Can't create this point"; alert.informativeText = status; alert.runModal()
                                    return false
                                }
                            }
                            let folderPath = notesFolder.isEmpty ? saveFolder : notesFolder
                            let folder = folderPath.isEmpty ? fileURL?.deletingLastPathComponent() : URL(fileURLWithPath: folderPath, isDirectory: true)
                            editor.discardUndoHistory()
                            text = prepared; fileURL = nil; branchSaveFolder = folder; savedMarkdownSnapshot = nil; history.detach()
                            if idMode != .titleOnly && !ensureID() { return true }
                            status = info.role == .project ? "Enter the resolution in the title, then save." : "New debate card. Save it when ready."
                            return true
                        }, onFollowLink: followLink)
                    HStack {
                        TextField(titlePlaceholder, text: Binding(get: { NoteEditing.title(in: text) }, set: { text = NoteEditing.setTitle($0, in: text) }))
                            .textFieldStyle(.plain).font(.system(size: 17 * chromeScale, weight: .semibold)).padding(.vertical, 6)
                        Picker("ID", selection: Binding(get: { idMode }, set: { mode in
                            selectIDMode(mode)
                        })) {
                            ForEach(IDMode.allCases) { mode in Text(mode.rawValue).tag(mode) }
                        }.labelsHidden().frame(width: 110).accessibilityLabel("ID style").help("AFF and DEF points use their own IDs; connected cards inherit their parent’s ID.")
                    }
                    HStack {
                        Text("ID").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        if showDebate || idMode != .titleOnly || CardMetadata.parse(text).id != nil {
                            TextField("Card ID", text: Binding(get: { CardMetadata.parse(text).id ?? "" }, set: { id in
                                if let updated = NoteEditing.setID(id, in: text) { text = updated }
                                else { status = "Could not edit card ID in the existing metadata." }
                            })).frame(width: 145).help("Edit the card ID; existing files are not automatically renamed.")
                        }
                        Spacer()
                        if idMode != .titleOnly {
                            if idMode == .luhmann {
                                Button("Continue sequence") { relatedFromCurrent(continuation: true) }.fixedSize().help("Create the next card in this sequence")
                            }
                            Button("Branch from card") { relatedFromCurrent(continuation: false) }.fixedSize().help("Create a linked branch from the current card")
                        }
                    }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14)
                    .background(GeometryReader { proxy in
                        Color.clear.preference(key: EditorHeaderHeightKey.self, value: proxy.size.height)
                    })
                    }
                    .frame(height: min(editorHeaderHeight, max(0, editorGeometry.size.height - 130)))
                    .overlay(alignment: .bottomTrailing) {
                        if editorHeaderHeight > max(0, editorGeometry.size.height - 130) {
                            Text("Scroll for more controls ↓").font(.caption2).padding(4)
                                .background(.regularMaterial).allowsHitTesting(false)
                        }
                    }
                    .onPreferenceChange(EditorHeaderHeightKey.self) { editorHeaderHeight = $0 }
                    }
                    if cardMode == "habits" {
                        HabitTrackerEditor(tracker: Binding(get: { tracker }, set: { setTracker($0) })).padding(.horizontal, 14)
                    } else if cardMode == "todos" {
                        TodoListEditor(list: Binding(get: { todo }, set: { setTodo($0) })).padding(.horizontal, 14)
                    } else if cardMode == "outline" {
                        OutlineEditor(outline: Binding(get: { outline }, set: { setOutline($0) }), onRequestLink: { completion in
                            outlineLinkCompletion = completion; showOutlineNotes = true
                        }).padding(.horizontal, 14)
                    } else {
                    MarkdownEditor(text: typedText, editor: editor, onFollowLink: followLink, live: (KasterEditorMode(rawValue: editorMode) ?? .live) == .live,
                                   onZotero: { showZotero = true }, onEdit: { refreshTypeset() })
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
                .padding(.top, cardMode == "markdown" && !showDebate ? 0 : 8)
                }
                }
                .background(paneBackground)
                .clipped()
                }, side: sidePane)
                }, preview: {
                if let reader { readerPane(reader) } else {
                VStack(alignment: .leading, spacing: 0) {
                    if !linkedTabs.isEmpty {
                        // Which card the preview shows: the main card or one open beside it.
                        Picker("Preview card", selection: $selectedLinkedTab) {
                            Text("Current card: \(currentCardTitle)").tag(UUID?.none)
                            ForEach(linkedTabs) { tab in Text("Beside: \(tab.title)").tag(Optional(tab.id)) }
                        }
                        .pickerStyle(.menu).labelsHidden().padding(.horizontal, 12).padding(.vertical, 6)
                        Divider()
                    }
                    KasterInspector(store: library, markdown: activeLinkedTab?.content ?? currentDraftContents(),
                                    isMarkdownMode: cardMode == "markdown" || cardMode == "outline" || activeLinkedTab != nil,
                                    currentURL: activeLinkedTab?.url ?? fileURL, cardType: currentCardTypeName,
                                    onFollowLink: { target in
                                        if let linked = activeLinkedTab { followLinkFromTab(target, source: linked) } else { followLink(target) }
                                    },
                                    onOpen: { url in _ = openInFocusedPane(url) },
                                    typeset: typesetSource != nil ? typeset : nil, documentFilePath: fileURL?.path,
                                    onPrintCard: printCards, board: {
                                        if let root = vaultRoot, boardWindowRequest == nil {
                                            BoardView(root: root, library: library, settings: printSettings, selection: $boardID,
                                                      expand: { boardWindowRequest = UUID() }) { _ = openInFocusedPane($0) }.id(root)
                                        } else if vaultRoot == nil { Text("Choose a notes folder to open your boards.") }
                                        else { Button("Show Board Window") { boardWindowRequest = UUID() } }
                                    }) {
                    TypesetObserving(typeset: typeset) { _ in
                    VStack(alignment: .leading, spacing: 8) {
                    CardPreviewControls(portrait: Binding(get: { portrait }, set: { setPortrait($0) }),
                                        fontSize: $fontSize, count: pageCount)
                    let linked = activeLinkedTab
                    let previewData = currentPreviewData
                    let revision = currentPreviewRevision
                    PDFPreview(data: previewData, revision: revision, onFollowLink: { target in
                        if let linked { followLinkFromTab(target, source: linked) }
                        else { followLink(target) }
                    })
                        .border(Color.secondary.opacity(0.2)).help("Click an underlined link to open it.")
                        .allowsHitTesting(previewData != nil)
                        .overlay(alignment: .top) {
                            if typesetSource != nil, let problem = typeset.error {
                                Label(problem, systemImage: "exclamationmark.triangle")
                                    .font(.caption).lineLimit(3).padding(8).frame(maxWidth: .infinity, alignment: .leading)
                                    .background(.regularMaterial).allowsHitTesting(false)
                            } else if previewData == nil {
                                Text("Preview unavailable; the last valid card may be shown. Check the card before printing.")
                                    .font(.caption).padding(8).frame(maxWidth: .infinity)
                                    .background(.regularMaterial).allowsHitTesting(false)
                            }
                        }
                    }
                    }
                    }
                }
                .background(paneBackground)
                .frame(maxWidth: .infinity)
                }
                })
                }
            }.frame(maxWidth: .infinity, maxHeight: .infinity)
            // The Reading workspace: the PDF fills the writing area, with the cards made from it.
            .overlay { if let reader, readerExpanded { readingWorkspace(reader) } }
            Divider()
            DraftObserving(typing: draftText.typing) {
            KasterStatusBar(location: statusLocation, contents: currentDraftContents(), status: status, autosaved: isAutosaved,
                            recentVaults: recentVaults, currentVault: notesFolder,
                            onSwitchVault: { switchVault(to: $0) }, onChooseVault: chooseNotesFolder,
                            onOpenVault: vaultRoot.map { root in { _ = NSWorkspace.shared.open(root) } })
            }
        }
    }
    var body: some View {
        VStack(spacing: 0) {
            if isExposition { expositionWorkspace } else { cardWorkspace }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in draftText.flush(); _ = manuscript.flush() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            if isExposition { manuscript.refresh() }
        }
        .modifier(WorkspaceZoom(showLibrary: showLibraryPane, showFiles: showNotesSidebar))
        .ignoresSafeArea(.container, edges: .top)
        .frame(minWidth: 1080, minHeight: 620)
        .background(AppearancePreference.backdrop(for: storedAppearance))
        .accentColor(windowAccent)
        .tint(windowAccent)
        .preferredColorScheme(AppearancePreference.colorScheme(for: storedAppearance))
        .onAppear {
            if storedIDMode.isEmpty { storedIDMode = (autoTimestampID ? IDMode.timestamp : IDMode.titleOnly).rawValue }
            ensureDefaultVault()
            recoverInterruptedChanges()
            // Files dropped on the card text: notes and attachments from Finder move in; cards from
            // the sidebar become [[links]].
            editor.dropFiles = { urls, index in importDroppedFiles(urls, into: nil, linkNotes: true, at: index) }
            reattachOpenFiles()
            rememberTab(fileURL)
            refreshTypeset()
            kasterMode = fileURL == nil ? KasterMode.stored(lastMode) : KasterMode.infer(url: fileURL, root: vaultRoot, text: text)
            if !kasterLayoutMigrated { storedWorkspaceArrangement = WorkspaceArrangement.editorLeft.rawValue; showNotesSidebar = true; kasterLayoutMigrated = true }
            // Diagnostics only (screenshots): KASTER_OPEN_WORKSPACE=habits|todos|debates opens that workspace.
            if let name = ProcessInfo.processInfo.environment["KASTER_OPEN_WORKSPACE"], let artifact = KasterArtifact(rawValue: name) {
                DispatchQueue.main.async { openArtifact(artifact) }
            }
            if let data = habitDraft.data(using: .utf8), let saved = try? JSONDecoder().decode(HabitTracker.self, from: data) { tracker = saved }
            if let data = todoDraft.data(using: .utf8), let saved = try? JSONDecoder().decode(TodoList.self, from: data) { todo = saved }
            runTypingBenchmarkIfRequested()
            runClickProbeIfRequested()
            if let data = outlineDraft.data(using: .utf8), let saved = try? JSONDecoder().decode(OutlineDocument.self, from: data) { outline = saved }
        }
        .onChange(of: text) { _ in if cardMode == "markdown" { scheduleAutosave() } }
        // Typing doesn't redraw the window (see DraftText), so autosave listens for pauses directly.
        .onReceive(draftText.typing.$revision.dropFirst()) { _ in if cardMode == "markdown" { scheduleAutosave() } }
        // Files changed outside Kaster: show the new text in any open card you haven't edited.
        .onChange(of: library.externalChange?.id) { _ in if let files = library.externalChange?.files { reloadOpenCards(files); if isExposition { manuscript.refresh() } } }
        .onChange(of: library.generation) { _ in repairDuplicateUIDs() }
        .onChange(of: fileURL) { url in
            rememberOpenFile(url)
            rememberTab(url)
            if url != nil { newCardFolder = nil }
            if let url, cardMode == "markdown" {
                kasterMode = KasterMode.infer(url: url, root: vaultRoot, text: text)
                storedIDMode = kasterMode.idMode.rawValue
            }
        }
        .onChange(of: typesetRequest) { typeset.update($0) }
        .onChange(of: habitDraft) { _ in if cardMode == "habits" { scheduleAutosave() } }
        .onChange(of: todoDraft) { _ in if cardMode == "todos" { scheduleAutosave() } }
        .onChange(of: outlineDraft) { _ in if cardMode == "outline" { scheduleAutosave() } }
        .onDisappear {
            _ = manuscript.flush()
            for tab in linkedTabs { _ = flushSide(tab.id) }
            _ = flushExistingDraft(automatic: true)
        }
        .onReceive(EditorWindowCoordinator.shared.$pendingURL) { incomingURL in
            guard let url = incomingURL else { return }
            if let clip = ResearchClip.from(url) { research = clip }
            else { status = "Could not open that clip." }
            // Published values are delivered before assignment completes.
            DispatchQueue.main.async {
                if EditorWindowCoordinator.shared.pendingURL == url {
                    EditorWindowCoordinator.shared.pendingURL = nil
                }
            }
        }
        .sheet(item: $research) { clip in
            ResearchEditor(clip: clip) { content, append in
                useResearch(content, append: append)
            }
        }
        .sheet(item: $sidePicker) { group in
            QuickOpenView(cards: library.index.cards, onOpen: { url in openLinkedTab(url, in: group.id) })
        }
        .sheet(isPresented: $panels.quickOpen) {
            QuickOpenView(cards: library.index.cards, onOpen: { url in _ = openInFocusedPane(url) })
        }
        .environment(\.kasterWindowAccent, windowAccent)
        .environment(\.cardTitleTable, .init(generation: library.generation, table: library.index.linkNumbers, titles: library.index.linkTitles))
        .focusedSceneValue(\.kasterActions, menuActions)
        .sheet(isPresented: $panels.notes) {
            NotePicker { link in ribbonEditor.insert(link); status = "Note link inserted." }
        }
        .sheet(isPresented: $panels.outlineNotes, onDismiss: { outlineLinkCompletion = nil }) {
            NotePicker { link in let completion = outlineLinkCompletion; outlineLinkCompletion = nil; completion?(link); status = "Note link inserted." }
        }
        .sheet(isPresented: $panels.library) {
            CardLibrary(currentURL: isExposition ? manuscript.file : fileURL, allowInsert: isExposition || cardMode == "markdown", onOpen: { url in openInFocusedPane(url) }, onInsert: { link in ribbonEditor.insert(link); status = "Note link inserted." })
        }
        .sheet(isPresented: $panels.settings) {
            WorkflowSettings(onBeforeRestore: { flushExistingDraft() }, onRestored: {
                sidebarRefreshToken = UUID()
                if let url = fileURL, FileManager.default.fileExists(atPath: url.path) { _ = loadFile(url) }
                status = "Vault restored from a snapshot."
            })
        }
        .sheet(isPresented: $panels.migration) {
            if let root = vaultRoot {
                MigrationSheet(root: root, artifactFolders: artifactFoldersForMigration(root: root)) { moved in
                    clearAfterMigration(moved)
                }
            }
        }
        .sheet(isPresented: $panels.register) {
            IndexView(subjects: indexSubjects, index: library.index, conversion: registerConversion,
                      onOpen: { url in _ = openInFocusedPane(url) },
                      onNewSubject: newIndexSubject,
                      onPrint: printIndex,
                      onPrintSubject: { printBatch([$0.url], label: "") },
                      onConvert: convertRegister)
        }
        .sheet(isPresented: $showTree) {
            CardTreeView(library: library) { _ = openInFocusedPane($0) }
        }
        .onChange(of: vaultRoot) { _ in boardWindowRequest = nil; boardID = nil }
        .background {
            if let root = vaultRoot {
                BoardWindowPresenter(request: $boardWindowRequest) {
                    BoardView(root: root, library: library, settings: printSettings, selection: $boardID) { url in
                        if openInFocusedPane(url) { EditorWindowCoordinator.shared.showExistingWindow() }
                    }
                    .id(root).tint(windowAccent)
                    .preferredColorScheme(AppearancePreference.colorScheme(for: storedAppearance))
                    .background(AppearancePreference.backdrop(for: storedAppearance))
                }.frame(width: 0, height: 0)
            }
            TornOffWindowsPresenter(items: tornOff, title: tornTitle, content: tornContent, onClose: closedTorn, raise: raiseTorn)
                .frame(width: 0, height: 0)
        }
        .sheet(isPresented: $showDiagram) {
            DiagramEditor(diagram: initialDiagram, settings: printSettings) { block in
                guard text == diagramOriginal else { status = "The card changed. Reopen the diagram to apply your edits."; return }
                let insert = CardDiagram.at(diagramSelection.location, in: text) != nil ? block : "\n\n" + block + "\n\n"
                if !editor.replace([(diagramSelection, insert)], expected: text) {
                    text = (text as NSString).replacingCharacters(in: diagramSelection, with: insert)
                }
            }
        }
        .sheet(isPresented: $panels.zotero) {
            ZoteroPicker(onPick: { pick in insertFootnoteCitation(pick) }, onRead: { openZoteroReader($0) })
        }
        .sheet(isPresented: $panels.bibliography) {
            BibliographyView(cards: library.index.cards, onOpen: { url in _ = openInFocusedPane(url) }, onPrint: printBibliography)
        }
    }

    /// The sidebar's Boards: in Exposition, the research pane's board; otherwise the Boards window
    /// (the preview pane may be hidden, showing a reader, or set aside for side-by-side cards).
    func openBoards(_ board: UUID? = nil) {
        if let board { boardID = board }
        if isExposition { showExpositionBoard(); if let board { boardID = board }; return }
        if boardID == nil, let root = vaultRoot, let first = (try? BoardFiles.read(BoardFiles.url(root))).flatMap({ BoardFiles.available($0, in: root).first }) { boardID = first.id }
        boardWindowRequest = UUID()
    }

    func openFolderBoard(_ path: String) {
        guard let root = vaultRoot else { return }
        let folder = root.appendingPathComponent(path, isDirectory: true)
        var directory: ObjCBool = false
        guard KasterVault.relativePath(of: folder, in: root) == path,
              FileManager.default.fileExists(atPath: folder.path, isDirectory: &directory), directory.boolValue else {
            status = "This folder is no longer available."; return
        }
        do {
            boardID = try BoardFiles.openFolder(path, in: root)
            boardWindowRequest = UUID()
        } catch { status = "Could not open folder board: \(error.localizedDescription)" }
    }

    // Luhmann-style card identity, kept on one compact row above the writing area.
    @ViewBuilder func researchIDRow(labels: Bool) -> some View {
        if ribbonMode == .zettel || CardMetadata.parse(ribbonText).id != nil {
            TextField("Card ID", text: Binding(get: { CardMetadata.parse(ribbonText).id ?? "" }, set: { id in
                if let updated = NoteEditing.setID(id, in: ribbonText) { ribbonText = updated }
                else { status = "Could not edit card ID in the existing metadata." }
            })).frame(width: labels ? 120 : 80).help("Edit the card ID; existing files are not automatically renamed.")
                .accessibilityLabel("Card ID")
        }
        if ribbonMode == .zettel {
            Button { branchFromRibbon(continuation: true) } label: { if labels { Label("Continue", systemImage: "arrow.down.to.line") } else { Image(systemName: "arrow.down.to.line") } }
                .fixedSize().help("Continue: the next card at the same level (21 → 22, 21/1 → 21/2) ⌘⌥↓")
        }
        if ribbonMode == .zettel {
            Button { branchFromRibbon(continuation: false) } label: { if labels { Label("Branch", systemImage: "arrow.triangle.branch") } else { Image(systemName: "arrow.triangle.branch") } }
                .fixedSize().help("Branch: one level deeper (21 → 21/1, 21/1 → 21/1a) ⌘⌥→")
        }
    }
    /// What the File and Card menus can do in this window right now.
    @AppStorage("kasterAccentHex.habits") private var habitAccent = ""
    @AppStorage("kasterAccentHex.todos") private var todoAccent = ""
    @AppStorage("kasterAccentHex.debate") private var debateAccent = ""

    var windowAccent: Color {
        let mode = showDebate && cardMode == "markdown" ? "debate" : cardMode
        let selected: String
        switch mode {
        case "habits": selected = habitAccent
        case "todos": selected = todoAccent
        case "debate": selected = debateAccent
        default: selected = accentHex
        }
        if let (r, g, b) = AppearancePreference.rgb(hex: selected) { return Color(.sRGB, red: r, green: g, blue: b) }
        return AppearancePreference.focusAccent(for: storedAppearance, mode: mode)
            ?? AppearancePreference.palette(for: storedAppearance)?.accent ?? AppearancePreference.kasterPurple
    }

    @State private var showTree = false
    @State var boardWindowRequest: UUID?
    @State var boardID: UUID?
    @AppStorage("kasterInspectorTab") var inspectorTab = InspectorTab.preview.rawValue
    @State private var showDiagram = false
    @State private var initialDiagram = CardDiagram(.flowchart)
    @State private var diagramSelection = NSRange()
    @State private var diagramOriginal = ""

    var printSettings: BoardPrintSettings {
        BoardPrintSettings(size: fontSize, dots: dotGrid, portrait: portrait, engine: engine, color: PrintColor.stored(printMode),
                           themes: themesEnabled, themeRight: themeCorner == "right", linkNumbers: linkNumbersOn)
    }

    private func editDiagram() {
        let selection = editor.view?.selectedRange() ?? NSRange(location: (text as NSString).length,length: 0)
        let block = CardDiagram.at(selection.location, in: text)
        initialDiagram = block?.0 ?? CardDiagram(.flowchart)
        diagramSelection = block?.1 ?? selection
        diagramOriginal = text
        showDiagram = true
    }

    private func navigateTree(_ direction: CardTree.Direction) {
        guard let current = library.index.card(for: ribbonURL),
              let target = CardTree(library.index.cards(in: .zettel)).destination(from: current, direction: direction) else { return }
        _ = openInFocusedPane(target.url)
    }

    var menuActions: KasterActions {
        let writing = cardMode == "markdown" && !showDebate
        let zettel = showsCardControls && ribbonWritable && ribbonMode == .zettel
        if isExposition {
            return KasterActions(newCard: newManuscript, newItemTitle: "New Manuscript", textScaleKey: ExpositionStyle.textScaleKey, quickOpen: { showQuickOpen = true },
                                print: printCards, savePDF: savePDFBesideCard, openTree: { showTree = true },
                                openBoards: showExpositionBoard, continueCard: nil, branchCard: nil,
                                citeZotero: { showZotero = true }, linkCard: { showNotes = true },
                                toggleLibrary: { showQuickOpen = true }, toggleCardList: toggleWritingFocus)
        }
        return KasterActions(
            newCard: newDefaultCard, quickOpen: { showQuickOpen = true }, print: printCards, savePDF: savePDFBesideCard,
            navigateTree: zettel && ribbonURL != nil ? navigateTree : nil,
            openTree: { showTree = true }, openBoards: { boardWindowRequest = UUID() },
            editDiagram: writing && activeLinkedTab == nil ? editDiagram : nil,
            continueCard: zettel ? { branchFromRibbon(continuation: true) } : nil,
            branchCard: zettel ? { branchFromRibbon(continuation: false) } : nil,
            citeZotero: showsCardControls && ribbonWritable ? { showZotero = true } : nil,
            readPDF: chooseVaultPDF, readZotero: { showZotero = true },
            linkCard: showsCardControls && ribbonWritable ? { showNotes = true } : nil,
            toggleLibrary: cycleSidebars, toggleCardList: { showNotesSidebar.toggle() })
    }

}

// WindowGroup preserves macOS URL routing and reopening behavior, but the editor's
// persisted draft is shared. Only mount one editor so its file destination cannot
// diverge from a second window displaying the same draft.
