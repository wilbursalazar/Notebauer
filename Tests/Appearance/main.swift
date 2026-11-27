@testable import KasterApp
import AppKit
import SwiftUI

// The lineup: System, three day themes and three night ones (Pencil and Slate are Bear-inspired).
precondition(AppearancePreference.allCases.map(\.title) == ["System", "Pencil", "Paper", "Fog", "Slate", "Midnight", "Harbor"])
precondition(AppearancePreference.allLight.allSatisfy { $0.palette?.scheme == .light })
precondition(AppearancePreference.allDark.allSatisfy { $0.palette?.scheme == .dark })
precondition(Set(AppearancePreference.allLight + AppearancePreference.allDark + [.system]) == Set(AppearancePreference.allCases))
precondition(AppearancePreference.lightThemes == [.pencil, .paper, .fog] && AppearancePreference.darkThemes == [.inkwell, .midnight, .harbor])
// Midnight is unchanged.
precondition(AppearancePreference.midnight.palette.map { AppearancePreference.hex(of: NSColor($0.background)) == "#0A0A0E" && AppearancePreference.hex(of: $0.nsAccent) == "#BEA8FF" } == true)
// The retired Pigments themes map to the new pair, so no saved choice breaks.
for name in ["corinth", "cossack", "aizome", "terracotta", "lapis", "madder"] { precondition(AppearancePreference.resolved(name) == .pencil) }
for name in ["ink-gold", "graphite", "deep-teal", "umber-sky"] { precondition(AppearancePreference.resolved(name) == .inkwell) }
precondition(AppearancePreference.allCases.allSatisfy { !$0.summary.isEmpty })

// Retired and unknown names map forward, so no one's saved choice breaks.
precondition(AppearancePreference.resolved("light") == .paper && AppearancePreference.resolved("paper") == .paper)
// The retired themes map to their nearest: Dark Mint and Deep Sea → Harbor, Porcelain and Dawn → Paper, Sage → Fog.
precondition(AppearancePreference.resolved("charcoal") == .harbor && AppearancePreference.resolved("slate") == .harbor)
precondition(AppearancePreference.resolved("porcelain") == .paper && AppearancePreference.resolved("dawn") == .paper && AppearancePreference.resolved("sage") == .fog)
precondition(AppearancePreference.resolved("dark") == .midnight)
precondition(AppearancePreference.resolved("") == .system && AppearancePreference.resolved("unrecognized") == .system)
precondition(AppearancePreference.palette(for: "system") == nil)
precondition(AppearancePreference.colorScheme(for: "system") == nil)
precondition(AppearancePreference.colorScheme(for: "") == nil)
precondition(AppearancePreference.colorScheme(for: "light") == .light)
for name in ["pencil", "paper", "fog"] { precondition(AppearancePreference.colorScheme(for: name) == .light) }
precondition(AppearancePreference.colorScheme(for: "dark") == .dark)
for name in ["inkwell", "midnight", "harbor"] { precondition(AppearancePreference.colorScheme(for: name) == .dark) }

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
// Light themes are light without glare: backgrounds stay well below pure white.
for theme in AppearancePreference.allLight {
    let p = theme.palette!
    precondition(max(p.rgb.background.0, p.rgb.background.1, p.rgb.background.2) < 0.96, "\(theme.title) is too bright")
    precondition(AppearancePreference.hex(of: p.nsSurround) != "#FFFFFF")
}
let paper = AppearancePreference.paper.palette!

