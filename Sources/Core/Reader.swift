import Foundation
import CoreGraphics

// MARK: What's being read

/// A PDF open in Kaster's Reader and how to cite it. Zotero PDFs cite through Zotero (your
/// citation style, page links); PDFs in the vault use a citation entered once (`ManualCitation`).
struct ReaderSource: Equatable {
    let pdf: URL
    /// Set for Zotero PDFs: the item (with its citation) and its PDF attachment key.
    let zotero: ZoteroSource?
    /// Set for vault PDFs: author, title, year.
    let manual: ManualCitation?
    /// For vault PDFs: the PDF's path relative to the vault (where its highlights are kept).
    let vaultPath: String?

    var title: String {
        if let zotero { return zotero.cite }
        if let manual, !manual.title.isEmpty { return manual.title }
        return pdf.deletingPathExtension().lastPathComponent
    }
}

/// A citation for a PDF that isn't in Zotero, entered once and kept in the vault.
struct ManualCitation: Codable, Equatable {
    var author: String
    var title: String
    var year: String

    /// "Lim, *The Notecard System* (2014)" — in the same spirit as a Chicago note.
    var markdown: String {
        let parts = [author.trimmingCharacters(in: .whitespaces), title.isEmpty ? "" : "*\(title.trimmingCharacters(in: .whitespaces))*"].filter { !$0.isEmpty }
        let year = self.year.trimmingCharacters(in: .whitespaces)
        return parts.joined(separator: ", ") + (year.isEmpty ? "" : " (\(year))")
    }
}

// MARK: Highlights

/// A highlight in a PDF: a passage of text, or a box around a figure. Positions are in PDF page
/// coordinates (points, origin at the bottom left), the same as Zotero annotations use.
struct ReaderHighlight: Codable, Equatable, Identifiable {
    enum Kind: String, Codable { case text, area }
    /// The Zotero annotation key, or a UUID for vault PDFs.
    var id: String
    var kind: Kind
    var pageIndex: Int
    /// The printed page number ("42", "xii"), or the PDF page number when the PDF has no labels.
    var pageLabel: String
    var text: String
    var rects: [CGRect]
    var color: String = ReaderHighlight.yellow
    /// The card made from it, relative to the vault (without ".md"), when there is one.
    var card: String?
    var created = Date()

    static let yellow = "#ffd400"
    static let colors = ["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5"]
}

/// How a card made from a highlight joins the vault (Settings ▸ Reader). Quick by default.
enum HighlightCardMode: String, CaseIterable, Identifiable {
    case quick, research, zettel, ask
    var id: String { rawValue }
    static let key = "kasterHighlightCardMode"
    var title: String {
        switch self {
        case .quick: return "Quick card"
        case .research: return "Research card (quote and response)"
        case .zettel: return "Numbered Zettel card"
        case .ask: return "Ask each time"
        }
    }
    var mode: KasterMode {
        switch self {
        case .research: return .research
        case .zettel: return .zettel
        case .quick, .ask: return .quick
        }
    }
}

enum HighlightCards {
    /// A card title from the passage: its first words, at most about 60 characters, ending on a
    /// whole word, without trailing punctuation.
    static func title(from text: String) -> String {
        let flat = text.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        var title = ""
        for word in flat.split(separator: " ") {
            let next = title.isEmpty ? String(word) : title + " " + word
            if next.count > 60 { break }
            title = next
        }
        if title.isEmpty { title = String(flat.prefix(60)) }
        title = title.trimmingCharacters(in: CharacterSet(charactersIn: ".,;:!?—–-\"'“”‘’()[] "))
        let cleaned = KasterVault.cleanTitle(title)
        return cleaned.isEmpty ? "Highlight" : cleaned
    }

