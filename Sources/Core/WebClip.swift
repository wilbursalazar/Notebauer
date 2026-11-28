import Foundation

/// What a web page says about itself, read the way Zotero does: citation tags (Google Scholar's
/// `citation_*`), Open Graph and article tags, Dublin Core, JSON-LD (schema.org), then the
/// page's own <title> and <time>. Plain parsing, no network: the clipper fetches the page.
struct WebPageMetadata: Equatable {
    var title = ""
    var authors: [String] = []
    /// As found, normalised to "YYYY", "YYYY-MM" or "YYYY-MM-DD" when it can be.
    var published = ""
    var site = ""
    var summary = ""
    var url: URL?

    static func parse(html: String, url: URL?) -> WebPageMetadata {
        let head = Self.head(of: html)
        let metas = Self.metaTags(in: head)
        func first(_ keys: [String]) -> String {
            for key in keys { if let value = metas.first(where: { $0.key == key })?.value, !value.isEmpty { return value } }
            return ""
        }
        func all(_ keys: [String]) -> [String] { metas.filter { keys.contains($0.key) }.map(\.value).filter { !$0.isEmpty } }
        let ld = LinkedData(Self.jsonLD(in: html))
        var result = WebPageMetadata()
        result.url = Self.canonical(in: head, base: url) ?? url
        result.title = Self.clean(first(["citation_title", "dc.title", "og:title", "twitter:title"]))
        if result.title.isEmpty { result.title = Self.clean(ld.headline) }
        if result.title.isEmpty { result.title = Self.clean(Self.titleTag(in: head)) }
        var authors = all(["citation_author", "dc.creator", "author", "article:author", "parsely-author", "sailthru.author"])
            .flatMap(Self.splitAuthors).map(Self.clean).filter { !$0.isEmpty && !Self.isLink($0) }
        if authors.isEmpty { authors = ld.authors.map(Self.clean).filter { !$0.isEmpty && !Self.isLink($0) } }
        result.authors = Self.unique(authors)
        var date = first(["citation_publication_date", "citation_date", "citation_online_date", "article:published_time",
                          "dc.date", "dc.date.issued", "date", "pubdate", "publishdate", "sailthru.date", "parsely-pub-date"])
        if date.isEmpty { date = ld.published }
        if date.isEmpty { date = Self.timeTag(in: html) }
        result.published = Self.isoDate(date)
        result.site = Self.clean(first(["og:site_name", "citation_journal_title", "application-name", "dc.publisher"]))
        if result.site.isEmpty { result.site = Self.clean(ld.publisher) }
        if result.site.isEmpty, let host = url?.host { result.site = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host }
        result.summary = Self.clean(first(["og:description", "description", "twitter:description", "dc.description"]))
        return result
    }

    // MARK: Reading tags

    private static func head(of html: String) -> String {
        if let end = html.range(of: "</head>", options: .caseInsensitive) { return String(html[..<end.lowerBound]) }
        return String(html.prefix(400_000))
    }

    /// Every <meta> with a name, property or itemprop, as (lowercased key, content).
    static func metaTags(in html: String) -> [(key: String, value: String)] {
        guard let tag = try? NSRegularExpression(pattern: "<meta\\b[^>]*>", options: [.caseInsensitive]) else { return [] }
        let ns = html as NSString
        return tag.matches(in: html, range: NSRange(location: 0, length: ns.length)).compactMap { match in
            let attributes = Self.attributes(ns.substring(with: match.range))
            guard let key = attributes["name"] ?? attributes["property"] ?? attributes["itemprop"], let value = attributes["content"] else { return nil }
            return (key.lowercased(), decodeEntities(value))
        }
    }

    static func attributes(_ tag: String) -> [String: String] {
        guard let pattern = try? NSRegularExpression(pattern: "([a-zA-Z_:.-]+)\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))") else { return [:] }
        let ns = tag as NSString
        var result: [String: String] = [:]
        for match in pattern.matches(in: tag, range: NSRange(location: 0, length: ns.length)) {
            let name = ns.substring(with: match.range(at: 1)).lowercased()
            let value = [3, 4, 5].lazy.map { match.range(at: $0) }.first { $0.location != NSNotFound }.map { ns.substring(with: $0) } ?? ""
            if result[name] == nil { result[name] = value }
        }
        return result
    }

    private static func titleTag(in html: String) -> String {
        guard let pattern = try? NSRegularExpression(pattern: "<title[^>]*>([\\s\\S]*?)</title>", options: .caseInsensitive),
              let match = pattern.firstMatch(in: html, range: NSRange(location: 0, length: (html as NSString).length)) else { return "" }
        return decodeEntities((html as NSString).substring(with: match.range(at: 1)))
    }

    private static func timeTag(in html: String) -> String {
        guard let pattern = try? NSRegularExpression(pattern: "<time\\b[^>]*\\bdatetime\\s*=\\s*[\"']([^\"']+)[\"']", options: .caseInsensitive),
              let match = pattern.firstMatch(in: html, range: NSRange(location: 0, length: (html as NSString).length)) else { return "" }
        return (html as NSString).substring(with: match.range(at: 1))
    }

