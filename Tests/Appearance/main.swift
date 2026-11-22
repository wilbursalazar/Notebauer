@testable import KasterApp
import AppKit
import SwiftUI

// The lineup: System, one light theme and three dark ones.
precondition(AppearancePreference.allCases.map(\.title) == ["System", "Paper", "Charcoal", "Slate", "Midnight"])
precondition(AppearancePreference.allCases.allSatisfy { !$0.summary.isEmpty })

// Retired and unknown names map forward, so no one's saved choice breaks.
precondition(AppearancePreference.resolved("light") == .paper)
precondition(AppearancePreference.resolved("dark") == .midnight)
precondition(AppearancePreference.resolved("") == .system && AppearancePreference.resolved("unrecognized") == .system)
precondition(AppearancePreference.palette(for: "system") == nil)
precondition(AppearancePreference.colorScheme(for: "system") == nil)
precondition(AppearancePreference.colorScheme(for: "") == nil)
precondition(AppearancePreference.colorScheme(for: "light") == .light)
precondition(AppearancePreference.colorScheme(for: "paper") == .light)
precondition(AppearancePreference.colorScheme(for: "dark") == .dark)
for name in ["charcoal", "slate", "midnight"] { precondition(AppearancePreference.colorScheme(for: name) == .dark) }

// Every theme is comfortable to read: body text clears WCAG AAA (7:1) on both ends of its
// backdrop, the accent clears AA (4.5:1), and the Print button's label clears AA on the accent.
for theme in AppearancePreference.allCases {
    guard let p = theme.palette else { continue }
    func rgb(_ color: Color) -> (Double, Double, Double) {
        let c = NSColor(color).usingColorSpace(.sRGB)!
        return (Double(c.redComponent), Double(c.greenComponent), Double(c.blueComponent))
    }
    let end = rgb(p.gradientEnd), onAccent = rgb(p.onAccent)
    for (what, ratio, minimum) in [
        ("text on background", KasterPalette.contrast(p.rgb.text, p.rgb.background), 7.0),
        ("text on gradient end", KasterPalette.contrast(p.rgb.text, end), 7.0),
        ("accent on background", KasterPalette.contrast(p.rgb.accent, p.rgb.background), 4.5),
        ("accent on gradient end", KasterPalette.contrast(p.rgb.accent, end), 4.5),
        ("label on accent", KasterPalette.contrast(onAccent, p.rgb.accent), 4.5),
    ] {
        precondition(ratio >= minimum, "\(theme.title): \(what) is only \(String(format: "%.2f", ratio)):1")
    }
    // The editor colors come from the same palette.
    precondition(AppearancePreference.hex(of: p.nsText) != nil && AppearancePreference.hex(of: p.nsAccent) != nil)
}
// Paper is light without glare: its background is well below pure white.
let paper = AppearancePreference.paper.palette!
precondition(paper.rgb.background.0 < 0.95 && paper.rgb.background.1 < 0.93)
precondition(AppearancePreference.hex(of: paper.nsSurround) != "#FFFFFF")

// Accent: the theme's own, unless a custom one is set.
precondition(AppearancePreference.tint(for: "system") == AppearancePreference.kasterPurple)
precondition(AppearancePreference.tint(for: "charcoal") == AppearancePreference.charcoal.palette!.accent)
precondition(AppearancePreference.tint(for: "light") == paper.accent)
// Custom accent: hex parsing accepts #RRGGBB, RRGGBB and #RGB; anything else is rejected.
precondition(AppearancePreference.rgb(hex: "#FF8000").map { $0.0 == 1 && abs($0.1 - 128.0 / 255) < 0.001 && $0.2 == 0 } == true)
precondition(AppearancePreference.rgb(hex: "ff8000") != nil && AppearancePreference.rgb(hex: "#f80") != nil)
precondition(AppearancePreference.rgb(hex: "#GG0000") == nil && AppearancePreference.rgb(hex: "#12345") == nil)
precondition(AppearancePreference.hex(of: NSColor(srgbRed: 1, green: 0.5, blue: 0, alpha: 1)) == "#FF8000")

// Focus accents (habits, to-dos, debates) stay readable in light and dark themes.
precondition(AppearancePreference.focusAccent(for: "slate", mode: "markdown") == nil)
func components(_ color: Color) -> (Double, Double, Double) {
    let c = NSColor(color).usingColorSpace(.sRGB)!
    return (Double(c.redComponent), Double(c.greenComponent), Double(c.blueComponent))
}
for mode in ["habits", "todos", "debate"] {
    for name in ["paper", "charcoal", "slate", "midnight"] {
        let p = AppearancePreference.palette(for: name)!
        let accent = components(AppearancePreference.focusAccent(for: name, mode: mode)!)
        precondition(KasterPalette.contrast(accent, p.rgb.background) >= 4.5, "\(name) \(mode) focus accent")
    }
}
_ = AppearancePreference.backdrop(for: "slate")
print("Appearance: lineup, legacy names, palette contrast and accents passed")