    /// The passage as Markdown blockquote lines (hyphenation at line ends rejoined).
    static func quote(_ text: String) -> String {
        let joined = text.replacingOccurrences(of: "-\\s*\\n\\s*", with: "", options: .regularExpression)
            .replacingOccurrences(of: "\\s*\\n\\s*", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return "> " + joined
    }

    /// The footnote text: the citation with the page, linking back to the highlight.
    static func citation(for source: ReaderSource, highlight: ReaderHighlight) -> String {
        if let zotero = source.zotero {
            var footnote = ZoteroFootnote.citation(zotero, page: highlight.pageLabel)
            // Point the page link at the highlight itself, so it opens right there.
            if let attachment = zotero.pdf {
                let base = "zotero://open-pdf/\(zotero.attachmentPath(attachment))"
                footnote = footnote.replacingOccurrences(of: "(\(base)?page=", with: "(\(base)?annotation=\(highlight.id)&page=")
            }
            return footnote
        }
        let cite = source.manual?.markdown ?? "*\(source.title)*"
        guard let path = source.vaultPath else { return "\(cite), \(highlight.pageLabel)." }
        let link = ReaderLinks.vaultLink(path: path, page: highlight.pageIndex + 1, highlight: highlight.id)
        return "\(cite), [\(ZoteroFootnote.escapeLabel(highlight.pageLabel))](\(link))."
    }

    /// The new card's text. `image` is a Markdown image for figure highlights.
    static func card(_ highlight: ReaderHighlight, source: ReaderSource, mode: KasterMode, title given: String? = nil, image: String? = nil) -> String {
        let title = given ?? (highlight.kind == .area ? "Figure from \(source.title), \(highlight.pageLabel)" : self.title(from: highlight.text))
        let body: String
        switch (highlight.kind, image) {
        case (.area, let image?): body = image + "[^1]"
        default: body = quote(highlight.text) + "[^1]"
        }
        let footnote = "[^1]: " + citation(for: source, highlight: highlight) + "\n"
        switch mode {
        case .research: return "# \(title)\n\n## Quotation\n\n\(body)\n\n## Response\n\n\n\n\(footnote)"
        case .zettel: return "# \(title)\n\n\(body)\n\n\n\n## Related cards\n\n\(footnote)"
        case .quick, .bibliography: return "# \(title)\n\n\(body)\n\n\(footnote)"
        }
    }
}

// MARK: Links back to a highlight

enum ReaderLinks {
    /// A vault PDF link from a card: "Attachments/Lim.pdf#page=42&highlight=ID" (encoded path).
    static func vaultLink(path: String, page: Int, highlight: String?) -> String {
        let encoded = path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "()#?"))) ?? path
        return "/" + encoded + "#page=\(page)" + (highlight.map { "&highlight=\($0)" } ?? "")
    }

    struct Target: Equatable {
        enum PDF: Equatable { case zotero(attachment: String, library: String), vault(String) }
        let pdf: PDF
        /// 1-based PDF page, when given.
        let page: Int?
        let highlight: String?
    }

    /// Reads a link that opens a PDF in the Reader: a Zotero open-pdf link, or a vault PDF link
    /// from `vaultLink` (paths start with "/" = from the vault root).
    static func parse(_ raw: String) -> Target? {
        if let components = URLComponents(string: raw), components.scheme?.lowercased() == "zotero" {
            guard components.host?.lowercased() == "open-pdf" else { return nil }
            let parts = components.path.split(separator: "/").map(String.init)
            guard let items = parts.firstIndex(of: "items"), items + 1 < parts.count else { return nil }
            let library = parts.first == "groups" && parts.count > 1 ? parts[1] : "personal"
            let query = components.queryItems ?? []
            return Target(pdf: .zotero(attachment: parts[items + 1], library: library),
                          page: query.first { $0.name == "page" }?.value.flatMap { Int($0) },
                          highlight: query.first { $0.name == "annotation" }?.value)
        }
        guard raw.hasPrefix("/") else { return nil }
        let pieces = raw.dropFirst().split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
        guard let path = String(pieces[0]).removingPercentEncoding, path.lowercased().hasSuffix(".pdf") else { return nil }
        var page: Int?, highlight: String?
        if pieces.count == 2 {
            for pair in pieces[1].split(separator: "&") {
                let kv = pair.split(separator: "=", maxSplits: 1).map(String.init)
                guard kv.count == 2 else { continue }
                if kv[0] == "page" { page = Int(kv[1]) }
                if kv[0] == "highlight" { highlight = kv[1] }
            }
        }
        return Target(pdf: .vault(path), page: page, highlight: highlight)
    }
}

// MARK: Kept in the vault: citations and highlights of vault PDFs

/// `.kaster-reader.json` at the vault root: citations entered for PDFs that aren't in Zotero, and
/// their highlights, keyed by the PDF's vault path. Plain JSON, readable by anyone.
struct ReaderVaultFile: Codable, Equatable {
    struct Entry: Codable, Equatable {
        var citation: ManualCitation?
        var highlights: [ReaderHighlight] = []
        /// Highlight id → the card made from it (vault path without ".md"); Zotero PDFs too.
        var cards: [String: String]?
        /// Numbered cards from this PDF branch under this card ID (Settings ▸ Reader ▸ Zettel).
        var zettelParent: String?
    }

