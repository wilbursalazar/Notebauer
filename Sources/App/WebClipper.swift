import SwiftUI
import AppKit
import WebKit

/// A web page sent from the browser clipper (or typed in): what Notebauer knows about it so far.
struct ResearchClip: Identifiable {
    let id = UUID()
    var header: String = ""
    /// The passage selected on the page.
    var note: String = ""
    var source: String = ""
    var authors: String = ""
    var published: String = ""
    var site: String = ""
    var accessed: String = ResearchClip.today

    static var today: String {
        let format = DateFormatter(); format.locale = Locale(identifier: "en_US_POSIX"); format.dateFormat = "yyyy-MM-dd"
        return format.string(from: Date())
    }

    /// notebauerresearch://clip?title=…&text=…&source=…&author=…&published=…&site=…
    static func from(_ url: URL) -> ResearchClip? {
        guard ["notebauerresearch", "cardifyresearch"].contains(url.scheme ?? ""), url.host == "clip", let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        let items = components.queryItems ?? []
        func field(_ name: String) -> String { items.first { $0.name == name }?.value ?? "" }
        let source = field("source")
        guard let pageURL = URL(string: source), ["http", "https"].contains(pageURL.scheme?.lowercased() ?? ""), pageURL.host != nil else { return nil }
        return ResearchClip(header: field("title"), note: field("text"), source: source,
                            authors: field("author"), published: WebPageMetadata.isoDate(field("published")), site: field("site"))
    }

    var card: WebClipCard {
        WebClipCard(title: header, authors: authors.components(separatedBy: ";").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty },
                    published: published.trimmingCharacters(in: .whitespaces), site: site.trimmingCharacters(in: .whitespaces),
                    url: source.trimmingCharacters(in: .whitespacesAndNewlines), accessed: accessed.trimmingCharacters(in: .whitespaces),
                    passage: note)
    }
    var markdown: String { card.markdown }

    /// Fills the fields still empty from what the page says about itself (the browser's values,
    /// read from the page you were looking at, are kept).
    mutating func fill(from page: WebPageMetadata) {
        if header.trimmingCharacters(in: .whitespaces).isEmpty || header == source { header = page.title }
        if authors.trimmingCharacters(in: .whitespaces).isEmpty { authors = page.authors.joined(separator: "; ") }
        if published.trimmingCharacters(in: .whitespaces).isEmpty { published = page.published }
        if site.trimmingCharacters(in: .whitespaces).isEmpty { site = page.site }
    }
}

/// Loads a page once in an off-screen web view (so pages built by script are read as you see
/// them), then reads its metadata and makes a PDF snapshot of it, as Zotero keeps a snapshot.
/// It's Notebauer that loads the page, so a page behind a sign-in is saved as a signed-out visitor sees it.
@MainActor final class WebPageLoader: NSObject, WKNavigationDelegate {
    private let view: WKWebView
    private let window: NSWindow
    private var waiting: CheckedContinuation<Void, Error>?
    private(set) var loadedURL: URL?

    override init() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1000, height: 1400), configuration: configuration)
        // Hosted in a window that's never shown, so the page lays out and paints as on screen.
        window = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: 1000, height: 1400), styleMask: .borderless, backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        super.init()
        window.contentView = view
        view.navigationDelegate = self
    }

    func load(_ url: URL) async throws {
        if loadedURL == url { return }
        loadedURL = nil
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            waiting = continuation
            view.load(URLRequest(url: url, timeoutInterval: 30))
            DispatchQueue.main.asyncAfter(deadline: .now() + 40) { [weak self] in
                self?.finish(CocoaError(.fileReadUnknown, userInfo: [NSLocalizedDescriptionKey: "The page took too long to load."]))
            }
        }
        // Late images and fonts.
        try? await Task.sleep(nanoseconds: 900_000_000)
        loadedURL = url
    }

    func metadata() async -> WebPageMetadata {
        let html = (try? await view.evaluateJavaScript("document.documentElement.outerHTML")) as? String ?? ""
        return WebPageMetadata.parse(html: html, url: view.url ?? loadedURL)
    }

    /// The page as letter-size PDF pages (text stays text, so it can be searched and highlighted).
    func snapshot() async throws -> Data {
        let configuration = WKPDFConfiguration()
        let tall: Data = try await withCheckedThrowingContinuation { continuation in
            view.createPDF(configuration: configuration) { result in continuation.resume(with: result) }
        }
        return Self.paginate(tall) ?? tall
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { finish(nil) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(error) }

    private func finish(_ error: Error?) {
        guard let waiting else { return }
        self.waiting = nil
        if let error { waiting.resume(throwing: error) } else { waiting.resume() }
    }

    /// Cuts one tall page into US Letter pages with margins.
    static func paginate(_ data: Data, page: CGSize = CGSize(width: 612, height: 792), margin: CGFloat = 36) -> Data? {
        guard let provider = CGDataProvider(data: data as CFData), let source = CGPDFDocument(provider), let tall = source.page(at: 1) else { return nil }
        let box = tall.getBoxRect(.mediaBox)
        guard box.width > 0, box.height > 0 else { return nil }
        let scale = (page.width - margin * 2) / box.width
        let slice = (page.height - margin * 2) / scale   // source points per page
        let output = NSMutableData()
        var media = CGRect(origin: .zero, size: page)
        guard let consumer = CGDataConsumer(data: output as CFMutableData),
              let context = CGContext(consumer: consumer, mediaBox: &media, nil) else { return nil }
        var top = box.height
        while top > 0 {
            context.beginPDFPage(nil)
            context.saveGState()
            context.clip(to: CGRect(x: margin, y: margin, width: page.width - margin * 2, height: page.height - margin * 2))
            // PDF space runs upward: place the slice [top - slice, top] in the page's content area.
            context.translateBy(x: margin, y: margin)
            context.scaleBy(x: scale, y: scale)
            context.translateBy(x: -box.minX, y: -(top - slice) - box.minY)
            context.drawPDFPage(tall)
            context.restoreGState()
            context.endPDFPage()
            top -= slice
        }
        context.closePDF()
        return output as Data
    }
}

