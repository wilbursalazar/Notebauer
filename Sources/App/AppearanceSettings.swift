import SwiftUI
import AppKit

/// One theme's colors. Every theme gets the same parts, so each is designed as a whole:
/// a backdrop that eases from `background` into `gradientEnd`, text, one accent, and the text
/// color that sits on the accent (the Print button).
struct KasterPalette {
    let background: Color
    let gradientEnd: Color
    let text: Color
    let accent: Color
    let onAccent: Color
    let scheme: ColorScheme
    // The same colors as sRGB components, for contrast checks.
    let rgb: (background: (Double, Double, Double), text: (Double, Double, Double), accent: (Double, Double, Double))

    init(background: UInt32, gradientEnd: UInt32, text: UInt32, accent: UInt32, onAccent: UInt32, scheme: ColorScheme) {
        func components(_ hex: UInt32) -> (Double, Double, Double) { (Double((hex >> 16) & 0xff) / 255, Double((hex >> 8) & 0xff) / 255, Double(hex & 0xff) / 255) }
        func color(_ hex: UInt32) -> Color { let c = components(hex); return Color(.sRGB, red: c.0, green: c.1, blue: c.2) }
        self.background = color(background); self.gradientEnd = color(gradientEnd); self.text = color(text)
        self.accent = color(accent); self.onAccent = color(onAccent); self.scheme = scheme
        rgb = (components(background), components(text), components(accent))
    }

    private static func ns(_ c: (Double, Double, Double), _ alpha: Double = 1) -> NSColor { NSColor(srgbRed: c.0, green: c.1, blue: c.2, alpha: alpha) }
    var nsText: NSColor { Self.ns(rgb.text) }
    var nsAccent: NSColor { Self.ns(rgb.accent) }
    /// The surround behind previewed pages: the theme's background, a shade deeper.
    var nsSurround: NSColor {
        let b = rgb.background, f = scheme == .dark ? 0.8 : 0.94
        return Self.ns((b.0 * f, b.1 * f, b.2 * f))
    }

    /// WCAG contrast ratio between two sRGB colors (1…21).
    static func contrast(_ a: (Double, Double, Double), _ b: (Double, Double, Double)) -> Double {
        func luminance(_ c: (Double, Double, Double)) -> Double {
            func channel(_ v: Double) -> Double { v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
            return 0.2126 * channel(c.0) + 0.7152 * channel(c.1) + 0.0722 * channel(c.2)
        }
        let la = luminance(a), lb = luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }
}

enum AppearancePreference: String, CaseIterable, Identifiable {
    case system
    case porcelain
    case sage
    case dawn
    case charcoal
    case slate
    case midnight
    // Pigments: drawn from natural pigments, dyes, ink, paper and stone (Corinth and Cossack from
    // Sanzo Wada's colour combinations). Quiet grounds, one calm accent.
    case corinth
    case cossack
    case aizome
    case terracotta
    case lapis
    case madder
    case inkGold = "ink-gold"
    case graphite
    case deepTeal = "deep-teal"
    case umberSky = "umber-sky"

    var id: String { rawValue }
    var title: String {
        switch self {
        case .charcoal: return "Dark Mint"
        case .inkGold: return "Ink & Gold"
        case .deepTeal: return "Deep Teal"
        case .umberSky: return "Umber Sky"
        default: return rawValue.capitalized
        }
    }
    var summary: String {
        switch self {
        case .system: return "Follows macOS light and dark mode"
        case .porcelain: return "Cool grey-white with a deep indigo accent: crisp, never glaring"
        case .sage: return "Soft grey-green with a forest accent: calm and easy on the eyes"
        case .dawn: return "Pale lavender-grey with Kaster violet: Midnight's daytime twin"
        case .charcoal: return "Deep evergreen with a mint accent"
        case .slate: return "Cool ink blue with a sky accent"
        case .midnight: return "Near-black easing into violet, with crisp white text"
        case .corinth: return "Warm cream easing into blush, with a deep olive accent"
        case .cossack: return "Warm cream easing into blue-grey, with a Cossack green accent"
        case .aizome: return "Undyed linen easing into pale indigo, with an indigo-dye accent"
        case .terracotta: return "Grey river stone easing into clay, with a terracotta accent"
        case .lapis: return "Chalk white easing into gilding, with a lapis blue accent"
        case .madder: return "Bone-white gesso easing into blush, with a rose madder accent"
        case .inkGold: return "Blue-black lacquer with a gold-leaf accent"
        case .graphite: return "Cool graphite with a coral accent"
        case .deepTeal: return "Deep teal water with an apricot accent"
        case .umberSky: return "Burnt umber with a pale evening-sky accent"
        }
    }

