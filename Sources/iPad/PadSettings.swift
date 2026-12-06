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
    @AppStorage(ManuscriptStatistics.enabledKey) private var manuscriptStatisticsEnabled = false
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
                    Picker("Orientation", selection: $portrait) {
                        Text("Landscape (5 × 3 in)").tag(false)
                        Text("Portrait (3 × 5 in)").tag(true)
                    }
                    Stepper("Text size: \(Int(fontSize)) pt", value: $fontSize, in: 6...24, step: 1)
                    Toggle("Dot grid", isOn: $dotGrid)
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
                Section("Add-ons") {
                    Toggle("Manuscript Statistics", isOn: $manuscriptStatisticsEnabled)
                    Text("Show detailed counts and reading estimates in Exposition.").font(.caption).foregroundStyle(.secondary)
                }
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