    /// The entry key for a Zotero PDF (its highlights live in Zotero; cards are remembered here).
    static func zoteroKey(_ attachment: String) -> String { "zotero:" + attachment }
    var pdfs: [String: Entry] = [:]

    static func url(_ root: URL) -> URL { root.appendingPathComponent(".kaster-reader.json") }

    static func read(_ root: URL) -> ReaderVaultFile {
        guard let data = try? Data(contentsOf: url(root)) else { return ReaderVaultFile() }
        let decoder = JSONDecoder(); decoder.dateDecodingStrategy = .iso8601
        return (try? decoder.decode(ReaderVaultFile.self, from: data)) ?? ReaderVaultFile()
    }

    func encoded() throws -> Data {
        let encoder = JSONEncoder(); encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return try encoder.encode(self)
    }

    /// Saves through the journaled vault changes, as a guarded update when the file exists, so an
    /// edit made meanwhile on another device is never overwritten.
    func save(to root: URL, previous: Data?, changes: VaultChanges) throws {
        let next = try encoded()
        let path = Self.url(root).path
        let step: VaultChange.Step = previous.map { .update(path, from: $0, to: next) } ?? .write(path, next)
        try changes.apply(VaultChange(summary: "Save Reader highlights", steps: [step]))
    }
}

// MARK: Zotero annotations

/// Highlights for Zotero PDFs are saved as real Zotero annotations, through Zotero's local API
/// (Zotero 10+): they show in Zotero and sync with the library. Writing needs a local API key,
/// which Zotero grants after asking the person once (Allow / Always Allow / Deny).
enum ZoteroAnnotations {
    /// Zotero's sort key: page index | character offset | distance from the top, zero-padded.
    static func sortIndex(pageIndex: Int, offset: Int, top: Int) -> String {
        String(format: "%05d|%06d|%05d", max(0, pageIndex), max(0, offset), max(0, top))
    }

    /// The annotation item to create, in Zotero's JSON. `pageHeight` gives the top distance.
    static func item(for highlight: ReaderHighlight, attachment: String, pageHeight: CGFloat, offset: Int = 0) -> [String: Any] {
        let rects = highlight.rects.map { [Double($0.minX), Double($0.minY), Double($0.maxX), Double($0.maxY)] }
        let top = Int(pageHeight - (highlight.rects.map(\.maxY).max() ?? pageHeight))
        let position: [String: Any] = ["pageIndex": highlight.pageIndex, "rects": rects]
        let positionJSON = (try? JSONSerialization.data(withJSONObject: position)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        var item: [String: Any] = [
            "itemType": "annotation",
            "parentItem": attachment,
            "annotationType": highlight.kind == .area ? "image" : "highlight",
            "annotationComment": "",
            "annotationColor": highlight.color,
            "annotationPageLabel": highlight.pageLabel,
            "annotationSortIndex": sortIndex(pageIndex: highlight.pageIndex, offset: offset, top: top),
            "annotationPosition": positionJSON,
        ]
        if highlight.kind == .text { item["annotationText"] = highlight.text }
        return item
    }

    /// Highlights from Zotero's annotation items (as returned by /items/<attachment>/children).
    static func highlights(from items: [[String: Any]]) -> [ReaderHighlight] {
        items.compactMap { entry in
            guard let data = entry["data"] as? [String: Any], data["itemType"] as? String == "annotation",
                  let key = data["key"] as? String, let type = data["annotationType"] as? String,
                  type == "highlight" || type == "image" || type == "underline",
                  let positionText = data["annotationPosition"] as? String,
                  let positionData = positionText.data(using: .utf8),
                  let position = try? JSONSerialization.jsonObject(with: positionData) as? [String: Any],
                  let pageIndex = position["pageIndex"] as? Int else { return nil }
            let rects = (position["rects"] as? [[Double]] ?? []).compactMap { r -> CGRect? in
                guard r.count == 4 else { return nil }
                return CGRect(x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1])
            }
            return ReaderHighlight(id: key, kind: type == "image" ? .area : .text, pageIndex: pageIndex,
                                   pageLabel: data["annotationPageLabel"] as? String ?? String(pageIndex + 1),
                                   text: data["annotationText"] as? String ?? "", rects: rects,
                                   color: data["annotationColor"] as? String ?? ReaderHighlight.yellow)
        }
        .sorted { ($0.pageIndex, -($0.rects.first?.maxY ?? 0)) < ($1.pageIndex, -($1.rects.first?.maxY ?? 0)) }
    }
}

