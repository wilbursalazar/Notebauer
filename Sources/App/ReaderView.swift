import SwiftUI
import AppKit
import PDFKit

// MARK: The reading session

/// One PDF open in the Reader: its document, highlights (from Zotero, or the vault file for vault
/// PDFs) and the cards made from them.
@MainActor
final class ReaderModel: ObservableObject, Identifiable {
    let id = UUID()
    let source: ReaderSource
    let root: URL
    @Published private(set) var document: PDFDocument?
    @Published private(set) var highlights: [ReaderHighlight] = []
    @Published var status = ""
    @Published var figureMode = false
    @Published var color = ReaderHighlight.yellow
    /// Asks the PDF view to show this highlight (page and position).
    @Published var reveal: (id: UUID, highlight: ReaderHighlight)?
    private var serverID: String?
    private var vaultData: Data?
    private(set) var vaultFile = ReaderVaultFile()
    private let service = ZoteroAnnotationService()

    init(source: ReaderSource, root: URL) {
        self.source = source
        self.root = root
        document = PDFDocument(url: source.pdf)
        loadVaultFile()
    }

    var entryKey: String {
        if let zotero = source.zotero, let pdf = zotero.pdf { return ReaderVaultFile.zoteroKey(pdf) }
        return source.vaultPath ?? source.pdf.path
    }
    var entry: ReaderVaultFile.Entry { vaultFile.pdfs[entryKey] ?? .init() }
    func card(for highlight: ReaderHighlight) -> String? { entry.cards?[highlight.id] }

    private func loadVaultFile() {
        vaultData = try? Data(contentsOf: ReaderVaultFile.url(root))
        vaultFile = ReaderVaultFile.read(root)
        if source.zotero == nil { highlights = entry.highlights }
    }

    /// Loads Zotero's annotations for a Zotero PDF.
    func load() async {
        guard let zotero = source.zotero, let attachment = zotero.pdf else { return }
        do {
            let result = try await service.list(attachment: attachment, library: zotero.library)
            highlights = result.highlights
            serverID = result.serverID
        } catch {
            status = (error as? LocalizedError)?.errorDescription ?? "Couldn't read highlights from Zotero."
        }
    }

    private func saveVault(_ change: (inout ReaderVaultFile.Entry) -> Void) {
        loadVaultFileQuietly()
        var file = vaultFile
        var entry = file.pdfs[entryKey] ?? .init()
        change(&entry)
        file.pdfs[entryKey] = entry
        do {
            try file.save(to: root, previous: vaultData, changes: VaultChanges(journalFolder: VaultChanges.defaultJournal))
            vaultFile = file
            vaultData = try? Data(contentsOf: ReaderVaultFile.url(root))
        } catch { status = "Couldn't save the highlight: \(error.localizedDescription)" }
    }
    private func loadVaultFileQuietly() {
        vaultData = try? Data(contentsOf: ReaderVaultFile.url(root))
        vaultFile = ReaderVaultFile.read(root)
    }

    func remember(card path: String, for highlight: ReaderHighlight) {
        saveVault { entry in
            var cards = entry.cards ?? [:]
            cards[highlight.id] = path
            entry.cards = cards
        }
        objectWillChange.send()
    }
    func rememberZettelParent(_ id: String) { saveVault { $0.zettelParent = id } }

    /// The printed page number of a page, else its PDF page number.
    func label(of page: PDFPage) -> String {
        guard let document else { return "" }
        let index = document.index(for: page)
        if let label = page.label, !label.isEmpty { return label }
        return String(index + 1)
    }

    /// Saves a highlight: in Zotero for Zotero PDFs (asking permission once), else in the vault.
    func add(_ draft: ReaderHighlight, pageHeight: CGFloat) async -> ReaderHighlight? {
        var highlight = draft
        highlight.color = color
        // PDFKit reports infinite bounds for text off the page asked about; never save those.
        highlight.rects = highlight.rects.filter { $0.origin.x.isFinite && $0.origin.y.isFinite && $0.width.isFinite && $0.height.isFinite && $0.width > 0 }
        if let zotero = source.zotero, let attachment = zotero.pdf {
            do {
                if serverID == nil { serverID = try await service.list(attachment: attachment, library: zotero.library).serverID }
                guard let serverID else { status = "Zotero didn't answer."; return nil }
                let item = ZoteroAnnotations.item(for: highlight, attachment: attachment, pageHeight: pageHeight)
                do { highlight.id = try await service.create(item, library: zotero.library, serverID: serverID) }
                catch ZoteroAnnotationService.Failure.needsPermission {
                    highlight.id = try await service.create(item, library: zotero.library, serverID: serverID)
                }
                status = "Highlight saved in Zotero."
            } catch {
                status = (error as? LocalizedError)?.errorDescription ?? "Couldn't save the highlight in Zotero."
                return nil
            }
        } else {
            highlight.id = UUID().uuidString
            saveVault { $0.highlights.append(highlight) }
        }
        highlights.append(highlight)
        highlights.sort { ($0.pageIndex, -($0.rects.first?.maxY ?? 0)) < ($1.pageIndex, -($1.rects.first?.maxY ?? 0)) }
        return highlight
    }

