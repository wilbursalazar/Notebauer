import Foundation

/// Kaster's themes as plain colours, shared by the Mac and iPad apps so they never drift apart.
/// Each theme: a backdrop easing from `background` into `gradientEnd`, body `text`, one `accent`,
/// and the text colour that sits on the accent. Light backgrounds stay below pure white (no glare).
struct ThemeColors: Equatable {
    let background: UInt32
    let gradientEnd: UInt32
    let text: UInt32
    let accent: UInt32
    let onAccent: UInt32
    let dark: Bool
    /// Optional finer colours (Graphite, after Bear): the sidebar, headings, the Markdown symbols
    /// on the line you're editing, and selected text. Themes without them use Kaster's defaults.
    var sidebar: UInt32? = nil
    var heading: UInt32? = nil
    var symbols: UInt32? = nil
    var selection: UInt32? = nil
}

enum ThemeCatalog {
    struct Theme: Identifiable, Equatable {
        let id: String
        let title: String
        let colors: ThemeColors
    }

    static let light: [Theme] = [
        // Good stationery: cool grey-white, deep indigo ink.
        Theme(id: "porcelain", title: "Porcelain", colors: ThemeColors(background: 0xEEF0F3, gradientEnd: 0xE1E5EC, text: 0x1D2230, accent: 0x3E4FB0, onAccent: 0xF5F6FA, dark: false)),
        // Morning light through leaves: grey-green with a forest accent.
        Theme(id: "sage", title: "Sage", colors: ThemeColors(background: 0xE9EDE7, gradientEnd: 0xDAE2D8, text: 0x1C2721, accent: 0x2E6A50, onAccent: 0xF3F6F1, dark: false)),
        // Midnight by day: pale lavender-grey easing into lilac, Kaster violet.
        Theme(id: "dawn", title: "Dawn", colors: ThemeColors(background: 0xEEECF3, gradientEnd: 0xE2DCEC, text: 0x221D2F, accent: 0x5A3DB0, onAccent: 0xF6F4FA, dark: false)),
        // Bear's calm, nearly white page, graphite text, a pencil-red accent.
        Theme(id: "pencil", title: "Pencil", colors: ThemeColors(background: 0xF3F4F4, gradientEnd: 0xE9EBED, text: 0x3B3B3B, accent: 0xBD3539, onAccent: 0xFAF8F8, dark: false)),
    ]
    static let dark: [Theme] = [
        // Dark Mint keeps the previous theme key ("charcoal") for existing preferences.
        Theme(id: "charcoal", title: "Dark Mint", colors: ThemeColors(background: 0x101B18, gradientEnd: 0x192E28, text: 0xE3F3EB, accent: 0x8DE4BC, onAccent: 0x10231B, dark: true)),
        // Deep Sea (stored as "slate"): deep ink blue lifting toward dusk, with a sky accent.
        Theme(id: "slate", title: "Deep Sea", colors: ThemeColors(background: 0x0E1319, gradientEnd: 0x1A2838, text: 0xE8EEF5, accent: 0x8EC3EA, onAccent: 0x0E1319, dark: true)),
        // Near-black easing into a faint violet, with crisp near-white text.
        Theme(id: "midnight", title: "Midnight", colors: ThemeColors(background: 0x0A0A0E, gradientEnd: 0x1B152C, text: 0xF4F2FA, accent: 0xBEA8FF, onAccent: 0x0A0A0E, dark: true)),
        // Slate (stored as "inkwell"): Bear's Dark Graphite, from its theme file — a flat charcoal
        // page beside a lighter graphite sidebar, off-white text, blue-grey headings and Bear's
        // blue. Symbols are lighter than Bear's, so they stay readable.
        Theme(id: "inkwell", title: "Slate", colors: ThemeColors(background: 0x1D1E1F, gradientEnd: 0x1D1E1F, text: 0xDFE0E0, accent: 0x44A2E5, onAccent: 0x1D1E1F, dark: true,
                                                                     sidebar: 0x2C2D2F, heading: 0xCCDBE5, symbols: 0x7E8082, selection: 0x454D56)),
    ]
    static var all: [Theme] { light + dark }

    /// The stored choice with retired names mapped forward ("" or unknown = "system").
    static func resolve(_ stored: String) -> String {
        switch stored {
        case "light", "paper": return "dawn"
        case "dark": return "midnight"
        // The Pigments themes (1.12–1.13) were retired for Pencil and Slate (stored as "inkwell").
        case "corinth", "cossack", "aizome", "terracotta", "lapis", "madder": return "pencil"
        case "ink-gold", "graphite", "deep-teal", "umber-sky": return "inkwell"
        default: return all.contains { $0.id == stored } ? stored : "system"
        }
    }

    static func colors(for stored: String) -> ThemeColors? {
        let id = resolve(stored)
        return all.first { $0.id == id }?.colors
    }
}
