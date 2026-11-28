import SwiftUI
import WebKit

/// A web page being clipped, as on the Mac (Clip a Web Page): its details so far, the passage,
/// your note. Core's WebPageMetadata reads the page and WebClipCard writes the card, so a clip
/// made on iPad is the same card a clip made on the Mac would be.
struct PadClipDraft: Identifiable {
    let id = UUID()
    var title = ""
    var passage = ""
    var note = ""
    var source = ""
    var authors = ""
    var published = ""
    var site = ""
    var accessed = PadClipDraft.today

    static var today: String {
        let format = DateFormatter(); format.locale = Locale(identifier: "en_US_POSIX"); format.dateFormat = "yyyy-MM-dd"
        return format.string(from: Date())
    }

    /// The link the browser clippers (and a Shortcut or bookmarklet) send:
    /// notebauerresearch://clip?title=…&text=…&source=…&author=…&published=…&site=…
    static func from(_ url: URL) -> PadClipDraft? {
        guard ["notebauerresearch", "cardifyresearch"].contains(url.scheme ?? ""), url.host == "clip", let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        let items = components.queryItems ?? []
        func field(_ name: String) -> String { items.first { $0.name == name }?.value ?? "" }
        let source = field("source")
        guard let page = URL(string: source), ["http", "https"].contains(page.scheme?.lowercased() ?? ""), page.host != nil else { return nil }
        return PadClipDraft(title: field("title"), passage: field("text"), source: source, authors: field("author"),
                            published: WebPageMetadata.isoDate(field("published")), site: field("site"))
    }

    var pageURL: URL? {
        guard let url = URL(string: source.trimmingCharacters(in: .whitespacesAndNewlines)),
              ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil else { return nil }
        return url
    }

    var card: WebClipCard {
        var card = WebClipCard(title: title, authors: authors.components(separatedBy: ";").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty },
                               published: published.trimmingCharacters(in: .whitespaces), site: site.trimmingCharacters(in: .whitespaces),
                               url: source.trimmingCharacters(in: .whitespacesAndNewlines), accessed: accessed.trimmingCharacters(in: .whitespaces),
                               passage: passage)
        card.note = note
        return card
    }

    /// Fills what's still empty from what the page says about itself.
    mutating func fill(from page: WebPageMetadata) {
        if title.trimmingCharacters(in: .whitespaces).isEmpty || title == source { title = page.title }
        if authors.trimmingCharacters(in: .whitespaces).isEmpty { authors = page.authors.joined(separator: "; ") }
        if published.trimmingCharacters(in: .whitespaces).isEmpty { published = page.published }
        if site.trimmingCharacters(in: .whitespaces).isEmpty { site = page.site }
    }
}

/// Loads a page once in a web view kept out of sight (so pages built by script read as you see
/// them), then reads its details and makes a PDF copy, as Zotero keeps a snapshot. Notebauer loads
/// the page itself, so a page behind a sign-in is saved as a signed-out visitor sees it.
@MainActor final class PadWebPageLoader: NSObject, WKNavigationDelegate {
    private let view: WKWebView
    private var waiting: CheckedContinuation<Void, Error>?
    private(set) var loadedURL: URL?

