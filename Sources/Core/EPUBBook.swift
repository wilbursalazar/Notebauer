import Foundation

/// An EPUB opened for reading: unpacked to a cache folder, with its spine (the reading order),
/// table of contents, printed page numbers when the publisher included them, and the metadata
/// used to cite it. Works with EPUB 3 (nav document) and EPUB 2 (NCX).
struct EPUBBook {
    struct Chapter: Equatable {
        let href: String
        /// The chapter file, inside the unpacked folder.
        let url: URL
    }
    struct TOCEntry: Equatable {
        let title: String
        /// Spine index of the chapter it points into, and the element id within it (if any).
        let chapter: Int
        let fragment: String?
        let depth: Int
    }
    struct PageMarker: Equatable {
        let label: String
        let chapter: Int
        let fragment: String?
    }

    let file: URL
    let folder: URL
    let title: String
    let author: String
    let year: String
    let chapters: [Chapter]
    let toc: [TOCEntry]
    let pages: [PageMarker]

    enum Failure: Error, LocalizedError {
        case unreadable(String)
        var errorDescription: String? { if case .unreadable(let why) = self { return why }; return nil }
    }

    /// The unpacked copy lives in Caches, named by the file's path, size and date, so a book
    /// opens instantly the second time and a changed file unpacks again.
    static func cacheFolder(for file: URL) -> URL {
        let values = try? file.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        let stamp = "\(file.standardizedFileURL.path)|\(values?.fileSize ?? 0)|\(values?.contentModificationDate?.timeIntervalSince1970 ?? 0)"
        var hash: UInt64 = 1469598103934665603
        for byte in stamp.utf8 { hash = (hash ^ UInt64(byte)) &* 1099511628211 }
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        return caches.appendingPathComponent("Notebauer/Books/" + String(hash, radix: 16), isDirectory: true)
    }

    static func open(_ file: URL) throws -> EPUBBook {
        let folder = cacheFolder(for: file)
        let fm = FileManager.default
        if !fm.fileExists(atPath: folder.appendingPathComponent("META-INF/container.xml").path) {
            try? fm.removeItem(at: folder)
            do { try ZipReader.extract(file, into: folder) }
            catch { try? fm.removeItem(at: folder); throw Failure.unreadable("This EPUB couldn't be unpacked: \(error.localizedDescription)") }
        }
        return try read(folder: folder, file: file)
    }