    func show(_ highlight: ReaderHighlight) { reveal = (UUID(), highlight) }
    func show(page: Int?, highlight id: String?) {
        if let id, let found = highlights.first(where: { $0.id == id }) { show(found); return }
        if let page, let document, let target = document.page(at: max(0, page - 1)) {
            let draft = ReaderHighlight(id: "", kind: .text, pageIndex: document.index(for: target), pageLabel: label(of: target), text: "", rects: [])
            show(draft)
        }
    }
}

// MARK: The reader screen

struct ReaderView: View {
    @ObservedObject var model: ReaderModel
    var expanded: Bool
    let toggleExpanded: () -> Void
    let close: () -> Void
    /// Makes a card from a highlight (and its figure image); returns the card's vault path.
    let makeCard: (ReaderHighlight, Data?) -> String?
    let openCard: (String) -> Void
    @State private var selectedText = ""

    var body: some View {
        VStack(spacing: 0) {
            toolbar
            Divider()
            HSplitView {
                PDFReaderView(model: model, selectedText: $selectedText, makeCard: { highlight, image in
                    if let path = makeCard(highlight, image) { model.remember(card: path, for: highlight) }
                })
                .frame(minWidth: 320)
                highlightList.frame(minWidth: 200, idealWidth: 240, maxWidth: 340)
            }
            if !model.status.isEmpty {
                Divider()
                Text(model.status).font(.caption).foregroundStyle(.secondary).padding(.horizontal, 10).padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .task { await model.load() }
    }

    private var toolbar: some View {
        HStack(spacing: 10) {
            Image(systemName: "book").foregroundStyle(.secondary)
            Text(model.source.title).font(.headline).lineLimit(1)
            Spacer()
            Button { NotificationCenter.default.post(name: .kasterReaderHighlight, object: model.id, userInfo: ["card": false]) } label: { Image(systemName: "highlighter") }
                .help("Highlight the selection (⌘⇧H)").keyboardShortcut("h", modifiers: [.command, .shift]).disabled(selectedText.isEmpty)
            Button { NotificationCenter.default.post(name: .kasterReaderHighlight, object: model.id, userInfo: ["card": true]) } label: { Label("Make Card", systemImage: "rectangle.badge.plus") }
                .help("Highlight the selection and make a card from it (⌘E)").keyboardShortcut("e", modifiers: .command).disabled(selectedText.isEmpty)
            Toggle(isOn: $model.figureMode) { Image(systemName: "rectangle.dashed") }.toggleStyle(.button)
                .help("Figure tool: drag a box around a figure or table to make a card with its image")
            Menu {
                ForEach(ReaderHighlight.colors, id: \.self) { hex in
                    Button { model.color = hex } label: { Label(colorName(hex), systemImage: model.color == hex ? "checkmark.circle.fill" : "circle.fill") }
                }
            } label: { Circle().fill(Color(nsColor: Self.nsColor(model.color))).frame(width: 14, height: 14) }
                .menuStyle(.borderlessButton).fixedSize().help("Highlight colour")
            Button(action: toggleExpanded) { Image(systemName: expanded ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right") }
                .help(expanded ? "Back to reading beside the card" : "Reading workspace: the PDF fills the window")
            Button(action: close) { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }.help("Close the Reader")
        }
        .buttonStyle(.borderless)
        .padding(.horizontal, 12).padding(.vertical, 8)
    }

    private var highlightList: some View {
        List {
            Section("Highlights (\(model.highlights.count))") {
                if model.highlights.isEmpty {
                    Text("Select text and press ⌘E to make a card, or ⌘⇧H to highlight only. Use the figure tool for figures and tables.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                ForEach(model.highlights) { highlight in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            Circle().fill(Color(nsColor: Self.nsColor(highlight.color))).frame(width: 8, height: 8)
                            Text("p. \(highlight.pageLabel)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                            Spacer()
                            if let card = model.card(for: highlight) {
                                Button { openCard(card) } label: { Label("Card", systemImage: "doc.text") }.buttonStyle(.borderless).font(.caption)
                                    .help((card as NSString).lastPathComponent)
                            } else {
                                Button { NotificationCenter.default.post(name: .kasterReaderCardFromHighlight, object: model.id, userInfo: ["id": highlight.id]) } label: {
                                    Label("Make Card", systemImage: "rectangle.badge.plus")
                                }.buttonStyle(.borderless).font(.caption)
                            }
                        }
                        Text(highlight.kind == .area ? "Figure" : highlight.text).font(.callout).lineLimit(3)
                    }
                    .padding(.vertical, 2)
                    .contentShape(Rectangle())
                    .onTapGesture { model.show(highlight) }
                }
            }
        }
        .listStyle(.sidebar)
    }

    private func colorName(_ hex: String) -> String {
        ["#ffd400": "Yellow", "#ff6666": "Red", "#5fb236": "Green", "#2ea8e5": "Blue", "#a28ae5": "Purple"][hex] ?? hex
    }
    static func nsColor(_ hex: String) -> NSColor {
        let value = UInt32(hex.dropFirst(), radix: 16) ?? 0xffd400
        return NSColor(srgbRed: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255, blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }
}

extension Notification.Name {
    static let kasterReaderHighlight = Notification.Name("kasterReaderHighlight")
    static let kasterReaderCardFromHighlight = Notification.Name("kasterReaderCardFromHighlight")
}

// MARK: The PDF view

/// PDFKit's view with Kaster's highlights drawn on it, text highlighting from the selection, and a
/// figure tool (drag a box) when the model's figure mode is on.
struct PDFReaderView: NSViewRepresentable {
    @ObservedObject var model: ReaderModel
    @Binding var selectedText: String
    let makeCard: (ReaderHighlight, Data?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> ReaderPDFView {
        let view = ReaderPDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displaysPageBreaks = true
        view.document = model.document
        view.onArea = { [weak coordinator = context.coordinator] page, rect in coordinator?.addArea(page: page, rect: rect) }
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.selectionChanged(_:)), name: .PDFViewSelectionChanged, object: view)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.highlightRequested(_:)), name: .kasterReaderHighlight, object: nil)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.cardRequested(_:)), name: .kasterReaderCardFromHighlight, object: nil)
        context.coordinator.view = view
        context.coordinator.drawHighlights()
        return view
    }

