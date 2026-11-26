import SwiftUI
import AppKit

struct WorkflowSettings: View {
    @Environment(\.dismiss) private var dismiss
    /// Saves open edits before a restore; false stops it.
    var onBeforeRestore: () -> Bool = { true }
    /// Reloads the library and open card after a restore.
    var onRestored: () -> Void = {}
    @AppStorage(QuickCaptureHotKey.key) private var captureHotKey = QuickCaptureHotKey.controlOptionSpace.rawValue
    @State private var snapshots: [VaultSnapshots.Snapshot] = []
    @State private var snapshotMessage = ""
    @AppStorage(KasterMode.newCardTypeKey) private var newCardType = ""
    @AppStorage("dotGrid") private var dotGrid = false
    @AppStorage(BoardImages.delayKey) private var boardRefreshDelay = 0.0
    @AppStorage(TextFlow.justifyKey) private var justify = true
    @AppStorage(CardMargin.key) private var cardMargin = CardMargin.standard.rawValue
    @AppStorage(TextFlow.hyphenateKey) private var hyphenate = false
    @AppStorage(EditorTextScale.key) private var editorScale = 1.0
    @AppStorage(ZoteroStyle.key) private var zoteroStyle = ""
    @AppStorage("timestampDateStyle") private var timestampDateStyle = TimestampDateStyle.sortable.rawValue
    @AppStorage("timestampIncludeTime") private var timestampIncludeTime = true
    @AppStorage("kasterTypesetEngine") private var typesetEngine = TypesetEngine.typst.rawValue
    @AppStorage("kasterThemes") private var themesEnabled = false
    @AppStorage("kasterLinkNumbers") private var linkNumbersOn = true
    @AppStorage("kasterShowFormatRow") private var showFormatRow = true
    @AppStorage("kasterTypewriter") private var typewriter = false
    @AppStorage(HighlightCardMode.key) private var highlightCardMode = HighlightCardMode.quick.rawValue
    @AppStorage("kasterThemeCorner") private var themeCorner = "left"
    @AppStorage("kasterArtifactFolder.habits") private var habitsFolder = ""
    @AppStorage("kasterArtifactFolder.todos") private var todosFolder = ""
    @AppStorage("kasterArtifactFolder.debates") private var debatesFolder = ""

    @AppStorage("notesFolder") private var notesFolder = ""
    @AppStorage("saveFolder") private var saveFolder = ""

    private func artifactBinding(_ artifact: KasterArtifact) -> Binding<String> {
        switch artifact {
        case .habits: return $habitsFolder
        case .todos: return $todosFolder
        case .debates: return $debatesFolder
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            TabView {
                general.tabItem { Label("General", systemImage: "gearshape") }
                cards.tabItem { Label("Cards", systemImage: "rectangle.stack") }
                Form {
                    Section("Exposition") { ExpositionSettings() }
                    AccentColorSetting("Habit accent", workspace: "habits")
                    AccentColorSetting("To Do accent", workspace: "todos")
                    AccentColorSetting("Debate accent", workspace: "debate")
                }.tabItem { Label("Workspaces", systemImage: "square.grid.2x2") }
                folders.tabItem { Label("Folders", systemImage: "folder") }
            }
            HStack { Spacer(); Button("Done") { dismiss() }.keyboardShortcut(.defaultAction) }
        }
        .padding(20).frame(width: 600, height: 520)
    }

    // MARK: Tabs

    @AppStorage("kasterPreviewStyle") private var previewStyle = PreviewStyle.card.rawValue
    @AppStorage("kasterSourceLine") private var sourceLine = false

