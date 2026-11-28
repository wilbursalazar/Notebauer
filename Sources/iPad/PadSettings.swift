import SwiftUI

/// Settings on iPad. The same settings (and names) as the Mac, so a card looks the same on both.
struct PadSettings: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage("cardifyAppearance") private var appearance = "system"
    @AppStorage("fontSize") private var fontSize = 9.0
    @AppStorage("portrait") private var portrait = false
    @AppStorage("dotGrid") private var dotGrid = false
    @AppStorage(ExpositionStyle.faceKey) private var face = EditorTypography.Face.sans.rawValue
    @AppStorage(ExpositionStyle.widthKey) private var width = ExpositionStyle.Width.medium.rawValue
    @AppStorage(ExpositionStyle.spacingKey) private var spacing = ExpositionStyle.Spacing.comfortable.rawValue
    @AppStorage(ExpositionStyle.textScaleKey) private var textScale = 1.0
    @AppStorage("kasterEditorMode") private var editorMode = "live"
    @AppStorage("kasterPrintMode") private var printMode = PrintColor.black.rawValue
    @AppStorage(NotebauerMode.newCardTypeKey) private var newCardType = ""
    @AppStorage(HighlightCardMode.key) private var highlightMode = HighlightCardMode.quick.rawValue
    let vaultName: String
    let chooseVault: () -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section("Appearance") {
                    Picker("Theme", selection: $appearance) {
                        Text("System").tag("system")
                        Section("Light") { ForEach(ThemeCatalog.light) { Text($0.title).tag($0.id) } }
                        Section("Dark") { ForEach(ThemeCatalog.dark) { Text($0.title).tag($0.id) } }
                    }
                }
                Section {
                    Picker("New cards", selection: $newCardType) {
                        Text("Last type used").tag("")
                        ForEach(NotebauerMode.creatable, id: \.self) { Text($0.title).tag($0.rawValue) }
                    }
                    Picker("Editor", selection: $editorMode) {
                        Text("Live (symbols hidden off the cursor's line)").tag("live")
                        Text("Source (plain Markdown)").tag("source")
                    }
                } header: { Text("Writing") } footer: {
                    Text("Scribble works everywhere: write with Apple Pencil in any text field and it becomes typed text.")
                }
                Section {
                    Picker("Orientation", selection: $portrait) {
                        Text("Landscape (5 × 3 in)").tag(false)
                        Text("Portrait (3 × 5 in)").tag(true)
                    }
                    Stepper("Text size: \(Int(fontSize)) pt", value: $fontSize, in: 6...24, step: 1)
                    Toggle("Dot grid", isOn: $dotGrid)
                    Picker("Print in", selection: $printMode) {
                        ForEach(PrintColor.allCases) { Text($0.title).tag($0.rawValue) }
                    }
                } header: { Text("Cards") } footer: {
                    Text("Previews and printed cards use these, as on the Mac.")
                }
                Section {
                    Picker("Typeface", selection: $face) {
                        ForEach(EditorTypography.Face.allCases) { Text($0.title).tag($0.rawValue) }
                    }
                    Picker("Line width", selection: $width) {
                        ForEach(ExpositionStyle.Width.allCases) { Text($0.title).tag($0.rawValue) }
                    }
                    Picker("Paragraph spacing", selection: $spacing) {
                        ForEach(ExpositionStyle.Spacing.allCases) { Text($0.title).tag($0.rawValue) }
                    }
                    Picker("Text size", selection: $textScale) {
                        ForEach(EditorTextScale.steps, id: \.self) { Text("\(Int(($0 * 100).rounded()))%").tag($0) }
                    }
                } header: { Text("Exposition") } footer: {
                    Text("While writing in Exposition, ⌘+ and ⌘− change the text size.")
                }
                Section {
                    Picker("A highlight becomes", selection: $highlightMode) {
                        ForEach(HighlightCardMode.allCases) { Text($0.title).tag($0.rawValue) }
                    }
                } header: { Text("Reader") }
                Section {
                    Text("Citations already in your cards show and print as usual. Tapping a Zotero link opens it in the Zotero app for iPad.")
                        .font(.footnote).foregroundStyle(.secondary)
                } header: { Text("Zotero") }
                Section("Notes folder") {
                    LabeledContent("Folder", value: vaultName)
                    Button("Choose Another Folder…") { dismiss(); chooseVault() }
                }
            }
            .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}