    func updateNSView(_ view: ReaderPDFView, context: Context) {
        context.coordinator.parent = self
        view.figureMode = model.figureMode
        if context.coordinator.drawnCount != model.highlights.count { context.coordinator.drawHighlights() }
        if let reveal = model.reveal, reveal.id != context.coordinator.revealed {
            context.coordinator.revealed = reveal.id
            context.coordinator.go(to: reveal.highlight)
        }
    }

    static func dismantleNSView(_ view: ReaderPDFView, coordinator: Coordinator) {
        NotificationCenter.default.removeObserver(coordinator)
    }

    @MainActor final class Coordinator: NSObject {
        var parent: PDFReaderView
        weak var view: ReaderPDFView?
        var drawnCount = -1
        var revealed: UUID?
        private var drawn: [PDFAnnotation] = []
        init(_ parent: PDFReaderView) { self.parent = parent }

        @objc func selectionChanged(_ note: Notification) {
            let text = view?.currentSelection?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if parent.selectedText != text { parent.selectedText = text }
        }

        /// Draws every highlight as a PDF highlight annotation (on screen only; files are untouched).
        func drawHighlights() {
            guard let document = view?.document else { return }
            for annotation in drawn { annotation.page?.removeAnnotation(annotation) }
            drawn = []
            for highlight in parent.model.highlights {
                guard let page = document.page(at: highlight.pageIndex) else { continue }
                for rect in highlight.rects {
                    let annotation = PDFAnnotation(bounds: rect, forType: highlight.kind == .area ? .square : .highlight, withProperties: nil)
                    let color = ReaderView.nsColor(highlight.color)
                    if highlight.kind == .area {
                        annotation.color = color
                        let border = PDFBorder(); border.lineWidth = 2; annotation.border = border
                    } else {
                        annotation.color = color.withAlphaComponent(0.45)
                    }
                    page.addAnnotation(annotation)
                    drawn.append(annotation)
                }
            }
            drawnCount = parent.model.highlights.count
        }

        func go(to highlight: ReaderHighlight) {
            guard let view, let page = view.document?.page(at: highlight.pageIndex) else { return }
            if let rect = highlight.rects.first {
                view.go(to: rect.insetBy(dx: -20, dy: -60), on: page)
            } else {
                view.go(to: page)
            }
        }