    private static func canonical(in html: String, base: URL?) -> URL? {
        guard let pattern = try? NSRegularExpression(pattern: "<link\\b[^>]*>", options: .caseInsensitive) else { return nil }
        let ns = html as NSString
        for match in pattern.matches(in: html, range: NSRange(location: 0, length: ns.length)) {
            let attributes = Self.attributes(ns.substring(with: match.range))
            guard attributes["rel"]?.lowercased() == "canonical", let href = attributes["href"],
                  let url = URL(string: decodeEntities(href), relativeTo: base)?.absoluteURL,
                  ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { continue }
            return url
        }
        return nil
    }

    private static func jsonLD(in html: String) -> [Any] {
        guard let pattern = try? NSRegularExpression(pattern: "<script[^>]*application/ld\\+json[^>]*>([\\s\\S]*?)</script>", options: .caseInsensitive) else { return [] }
        let ns = html as NSString
        return pattern.matches(in: html, range: NSRange(location: 0, length: ns.length)).compactMap { match in
            let body = ns.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
            return try? JSONSerialization.jsonObject(with: Data(body.utf8))
        }
    }

    /// The article in a page's schema.org data (the first object that looks like one).
    private struct LinkedData {
        var headline = "", authors: [String] = [], published = "", publisher = ""
        init(_ roots: [Any]) {
            var objects: [[String: Any]] = []
            func collect(_ value: Any) {
                if let list = value as? [Any] { list.forEach(collect) }
                else if let object = value as? [String: Any] {
                    objects.append(object)
                    if let graph = object["@graph"] { collect(graph) }
                }
            }
            roots.forEach(collect)
            let articleish = objects.first { $0["headline"] != nil || $0["datePublished"] != nil } ?? objects.first ?? [:]
            headline = (articleish["headline"] as? String) ?? (articleish["name"] as? String) ?? ""
            published = (articleish["datePublished"] as? String) ?? (articleish["dateCreated"] as? String) ?? ""
            func names(_ value: Any?) -> [String] {
                if let name = value as? String { return [name] }
                if let object = value as? [String: Any] { return (object["name"] as? String).map { [$0] } ?? [] }
                if let list = value as? [Any] { return list.flatMap(names) }
                return []
            }
            authors = names(articleish["author"] ?? articleish["creator"])
            publisher = names(articleish["publisher"]).first ?? ""
        }
    }

    // MARK: Tidying

    private static func splitAuthors(_ value: String) -> [String] {
        // "A, B and C" or "A; B" (a single "Last, First" stays whole).
        if value.contains(";") { return value.components(separatedBy: ";") }
        let parts = value.components(separatedBy: " and ")
        if parts.count > 1 { return parts.flatMap { $0.components(separatedBy: ", ") } }
        let commas = value.components(separatedBy: ", ")
        return commas.count > 2 || (commas.count == 2 && commas.allSatisfy { $0.contains(" ") }) ? commas : [value]
    }

    private static func isLink(_ value: String) -> Bool { value.hasPrefix("http://") || value.hasPrefix("https://") }

    private static func unique(_ values: [String]) -> [String] {
        var seen = Set<String>()
        return values.filter { seen.insert($0.lowercased()).inserted }
    }

    static func clean(_ value: String) -> String {
        decodeEntities(value).replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func decodeEntities(_ value: String) -> String {
        guard value.contains("&") else { return value }
        var result = value
        for (entity, character) in [("&amp;", "&"), ("&quot;", "\""), ("&#39;", "'"), ("&apos;", "'"), ("&lt;", "<"), ("&gt;", ">"),
                                    ("&nbsp;", " "), ("&ndash;", "–"), ("&mdash;", "—"), ("&rsquo;", "’"), ("&lsquo;", "‘"),
                                    ("&rdquo;", "”"), ("&ldquo;", "“"), ("&hellip;", "…")] {
            result = result.replacingOccurrences(of: entity, with: character)
        }
        guard let numeric = try? NSRegularExpression(pattern: "&#(x?)([0-9a-fA-F]+);") else { return result }
        let ns = result as NSString
        var output = "", last = 0
        for match in numeric.matches(in: result, range: NSRange(location: 0, length: ns.length)) {
            output += ns.substring(with: NSRange(location: last, length: match.range.location - last))
            let hex = match.range(at: 1).length > 0
            let digits = ns.substring(with: match.range(at: 2))
            if let code = UInt32(digits, radix: hex ? 16 : 10), let scalar = Unicode.Scalar(code) { output.unicodeScalars.append(scalar) }
            last = NSMaxRange(match.range)
        }
        return output + ns.substring(from: last)
    }

    /// "2024-03-01T10:00:00Z", "2024/03/01", "March 1, 2024" → "2024-03-01"; a year alone stays a year.
    static func isoDate(_ value: String) -> String {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }
        if let match = trimmed.range(of: "^\\d{4}([-/.]\\d{1,2}([-/.]\\d{1,2})?)?", options: .regularExpression) {
            let parts = trimmed[match].split(whereSeparator: { "-/.".contains($0) }).map(String.init)
            return ([parts[0]] + parts.dropFirst().map { $0.count == 1 ? "0" + $0 : $0 }).joined(separator: "-")
        }
        let formats = ["MMMM d, yyyy", "MMM d, yyyy", "d MMMM yyyy", "d MMM yyyy", "EEE, d MMM yyyy HH:mm:ss Z", "MMMM yyyy"]
        let parser = DateFormatter(); parser.locale = Locale(identifier: "en_US_POSIX")
        for format in formats {
            parser.dateFormat = format
            if let date = parser.date(from: trimmed) {
                let out = DateFormatter(); out.locale = Locale(identifier: "en_US_POSIX"); out.dateFormat = format == "MMMM yyyy" ? "yyyy-MM" : "yyyy-MM-dd"
                return out.string(from: date)
            }
        }
        return trimmed
    }