struct ResearchEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State var clip: ResearchClip
    /// The vault, where the snapshot is saved (in Attachments/Web Clips).
    let vault: URL?
    let onUse: (String, Bool) -> Bool
    @AppStorage("kasterClipSnapshot") private var saveSnapshot = true
    @State private var loader: WebPageLoader?
    @State private var busy = ""
    @State private var problem = ""
    @State private var yourNote = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Clip a Web Page").font(.title2.bold())
            HStack {
                TextField("Web address", text: $clip.source).textFieldStyle(.roundedBorder)
                Button("Fill In") { Task { await fillIn() } }
                    .disabled(pageURL == nil || !busy.isEmpty)
                    .help("Read the title, authors, date and site from the page")
            }
            grid
            Text("Passage").fontWeight(.medium)
            TextEditor(text: $clip.note).font(.system(size: 13)).border(Color.secondary.opacity(0.3)).frame(minHeight: 90)
            Text("Your note").fontWeight(.medium)
            TextEditor(text: $yourNote).font(.system(size: 13)).border(Color.secondary.opacity(0.3)).frame(minHeight: 50)
            Toggle("Save a copy of the page in Attachments (PDF)", isOn: $saveSnapshot)
                .disabled(vault == nil)
                .help("A snapshot you can read and highlight in Notebauer even if the page changes or disappears")
            HStack(spacing: 6) {
                if !busy.isEmpty { ProgressView().controlSize(.small); Text(busy) }
                else if !problem.isEmpty { Image(systemName: "exclamationmark.triangle").foregroundStyle(.orange); Text(problem) }
                else { Text("The details go in the card's header (never printed) and a citation under the passage.") }
            }
            .font(.caption).foregroundStyle(.secondary).lineLimit(2)
            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                Button("Append to Draft") { Task { await use(append: true) } }.disabled(!busy.isEmpty)
                Button("Replace Draft") { Task { await use(append: false) } }
                    .buttonStyle(.borderedProminent).modifier(CharcoalPrimaryTint()).disabled(!busy.isEmpty)
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(22).frame(width: 600, height: 640)
        .task { if pageURL != nil { await fillIn() } }
    }

    private var grid: some View {
        Grid(alignment: .leading, horizontalSpacing: 10, verticalSpacing: 8) {
            GridRow { Text("Title").foregroundStyle(.secondary); TextField("Title", text: $clip.header) }
            GridRow { Text("Authors").foregroundStyle(.secondary); TextField("Separate several with ;", text: $clip.authors) }
            GridRow { Text("Published").foregroundStyle(.secondary); TextField("YYYY-MM-DD", text: $clip.published) }
            GridRow { Text("Site").foregroundStyle(.secondary); TextField("Website or publication", text: $clip.site) }
            GridRow { Text("Accessed").foregroundStyle(.secondary); TextField("YYYY-MM-DD", text: $clip.accessed) }
        }
        .textFieldStyle(.roundedBorder)
    }

    private var pageURL: URL? {
        guard let url = URL(string: clip.source.trimmingCharacters(in: .whitespacesAndNewlines)),
              ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil else { return nil }
        return url
    }

    private func pageLoader() -> WebPageLoader {
        if let loader { return loader }
        let made = WebPageLoader(); loader = made; return made
    }

    private func fillIn() async {
        guard let url = pageURL else { return }
        busy = "Reading the page…"; problem = ""
        do {
            let page = pageLoader()
            try await page.load(url)
            clip.fill(from: await page.metadata())
        } catch { problem = "Couldn't read the page: \(error.localizedDescription). Fill in the details yourself." }
        busy = ""
    }

    private func use(append: Bool) async {
        var card = clip.card
        card.note = yourNote
        if saveSnapshot, let vault, let url = pageURL {
            busy = "Saving a copy of the page…"; problem = ""
            do {
                let page = pageLoader()
                try await page.load(url)
                let pdf = try await page.snapshot()
                let folder = vault.resolvingSymlinksInPath().standardizedFileURL
                    .appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true).appendingPathComponent("Web Clips", isDirectory: true)
                try NotebauerVault.ensureFolder(folder)
                let file = NotebauerVault.uniqueURL(in: folder, filename: WebClipCard.snapshotName(title: card.title, site: card.site) + ".pdf")
                try pdf.write(to: file, options: .withoutOverwriting)
                card.snapshot = NotebauerVault.relativePath(of: file, in: vault)
            } catch {
                busy = ""
                problem = "Couldn't save a copy of the page (\(error.localizedDescription)). Turn off the copy to clip without one."
                return
            }
            busy = ""
        }
        if onUse(card.markdown, append) { dismiss() }
    }
}
