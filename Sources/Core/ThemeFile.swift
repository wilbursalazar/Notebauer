import Foundation

/// A theme as a small file anyone can share: `Name.notebauer-theme`, plain JSON.
/// The built-in themes export to exactly this format, and the community library
/// (github.com/wilbursalazar/notebauer-library) holds files like it.
///
///     { "format": 1, "id": "olive-paper", "name": "Olive Paper", "author": "…",
///       "description": "…", "version": "1.0.0", "license": "CC-BY-4.0", "appearance": "light",
///       "colors": { "background": "#F1F0ED", "gradientEnd": "#E7E5E0", "text": "#343238",
///                   "accent": "#963D60", "onAccent": "#FAF7F8",
///                   "sidebar": "…", "heading": "…", "symbols": "…", "selection": "…" } }
///
/// A theme file is only colours and words: there's nothing in it that can run.
struct ThemeFile: Codable, Equatable {
    static let fileExtension = "notebauer-theme"
    static let currentFormat = 1
    /// Licences the library accepts for themes (SPDX names).
    static let licenses = ["CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "MIT"]

    struct Colors: Codable, Equatable {
        var background: String
        var gradientEnd: String
        var text: String
        var accent: String
        var onAccent: String
        var sidebar: String?
        var heading: String?
        var symbols: String?
        var selection: String?
    }

    var format: Int = ThemeFile.currentFormat
    var id: String
    var name: String
    var author: String
    var description: String
    var version: String
    var license: String
    /// "light" or "dark".
    var appearance: String
    var colors: Colors

    var isDark: Bool { appearance == "dark" }

    // MARK: Reading and writing

    static func decode(_ data: Data) throws -> ThemeFile {
        guard data.count <= 16_384 else { throw ThemeFileError.problems(["The file is too large to be a theme."]) }
        do { return try JSONDecoder().decode(ThemeFile.self, from: data) }
        catch { throw ThemeFileError.problems(["This isn't a notebauer theme file (\(Self.describe(error)))."]) }
    }

    func encoded() throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        return try encoder.encode(self) + Data("\n".utf8)
    }

    /// A safe filename for this theme ("Olive Paper.notebauer-theme").
    var filename: String {
        let cleaned = name.components(separatedBy: CharacterSet(charactersIn: "/\\:?*\"<>|")).joined(separator: " ")
            .trimmingCharacters(in: .whitespaces)
        return (cleaned.isEmpty ? id : cleaned) + "." + Self.fileExtension
    }

    // MARK: Checks (the library's robot runs the same rules: scripts/check.py there)