    /// Each theme's palette (System uses macOS's own colors).
    var palette: KasterPalette? {
        switch self {
        case .system: return nil
        // Good stationery: cool grey-white, deep indigo ink.
        case .porcelain: return KasterPalette(background: 0xEEF0F3, gradientEnd: 0xE1E5EC, text: 0x1D2230, accent: 0x3E4FB0, onAccent: 0xF5F6FA, scheme: .light)
        // Morning light through leaves: grey-green with a forest accent.
        case .sage: return KasterPalette(background: 0xE9EDE7, gradientEnd: 0xDAE2D8, text: 0x1C2721, accent: 0x2E6A50, onAccent: 0xF3F6F1, scheme: .light)
        // Midnight by day: pale lavender-grey easing into lilac, Kaster violet.
        case .dawn: return KasterPalette(background: 0xEEECF3, gradientEnd: 0xE2DCEC, text: 0x221D2F, accent: 0x5A3DB0, onAccent: 0xF6F4FA, scheme: .light)
        // Dark Mint keeps the previous theme key for existing preferences.
        case .charcoal: return KasterPalette(background: 0x101B18, gradientEnd: 0x192E28, text: 0xE3F3EB, accent: 0x8DE4BC, onAccent: 0x10231B, scheme: .dark)
        // Deep ink blue lifting toward dusk, with a sky accent.
        case .slate: return KasterPalette(background: 0x0E1319, gradientEnd: 0x1A2838, text: 0xE8EEF5, accent: 0x8EC3EA, onAccent: 0x0E1319, scheme: .dark)
        // Near-black easing into a faint violet, with crisp near-white text.
        case .midnight: return KasterPalette(background: 0x0A0A0E, gradientEnd: 0x1B152C, text: 0xF4F2FA, accent: 0xBEA8FF, onAccent: 0x0A0A0E, scheme: .dark)
        // Olive on sulphur yellow and Corinthian pink (analogous).
        case .corinth: return KasterPalette(background: 0xF4F0E4, gradientEnd: 0xF4DDDB, text: 0x302F1A, accent: 0x6A6512, onAccent: 0xF7F7F1, scheme: .light)
        // Cossack green on sulphur yellow and salvia blue (analogous).
        case .cossack: return KasterPalette(background: 0xF4F0E4, gradientEnd: 0xD8DDE3, text: 0x1D2D1F, accent: 0x386B37, onAccent: 0xF4F8F3, scheme: .light)
        // Indigo-dyed cotton on undyed linen (complementary).
        case .aizome: return KasterPalette(background: 0xF4EFE5, gradientEnd: 0xDEE7F2, text: 0x18202A, accent: 0x395995, onAccent: 0xF4F7FC, scheme: .light)
        // Fired clay against grey river stone (complementary).
        case .terracotta: return KasterPalette(background: 0xEBF0F4, gradientEnd: 0xF1E3D9, text: 0x281C17, accent: 0x9C4F33, onAccent: 0xFCF5F3, scheme: .light)
        // Lapis blue and gilding on chalk ground (split complementary).
        case .lapis: return KasterPalette(background: 0xF4F2EB, gradientEnd: 0xF1E5CC, text: 0x19202A, accent: 0x255691, onAccent: 0xF3F7FC, scheme: .light)
        // Rose madder lake on bone-white gesso (analogous).
        case .madder: return KasterPalette(background: 0xF4EEE7, gradientEnd: 0xF3E2DE, text: 0x291B1B, accent: 0x914B52, onAccent: 0xFCF5F5, scheme: .light)
        // Gold leaf on blue-black lacquer (complementary).
        case .inkGold: return KasterPalette(background: 0x0F151E, gradientEnd: 0x19202F, text: 0xEEE9E1, accent: 0xDAB975, onAccent: 0x0F151E, scheme: .dark)
        // Coral pencil on graphite (complementary).
        case .graphite: return KasterPalette(background: 0x131519, gradientEnd: 0x1B2127, text: 0xF1E7E4, accent: 0xE79A8D, onAccent: 0x131519, scheme: .dark)
        // Apricot glow on deep teal water (complementary).
        case .deepTeal: return KasterPalette(background: 0x08181A, gradientEnd: 0x0E2429, text: 0xF0E8E2, accent: 0xE4B383, onAccent: 0x08181A, scheme: .dark)
        // A pale evening sky over burnt umber (complementary).
        case .umberSky: return KasterPalette(background: 0x1B130D, gradientEnd: 0x2B1D16, text: 0xE2EBF0, accent: 0x95C5E2, onAccent: 0x1B130D, scheme: .dark)
        }
    }

