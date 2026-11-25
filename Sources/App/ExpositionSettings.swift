import SwiftUI
import AppKit

struct ExpositionSettings: View {
    @AppStorage(ExpositionStyle.faceKey) private var face = EditorTypography.Face.sans.rawValue
    @AppStorage(ExpositionStyle.widthKey) private var width = ExpositionStyle.Width.medium.rawValue
    @AppStorage(ExpositionStyle.spacingKey) private var spacing = ExpositionStyle.Spacing.comfortable.rawValue
    @AppStorage(ExpositionStyle.textScaleKey) private var textScale = 1.0

    var body: some View {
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
            ForEach(EditorTextScale.steps, id: \.self) { Text(EditorTextScale.label($0)).tag($0) }
        }
        Text("While writing in Exposition, ⌘+ and ⌘− change only the text size; the window stays as it is.")
            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
    }
}