// Accent: the theme's own, unless a custom one is set.
precondition(AppearancePreference.tint(for: "system") == AppearancePreference.kasterPurple)
precondition(AppearancePreference.tint(for: "harbor") == AppearancePreference.harbor.palette!.accent)
precondition(AppearancePreference.tint(for: "light") == paper.accent)
// Custom accent: hex parsing accepts #RRGGBB, RRGGBB and #RGB; anything else is rejected.
precondition(AppearancePreference.rgb(hex: "#FF8000").map { $0.0 == 1 && abs($0.1 - 128.0 / 255) < 0.001 && $0.2 == 0 } == true)
precondition(AppearancePreference.rgb(hex: "ff8000") != nil && AppearancePreference.rgb(hex: "#f80") != nil)
precondition(AppearancePreference.rgb(hex: "#GG0000") == nil && AppearancePreference.rgb(hex: "#12345") == nil)
precondition(AppearancePreference.hex(of: NSColor(srgbRed: 1, green: 0.5, blue: 0, alpha: 1)) == "#FF8000")

// Focus accents (habits, to-dos, debates) stay readable in light and dark themes.
precondition(AppearancePreference.focusAccent(for: "harbor", mode: "markdown") == nil)
func components(_ color: Color) -> (Double, Double, Double) {
    let c = NSColor(color).usingColorSpace(.sRGB)!
    return (Double(c.redComponent), Double(c.greenComponent), Double(c.blueComponent))
}
for mode in ["habits", "todos", "debate"] {
    for name in ["pencil", "paper", "fog", "inkwell", "midnight", "harbor"] {
        let p = AppearancePreference.palette(for: name)!
        let accent = components(AppearancePreference.focusAccent(for: name, mode: mode)!)
        precondition(KasterPalette.contrast(accent, p.rgb.background) >= 4.5, "\(name) \(mode) focus accent")
    }
}
_ = AppearancePreference.backdrop(for: "harbor")
// Card text: justified without hyphens by default; the Typst and LaTeX settings follow the switches.
precondition(TextFlow() == TextFlow(justify: true, hyphenate: false))
precondition(TextFlow(justify: true, hyphenate: false).typstParagraph.contains("justify: true"))
precondition(TextFlow(justify: false, hyphenate: false).typstParagraph == "justify: false")
precondition(TextFlow(justify: true, hyphenate: false).latexPreamble.contains("hyphenpenalty=10000"))
precondition(!TextFlow(justify: true, hyphenate: true).latexPreamble.contains("hyphenpenalty"))
precondition(TextFlow(justify: false, hyphenate: true).latexPreamble.contains("raggedright"))
let source = KasterTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false), flow: TextFlow(justify: true, hyphenate: false))
precondition(source.contains("hyphenate: false") && source.contains("justification-limits"))
print("Appearance: lineup, legacy names, palette contrast, accents and text flow passed")

// Slate (stored as "inkwell") is Bear's Dark Graphite (from its theme file): a flat charcoal page, a lighter graphite
// sidebar, blue-grey headings, dim symbols, Bear's blue and its slate selection.
do {
    let graphite = ThemeCatalog.colors(for: "inkwell")!
    precondition(AppearancePreference.inkwell.title == "Slate" && AppearancePreference.harbor.title == "Harbor")
    precondition(graphite.background == 0x1D1E1F && graphite.gradientEnd == graphite.background, "a flat page")
    precondition(graphite.text == 0xDFE0E0 && graphite.accent == 0x44A2E5)
    precondition(graphite.sidebar == 0x2C2D2F && graphite.heading == 0xCCDBE5 && graphite.symbols == 0x7E8082 && graphite.selection == 0x454D56)
    let palette = AppearancePreference.inkwell.palette!
    precondition(palette.sidebar != nil && palette.nsHeading != nil && palette.nsSelection != nil)
    precondition(AppearancePreference.midnight.palette!.sidebar == nil, "other themes keep Kaster's defaults")
    precondition(ThemeCatalog.colors(for: "midnight") == ThemeColors(background: 0x0A0A0E, gradientEnd: 0x1B152C, text: 0xF4F2FA, accent: 0xBEA8FF, onAccent: 0x0A0A0E, dark: true), "Midnight unchanged")
    print("Slate: Bear's Dark Graphite colours; the ink-blue theme is Deep Sea")
}
