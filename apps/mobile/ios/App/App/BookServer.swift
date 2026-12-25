import Compression
import Foundation
import WebKit

/// The books open in the Reader, at notebauer://book/<key>/<path in the archive>, as the Mac serves them
/// (apps/desktop/bridge.cjs, serveBook): an origin of their own, so a book's scripts can't reach the app, and nothing
/// from the network. Chapters carry the reader's script. A book is kept in memory; the last two stay open.
final class BookServer: NSObject, WKURLSchemeHandler {
    static let shared = BookServer()
    static let scheme = "notebauer"

    private struct Book { let archive: BookArchive; let script: Data }
    private let lock = NSLock()
    private var books: [(key: String, book: Book)] = []
    private var running = Set<ObjectIdentifier>() // main thread only
    private let work = DispatchQueue(label: "com.notebauer.books", qos: .userInitiated)

    /// Where the opened book is served.
    func open(_ data: Data, script: String) throws -> String {
        let book = Book(archive: try BookArchive(data), script: Data(script.utf8)), key = UUID().uuidString.lowercased()
        lock.lock(); defer { lock.unlock() }
        books.append((key, book))
        if books.count > 2 { books.removeFirst() }
        return "\(Self.scheme)://book/\(key)/"
    }

    private static let types = ["xhtml": "application/xhtml+xml", "html": "text/html", "htm": "text/html", "css": "text/css", "js": "text/javascript",
        "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp",
        "otf": "font/otf", "ttf": "font/ttf", "woff": "font/woff", "woff2": "font/woff2", "xml": "application/xml", "opf": "application/xml",
        "ncx": "application/xml", "mp3": "audio/mpeg", "mp4": "video/mp4"]

    private func answer(_ url: URL) -> (status: Int, type: String, data: Data) {
        let missing = (404, "text/plain", Data("Not found".utf8))
        // The path as it was asked for: decoded once, after it is split.
        guard url.host == "book", let whole = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath else { return missing }
        let parts = whole.split(separator: "/", maxSplits: 1, omittingEmptySubsequences: true)
        guard parts.count == 2, let path = String(parts[1]).removingPercentEncoding else { return missing }
        lock.lock()
        let book = books.first { $0.key == parts[0] }?.book
        lock.unlock()
        guard let book else { return missing }
        if path == "__notebauer-book.js" { return (200, "text/javascript", book.script) }
        guard var data = book.archive.read(path) else { return missing }
        let type = Self.types[(path as NSString).pathExtension.lowercased()] ?? "application/octet-stream"
        if type == "application/xhtml+xml" || type == "text/html" {
            let tag = Data("<script src=\"/\(parts[0])/__notebauer-book.js\"></script>".utf8)
            var text = String(decoding: data, as: UTF8.self)
            if let end = text.range(of: "</body\\s*>", options: [.regularExpression, .caseInsensitive]) {
                text.insert(contentsOf: String(decoding: tag, as: UTF8.self), at: end.lowerBound)
                data = Data(text.utf8)
            } else { data += tag }
        }
        return (200, type, data)
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let id = ObjectIdentifier(task)
        running.insert(id)
        work.async {
            let (status, type, data) = self.answer(url)
            DispatchQueue.main.async {
                guard self.running.remove(id) != nil else { return } // the page stopped waiting for it
                let headers = ["Content-Type": type, "Content-Length": String(data.count), "Access-Control-Allow-Origin": "*",
                               "Content-Security-Policy": "default-src notebauer: data: blob: 'unsafe-inline'; script-src notebauer: 'unsafe-inline'"]
                guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else {
                    return task.didFailWithError(URLError(.badServerResponse))
                }
                task.didReceive(response)
                task.didReceive(data)
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        running.remove(ObjectIdentifier(task))
    }
}

/// A ZIP archive read in place: stored and deflated files, as EPUB allows (packages/core/src/zip.ts).
struct BookArchive {
    private struct Entry { let method: Int, packed: Int, size: Int, offset: Int }
    private struct Unreadable: LocalizedError { var errorDescription: String? { "This book can't be read." } }
    /// More than any chapter or picture needs; a file claiming more is refused.
    private static let largest = 256 << 20
    private let bytes: [UInt8]
    private var entries: [String: Entry] = [:]

    init(_ data: Data) throws {
        bytes = [UInt8](data)
        guard bytes.count >= 22, let end = (max(0, bytes.count - 65_557)...(bytes.count - 22)).last(where: { Self.number(bytes, $0, 4) == 0x0605_4b50 }),
              let count = Self.number(bytes, end + 10, 2), var at = Self.number(bytes, end + 16, 4) else { throw Unreadable() }
        for _ in 0..<count {
            guard Self.number(bytes, at, 4) == 0x0201_4b50, let method = Self.number(bytes, at + 10, 2), let packed = Self.number(bytes, at + 20, 4),
                  let size = Self.number(bytes, at + 24, 4), let name = Self.number(bytes, at + 28, 2), let extra = Self.number(bytes, at + 30, 2),
                  let comment = Self.number(bytes, at + 32, 2), let offset = Self.number(bytes, at + 42, 4), at + 46 + name <= bytes.count else { throw Unreadable() }
            entries[String(decoding: bytes[(at + 46)..<(at + 46 + name)], as: UTF8.self)] = Entry(method: method, packed: packed, size: size, offset: offset)
            at += 46 + name + extra + comment
        }
    }

    private static func number(_ bytes: [UInt8], _ at: Int, _ length: Int) -> Int? {
        guard at >= 0, at + length <= bytes.count else { return nil }
        return (0..<length).reduce(0) { $0 | Int(bytes[at + $1]) << (8 * $1) }
    }

    func read(_ path: String) -> Data? {
        guard let entry = entries[path], entry.size <= Self.largest, Self.number(bytes, entry.offset, 4) == 0x0403_4b50,
              let name = Self.number(bytes, entry.offset + 26, 2), let extra = Self.number(bytes, entry.offset + 28, 2) else { return nil }
        let start = entry.offset + 30 + name + extra
        guard start + entry.packed <= bytes.count else { return nil }
        if entry.method == 0 { return Data(bytes[start..<(start + entry.packed)]) }
        guard entry.method == 8 else { return nil }
        if entry.size == 0 { return Data() }
        var output = [UInt8](repeating: 0, count: entry.size)
        let written = bytes.withUnsafeBufferPointer { input in
            compression_decode_buffer(&output, entry.size, input.baseAddress! + start, entry.packed, nil, COMPRESSION_ZLIB)
        }
        return written == entry.size ? Data(output) : nil
    }
}
