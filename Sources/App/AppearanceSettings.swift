import SwiftUI
import AppKit

/// One theme's colors. Every theme gets the same parts, so each is designed as a whole:
/// a backdrop that eases from `background` into `gradientEnd`, text, one accent, and the text
/// color that sits on the accent (the Print button).
struct NotebauerPalette {
    let background: Color
    let gradientEnd: Color
    let text: Color
    let accent: Color
    let onAccent: Color
    let scheme: ColorScheme
    /// Graphite's finer colours (nil in themes without them).
    var sidebar: Color?
    var nsHeading: NSColor?
    var nsSymbols: NSColor?
    var nsSelection: NSColor?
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
    // Day: neutral paper, warm paper, sage fog.
    case pencil
    case paper
    case fog
    // Night: Slate (stored as "inkwell"), Midnight, Harbor.
    case inkwell
    case midnight
    case harbor

    var id: String { rawValue }
    var title: String {
        switch self {
        case .inkwell: return "Slate"
        default: return rawValue.capitalized
        }
    }
    var summary: String {
        switch self {
        case .system: return "Follows macOS light and dark mode"
        case .paper: return "Warm off-white paper with ink-blue links"
        case .fog: return "Sage-tinted grey with green links"
        case .harbor: return "Deep blue-grey with teal links: cool but soft at night"
        case .midnight: return "Near-black easing into violet, with crisp white text"
        case .pencil: return "Neutral paper, dark ink and a muted berry accent"
        case .inkwell: return "Violet-grey paper, pale ink and lavender links"
        }
    }

    /// Each theme's palette, from the catalog the iPad app shares (System uses macOS's own colors).
    var palette: NotebauerPalette? { self == .system ? nil : Self.palette(for: rawValue) }

    static func makePalette(_ c: ThemeColors) -> NotebauerPalette {
        var palette = NotebauerPalette(background: c.background, gradientEnd: c.gradientEnd, text: c.text, accent: c.accent, onAccent: c.onAccent, scheme: c.dark ? .dark : .light)
        func ns(_ hex: UInt32?) -> NSColor? {
            hex.map { NSColor(srgbRed: CGFloat(($0 >> 16) & 0xff) / 255, green: CGFloat(($0 >> 8) & 0xff) / 255, blue: CGFloat($0 & 0xff) / 255, alpha: 1) }
        }
        palette.sidebar = ns(c.sidebar).map { Color(nsColor: $0) }
        palette.nsHeading = ns(c.heading); palette.nsSymbols = ns(c.symbols); palette.nsSelection = ns(c.selection)
        return palette
    }

    static let lightThemes: [AppearancePreference] = [.pencil, .paper, .fog]
    static let darkThemes: [AppearancePreference] = [.inkwell, .midnight, .harbor]
    static var allLight: [AppearancePreference] { lightThemes }
    static var allDark: [AppearancePreference] { darkThemes }

    /// The stored choice, with retired names mapped forward ("light" → Dawn, "dark" → Midnight).
    static func resolved(_ stored: String) -> AppearancePreference {
        AppearancePreference(rawValue: ThemeCatalog.resolve(stored)) ?? .system
    }
    /// Any theme's palette, built-in or installed from the library (nil = System).
    static func palette(for stored: String) -> NotebauerPalette? { ThemeCatalog.colors(for: stored).map(makePalette) }

    static var midnightBackground: Color { midnight.palette!.background }
    static var midnightAccent: Color { midnight.palette!.accent }
    // Notebauer brand purple, sampled from the wizard icon. Lighter in dark mode for contrast.
    static let notebauerPurple = Color(nsColor: NSColor(name: "NotebauerPurple") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(red: 0.71, green: 0.56, blue: 0.94, alpha: 1)
            : NSColor(red: 0.42, green: 0.25, blue: 0.76, alpha: 1)
    })
    // Soft lavender for selected rows and table headers.
    static let notebauerSelection = Color(nsColor: NSColor(name: "NotebauerSelection") { appearance in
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
    /// The accent in use everywhere: the custom color if set, else the theme's, else Notebauer purple.
    static var currentAccent: Color { tint(for: UserDefaults.standard.string(forKey: "cardifyAppearance") ?? "") ?? notebauerPurple }
    /// Fill for selected rows: a soft wash of the accent.
    static func selectionFill(for stored: String) -> Color {
        if let custom = customAccent() { return custom.opacity(0.2) }
        return foreground(for: stored) == nil ? notebauerSelection : (accent(for: stored) ?? notebauerPurple).opacity(0.22)
    }

    static func tint(for stored: String) -> Color? { customAccent() ?? palette(for: stored)?.accent ?? notebauerPurple }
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
        let ink: Color = NotebauerPalette.contrast(rgb, (1,1,1)) > NotebauerPalette.contrast(rgb, (0,0,0)) ? .white : .black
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
            ?? AppearancePreference.palette(for: appearance)?.accent ?? AppearancePreference.notebauerPurple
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
    /// Redraws the menu when a theme is installed or removed.
    @State private var themesVersion = 0

    var body: some View {
        let current = ThemeCatalog.resolve(storedAppearance)
        VStack(alignment: .leading, spacing: 4) {
            Picker("Appearance", selection: Binding(get: { current }, set: { storedAppearance = $0 })) {
                Text("System").tag("system")
                Section("Light") { ForEach(ThemeCatalog.light) { Text($0.title).tag($0.id) } }
                Section("Dark") { ForEach(ThemeCatalog.dark) { Text($0.title).tag($0.id) } }
            }.pickerStyle(.menu).id(themesVersion)
            Text(current == "system" ? AppearancePreference.system.summary : ThemeCatalog.summary(current))
                .font(.caption).foregroundStyle(.secondary)
        }
        .onReceive(NotificationCenter.default.publisher(for: InstalledThemes.didChange)) { _ in themesVersion += 1 }
    }
}

struct CharcoalPrimaryTint: ViewModifier {
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue
    func body(content: Content) -> some View { content.tint(AppearancePreference.tint(for: appearance)) }
}