        @objc func highlightRequested(_ note: Notification) {
            guard note.object as? UUID == parent.model.id, let view, let selection = view.currentSelection,
                  let text = selection.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty,
                  let page = selection.pages.first else { return }
            let makeCard = note.userInfo?["card"] as? Bool ?? false
            // One rect per line, on the selection's first page.
            let rects = selection.selectionsByLine().compactMap { line -> CGRect? in
                guard line.pages.first == page else { return nil }
                return line.bounds(for: page)
            }
            guard let document = view.document else { return }
            let draft = ReaderHighlight(id: "", kind: .text, pageIndex: document.index(for: page), pageLabel: parent.model.label(of: page),
                                        text: text, rects: rects.isEmpty ? [selection.bounds(for: page)] : rects)
            let height = page.bounds(for: .mediaBox).height
            view.clearSelection()
            Task { @MainActor in
                guard let saved = await parent.model.add(draft, pageHeight: height) else { return }
                drawHighlights()
                if makeCard { parent.makeCard(saved, nil) }
            }
        }

        @objc func cardRequested(_ note: Notification) {
            guard note.object as? UUID == parent.model.id, let id = note.userInfo?["id"] as? String,
                  let highlight = parent.model.highlights.first(where: { $0.id == id }) else { return }
            parent.makeCard(highlight, highlight.kind == .area ? image(of: highlight) : nil)
        }

        func addArea(page: PDFPage, rect: CGRect) {
            guard let document = view?.document, rect.width > 8, rect.height > 8 else { return }
            let draft = ReaderHighlight(id: "", kind: .area, pageIndex: document.index(for: page), pageLabel: parent.model.label(of: page), text: "", rects: [rect])
            let height = page.bounds(for: .mediaBox).height
            let png = image(of: draft)
            parent.model.figureMode = false
            Task { @MainActor in
                guard let saved = await parent.model.add(draft, pageHeight: height) else { return }
                drawHighlights()
                parent.makeCard(saved, png)
            }
        }

        /// The region of the page as a PNG at 3× (sharp when printed), drawn without annotations.
        func image(of highlight: ReaderHighlight) -> Data? {
            guard let page = view?.document?.page(at: highlight.pageIndex), let rect = highlight.rects.first else { return nil }
            let scale: CGFloat = 3
            let width = Int(rect.width * scale), height = Int(rect.height * scale)
            guard width > 0, height > 0,
                  let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
            context.setFillColor(NSColor.white.cgColor)
            context.fill(CGRect(x: 0, y: 0, width: width, height: height))
            context.scaleBy(x: scale, y: scale)
            context.translateBy(x: -rect.minX, y: -rect.minY)
            let saved = page.annotations
            for annotation in saved { page.removeAnnotation(annotation) }
            page.draw(with: .mediaBox, to: context)
            for annotation in saved { page.addAnnotation(annotation) }
            guard let cg = context.makeImage() else { return nil }
            return NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])
        }
    }
}

/// PDFView with a figure tool: in figure mode, dragging draws a box and reports it in page coordinates.
final class ReaderPDFView: PDFView {
    var figureMode = false { didSet { if !figureMode { box?.removeFromSuperview(); box = nil } } }
    var onArea: ((PDFPage, CGRect) -> Void)?
    private var start: NSPoint?
    private var box: NSView?

    override func mouseDown(with event: NSEvent) {
        guard figureMode else { return super.mouseDown(with: event) }
        start = convert(event.locationInWindow, from: nil)
    }
    override func mouseDragged(with event: NSEvent) {
        guard figureMode, let start else { return super.mouseDragged(with: event) }
        let point = convert(event.locationInWindow, from: nil)
        let frame = NSRect(x: min(start.x, point.x), y: min(start.y, point.y), width: abs(point.x - start.x), height: abs(point.y - start.y))
        if box == nil {
            let view = NSView(); view.wantsLayer = true
            view.layer?.borderColor = NSColor.controlAccentColor.cgColor; view.layer?.borderWidth = 2
            view.layer?.backgroundColor = NSColor.controlAccentColor.withAlphaComponent(0.12).cgColor
            addSubview(view); box = view
        }
        box?.frame = frame
    }
    override func mouseUp(with event: NSEvent) {
        guard figureMode, let start else { return super.mouseUp(with: event) }
        let end = convert(event.locationInWindow, from: nil)
        self.start = nil
        box?.removeFromSuperview(); box = nil
        let center = NSPoint(x: (start.x + end.x) / 2, y: (start.y + end.y) / 2)
        guard let page = page(for: center, nearest: true) else { return }
        let a = convert(start, to: page), b = convert(end, to: page)
        onArea?(page, CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(b.x - a.x), height: abs(b.y - a.y)))
    }
    override func resetCursorRects() {
        super.resetCursorRects()
        if figureMode { addCursorRect(bounds, cursor: .crosshair) }
    }
}