    /// Reads an unpacked EPUB.
    static func read(folder: URL, file: URL) throws -> EPUBBook {
        guard let container = try? Data(contentsOf: folder.appendingPathComponent("META-INF/container.xml")),
              let opfPath = XMLTree.parse(container)?.first("rootfile")?.attributes["full-path"] else {
            throw Failure.unreadable("This doesn't look like an EPUB (no META-INF/container.xml).")
        }
        let opfURL = folder.appendingPathComponent(opfPath)
        guard let opfData = try? Data(contentsOf: opfURL), let opf = XMLTree.parse(opfData) else {
            throw Failure.unreadable("This EPUB's package file is missing or damaged.")
        }
        let base = opfURL.deletingLastPathComponent()
        let metadata = opf.first("metadata")
        let title = metadata?.first("title")?.text.trimmed ?? file.deletingPathExtension().lastPathComponent
        let creators = metadata?.all("creator").map { $0.text.trimmed }.filter { !$0.isEmpty } ?? []
        let date = metadata?.first("date")?.text.trimmed ?? ""
        let year = date.range(of: "\\d{4}", options: .regularExpression).map { String(date[$0]) } ?? ""

        struct Item { let href: String; let type: String; let properties: String }
        var manifest: [String: Item] = [:]
        for item in opf.first("manifest")?.all("item") ?? [] {
            guard let id = item.attributes["id"], let href = item.attributes["href"] else { continue }
            manifest[id] = Item(href: href.removingPercentEncoding ?? href, type: item.attributes["media-type"] ?? "", properties: item.attributes["properties"] ?? "")
        }
        let spine = opf.first("spine")
        let chapters: [Chapter] = (spine?.all("itemref") ?? []).compactMap { ref in
            guard let id = ref.attributes["idref"], let item = manifest[id], item.type.contains("html") else { return nil }
            return Chapter(href: item.href, url: base.appendingPathComponent(item.href).standardizedFileURL)
        }
        guard !chapters.isEmpty else { throw Failure.unreadable("This EPUB has no readable chapters.") }

        // Links in the table of contents point at chapter files (and an element id within).
        let chapterIndex = Dictionary(chapters.enumerated().map { ($1.url.path, $0) }, uniquingKeysWith: { a, _ in a })
        func target(_ href: String, relativeTo doc: URL) -> (Int, String?)? {
            let parts = href.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
            let path = String(parts[0]).removingPercentEncoding ?? String(parts[0])
            let url = path.isEmpty ? doc : doc.deletingLastPathComponent().appendingPathComponent(path).standardizedFileURL
            guard let index = chapterIndex[url.path] else { return nil }
            return (index, parts.count > 1 ? String(parts[1]) : nil)
        }

        var toc: [TOCEntry] = []
        var pages: [PageMarker] = []
        if let nav = manifest.values.first(where: { $0.properties.split(separator: " ").contains("nav") }),
           let data = try? Data(contentsOf: base.appendingPathComponent(nav.href)), let tree = XMLTree.parse(data) {
            // EPUB 3: <nav epub:type="toc"> and <nav epub:type="page-list">, nested <ol><li><a>.
            let navURL = base.appendingPathComponent(nav.href).standardizedFileURL
            for section in tree.all("nav", deep: true) {
                let type = section.attributes["epub:type"] ?? section.attributes["type"] ?? ""
                func walk(_ list: XMLTree?, depth: Int) {
                    for li in list?.all("li") ?? [] {
                        if let a = li.first("a"), let href = a.attributes["href"], let (chapter, fragment) = target(href, relativeTo: navURL) {
                            let label = a.text.trimmed
                            if type.contains("page-list") { pages.append(PageMarker(label: label, chapter: chapter, fragment: fragment)) }
                            else if type.contains("toc") && !label.isEmpty { toc.append(TOCEntry(title: label, chapter: chapter, fragment: fragment, depth: depth)) }
                        }
                        walk(li.first("ol"), depth: depth + 1)
                    }
                }
                if type.contains("toc") || type.contains("page-list") { walk(section.first("ol"), depth: 0) }
            }
        }
        if toc.isEmpty || pages.isEmpty, let ncxID = spine?.attributes["toc"] ?? manifest.first(where: { $0.value.type == "application/x-dtbncx+xml" })?.key,
           let ncx = manifest[ncxID], let data = try? Data(contentsOf: base.appendingPathComponent(ncx.href)), let tree = XMLTree.parse(data) {
            // EPUB 2: <navMap><navPoint><navLabel><text/></navLabel><content src=""/> and <pageList>.
            let ncxURL = base.appendingPathComponent(ncx.href).standardizedFileURL
            if toc.isEmpty {
                func walk(_ node: XMLTree?, depth: Int) {
                    for point in node?.all("navPoint") ?? [] {
                        if let src = point.first("content")?.attributes["src"], let (chapter, fragment) = target(src, relativeTo: ncxURL) {
                            let label = point.first("navLabel")?.first("text")?.text.trimmed ?? ""
                            if !label.isEmpty { toc.append(TOCEntry(title: label, chapter: chapter, fragment: fragment, depth: depth)) }
                        }
                        walk(point, depth: depth + 1)
                    }
                }
                walk(tree.first("navMap", deep: true), depth: 0)
            }
            if pages.isEmpty {
                for page in tree.first("pageList", deep: true)?.all("pageTarget") ?? [] {
                    if let src = page.first("content")?.attributes["src"], let (chapter, fragment) = target(src, relativeTo: ncxURL) {
                        pages.append(PageMarker(label: page.first("navLabel")?.first("text")?.text.trimmed ?? "", chapter: chapter, fragment: fragment))
                    }
                }
            }
        }
        return EPUBBook(file: file, folder: folder, title: title, author: creators.joined(separator: "; "), year: year,
                        chapters: chapters, toc: toc, pages: pages.filter { !$0.label.isEmpty })
    }