    /// "2024-03-01" → "March 1, 2024"; "2024-03" → "March 2024"; anything else as it is.
    static func readableDate(_ iso: String) -> String {
        let parser = DateFormatter(); parser.locale = Locale(identifier: "en_US_POSIX")
        let out = DateFormatter(); out.locale = Locale(identifier: "en_US_POSIX")
        for (input, output) in [("yyyy-MM-dd", "MMMM d, yyyy"), ("yyyy-MM", "MMMM yyyy")] {
            parser.dateFormat = input
            if iso.count == input.count, let date = parser.date(from: iso) { out.dateFormat = output; return out.string(from: date) }
        }
        return iso
    }
}

/// A clipped web page as a research card: Zotero-style metadata in the card's header (never
/// printed), the passage you selected, a citation line, and a link to its saved snapshot.
struct WebClipCard {
    var title: String
    var authors: [String]
    var published: String
    var site: String
    var url: String
    var accessed: String
    var passage: String
    var note: String = ""
    /// The snapshot's path from the vault's top ("Attachments/Web Clips/…pdf"), if one was saved.
    var snapshot: String? = nil

    var citation: String {
        let names: String = {
            switch authors.count {
            case 0: return ""
            case 1: return authors[0]
            case 2: return authors[0] + " and " + authors[1]
            default: return authors.dropLast().joined(separator: ", ") + ", and " + authors.last!
            }
        }()
        var parts: [String] = []
        if !names.isEmpty { parts.append(names) }
        parts.append("“\(title.isEmpty ? url : title)”")
        if !site.isEmpty { parts.append("*\(site)*") }
        if !published.isEmpty { parts.append(WebPageMetadata.readableDate(published)) }
        var line = parts.joined(separator: ", ")
        if !url.isEmpty { line += ", <\(url)>" }
        if !accessed.isEmpty { line += " (accessed \(WebPageMetadata.readableDate(accessed)))" }
        return line + "."
    }

    var markdown: String {
        func yaml(_ value: String) -> String {
            let flat = value.replacingOccurrences(of: "\n", with: " ")
            return flat.contains(":") || flat.contains("#") || flat.hasPrefix("\"") || flat.hasPrefix("'") ? "\"" + flat.replacingOccurrences(of: "\"", with: "\\\"") + "\"" : flat
        }
        var header = ["---", "type: webpage", "source: " + yaml(url)]
        if !authors.isEmpty { header.append("author: " + yaml(authors.joined(separator: "; "))) }
        if !published.isEmpty { header.append("published: " + yaml(published)) }
        if !site.isEmpty { header.append("site: " + yaml(site)) }
        if !accessed.isEmpty { header.append("accessed: " + accessed) }
        if let snapshot { header.append("snapshot: " + yaml("/" + snapshot)) }
        header.append("---")
        let heading = title.components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        var body = ["# " + (heading.isEmpty ? "Web page" : heading)]
        let quote = passage.trimmingCharacters(in: .whitespacesAndNewlines)
        if !quote.isEmpty { body.append(quote.components(separatedBy: .newlines).map { $0.isEmpty ? ">" : "> " + $0 }.joined(separator: "\n")) }
        let own = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if !own.isEmpty { body.append(own) }
        body.append(citation)
        if let snapshot {
            let encoded = ("/" + snapshot).addingPercentEncoding(withAllowedCharacters: Self.pathCharacters) ?? "/" + snapshot
            body.append("Snapshot: [\((snapshot as NSString).lastPathComponent.replacingOccurrences(of: "]", with: "\\]"))](\(encoded))")
        }
        return header.joined(separator: "\n") + "\n" + body.joined(separator: "\n\n") + "\n"
    }

    private static let pathCharacters: CharacterSet = {
        var set = CharacterSet.urlPathAllowed
        set.remove(charactersIn: "()#?")
        return set
    }()

    /// A file name for the snapshot: "Title — Site", without characters files can't hold.
    static func snapshotName(title: String, site: String) -> String {
        var name = title.isEmpty ? "Web page" : title
        if !site.isEmpty, !name.localizedCaseInsensitiveContains(site) { name += " — " + site }
        name = name.replacingOccurrences(of: "[/:\\\\?%*|\"<>]", with: "-", options: .regularExpression)
        return String(name.prefix(120)).trimmingCharacters(in: .whitespaces)
    }
}