/// Talks to Zotero's local API for annotations: list, ask permission, create, delete.
struct ZoteroAnnotationService {
    enum Failure: Error, Equatable, LocalizedError {
        case notRunning, denied, needsPermission, rejected(Int, String)
        var errorDescription: String? {
            switch self {
            case .notRunning: return "Zotero isn't running. Open Zotero to save highlights there."
            case .denied: return "Zotero didn't allow Kaster to save highlights."
            case .needsPermission: return "Zotero needs to allow Kaster first."
            case .rejected(let status, let message): return "Zotero refused the highlight (\(status)): \(message)"
            }
        }
    }
    static let keyDefaults = "kasterZoteroLocalKey"
    var base = URL(string: "http://127.0.0.1:23119/api")!
    var session: URLSession = .shared
    var defaults: UserDefaults = .standard

    private func prefix(_ library: String) -> String { library == "personal" ? "users/0" : "groups/\(library)" }

    /// The attachment's annotations, plus Zotero's server ID (needed for writes).
    func list(attachment: String, library: String) async throws -> (highlights: [ReaderHighlight], serverID: String?) {
        var request = URLRequest(url: base.appendingPathComponent("\(prefix(library))/items/\(attachment)/children"))
        request.timeoutInterval = 10
        let (data, response) = try await fetch(request)
        let items = (try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]) ?? []
        return (ZoteroAnnotations.highlights(from: items), (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Zotero-Server-ID"))
    }

    /// Asks Zotero for a key (Zotero shows Allow / Always Allow / Deny). Kept only if "Always".
    func authorize() async throws -> String {
        var request = URLRequest(url: base.appendingPathComponent("local/authorize"))
        request.httpMethod = "POST"
        request.timeoutInterval = 120
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["appName": "Kaster"])
        let (data, response) = try await fetch(request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200, let json = try JSONSerialization.jsonObject(with: data) as? [String: Any], let key = json["key"] as? String else { throw Failure.denied }
        if json["remember"] as? Bool == true { defaults.set(key, forKey: Self.keyDefaults) } else { defaults.removeObject(forKey: Self.keyDefaults) }
        return key
    }

    /// Creates the annotation and returns its new key. Asks for permission when needed.
    func create(_ item: [String: Any], library: String, serverID: String) async throws -> String {
        let key = try await currentKey()
        var request = URLRequest(url: base.appendingPathComponent("\(prefix(library))/items"))
        request.httpMethod = "POST"
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(key, forHTTPHeaderField: "Zotero-API-Key")
        request.setValue(serverID, forHTTPHeaderField: "Zotero-Server-ID")
        request.httpBody = try JSONSerialization.data(withJSONObject: [item])
        let (data, response) = try await fetch(request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { defaults.removeObject(forKey: Self.keyDefaults); throw Failure.needsPermission }
        guard (200..<300).contains(status), let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw Failure.rejected(status, String(data: data, encoding: .utf8) ?? "")
        }
        if let success = json["successful"] as? [String: Any], let first = success.values.first as? [String: Any], let created = first["key"] as? String { return created }
        if let success = json["success"] as? [String: String], let created = success.values.first { return created }
        throw Failure.rejected(status, (json["failed"].map { "\($0)" }) ?? "no key returned")
    }

    /// Deletes an annotation (used to remove a highlight).
    func delete(key annotation: String, version: Int?, library: String, serverID: String) async throws {
        let key = try await currentKey()
        var request = URLRequest(url: base.appendingPathComponent("\(prefix(library))/items/\(annotation)"))
        request.httpMethod = "DELETE"
        request.setValue(key, forHTTPHeaderField: "Zotero-API-Key")
        request.setValue(serverID, forHTTPHeaderField: "Zotero-Server-ID")
        if let version { request.setValue(String(version), forHTTPHeaderField: "If-Unmodified-Since-Version") }
        let (data, response) = try await fetch(request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { defaults.removeObject(forKey: Self.keyDefaults); throw Failure.needsPermission }
        guard (200..<300).contains(status) else { throw Failure.rejected(status, String(data: data, encoding: .utf8) ?? "") }
    }

    private func currentKey() async throws -> String {
        if let saved = defaults.string(forKey: Self.keyDefaults), !saved.isEmpty { return saved }
        return try await authorize()
    }

    private func fetch(_ request: URLRequest) async throws -> (Data, URLResponse) {
        do { return try await session.data(for: request) }
        catch { throw Failure.notRunning }
    }
}
