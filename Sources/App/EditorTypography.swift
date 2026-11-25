import SwiftUI
import AppKit

/// How the editor sets type. Cards keep Kaster's compact card look; Exposition, the long-form
/// workspace, uses a calm reading rhythm in the spirit of Bear: 1.5× line height, headings that
/// step up gently (×1.125 per level) with room above and below, comfortable paragraph spacing,
/// and Markdown symbols faded to a whisper.
struct EditorTypography: Equatable {
    enum Face: String, CaseIterable, Identifiable {
        case sans, serif
        var id: String { rawValue }
        var title: String { self == .sans ? "Clean sans" : "Classic serif" }
    }
    var face: Face = .sans
    var bodySize: CGFloat = 15
    /// Line height as a multiple of the font's (nil = Kaster's card spacing).
    var lineHeight: CGFloat? = nil
    /// Space after each paragraph, in ems.
    var paragraphSpacing: CGFloat = 0
    /// Each heading level is this much larger than the one below (nil = Kaster's card sizes).
    var headingScale: CGFloat? = nil
    /// Markdown symbols on the cursor's line drawn very faintly.
    var quietSymbols = false

    static let card = EditorTypography()

    func font(_ size: CGFloat, weight: NSFont.Weight = .regular) -> NSFont {
        let system = NSFont.systemFont(ofSize: size, weight: weight)
        guard face == .serif, let serif = system.fontDescriptor.withDesign(.serif) else { return system }
        return NSFont(descriptor: serif, size: size) ?? system
    }

    /// Heading sizes h1…h6 at scale 1.
    var headingSizes: [CGFloat] {
        guard let headingScale else { return [26, 21, 18, 16, 15, 15] }
        return (0..<6).map { level in (bodySize * pow(headingScale, CGFloat(5 - level))).rounded() }
    }
}

/// Exposition's writing settings (Settings ▸ Workspaces, and ⌘+ / ⌘− while writing there).
enum ExpositionStyle {
    static let faceKey = "kasterExpositionFace"
    static let widthKey = "kasterExpositionWidth"
    static let spacingKey = "kasterExpositionSpacing"
    /// Exposition's own text size: ⌘+ / ⌘− there scale only the writing, not the window.
    static let textScaleKey = "kasterExpositionTextScale"

    enum Width: String, CaseIterable, Identifiable {
        case narrow, medium, wide
        var id: String { rawValue }
        var title: String { rawValue.capitalized }
        /// Column width in points at text size 100%, about 60, 72 and 88 characters.
        var points: CGFloat { switch self { case .narrow: return 560; case .medium: return 680; case .wide: return 820 } }
    }
    enum Spacing: String, CaseIterable, Identifiable {
        case tight, comfortable, airy
        var id: String { rawValue }
        var title: String { rawValue.capitalized }
        var ems: CGFloat { switch self { case .tight: return 0; case .comfortable: return 0.25; case .airy: return 0.6 } }
    }

    static func typography(face: String, spacing: String) -> EditorTypography {
        EditorTypography(face: EditorTypography.Face(rawValue: face) ?? .sans, bodySize: 16, lineHeight: 1.5,
                         paragraphSpacing: (Spacing(rawValue: spacing) ?? .comfortable).ems, headingScale: 1.125, quietSymbols: true)
    }
}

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
