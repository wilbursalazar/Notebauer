import Foundation
import CoreGraphics
#if canImport(AppKit)
import AppKit
#elseif canImport(UIKit)
import UIKit
#endif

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

    func font(_ size: CGFloat, weight: PlatformFont.Weight = .regular) -> PlatformFont {
        let system = PlatformFont.systemFont(ofSize: size, weight: weight)
        guard face == .serif, let serif = system.fontDescriptor.withDesign(.serif) else { return system }
        #if canImport(AppKit)
        return NSFont(descriptor: serif, size: size) ?? system
        #else
        return UIFont(descriptor: serif, size: size)
        #endif
    }

    /// Heading sizes h1…h6 at scale 1.
    var headingSizes: [CGFloat] {
        guard let headingScale else { return [23, 21, 18, 16, 15, 15] }   // cards: # is 23 pt (was 26)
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

/// Shared zoom steps for the interface and the independent board canvas.
enum EditorTextScale {
    static let key = "kasterInterfaceZoom"
    static let steps: [Double] = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5]
    static func clamped(_ value: Double) -> CGFloat { CGFloat(min(max(value, steps.first!), steps.last!)) }
    static func bigger(_ value: Double) -> Double { steps.first { $0 > value + 0.001 } ?? steps.last! }
    static func smaller(_ value: Double) -> Double { steps.last { $0 < value - 0.001 } ?? steps.first! }
    static func label(_ value: Double) -> String { "\(Int((value * 100).rounded()))%" }
}