    static let lightThemes: [AppearancePreference] = [.porcelain, .sage, .dawn]
    static let darkThemes: [AppearancePreference] = [.charcoal, .slate, .midnight]
    static let lightPigments: [AppearancePreference] = [.corinth, .cossack, .aizome, .terracotta, .lapis, .madder]
    static let darkPigments: [AppearancePreference] = [.inkGold, .graphite, .deepTeal, .umberSky]
    static var allLight: [AppearancePreference] { lightThemes + lightPigments }
    static var allDark: [AppearancePreference] { darkThemes + darkPigments }

    /// The stored choice, with retired names mapped forward ("light" → Dawn, "dark" → Midnight).
    static func resolved(_ stored: String) -> AppearancePreference {
        switch stored {
        case "light", "paper": return .dawn
        case "dark": return .midnight
        default: return AppearancePreference(rawValue: stored) ?? .system
        }
    }
    static func palette(for stored: String) -> KasterPalette? { resolved(stored).palette }

    static var midnightBackground: Color { midnight.palette!.background }
    static var midnightAccent: Color { midnight.palette!.accent }
    // Kaster brand purple, sampled from the wizard icon. Lighter in dark mode for contrast.
    static let kasterPurple = Color(nsColor: NSColor(name: "KasterPurple") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.71, green: 0.56, blue: 0.94, alpha: 1)
            : NSColor(red: 0.42, green: 0.25, blue: 0.76, alpha: 1)
    })
    // Soft lavender for selected rows and table headers.
    static let kasterSelection = Color(nsColor: NSColor(name: "KasterSelection") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.42, green: 0.30, blue: 0.62, alpha: 0.45)
            : NSColor(red: 0.91, green: 0.87, blue: 0.98, alpha: 1)
    })

    static func background(for stored: String) -> Color { palette(for: stored)?.background ?? Color(nsColor: .windowBackgroundColor) }
    static func backdrop(for stored: String) -> LinearGradient {
        let palette = palette(for: stored)
        let base = palette?.background ?? Color(nsColor: .windowBackgroundColor)
        return LinearGradient(colors: [base, palette?.gradientEnd ?? base], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
    static func focusAccent(for stored: String, mode: String) -> Color? {
        if let value = UserDefaults.standard.string(forKey: accentKey + "." + mode), let (r,g,b) = rgb(hex: value) {
            return Color(.sRGB, red: r, green: g, blue: b)
        }
        let light = colorScheme(for: stored) == .light
        switch mode {
        case "habits": return light ? Color(red: 0.20, green: 0.42, blue: 0.34) : Color(red: 0.54, green: 0.73, blue: 0.64)
        case "todos": return light ? Color(red: 0.48, green: 0.32, blue: 0.18) : Color(red: 0.82, green: 0.68, blue: 0.52)
        case "debate": return light ? Color(red: 0.39, green: 0.29, blue: 0.51) : Color(red: 0.70, green: 0.61, blue: 0.82)
        default: return nil
        }
    }
    static func foreground(for stored: String) -> Color? { palette(for: stored)?.text }
    // MARK: Custom accent (Settings → Accent color). Empty = the theme's own accent.
    static let accentKey = "kasterAccentHex"

    /// "#6B40C2", "6b40c2" or "#abc" → (r, g, b) in 0…1.
    static func rgb(hex: String) -> (Double, Double, Double)? {
        var value = hex.trimmingCharacters(in: .whitespaces)
        if value.hasPrefix("#") { value.removeFirst() }
        if value.count == 3 { value = value.map { "\($0)\($0)" }.joined() }
        guard value.count == 6, let number = UInt32(value, radix: 16) else { return nil }
        return (Double((number >> 16) & 0xff) / 255, Double((number >> 8) & 0xff) / 255, Double(number & 0xff) / 255)
    }
    static func hex(of color: NSColor) -> String? {
        guard let srgb = color.usingColorSpace(.sRGB) else { return nil }
        return String(format: "#%02X%02X%02X", Int(round(srgb.redComponent * 255)), Int(round(srgb.greenComponent * 255)), Int(round(srgb.blueComponent * 255)))
    }
    static var customAccentHex: String? {
        guard let stored = UserDefaults.standard.string(forKey: accentKey), rgb(hex: stored) != nil else { return nil }
        return stored
    }
    static func customAccent() -> Color? {
        guard let hex = customAccentHex, let (r, g, b) = rgb(hex: hex) else { return nil }
        return Color(.sRGB, red: r, green: g, blue: b)
    }
    static func customAccentNSColor() -> NSColor? {
        guard let hex = customAccentHex, let (r, g, b) = rgb(hex: hex) else { return nil }
        return NSColor(srgbRed: r, green: g, blue: b, alpha: 1)
    }
    /// The accent in use everywhere: the custom color if set, else the theme's, else Kaster purple.
    static var currentAccent: Color { tint(for: UserDefaults.standard.string(forKey: "cardifyAppearance") ?? "") ?? kasterPurple }
    /// Fill for selected rows: a soft wash of the accent.
    static func selectionFill(for stored: String) -> Color {
        if let custom = customAccent() { return custom.opacity(0.2) }
        return foreground(for: stored) == nil ? kasterSelection : (accent(for: stored) ?? kasterPurple).opacity(0.22)
    }

    static func tint(for stored: String) -> Color? { customAccent() ?? palette(for: stored)?.accent ?? kasterPurple }
    static func accent(for stored: String) -> Color? { tint(for: stored) }

    // Unknown values use the system appearance, preserving existing installs.
    static func colorScheme(for stored: String) -> ColorScheme? {
        palette(for: stored)?.scheme
    }
}

/// The Print button on a themed window: the theme's accent with its own text color.
struct ThemePrimaryButtonStyle: ButtonStyle {
    let accent: Color
    func makeBody(configuration: Configuration) -> some View {
        let color = NSColor(accent).usingColorSpace(.sRGB) ?? .black
        let rgb = (Double(color.redComponent), Double(color.greenComponent), Double(color.blueComponent))
        let ink: Color = KasterPalette.contrast(rgb, (1,1,1)) > KasterPalette.contrast(rgb, (0,0,0)) ? .white : .black
        return configuration.label
            .foregroundColor(ink)
            .padding(.horizontal, 10).padding(.vertical, 5)
            .background(accent.opacity(configuration.isPressed ? 0.85 : 1), in: RoundedRectangle(cornerRadius: 6))
    }
}

/// Settings: a small color dot to pick any accent, its hex value, and Reset.
struct AccentColorSetting: View {
    @AppStorage private var accentHex: String
    @AppStorage("cardifyAppearance") private var appearance = "system"
    let workspace: String?
    let label: String

    init(_ label: String = "Accent color", workspace: String? = nil) {
        self.workspace = workspace
        self.label = label
        _accentHex = AppStorage(wrappedValue: "", AppearancePreference.accentKey + (workspace.map { "." + $0 } ?? ""))
    }
    @State private var field = ""
    @State private var invalid = false

    private var current: Color {
        if let (r,g,b) = AppearancePreference.rgb(hex: accentHex) { return Color(.sRGB, red: r, green: g, blue: b) }
        return workspace.flatMap { AppearancePreference.focusAccent(for: appearance, mode: $0) }
            ?? AppearancePreference.palette(for: appearance)?.accent ?? AppearancePreference.kasterPurple
    }

    var body: some View {
        HStack(spacing: 10) {
            Text(label)
            ColorPicker(label, selection: Binding(
                get: { current },
                set: { color in
                    if let hex = AppearancePreference.hex(of: NSColor(color)) { accentHex = hex; field = hex; invalid = false }
                }), supportsOpacity: false)
                .labelsHidden()
                .help("Pick any accent color")
            TextField("#6B40C2", text: $field)
                .frame(width: 90).font(.system(.body, design: .monospaced))
                .onSubmit(apply)
                .help("Type a hex color such as #2F80ED and press Return")
            if invalid { Text("Use a hex color like #2F80ED").font(.caption).foregroundStyle(.red) }
            Spacer()
            Button("Reset") { accentHex = ""; field = ""; invalid = false }
                .disabled(accentHex.isEmpty)
                .help("Restore the theme's default accent")
        }
        .onAppear { field = accentHex }
    }

    private func apply() {
        let value = field.trimmingCharacters(in: .whitespaces)
        if value.isEmpty { accentHex = ""; invalid = false; return }
        guard let (r, g, b) = AppearancePreference.rgb(hex: value) else { invalid = true; return }
        let normalized = String(format: "#%02X%02X%02X", Int(round(r * 255)), Int(round(g * 255)), Int(round(b * 255)))
        accentHex = normalized; field = normalized; invalid = false
    }
}

struct AppearanceSettings: View {
    @AppStorage("cardifyAppearance") private var storedAppearance = AppearancePreference.system.rawValue

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Picker("Appearance", selection: Binding(get: { AppearancePreference.resolved(storedAppearance) }, set: { storedAppearance = $0.rawValue })) {
                Text("System").tag(AppearancePreference.system)
                Section("Light") { ForEach(AppearancePreference.lightThemes) { Text($0.title).tag($0) } }
                Section("Light Pigments") { ForEach(AppearancePreference.lightPigments) { Text($0.title).tag($0) } }
                Section("Dark") { ForEach(AppearancePreference.darkThemes) { Text($0.title).tag($0) } }
                Section("Dark Pigments") { ForEach(AppearancePreference.darkPigments) { Text($0.title).tag($0) } }
            }.pickerStyle(.menu)
            Text(AppearancePreference.resolved(storedAppearance).summary).font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct CharcoalPrimaryTint: ViewModifier {
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue
    func body(content: Content) -> some View { content.tint(AppearancePreference.tint(for: appearance)) }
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