    override init() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        view = WKWebView(frame: CGRect(x: -20000, y: -20000, width: 1000, height: 1400), configuration: configuration)
        super.init()
        view.navigationDelegate = self
        view.isUserInteractionEnabled = false
    }

    /// The web view lays out and paints only inside a window: it rides along, out of sight.
    private func attach() {
        guard view.window == nil else { return }
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        window?.addSubview(view)
    }

    func load(_ url: URL) async throws {
        if loadedURL == url { return }
        loadedURL = nil
        attach()
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            waiting = continuation
            view.load(URLRequest(url: url, timeoutInterval: 30))
            DispatchQueue.main.asyncAfter(deadline: .now() + 40) { [weak self] in
                self?.finish(CocoaError(.fileReadUnknown, userInfo: [NSLocalizedDescriptionKey: "The page took too long to load."]))
            }
        }
        try? await Task.sleep(for: .milliseconds(900))   // late images and fonts
        loadedURL = url
    }

    func metadata() async -> WebPageMetadata {
        let html = (try? await view.evaluateJavaScript("document.documentElement.outerHTML")) as? String ?? ""
        return WebPageMetadata.parse(html: html, url: view.url ?? loadedURL)
    }

    /// The page as letter-size PDF pages (text stays text, so it can be searched and highlighted).
    func snapshot() async throws -> Data {
        let tall: Data = try await withCheckedThrowingContinuation { continuation in
            view.createPDF(configuration: WKPDFConfiguration()) { result in continuation.resume(with: result) }
        }
        return Self.paginate(tall) ?? tall
    }

    func close() { view.stopLoading(); view.removeFromSuperview() }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { finish(nil) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(error) }

    private func finish(_ error: Error?) {
        guard let waiting else { return }
        self.waiting = nil
        if let error { waiting.resume(throwing: error) } else { waiting.resume() }
    }

    /// Cuts one tall page into US Letter pages with margins (the same as the Mac's clipper).
    static func paginate(_ data: Data, page: CGSize = CGSize(width: 612, height: 792), margin: CGFloat = 36) -> Data? {
        guard let provider = CGDataProvider(data: data as CFData), let source = CGPDFDocument(provider), let tall = source.page(at: 1) else { return nil }
        let box = tall.getBoxRect(.mediaBox)
        guard box.width > 0, box.height > 0 else { return nil }
        let scale = (page.width - margin * 2) / box.width
        let slice = (page.height - margin * 2) / scale
        let output = NSMutableData()
        var media = CGRect(origin: .zero, size: page)
        guard let consumer = CGDataConsumer(data: output as CFMutableData),
              let context = CGContext(consumer: consumer, mediaBox: &media, nil) else { return nil }
        var top = box.height
        while top > 0 {
            context.beginPDFPage(nil)
            context.saveGState()
            context.clip(to: CGRect(x: margin, y: margin, width: page.width - margin * 2, height: page.height - margin * 2))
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

extension PadWorkspace {
    /// Makes the Research card for a clip (with its PDF copy, when there is one) and opens it.
    func saveClip(_ card: WebClipCard, snapshot: Data?) -> Bool {
        guard let root else { status = "Choose a notes folder first."; return false }
        var card = card
        var steps: [VaultChange.Step] = []
        if let snapshot {
            let folder = root.appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true).appendingPathComponent("Web Clips", isDirectory: true)
            if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
            let file = NotebauerVault.uniqueURL(in: folder, filename: WebClipCard.snapshotName(title: card.title, site: card.site) + ".pdf")
            steps.append(.write(file.path, snapshot))
            card.snapshot = NotebauerVault.relativePath(of: file, in: root)
        }
        let folder = root.appendingPathComponent(NotebauerMode.research.folder, isDirectory: true)
        if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
        let title = card.title.isEmpty ? "Web page" : card.title
        let url = NotebauerVault.uniqueURL(in: folder, filename: NotebauerVault.filename(mode: .research, id: nil, title: title) ?? "Web page.md")
        steps.append(.write(url.path, Data(card.markdown.utf8)))
        do {
            try changes.apply(VaultChange(summary: "Clip “\(title)”", steps: steps))
            library.refresh(files: [url], folder: root.path)
            if !(place?.isCardList ?? false) { place = .all }
            open(url)
            status = snapshot == nil ? "Clipped “\(title)”." : "Clipped “\(title)” with a copy in Attachments/Web Clips."
            return true
        } catch {
            status = "Couldn't save the clip: \(error.localizedDescription)"
            return false
        }
    }
}

/// Clip a Web Page: paste (or receive) an address, let Notebauer read its details, add the passage
/// and your note; it becomes a Research card with the details in its header, a citation, and a
/// PDF copy of the page in Attachments/Web Clips.
struct PadClipSheet: View {
    @State var draft: PadClipDraft
    @ObservedObject var workspace: PadWorkspace
    @Environment(\.dismiss) private var dismiss
    @AppStorage("kasterClipSnapshot") private var saveSnapshot = true
    @State private var loader: PadWebPageLoader?
    @State private var busy = ""
    @State private var problem = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        TextField("Web address", text: $draft.source)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button { if let text = UIPasteboard.general.string { draft.source = text.trimmingCharacters(in: .whitespacesAndNewlines) } } label: {
                            Image(systemName: "doc.on.clipboard")
                        }.buttonStyle(.borderless).help("Paste")
                        Button("Fill In") { Task { await fillIn() } }.buttonStyle(.bordered).disabled(draft.pageURL == nil || !busy.isEmpty)
                    }
                } footer: { Text("Fill In reads the title, authors, date and site from the page.") }
                Section("Details") {
                    LabeledContent("Title") { TextField("Title", text: $draft.title) }
                    LabeledContent("Authors") { TextField("Separate several with ;", text: $draft.authors) }
                    LabeledContent("Published") { TextField("YYYY-MM-DD", text: $draft.published) }
                    LabeledContent("Site") { TextField("Website or publication", text: $draft.site) }
                    LabeledContent("Accessed") { TextField("YYYY-MM-DD", text: $draft.accessed) }
                }
                Section("Passage") { TextEditor(text: $draft.passage).frame(minHeight: 100) }
                Section("Your note") { TextEditor(text: $draft.note).frame(minHeight: 60) }
                Section {
                    Toggle("Save a copy of the page (PDF)", isOn: $saveSnapshot)
                } footer: {
                    if !busy.isEmpty { Label(busy, systemImage: "hourglass") }
                    else if !problem.isEmpty { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
                    else { Text("A copy you can read and highlight in Notebauer even if the page changes or disappears. The details go in the card's header (never printed) and a citation under the passage.") }
                }
            }
            .navigationTitle("Clip a Web Page").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { loader?.close(); dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Make Card") { Task { await makeCard() } }.disabled(!busy.isEmpty || (draft.pageURL == nil && draft.passage.isEmpty))
                }
            }
            .task { if draft.pageURL != nil && draft.title.isEmpty { await fillIn() } }
        }
    }

    private func pageLoader() -> PadWebPageLoader {
        if let loader { return loader }
        let made = PadWebPageLoader(); loader = made; return made
    }

    private func fillIn() async {
        guard let url = draft.pageURL else { return }
        busy = "Reading the page…"; problem = ""
        do {
            let page = pageLoader()
            try await page.load(url)
            draft.fill(from: await page.metadata())
        } catch { problem = "Couldn't read the page: \(error.localizedDescription). Fill in the details yourself." }
        busy = ""
    }

    private func makeCard() async {
        var snapshot: Data?
        if saveSnapshot, let url = draft.pageURL {
            busy = "Saving a copy of the page…"; problem = ""
            do {
                let page = pageLoader()
                try await page.load(url)
                snapshot = try await page.snapshot()
            } catch {
                busy = ""
                problem = "Couldn't save a copy of the page (\(error.localizedDescription)). Turn off the copy to clip without one."
                return
            }
            busy = ""
        }
        if workspace.saveClip(draft.card, snapshot: snapshot) { loader?.close(); dismiss() }
    }
}