    private var general: some View {
        Form {
            Section("Appearance") {
                AppearanceSettings()
                AccentColorSetting()
                Picker("Card preview and output", selection: $previewStyle) {
                    Text("Index Card").tag("card")
                    Text("Document").tag("document")
                }
                .help("Document prints or exports the open Markdown card using your printer’s paper size. Card stacks still print on index cards.")
                Toggle("Dot grid on cards", isOn: $dotGrid)
                    .help("Show a light dot grid in the preview and on printed cards.")
                Picker("Interface zoom", selection: $editorScale) {
                    ForEach(EditorTextScale.steps, id: \.self) { step in Text(EditorTextScale.label(step)).tag(step) }
                }
                .help("Scales the Library, files, editor and workspace controls together.")
                Text("⌘+ zooms in, ⌘− zooms out, and ⌘0 restores actual size.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Quick capture") {
                Picker("Shortcut from any app", selection: $captureHotKey) {
                    ForEach(QuickCaptureHotKey.allCases) { Text($0.label.capitalized == "No Shortcut" ? "Off" : $0.label).tag($0.rawValue) }
                }
                Text("Opens a small panel over whatever you're doing: type a title and a thought, press Return, and it's saved as a Quick card. Works while Kaster is running; the Kaster icon in the menu bar does the same.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section("Zotero") {
                Picker("Insert citations as", selection: $sourceLine) {
                    Text("Footnote").tag(false)
                    Text("Source line").tag(true)
                }
                let styles = ZoteroStyle.installed()
                Picker("Citation style", selection: Binding(get: { ZoteroStyle.current(stored: zoteroStyle, installed: styles) }, set: { zoteroStyle = $0 })) {
                    ForEach(styles) { style in Text(style.title).tag(style.id) }
                    if styles.isEmpty { Text("Chicago Manual of Style (notes)").tag("chicago-notes-bibliography") }
                }
                Text("Research cards cite Zotero sources inline in this style, from the styles installed in Zotero. Changing it applies to sources you add from now on.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section("Text on cards") {
                Picker("Margins", selection: $cardMargin) {
                    ForEach(CardMargin.allCases) { Text($0.title).tag($0.rawValue) }
                }
                .help("The white edge around each printed card. Narrower margins fit more text on a card.")
                Toggle("Justify text", isOn: $justify)
                    .help("Even left and right edges. Spacing adjusts very slightly so lines stay even without wide gaps.")
                Toggle("Hyphenate words", isOn: $hyphenate)
                    .help("Split long words across lines with a hyphen.")
                Text(justify
                     ? (hyphenate ? "Lines are justified, and long words may break with a hyphen." : "Lines are justified, and words are never split.")
                     : (hyphenate ? "Ragged right; long words may break with a hyphen." : "Ragged right; words are never split."))
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Typesetting") {
                Picker("Engine", selection: $typesetEngine) {
                    ForEach(TypesetEngine.allCases) { engine in
                        Text(engine.title + (KasterTypesetter.isAvailable(engine) ? "" : " — not installed")).tag(engine.rawValue)
                    }
                }
                Text(TypesetEngine.stored(typesetEngine) == .typst
                     ? "Previews and printed cards are typeset by Typst, built into Kaster. Write tables with | pipes | and math as $x^2$ or $$…$$."
                     : "Uses your installed Pandoc and XeLaTeX (MacTeX). Slower to preview; same Markdown and $math$ syntax.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .formStyle(.grouped)
    }

    private var cards: some View {
        Form {
            Section("Card types") {
                Picker("New card type (⌘N)", selection: $newCardType) {
                    Text("Last used").tag("")
                    ForEach(KasterMode.creatable) { mode in Text(mode.title).tag(mode.rawValue) }
                }
            }
            Section {
                Toggle("Show formatting row above the editor", isOn: $showFormatRow)
                Toggle("Typewriter mode: keep the line you're typing centred", isOn: $typewriter)
            } header: { Text("Editor") } footer: {
                Text("Bold, headings, links and the rest are also in the selection toolbar and keyboard shortcuts. Card type, Continue/Branch and sources stay either way.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section {
                SelectionToolbarSettings()
            } header: { Text("Selection toolbar") } footer: {
                Text("The bar that appears over selected text. Every format here prints on cards: superscript, subscript, small caps and underline use Typst (the default engine).")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section {
                Picker("Cards from highlights", selection: $highlightCardMode) {
                    ForEach(HighlightCardMode.allCases) { Text($0.title).tag($0.rawValue) }
                }
            } header: { Text("Reader") } footer: {
                Text("What ⌘E makes from a highlight in the Reader. Every card quotes the passage with a footnote citation and page that links back to the highlight. Numbered cards branch under a card you pick once per PDF.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section("Links") {
                Toggle("Print card numbers after links", isOn: $linkNumbersOn)
                Text("A link to a numbered card prints its number after the link text, as in “Fixed addresses (1/1)”. The number is read from the linked card, so renumbering updates every link.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section("Boards") {
                Picker("Redraw changed cards", selection: $boardRefreshDelay) {
                    Text("Only when I press Refresh (⌘R)").tag(0.0)
                    Text("After 3 seconds without typing").tag(3.0)
                    Text("After 5 seconds without typing").tag(5.0)
                    Text("After 10 seconds without typing").tag(10.0)
                    Text("After 30 seconds without typing").tag(30.0)
                }
                Text("Boards keep each card's drawing, so they never slow writing down. A card you edit is marked Changed; Refresh (⌘R) redraws changed cards.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section("Themes") {
                Toggle("Themes", isOn: $themesEnabled)
                Picker("Theme corner", selection: $themeCorner) {
                    Text("Top left").tag("left")
                    Text("Top right, with the number").tag("right")
                }
                .disabled(!themesEnabled)
                Text("Each card's first #tag becomes its theme, printed in the chosen corner, with a Themes list in the sidebar to gather, reorder and print a theme's cards.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .formStyle(.grouped)
    }

    private var folders: some View {
        Form {
            Section {
                folderRow("Notes folder", systemImage: "books.vertical", path: $notesFolder,
                          empty: "Not set — ~/Documents/Kaster is used",
                          help: "Your slip box: Kaster reads and organizes cards here (Research, Zettel, Quick, Bibliography).", clearable: false)
                folderRow("Default save folder", systemImage: "square.and.arrow.down", path: $saveFolder,
                          empty: "Same as the notes folder",
                          help: "Offered when you export a PDF or use Save As.", clearable: true)
            } header: { Text("Slip box") }
            Section {
                ForEach(KasterArtifact.allCases) { artifact in
                    folderRow(artifact.title, systemImage: artifact.systemImage, path: artifactBinding(artifact),
                              empty: "Asked the first time you make one",
                              help: "Where \(artifact.title) files are kept.", clearable: true)
                }
            } header: { Text("Workspaces") }
            Section {
                if snapshots.isEmpty {
                    Text("No snapshots yet. The first is taken a few seconds after Kaster opens, then once a day.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                ForEach(snapshots) { snapshot in
                    HStack {
                        Label(snapshot.date.formatted(date: .complete, time: .omitted), systemImage: "clock.arrow.circlepath")
                        Spacer()
                        Text(ByteCountFormatter.string(fromByteCount: snapshot.bytes, countStyle: .file)).font(.caption).foregroundStyle(.secondary)
                        Button("Restore…") { restore(snapshot) }
                        Button { NSWorkspace.shared.activateFileViewerSelecting([snapshot.url]) } label: { Image(systemName: "arrow.right.circle") }
                            .buttonStyle(.borderless).help("Show in Finder")
                    }
                }
                HStack {
                    Button("Take Snapshot Now") { takeSnapshotNow() }.disabled(vaultSnapshots == nil)
                    Spacer()
                    Text(snapshotMessage).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
            } header: { Text("Snapshots") } footer: {
                Text("Once a day Kaster saves a compressed copy of the whole vault and keeps the last 30 days. Restore sets your current vault aside next to it first, so nothing is overwritten.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .formStyle(.grouped)
        .onAppear(perform: reloadSnapshots)
    }

    private var vaultSnapshots: VaultSnapshots? { KasterAppDelegate.vaultRoot.map { VaultSnapshots(root: $0) } }
    private func reloadSnapshots() { snapshots = vaultSnapshots?.list() ?? [] }

    private func takeSnapshotNow() {
        guard let vaultSnapshots else { return }
        let today = VaultSnapshots.name(for: Date())
        try? FileManager.default.removeItem(at: vaultSnapshots.folder.appendingPathComponent(today))
        snapshotMessage = "Saving a snapshot…"
        DispatchQueue.global(qos: .userInitiated).async {
            let outcome = vaultSnapshots.takeIfDue()
            DispatchQueue.main.async {
                if case .failed(let message) = outcome { snapshotMessage = message } else { snapshotMessage = "Snapshot saved." }
                reloadSnapshots()
            }
        }
    }

    private func restore(_ snapshot: VaultSnapshots.Snapshot) {
        guard let vaultSnapshots else { return }
        let alert = NSAlert()
        alert.messageText = "Restore the vault as it was on \(snapshot.date.formatted(date: .long, time: .omitted))?"
        alert.informativeText = "Your current vault is moved aside first, to “\(vaultSnapshots.root.lastPathComponent) (before restore …)” in the same folder, so nothing is lost."
        alert.addButton(withTitle: "Restore"); alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn, onBeforeRestore() else { return }
        switch vaultSnapshots.restore(snapshot) {
        case .success(let aside):
            snapshotMessage = "Restored. Your previous vault is at \((aside.path as NSString).abbreviatingWithTildeInPath)."
            onRestored()
        case .failure(let failure):
            snapshotMessage = failure.localizedDescription
        }
        reloadSnapshots()
    }

    private func folderRow(_ title: String, systemImage: String, path: Binding<String>, empty: String, help: String, clearable: Bool) -> some View {
        HStack(spacing: 8) {
            Label(title, systemImage: systemImage).frame(width: 170, alignment: .leading)
            Text(path.wrappedValue.isEmpty ? empty : (path.wrappedValue as NSString).abbreviatingWithTildeInPath)
                .font(.caption).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
                .frame(maxWidth: .infinity, alignment: .leading)
                .help(path.wrappedValue.isEmpty ? help : path.wrappedValue)
            if !path.wrappedValue.isEmpty {
                Button { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path.wrappedValue, isDirectory: true)]) } label: { Image(systemName: "arrow.right.circle") }
                    .buttonStyle(.borderless).help("Show in Finder")
                if clearable {
                    Button { path.wrappedValue = "" } label: { Image(systemName: "xmark.circle") }
                        .buttonStyle(.borderless).help("Clear")
                }
            }
            Button("Choose…") { choose(title, path: path) }
        }
        .help(help)
    }

    private func choose(_ title: String, path: Binding<String>) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false; panel.canChooseDirectories = true; panel.canCreateDirectories = true
        panel.prompt = "Use This Folder"; panel.message = "Choose the \(title.lowercased())."
        if !path.wrappedValue.isEmpty { panel.directoryURL = URL(fileURLWithPath: path.wrappedValue, isDirectory: true) }
        guard panel.runModal() == .OK, let url = panel.url else { return }
        path.wrappedValue = url.path
    }
}