    /// The chapter a file belongs to (for links followed inside the book).
    func chapter(for url: URL) -> Int? {
        let path = url.standardizedFileURL.path
        return chapters.firstIndex { $0.url.path == path }
    }

    /// The citation the first time a vault EPUB is opened: the book's own author, title and year
    /// ("Hahn, Scott; Mitch, Curtis" becomes "Hahn and Mitch").
    var suggestedCitation: ManualCitation {
        let surnames = author.split(separator: ";").map { name -> String in
            let trimmed = name.trimmingCharacters(in: .whitespaces)
            if let comma = trimmed.firstIndex(of: ",") { return String(trimmed[..<comma]) }
            return trimmed.split(separator: " ").last.map(String.init) ?? trimmed
        }.filter { !$0.isEmpty }
        let names: String
        switch surnames.count {
        case 0: names = ""
        case 1: names = surnames[0]
        case 2: names = surnames[0] + " and " + surnames[1]
        default: names = surnames[0] + " et al."
        }
        return ManualCitation(author: names, title: title, year: year)
    }

    /// How a highlight is cited: the printed page when the book has page numbers, else the
    /// nearest heading of the table of contents before it, in quotes. `pageBefore` and
    /// `tocBefore` are the indexes the reader found (the last marker before the passage).
    func locationLabel(page: Int?, toc entry: Int?, chapter: Int) -> String {
        if let page, pages.indices.contains(page) { return pages[page].label }
        if let entry, toc.indices.contains(entry) { return "“" + toc[entry].title + "”" }
        // No marker inside the chapter: the last heading in an earlier chapter, else the chapter number.
        if let earlier = toc.last(where: { $0.chapter < chapter }) { return "“" + earlier.title + "”" }
        return "ch. \(chapter + 1)"
    }
}

private extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression) }
}

// MARK: A small XML tree (Foundation's XMLParser; no DOM on iOS)

class XMLTree {
    let name: String
    var attributes: [String: String]
    var children: [XMLTree] = []
    var ownText = ""
    init(name: String, attributes: [String: String]) { self.name = name; self.attributes = attributes }

    /// All text inside, in order.
    var text: String { ownText + children.map(\.text).joined() }

    /// The element's local name ("dc:title" → "title").
    var localName: String { name.split(separator: ":").last.map(String.init) ?? name }

    func all(_ local: String, deep: Bool = false) -> [XMLTree] {
        var found: [XMLTree] = []
        for child in children {
            if child.localName == local { found.append(child) }
            if deep { found += child.all(local, deep: true) }
        }
        return found
    }
    func first(_ local: String, deep: Bool = true) -> XMLTree? {
        for child in children {
            if child.localName == local { return child }
            if deep, let found = child.first(local, deep: true) { return found }
        }
        return nil
    }

    static func parse(_ data: Data) -> XMLTree? {
        let builder = Builder()
        let parser = XMLParser(data: data)
        parser.delegate = builder
        parser.shouldResolveExternalEntities = false
        _ = parser.parse()
        return builder.root.children.isEmpty ? nil : builder.root
    }

    private final class Builder: NSObject, XMLParserDelegate {
        let root = XMLTree(name: "#document", attributes: [:])
        lazy var stack: [XMLTree] = [root]
        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
            let node = XMLTree(name: qualifiedName ?? name, attributes: attributes)
            stack.last?.children.append(node)
            stack.append(node)
        }
        func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
            if stack.count > 1 { stack.removeLast() }
        }
        func parser(_ parser: XMLParser, foundCharacters string: String) {
            // Text after a child element still belongs to this element's text, in order.
            guard let node = stack.last else { return }
            if node.children.isEmpty { node.ownText += string } else { node.children.append(Text(string)) }
        }
    }

    /// A run of text between child elements (keeps `text` in document order).
    private final class Text: XMLTree {
        init(_ value: String) { super.init(name: "#text", attributes: [:]); ownText = value }
    }
}
