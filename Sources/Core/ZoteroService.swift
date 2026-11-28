import Foundation

/// Everything Wordbauer asks the running Zotero (its local API at 127.0.0.1:23119): libraries,
/// collections, searches, an item's PDF, and formatted bibliography entries. Read-only.
struct ZoteroService {
    /// Sends a request (replaceable in tests).
    var fetch: (URLRequest) async throws -> (Data, URLResponse) = { try await URLSession.shared.data(for: $0) }

    enum Failure: Error, Equatable {
        /// Zotero isn't running or doesn't allow local access.
        case unreachable
        /// Zotero answered with an error (the message says what to do).
        case refused(String)
        case unreadable
    }

    private func get<T: Decodable>(_ request: URLRequest, as type: T.Type) async throws -> T {
        let data: Data, response: URLResponse
        do { (data, response) = try await fetch(request) } catch { throw Failure.unreachable }
        guard let http = response as? HTTPURLResponse else { throw Failure.unreadable }
        guard http.statusCode == 200 else { throw Failure.refused(ZoteroSearchAPI.responseError(http.statusCode)) }
        do { return try JSONDecoder().decode(T.self, from: data) } catch { throw Failure.unreadable }
    }

    /// My Library followed by the group libraries, A–Z.
    func libraries() async -> [ZoteroLibrary] {
        let groups = (try? await get(ZoteroSearchAPI.groupsRequest(), as: [ZoteroGroup].self)) ?? []
        return [.personal] + groups.map { ZoteroLibrary(id: String($0.id), name: $0.title) }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    func collections(in library: ZoteroLibrary) async -> [ZoteroCollection] {
        (try? await get(ZoteroSearchAPI.collectionsRequest(library: library), as: [ZoteroCollection].self)) ?? []
    }

    /// One page of top-level items, newest first, with citations in `style`.
    func search(library: ZoteroLibrary, query: String, fullText: Bool, start: Int, collection: String?, style: String) async throws -> [ZoteroItem] {
        try await get(ZoteroSearchAPI.itemsRequest(library: library, query: query, fullText: fullText, start: start, collection: collection, style: style), as: [ZoteroItem].self)
    }

    /// The item's PDF (or EPUB) attachment key, so a page can open in Zotero's reader.
    func attachment(for source: ZoteroSource, timeout: TimeInterval = 10) async -> String? {
        var request = ZoteroSearchAPI.childrenRequest(library: source.zoteroLibrary, key: source.key)
        request.timeoutInterval = timeout
        guard let children = try? await get(request, as: [ZoteroChild].self) else { return nil }
        return ZoteroSearchAPI.readableAttachment(in: children)
    }

    /// A picked search result as a source: Zotero's short citation (or a plain description) and its PDF.
    func source(for item: ZoteroItem, in library: ZoteroLibrary) async -> ZoteroSource {
        let cite = item.citation.map { ZoteroCitation.markdown(fromHTML: $0) }.flatMap { $0.isEmpty ? nil : $0 } ?? item.description
        let draft = ZoteroSource(key: item.key, library: library.id, cite: cite)
        return ZoteroSource(key: item.key, library: library.id, pdf: await attachment(for: draft), cite: cite)
    }

    /// The source an attachment belongs to (for a card link that names only the PDF attachment):
    /// its parent item with Zotero's citation in `style`, and the attachment as its PDF.
    func source(forAttachment attachment: String, in library: ZoteroLibrary, style: String) async -> ZoteroSource? {
        struct Attachment: Decodable { struct Details: Decodable { let parentItem: String? }; let data: Details }
        guard let found = try? await get(ZoteroSearchAPI.request("\(library.prefix)/items/\(attachment)", timeout: 10), as: Attachment.self),
              let parent = found.data.parentItem else { return nil }
        var params = [URLQueryItem(name: "include", value: "data,citation")]
        if !style.isEmpty { params.append(URLQueryItem(name: "style", value: style)) }
        guard let item = try? await get(ZoteroSearchAPI.request("\(library.prefix)/items/\(parent)", params, timeout: 10), as: ZoteroItem.self) else { return nil }
        let cite = item.citation.map { ZoteroCitation.markdown(fromHTML: $0) }.flatMap { $0.isEmpty ? nil : $0 } ?? item.description
        return ZoteroSource(key: item.key, library: library.id, pdf: attachment, cite: cite)
    }

    struct Bibliography: Equatable {
        /// "library/KEY" → the full entry as Markdown.
        var entries: [String: String] = [:]
        var reachedZotero = false
        var someFailed = false
    }

    /// Full bibliography entries in `style` for these sources, 50 per request, per library.
    func bibliography(for sources: [ZoteroSource], style: String) async -> Bibliography {
        var result = Bibliography()
        for (library, items) in Dictionary(grouping: sources, by: \.library) {
            for start in stride(from: 0, to: items.count, by: 50) {
                let chunk = Array(items[start..<min(start + 50, items.count)])
                do {
                    let found = try await get(ZoteroSearchAPI.bibliographyRequest(library: chunk[0].zoteroLibrary, keys: chunk.map(\.key), style: style), as: [ZoteroBibEntry].self)
                    for item in found {
                        guard let bib = item.bib else { continue }
                        let text = ZoteroCitation.markdown(fromHTML: bib, trimPeriod: false)
                        if !text.isEmpty { result.entries["\(library)/\(item.key)"] = text }
                    }
                    result.reachedZotero = true
                } catch { result.someFailed = true }
            }
        }
        return result
    }
}
