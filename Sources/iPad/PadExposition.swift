import SwiftUI

/// Exposition on iPad: long-form writing in a calm, centred column with Bear-style typography
/// (Settings ▸ Exposition). Manuscripts are plain files in the vault's Workspaces/Exposition
/// folder, the same ones the Mac uses, saved automatically by Kaster's Exposition model.
struct PadManuscriptList: View {
    @ObservedObject var manuscript: Exposition
    let open: (URL) -> Void
    let new: () -> Void

    var body: some View {
        List {
            ForEach(manuscript.files, id: \.self) { file in
                Button { open(file) } label: {
                    HStack {
                        Image(systemName: "doc.text").foregroundStyle(.secondary)
                        Text(file.deletingPathExtension().lastPathComponent).lineLimit(1)
                        Spacer()
                        if manuscript.file == file { Image(systemName: "checkmark").foregroundStyle(.tint) }
                    }
                }
            }
        }
        .overlay { if manuscript.files.isEmpty { ContentUnavailableView("No Manuscripts", systemImage: "doc.text", description: Text("Start one with the New Manuscript button.")) } }
        .navigationTitle("Exposition")
        .toolbar { ToolbarItem(placement: .primaryAction) { Button(action: new) { Image(systemName: "square.and.pencil") }.help("New Manuscript") } }
    }
}

struct PadExpositionEditor: View {
    @ObservedObject var manuscript: Exposition
    let theme: PadTheme
    @AppStorage(ExpositionStyle.faceKey) private var face = EditorTypography.Face.sans.rawValue
    @AppStorage(ExpositionStyle.widthKey) private var width = ExpositionStyle.Width.medium.rawValue
    @AppStorage(ExpositionStyle.spacingKey) private var spacing = ExpositionStyle.Spacing.comfortable.rawValue
    @AppStorage(ExpositionStyle.textScaleKey) private var textScale = 1.0
    @State private var completion: [String] = []

    var body: some View {
        let scale = EditorTextScale.clamped(textScale)
        let column = ((ExpositionStyle.Width(rawValue: width) ?? .medium).points + 56) * scale
        PadMarkdownEditor(text: Binding(get: { manuscript.text }, set: manuscript.edit),
                          typography: ExpositionStyle.typography(face: face, spacing: spacing), scale: scale,
                          palette: theme.editor, completion: $completion)
            .frame(maxWidth: column)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(theme.backdrop.ignoresSafeArea())
            .navigationTitle(manuscript.title)
            .navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .bottom) {
                HStack {
                    if !manuscript.problem.isEmpty { Text(manuscript.problem).foregroundStyle(.red) }
                    Spacer()
                    Text("\(manuscript.text.split { $0.isWhitespace || $0.isNewline }.count) words")
                    if manuscript.saved { Label("Saved", systemImage: "checkmark.circle") }
                }
                .font(.caption).foregroundStyle(.secondary).padding(.horizontal, 16).padding(.vertical, 6)
            }
            .background {
                // ⌘+ / ⌘− / ⌘0 size only the writing.
                Button("") { textScale = EditorTextScale.bigger(textScale) }.keyboardShortcut("=", modifiers: .command).hidden()
                Button("") { textScale = EditorTextScale.smaller(textScale) }.keyboardShortcut("-", modifiers: .command).hidden()
                Button("") { textScale = 1 }.keyboardShortcut("0", modifiers: .command).hidden()
            }
            .onDisappear { _ = manuscript.flush() }
    }
}
