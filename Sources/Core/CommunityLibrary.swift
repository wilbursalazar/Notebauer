import Foundation

/// The notebauer Library: themes, official add-ons and shared decks anyone can browse at
/// notebauer.com/library or in Settings. It lives in a public GitHub repository
/// (github.com/wilbursalazar/notebauer-library); its robot checks every submission and writes
/// `catalog.json`, which is all the app reads. Nothing is downloaded from anywhere else.
enum CommunityLibrary {
    static let repository = "wilbursalazar/notebauer-library"
    static let base = URL(string: "https://raw.githubusercontent.com/\(repository)/main/")!
    static let catalogURL = base.appendingPathComponent("catalog.json")
    static let website = URL(string: "https://notebauer.com/library.html")!
    static let urlScheme = "notebauer"

    struct Catalog: Codable, Equatable {
        var format: Int
        var updated: String?
        var themes: [ThemeEntry]
        var addons: [AddonEntry]
        var decks: [DeckEntry]
    }

    /// A theme in the library: the theme file's own fields, plus where the file is.
    struct ThemeEntry: Codable, Equatable, Identifiable {
        var theme: ThemeFile
        /// Path inside the library ("themes/olive-paper.notebauer-theme").
        var file: String
        /// The themes that come with notebauer (shown, not installed).
        var builtIn: Bool
        var id: String { theme.id }
    }

    /// An official add-on: a feature that ships inside notebauer, off until you switch it on.
    struct AddonEntry: Codable, Equatable, Identifiable {
        var id: String
        var name: String
        var summary: String
        var details: String?
        /// "available" or "in-development".
        var status: String
        /// The first notebauer version that includes it.
        var minimumVersion: String?
        var isAvailable: Bool { status == "available" }
    }

    /// A shared study deck (installed with the Study add-on).
    struct DeckEntry: Codable, Equatable, Identifiable {
        var id: String
        var name: String
        var author: String
        var description: String
        var license: String
        var cards: Int
        var folder: String
    }

    static func decode(_ data: Data) throws -> Catalog {
        try JSONDecoder().decode(Catalog.self, from: data)
    }

    /// Only files inside the library may be fetched: no other hosts, no "..".
    static func url(forLibraryPath path: String) -> URL? {
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        guard !path.isEmpty, !path.hasPrefix("/"), parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." }),
              path.range(of: #"^[A-Za-z0-9._/-]+$"#, options: .regularExpression) != nil else { return nil }
        return URL(string: path, relativeTo: base)?.absoluteURL
    }

    static func fetchCatalog(session: URLSession = .shared) async throws -> Catalog {
        var request = URLRequest(url: catalogURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("notebauer", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await session.data(for: request)
        try check(response)
        return try decode(data)
    }

    /// Downloads a library theme and installs it (it's checked again here, not just by the robot).
    @discardableResult
    static func install(_ entry: ThemeEntry, session: URLSession = .shared) async throws -> ThemeFile {
        guard let url = url(forLibraryPath: entry.file) else { throw LibraryError.badPath }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("notebauer", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await session.data(for: request)
        try check(response)
        let theme = try ThemeFile.decode(data)
        guard theme.id == entry.id else { throw LibraryError.mismatch }
        return try InstalledThemes.install(data)
    }

    private static func check(_ response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse else { return }
        guard (200..<300).contains(http.statusCode) else { throw LibraryError.status(http.statusCode) }
    }

    /// What an Install button on the website asks for:
    /// notebauer://install?theme=olive-paper, ?addon=study or ?deck=latin-verbs.
    enum Request: Equatable {
        case theme(String), addon(String), deck(String)
        var id: String { switch self { case .theme(let id), .addon(let id), .deck(let id): return id } }
    }

    static func request(from url: URL) -> Request? {
        guard url.scheme?.lowercased() == urlScheme, url.host?.lowercased() == "install",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems, items.count == 1,
              let value = items[0].value, ThemeFile.isValidID(value) else { return nil }
        switch items[0].name {
        case "theme": return .theme(value)
        case "addon": return .addon(value)
        case "deck": return .deck(value)
        default: return nil
        }
    }

    enum LibraryError: LocalizedError, Equatable {
        case badPath, mismatch, status(Int), notFound(String)
        var errorDescription: String? {
            switch self {
            case .badPath: return "The library listed a file in a place notebauer won't download from."
            case .mismatch: return "The downloaded file doesn't match the library's listing."
            case .status(let code): return "The library couldn't be reached (error \(code))."
            case .notFound(let id): return "\"\(id)\" isn't in the notebauer Library."
            }
        }
    }
}