    /// Everything wrong with the theme, in plain words. Empty means it can be installed and shared.
    func problems(reservedIDs: Set<String> = ThemeCatalog.reservedIDs) -> [String] {
        var found: [String] = []
        if format != Self.currentFormat { found.append("Format \(format) isn't supported (use \(Self.currentFormat)).") }
        if !Self.isValidID(id) { found.append("The id \"\(id)\" must be 2–40 lowercase letters, digits or dashes, starting with a letter.") }
        else if reservedIDs.contains(id) { found.append("The id \"\(id)\" belongs to a built-in theme; choose another.") }
        let trimmedName = name.trimmingCharacters(in: .whitespaces)
        if trimmedName.isEmpty || trimmedName.count > 40 { found.append("The name must be 1–40 characters.") }
        if author.trimmingCharacters(in: .whitespaces).isEmpty || author.count > 60 { found.append("The author must be 1–60 characters.") }
        if description.count > 200 { found.append("The description must be at most 200 characters.") }
        if version.range(of: #"^\d+\.\d+(\.\d+)?$"#, options: .regularExpression) == nil { found.append("The version must look like 1.0 or 1.0.0.") }
        if !Self.licenses.contains(license) { found.append("The licence must be one of \(Self.licenses.joined(separator: ", ")).") }
        if appearance != "light" && appearance != "dark" { found.append("Appearance must be \"light\" or \"dark\".") }

        let named: [(String, String?)] = [("background", colors.background), ("gradientEnd", colors.gradientEnd), ("text", colors.text),
                                          ("accent", colors.accent), ("onAccent", colors.onAccent), ("sidebar", colors.sidebar),
                                          ("heading", colors.heading), ("symbols", colors.symbols), ("selection", colors.selection)]
        for (key, value) in named {
            if let value, Self.hex(value) == nil { found.append("\(key) \"\(value)\" must be a colour like #2F80ED.") }
        }
        guard let background = Self.hex(colors.background), let text = Self.hex(colors.text),
              let accent = Self.hex(colors.accent), let onAccent = Self.hex(colors.onAccent) else { return found }
        // Readability, using the same contrast measure as the web's accessibility guidelines.
        if Self.contrast(text, background) < 4.5 { found.append(String(format: "Text is too faint on the background (contrast %.1f, needs 4.5).", Self.contrast(text, background))) }
        if Self.contrast(accent, background) < 3 { found.append(String(format: "The accent is too faint on the background (contrast %.1f, needs 3).", Self.contrast(accent, background))) }
        if Self.contrast(onAccent, accent) < 3 { found.append(String(format: "onAccent is too faint on the accent (contrast %.1f, needs 3).", Self.contrast(onAccent, accent))) }
        if let heading = colors.heading.flatMap(Self.hex), Self.contrast(heading, background) < 4.5 {
            found.append("Headings are too faint on the background (needs contrast 4.5).")
        }
        // Light themes stay below pure white (no glare); dark themes stay dark.
        let light = Self.luminance(background)
        if appearance == "light" && (background == 0xFFFFFF || light < 0.4) { found.append("A light theme's background must be light, and not pure white.") }
        if appearance == "dark" && light > 0.2 { found.append("A dark theme's background must be dark.") }
        return found
    }

    static func isValidID(_ id: String) -> Bool {
        id.range(of: #"^[a-z][a-z0-9-]{1,39}$"#, options: .regularExpression) != nil
    }

    /// "#6B40C2" → 0x6B40C2 (exactly # and six hex digits).
    static func hex(_ value: String) -> UInt32? {
        guard value.count == 7, value.hasPrefix("#") else { return nil }
        let digits = value.dropFirst()
        guard digits.allSatisfy(\.isHexDigit) else { return nil }
        return UInt32(digits, radix: 16)
    }
    static func hexString(_ value: UInt32) -> String { String(format: "#%06X", value & 0xFFFFFF) }

    static func luminance(_ hex: UInt32) -> Double {
        func channel(_ byte: UInt32) -> Double {
            let v = Double(byte & 0xff) / 255
            return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(hex >> 16) + 0.7152 * channel(hex >> 8) + 0.0722 * channel(hex)
    }
    static func contrast(_ a: UInt32, _ b: UInt32) -> Double {
        let la = luminance(a), lb = luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    private static func describe(_ error: Error) -> String {
        switch error {
        case DecodingError.keyNotFound(let key, _): return "missing \"\(key.stringValue)\""
        case DecodingError.typeMismatch(_, let context), DecodingError.valueNotFound(_, let context):
            return "\"\(context.codingPath.map(\.stringValue).joined(separator: "."))\" has the wrong kind of value"
        case DecodingError.dataCorrupted: return "not valid JSON"
        default: return error.localizedDescription
        }
    }

    // MARK: Converting

    var themeColors: ThemeColors? {
        guard let background = Self.hex(colors.background), let gradientEnd = Self.hex(colors.gradientEnd), let text = Self.hex(colors.text),
              let accent = Self.hex(colors.accent), let onAccent = Self.hex(colors.onAccent) else { return nil }
        return ThemeColors(background: background, gradientEnd: gradientEnd, text: text, accent: accent, onAccent: onAccent, dark: isDark,
                           sidebar: colors.sidebar.flatMap(Self.hex), heading: colors.heading.flatMap(Self.hex),
                           symbols: colors.symbols.flatMap(Self.hex), selection: colors.selection.flatMap(Self.hex))
    }

    init(id: String, name: String, author: String, description: String, version: String = "1.0.0",
         license: String = "CC-BY-4.0", colors theme: ThemeColors) {
        self.id = id; self.name = name; self.author = author; self.description = description
        self.version = version; self.license = license; appearance = theme.dark ? "dark" : "light"
        colors = Colors(background: Self.hexString(theme.background), gradientEnd: Self.hexString(theme.gradientEnd),
                        text: Self.hexString(theme.text), accent: Self.hexString(theme.accent), onAccent: Self.hexString(theme.onAccent),
                        sidebar: theme.sidebar.map(Self.hexString), heading: theme.heading.map(Self.hexString),
                        symbols: theme.symbols.map(Self.hexString), selection: theme.selection.map(Self.hexString))
    }
}

enum ThemeFileError: LocalizedError, Equatable {
    case problems([String])
    var errorDescription: String? {
        switch self { case .problems(let list): return list.joined(separator: "\n") }
    }
}

/// Themes you've installed (from the library or a file), kept in
/// Application Support/<app>/Themes as .notebauer-theme files.
enum InstalledThemes {
    /// Where installed themes live. Tests point this somewhere temporary.
    nonisolated(unsafe) static var folder: URL = {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        return support.appendingPathComponent(Bundle.main.bundleIdentifier ?? "com.wilbursalazar.cardify.mac", isDirectory: true)
            .appendingPathComponent("Themes", isDirectory: true)
    }()

    private nonisolated(unsafe) static var cache: [ThemeFile]?
    private static let lock = NSLock()

    /// Posted after a theme is installed or removed, so open windows can redraw.
    static let didChange = Notification.Name("NotebauerInstalledThemesDidChange")

    /// Every valid installed theme, sorted by name (read once, then kept until something changes).
    static var all: [ThemeFile] {
        lock.lock(); defer { lock.unlock() }
        if let cache { return cache }
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        let themes = files.filter { $0.pathExtension == ThemeFile.fileExtension }
            .compactMap { try? ThemeFile.decode(Data(contentsOf: $0)) }
            .filter { $0.problems().isEmpty }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        var seen = Set<String>()
        let unique = themes.filter { seen.insert($0.id).inserted }
        cache = unique
        return unique
    }

    static func reload() {
        lock.lock(); cache = nil; lock.unlock()
        NotificationCenter.default.post(name: didChange, object: nil)
    }

    static func file(for id: String) -> URL { folder.appendingPathComponent(id + "." + ThemeFile.fileExtension) }

    static func isInstalled(_ id: String) -> Bool { all.contains { $0.id == id } }
    static func installed(_ id: String) -> ThemeFile? { all.first { $0.id == id } }

    /// Checks and installs a theme file's contents (replacing an older copy of the same theme).
    @discardableResult
    static func install(_ data: Data) throws -> ThemeFile {
        let theme = try ThemeFile.decode(data)
        let problems = theme.problems()
        guard problems.isEmpty else { throw ThemeFileError.problems(problems) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try theme.encoded().write(to: file(for: theme.id), options: .atomic)
        reload()
        return theme
    }

    /// Moves an installed theme to the Trash (or deletes it if there's no Trash).
    static func remove(_ id: String) throws {
        let url = file(for: id)
        guard FileManager.default.fileExists(atPath: url.path) else { reload(); return }
        #if os(macOS)
        try FileManager.default.trashItem(at: url, resultingItemURL: nil)
        #else
        try FileManager.default.removeItem(at: url)
        #endif
        reload()
    }
}
