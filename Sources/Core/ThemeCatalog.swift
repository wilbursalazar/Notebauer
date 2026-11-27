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
        // Bear's calm, nearly white page, graphite text, a pencil-red accent.
        Theme(id: "pencil", title: "Pencil", colors: ThemeColors(background: 0xF3F4F4, gradientEnd: 0xE9EBED, text: 0x3B3B3B, accent: 0xBD3539, onAccent: 0xFAF8F8, dark: false)),
        // Warm off-white paper with ink-blue links: soft on the eyes by day.
        Theme(id: "paper", title: "Paper", colors: ThemeColors(background: 0xF4F0E8, gradientEnd: 0xEFEADF, text: 0x2F2B26, accent: 0x3E5C82, onAccent: 0xF7F4EE, dark: false,
                                                               sidebar: 0xEAE4D8, heading: 0x2A2621, symbols: 0x9A9184, selection: 0xD9E1EC)),
        // Sage-tinted grey with green links.
        Theme(id: "fog", title: "Fog", colors: ThemeColors(background: 0xECEFEA, gradientEnd: 0xE6EAE3, text: 0x26302A, accent: 0x3D6A4C, onAccent: 0xF2F4F0, dark: false,
                                                           sidebar: 0xE0E5DE, heading: 0x223027, symbols: 0x8A968C, selection: 0xD3E2D6)),
    ]
    static let dark: [Theme] = [
        // Near-black easing into a faint violet, with crisp near-white text.
        Theme(id: "midnight", title: "Midnight", colors: ThemeColors(background: 0x0A0A0E, gradientEnd: 0x1B152C, text: 0xF4F2FA, accent: 0xBEA8FF, onAccent: 0x0A0A0E, dark: true)),
        // Slate (stored as "inkwell"): Bear's Dark Graphite, from its theme file — a flat charcoal
        // page beside a lighter graphite sidebar, off-white text, blue-grey headings and Bear's
        // blue. Symbols are lighter than Bear's, so they stay readable.
        Theme(id: "inkwell", title: "Slate", colors: ThemeColors(background: 0x1D1E1F, gradientEnd: 0x1D1E1F, text: 0xDFE0E0, accent: 0x44A2E5, onAccent: 0x1D1E1F, dark: true,
                                                                     sidebar: 0x2C2D2F, heading: 0xCCDBE5, symbols: 0x7E8082, selection: 0x454D56)),
        // Deep blue-grey with teal links: cool but soft, easy at night.
        Theme(id: "harbor", title: "Harbor", colors: ThemeColors(background: 0x182026, gradientEnd: 0x1C252C, text: 0xD6DEE6, accent: 0x6CB8BE, onAccent: 0x182026, dark: true,
                                                                 sidebar: 0x212B33, heading: 0xC8DCE4, symbols: 0x6F7F8C, selection: 0x2C4650)),
    ]
    static var all: [Theme] { light + dark }

    /// The stored choice with retired names mapped forward ("" or unknown = "system").
    static func resolve(_ stored: String) -> String {
        switch stored {
        case "light", "porcelain", "dawn": return "paper"
        case "sage": return "fog"
        case "dark": return "midnight"
        // Dark Mint and Deep Sea (stored as "slate") were retired for Harbor.
        case "charcoal", "slate": return "harbor"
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
