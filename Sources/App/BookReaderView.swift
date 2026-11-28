import SwiftUI
import AppKit
import WebKit

// MARK: The book reader (EPUB)

/// Reads an EPUB beside a card or as the Reading workspace: chapters on the left, the book in the
/// middle (Notebauer's typography and theme; Scroll or Pages), highlights on the right. Selecting text
/// or clicking a highlight shows the same floating menu as the PDF Reader.
struct BookReaderView: View {
    @ObservedObject var model: ReaderModel
    var expanded: Bool
    let toggleExpanded: () -> Void
    let close: () -> Void
    let makeCard: (ReaderHighlight, Data?) -> String?
    let openCard: (String) -> Void
    var cards: [LibraryCard] = []
    /// Pulls the Reader out into its own window (at a screen point); nil inside such a window.
    var onNewWindow: ((CGPoint?) -> Void)? = nil
    @StateObject private var controller = BookController()
    @AppStorage("kasterBookLayout") private var layout = "scroll"
    @AppStorage("kasterBookTextScale") private var textScale = 1.0
    @AppStorage("kasterBookContents") private var showContents = true
    @AppStorage("kasterBookFace") private var face = EditorTypography.Face.serif.rawValue
    @AppStorage("kasterBookWidth") private var width = ExpositionStyle.Width.medium.rawValue
    @AppStorage("cardifyAppearance") private var appearance = "system"
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        VStack(spacing: 0) {
            toolbar
            Divider()
            if let book = model.book {
                HSplitView {
                    if showContents {
                        contents(book).frame(minWidth: 160, idealWidth: 210, maxWidth: 320)
                    }
                    VStack(spacing: 0) {
                        GeometryReader { geometry in
                            BookWebView(controller: controller)
                                .overlay {
                                    if let menu = controller.menu {
                                        HighlightMenuPlacement(rect: menu.rect, size: geometry.size) { highlightMenu(menu) }.id(menu.id)
                                    }
                                }
                        }
                        chapterBar(book)
                    }
                    .frame(minWidth: 320)
                    ReaderHighlightList(model: model, cards: cards,
                                        emptyHint: "Select text to highlight it, make a card, or add a note. Click a highlight to change or delete it.",
                                        makeCard: { controller.makeCard(for: $0) }, openCard: openCard)
                        .frame(minWidth: 200, idealWidth: 240, maxWidth: 340)
                }
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "book.closed").font(.system(size: 40)).foregroundStyle(.secondary)
                    Text("Can't open this book").font(.title3.weight(.semibold))
                    Text(model.status).font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
                .padding(30).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            if !model.status.isEmpty, model.book != nil {
                Divider()
                Text(model.status).font(.caption).foregroundStyle(.secondary).padding(.horizontal, 10).padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .task {
            controller.attach(model: model, makeCard: { highlight in _ = makeCard(highlight, nil) }, settings: settings)
            await model.load()
            controller.refreshHighlights()
        }
        .onChange(of: model.highlights) { _ in controller.refreshHighlights() }
        .onChange(of: settings) { controller.apply($0) }
        .onChange(of: model.reveal?.id) { _ in if let reveal = model.reveal { controller.reveal(reveal.highlight) } }
    }

    // MARK: Settings

    private var settings: BookSettings {
        let theme = ThemeCatalog.colors(for: appearance)
        let dark = theme?.dark ?? (colorScheme == .dark)
        func css(_ value: UInt32) -> String { String(format: "#%06X", value) }
        return BookSettings(
            background: theme.map { css($0.background) } ?? (dark ? "#1E1E1E" : "#FBFBFA"),
            text: theme.map { css($0.text) } ?? (dark ? "#E2E2E2" : "#222222"),
            accent: theme.map { css($0.accent) } ?? (dark ? "#6CB6FF" : "#2F6FC2"),
            selection: dark ? "rgba(140,170,255,0.35)" : "rgba(60,110,230,0.22)",
            font: face == EditorTypography.Face.sans.rawValue ? "-apple-system, 'Helvetica Neue', sans-serif" : "'New York', 'Iowan Old Style', Georgia, serif",
            size: 18 * textScale,
            width: (ExpositionStyle.Width(rawValue: width) ?? .medium).points * textScale,
            pages: layout == "pages")
    }

    // MARK: Pieces

    private var toolbar: some View {
        HStack(spacing: 10) {
            Button { withAnimation(NotebauerMotion.pane) { showContents.toggle() } } label: { Image(systemName: "sidebar.left") }
                .help(showContents ? "Hide the contents" : "Show the contents")
            HStack(spacing: 6) {
                Image(systemName: "book").foregroundStyle(.secondary)
                Text(model.source.title).font(.headline).lineLimit(1)
            }
            .contentShape(Rectangle())
            .modifier(TearOffDrag(enabled: onNewWindow != nil) { point in onNewWindow?(point) })
            .help(onNewWindow != nil ? "Drag down to pull this into its own window" : model.source.title)
            Spacer()
            if let onNewWindow {
                Button { onNewWindow(nil) } label: { Image(systemName: "macwindow.badge.plus") }
                    .help("Open in its own window (read several sources side by side)")
            }
            Picker("Layout", selection: $layout) {
                Text("Scroll").tag("scroll")
                Text("Pages").tag("pages")
            }
            .pickerStyle(.segmented).labelsHidden().fixedSize()
            .help("Scroll through each chapter, or turn pages (arrow keys, space, swipe)")
            Menu {
                Picker("Font", selection: $face) {
                    ForEach(EditorTypography.Face.allCases) { Text($0.title).tag($0.rawValue) }
                }
                Picker("Width", selection: $width) {
                    ForEach(ExpositionStyle.Width.allCases) { Text($0.title).tag($0.rawValue) }
                }
                Divider()
                Button("Larger Text") { textScale = min(2.0, textScale + 0.1) }
                Button("Smaller Text") { textScale = max(0.7, textScale - 0.1) }
                Button("Actual Size") { textScale = 1 }
            } label: { Image(systemName: "textformat.size") }
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Font, width and text size")
            Button { controller.highlightSelection(card: false, note: nil) } label: { Image(systemName: "highlighter") }
                .help("Highlight the selection (⌘⇧H)").keyboardShortcut("h", modifiers: [.command, .shift]).disabled(!controller.hasSelection)
            Button { controller.highlightSelection(card: true, note: nil) } label: { Label("Make Card", systemImage: "rectangle.badge.plus") }
                .help("Highlight the selection and make a card from it (⌘E)").keyboardShortcut("e", modifiers: .command).disabled(!controller.hasSelection)
            Button { controller.openNoteMenu() } label: { Image(systemName: "square.and.pencil") }
                .help("Highlight with a note (⌘⇧E)").keyboardShortcut("e", modifiers: [.command, .shift]).disabled(!controller.hasSelection)
            Button(action: toggleExpanded) { Image(systemName: expanded ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right") }
                .help(expanded ? "Back to reading beside the card" : "Reading workspace: the book fills the window")
            Button(action: close) { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }.help("Close the Reader")
        }
        .buttonStyle(.borderless)
        .padding(.horizontal, 12).padding(.vertical, 8)
    }

    private func contents(_ book: EPUBBook) -> some View {
        let current = controller.currentTOCEntry
        return List {
            Section("Contents") {
                if book.toc.isEmpty {
                    ForEach(book.chapters.indices, id: \.self) { index in
                        Button("Chapter \(index + 1)") { controller.go(chapter: index, fragment: nil) }.buttonStyle(.plain)
                            .fontWeight(index == controller.chapter ? .semibold : .regular)
                    }
                }
                ForEach(Array(book.toc.enumerated()), id: \.offset) { index, entry in
                    Button { controller.go(chapter: entry.chapter, fragment: entry.fragment) } label: {
                        Text(entry.title).lineLimit(2)
                            .padding(.leading, CGFloat(entry.depth) * 12)
                            .fontWeight(index == current ? .semibold : .regular)
                            .foregroundStyle(index == current ? Color.accentColor : Color.primary)
                            .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .listStyle(.sidebar)
    }

    private func chapterBar(_ book: EPUBBook) -> some View {
        HStack {
            Button { controller.go(chapter: controller.chapter - 1, fragment: nil) } label: { Label("Previous", systemImage: "chevron.left") }
                .disabled(controller.chapter == 0)
            Spacer()
            Text(controller.chapterTitle).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            Spacer()
            Button { controller.go(chapter: controller.chapter + 1, fragment: nil) } label: { Label("Next", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                .disabled(controller.chapter >= book.chapters.count - 1)
        }
        .buttonStyle(.borderless).font(.caption)
        .padding(.horizontal, 12).padding(.vertical, 5)
    }

    private func highlightMenu(_ state: ReaderMenuState) -> some View {
        let existing = state.existing.flatMap { e in model.highlights.first { $0.id == e.id } } ?? state.existing
        let card = existing.flatMap { model.card(for: $0, in: cards) }
        return HighlightMenu(
            state: state, currentColor: model.color, hasCard: card != nil,
            onColor: { hex in
                controller.menu = nil
                if let existing { Task { @MainActor in await model.change(existing, color: hex) } }
                else { model.color = hex; controller.highlightSelection(card: false, note: nil) }
            },
            onCard: { note in
                controller.menu = nil
                if let existing { if let card { openCard(card) } else { controller.makeCard(for: existing) } }
                else { controller.highlightSelection(card: true, note: note) }
            },
            onNote: { note in
                controller.menu = nil
                if let existing { Task { @MainActor in await model.change(existing, note: note) } }
                else { controller.highlightSelection(card: false, note: note) }
            },
            onDelete: existing.map { highlight in { controller.menu = nil; Task { @MainActor in await model.remove(highlight) } } },
            onDismiss: { controller.menu = nil })
    }
}

struct TrailingIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View { HStack(spacing: 4) { configuration.title; configuration.icon } }
}

struct BookSettings: Equatable {
    var background, text, accent, selection, font: String
    var size: Double
    var width: Double
    var pages: Bool
}

// MARK: The web view and its controller

struct BookWebView: NSViewRepresentable {
    let controller: BookController
    func makeNSView(context: Context) -> WKWebView { controller.webView }
    func updateNSView(_ view: WKWebView, context: Context) {}
}

/// Owns the book's web view: loads chapters, talks to the in-page script, and turns selections
/// into highlights through the reader model.
@MainActor
final class BookController: NSObject, ObservableObject, WKNavigationDelegate {
    @Published var chapter = 0
    @Published var menu: ReaderMenuState?
    @Published var hasSelection = false
    @Published var currentTOCEntry: Int?
    private(set) var webView: WKWebView!
    private weak var model: ReaderModel?
    private var makeCardAction: ((ReaderHighlight) -> Void)?
    private var settings: BookSettings?
    private var ready = false
    private var pending: (() -> Void)?
    private var selection: [String: Any]?

    override init() {
        super.init()
        let configuration = WKWebViewConfiguration()
        let content = WKUserContentController()
        content.addUserScript(WKUserScript(source: BookReaderScript.source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        content.add(WeakMessageHandler(self), name: "notebauer")
        configuration.userContentController = content
        configuration.preferences.isTextInteractionEnabled = true
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.allowsMagnification = false
    }

    var chapterTitle: String {
        guard let book = model?.book else { return "" }
        if let entry = currentTOCEntry, book.toc.indices.contains(entry) { return book.toc[entry].title }
        return "Chapter \(chapter + 1) of \(book.chapters.count)"
    }

    func attach(model: ReaderModel, makeCard: @escaping (ReaderHighlight) -> Void, settings: BookSettings) {
        guard self.model !== model else { return }
        self.model = model
        self.makeCardAction = makeCard
        self.settings = settings
        // Start where the reader last was in this book.
        let saved = UserDefaults.standard.integer(forKey: positionKey)
        go(chapter: model.reveal.map { $0.highlight.pageIndex } ?? saved, fragment: nil, then: { [weak self] in
            if let reveal = model.reveal { self?.reveal(reveal.highlight) }
        })
    }

    private var positionKey: String { "kasterBookChapter." + (model?.entryKey ?? "") }

    func apply(_ settings: BookSettings) {
        self.settings = settings
        configure()
    }

    // MARK: Chapters

    func go(chapter index: Int, fragment: String?, atEnd: Bool = false, then: (() -> Void)? = nil) {
        guard let book = model?.book, book.chapters.indices.contains(index) else { return }
        menu = nil
        let done: () -> Void = { [weak self] in
            if let fragment { self?.call("notebauer.revealFragment(\(Self.js(fragment)))") }
            else if atEnd { self?.call("notebauer.revealEnd()") }
            self?.updateTOCEntry()
            then?()
        }
        if index == chapter, ready, webView.url?.standardizedFileURL.path == book.chapters[index].url.path {
            if fragment == nil, !atEnd, then == nil { call("window.scrollTo(0,0)") }
            done(); return
        }
        chapter = index
        UserDefaults.standard.set(index, forKey: positionKey)
        ready = false
        pending = done
        webView.loadFileURL(book.chapters[index].url, allowingReadAccessTo: book.folder)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let book = model?.book else { return }
        if let url = webView.url, let index = book.chapter(for: url), index != chapter {
            // A link inside the book led to another chapter.
            chapter = index
            UserDefaults.standard.set(index, forKey: positionKey)
        }
        ready = true
        configure()
        let pages = book.pages.enumerated().filter { $0.element.chapter == chapter }.map { ["index": $0.offset, "id": $0.element.fragment ?? ""] as [String: Any] }
        let toc = book.toc.enumerated().filter { $0.element.chapter == chapter }.map { ["index": $0.offset, "id": $0.element.fragment ?? ""] as [String: Any] }
        call("notebauer.spine = \(chapter); notebauer.setMarkers(\(Self.json(pages)), \(Self.json(toc)))")
        refreshHighlights()
        updateTOCEntry()
        let work = pending; pending = nil
        work?()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.isFileURL, let folder = model?.book?.folder, url.standardizedFileURL.path.hasPrefix(folder.standardizedFileURL.path) {
            return decisionHandler(.allow)
        }
        if action.navigationType == .linkActivated, ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    private func configure() {
        guard ready, let settings else { return }
        let config: [String: Any] = [
            "bg": settings.background, "fg": settings.text, "accent": settings.accent, "selection": settings.selection,
            "font": settings.font, "size": settings.size, "line": 1.6, "width": settings.width, "mode": settings.pages ? "pages" : "scroll",
        ]
        call("notebauer.configure(\(Self.json(config)))")
    }

    /// The heading in the contents that the reader is in (the last one at or before the top of the page).
    private func updateTOCEntry() {
        guard let book = model?.book else { return }
        let entries = book.toc.enumerated().filter { $0.element.chapter == chapter }
        if let first = entries.first, first.element.fragment == nil || entries.count == 1 { currentTOCEntry = first.offset }
        else { currentTOCEntry = book.toc.lastIndex { $0.chapter <= chapter } }
    }

    // MARK: Highlights

    func refreshHighlights() {
        guard ready, let model else { return }
        let list = model.highlights.filter { $0.pageIndex == chapter && $0.cfi != nil }.map { h -> [String: Any] in
            let c = ReaderDrawing.rgb(h.color)
            let rgba = String(format: "rgba(%d,%d,%d,0.38)", Int(c.red * 255), Int(c.green * 255), Int(c.blue * 255))
            return ["id": h.id, "cfi": h.cfi ?? "", "color": h.color, "rgba": rgba, "note": h.hasNote]
        }
        call("notebauer.setHighlights(\(Self.json(list)))")
    }

    func reveal(_ highlight: ReaderHighlight) {
        let show = { [weak self] in
            guard let self else { return }
            if let cfi = highlight.cfi { self.call("notebauer.reveal(\(Self.js(cfi)))") }
        }
        if highlight.pageIndex != chapter || !ready { go(chapter: highlight.pageIndex, fragment: nil, then: show) } else { show() }
    }

    func openNoteMenu() {
        guard let state = menu, state.existing == nil else { return }
        menu = ReaderMenuState(rect: state.rect, text: state.text, withNote: true)
    }

    /// Saves the current selection as a highlight (with its note), and makes its card if asked.
    func highlightSelection(card: Bool, note: String?) {
        guard let model, let book = model.book, let selection, let text = selection["text"] as? String,
              let cfi = selection["cfi"] as? String else { return }
        let label = book.locationLabel(page: selection["page"] as? Int, toc: selection["toc"] as? Int, chapter: chapter)
        var draft = ReaderHighlight(id: "", kind: .text, pageIndex: chapter, pageLabel: label,
                                    text: text.trimmingCharacters(in: .whitespacesAndNewlines), rects: [], cfi: cfi)
        if let note, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { draft.note = note }
        let offset = selection["offset"] as? Int ?? 0
        self.selection = nil
        hasSelection = false
        menu = nil
        call("notebauer.clearSelection()")
        Task { @MainActor in
            guard let saved = await model.add(draft, pageHeight: 0, offset: offset) else { return }
            model.positions[saved.id] = offset
            if card { makeCardAction?(saved) }
        }
    }

    /// Makes the card for a saved highlight; one from Zotero may first need its place in the book.
    func makeCard(for highlight: ReaderHighlight) {
        guard highlight.pageLabel.isEmpty, let cfi = highlight.cfi, let book = model?.book, highlight.pageIndex == chapter, ready else {
            makeCardAction?(highlight); return
        }
        webView.evaluateJavaScript("notebauer.describe(\(Self.js(cfi)))") { [weak self] result, _ in
            var labelled = highlight
            if let info = result as? [String: Any] {
                labelled.pageLabel = book.locationLabel(page: info["page"] as? Int, toc: info["toc"] as? Int, chapter: highlight.pageIndex)
            } else {
                labelled.pageLabel = book.locationLabel(page: nil, toc: nil, chapter: highlight.pageIndex)
            }
            self?.makeCardAction?(labelled)
        }
    }

    // MARK: Messages from the page

    func received(_ body: Any) {
        guard let message = body as? [String: Any], let type = message["type"] as? String else { return }
        switch type {
        case "selection":
            selection = message
            hasSelection = true
            if let rect = Self.rect(message["rect"]) { menu = ReaderMenuState(rect: rect, text: message["text"] as? String ?? "") }
        case "tap":
            selection = nil; hasSelection = false
            if let id = message["id"] as? String, let highlight = model?.highlights.first(where: { $0.id == id }), let rect = Self.rect(message["rect"]) {
                menu = ReaderMenuState(rect: rect, text: highlight.text, existing: highlight)
            }
        case "clear":
            selection = nil; hasSelection = false; menu = nil
        case "scrolled":
            if menu != nil { menu = nil }
        case "edge":
            let dir = message["dir"] as? Int ?? 0
            if dir > 0 { go(chapter: chapter + 1, fragment: nil) }
            else if dir < 0, chapter > 0 { go(chapter: chapter - 1, fragment: nil, atEnd: true) }
        case "offsets":
            if let offsets = message["offsets"] as? [String: Int] { for (id, offset) in offsets { model?.positions[id] = offset } }
        default: break
        }
    }

    // MARK: Helpers

    private func call(_ script: String) { webView.evaluateJavaScript(script, completionHandler: nil) }
    static func js(_ string: String) -> String { json([string]).dropFirst().dropLast().description }
    static func json(_ value: Any) -> String {
        (try? JSONSerialization.data(withJSONObject: value)).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }
    private static func rect(_ value: Any?) -> CGRect? {
        guard let r = value as? [String: Any], let x = r["x"] as? Double, let y = r["y"] as? Double,
              let w = r["w"] as? Double, let h = r["h"] as? Double else { return nil }
        return CGRect(x: x, y: y, width: w, height: h)
    }
}

/// The script message handler, held weakly so the web view doesn't keep the controller alive.
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: BookController?
    init(_ target: BookController) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let body = message.body
        Task { @MainActor in self.target?.received(body) }
    }
}
