import SwiftUI
import AppKit
import PDFKit

// MARK: The reader screen

struct ReaderView: View {
    @ObservedObject var model: ReaderModel
    var expanded: Bool
    let toggleExpanded: () -> Void
    let close: () -> Void
    /// Makes a card from a highlight (and its figure image); returns the card's vault path.
    let makeCard: (ReaderHighlight, Data?) -> String?
    let openCard: (String) -> Void
    /// The vault's cards, to find a highlight's card after it was renamed.
    var cards: [LibraryCard] = []
    /// Pulls the Reader out into its own window (at a screen point); nil inside such a window.
    var onNewWindow: ((CGPoint?) -> Void)? = nil
    @State private var selectedText = ""
    @State private var menu: ReaderMenuState?

    var body: some View {
        VStack(spacing: 0) {
            toolbar
            Divider()
            HSplitView {
                GeometryReader { geometry in
                    PDFReaderView(model: model, selectedText: $selectedText, menu: $menu, makeCard: { highlight, image in _ = makeCard(highlight, image) })
                        .overlay {
                            if let menu {
                                HighlightMenuPlacement(rect: menu.rect, size: geometry.size) { highlightMenu(menu) }
                                    .id(menu.id)
                            }
                        }
                }
                .frame(minWidth: 320)
                ReaderHighlightList(model: model, cards: cards,
                                    emptyHint: "Select text to highlight it, make a card, or add a note. Click a highlight to change or delete it. Use the figure tool for figures and tables.",
                                    makeCard: { highlight in post(.card(highlight.id)) }, openCard: openCard)
                    .frame(minWidth: 200, idealWidth: 240, maxWidth: 340)
            }
            if !model.status.isEmpty {
                Divider()
                Text(model.status).font(.caption).foregroundStyle(.secondary).padding(.horizontal, 10).padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .task { await model.load() }
    }

    private func post(_ request: PDFReaderRequest) {
        NotificationCenter.default.post(name: .notebauerReaderRequest, object: model.id, userInfo: ["request": request])
    }

    private func highlightMenu(_ state: ReaderMenuState) -> some View {
        let existing = state.existing.flatMap { e in model.highlights.first { $0.id == e.id } } ?? state.existing
        let card = existing.flatMap { model.card(for: $0, in: cards) }
        return HighlightMenu(
            state: state, currentColor: model.color, hasCard: card != nil,
            onColor: { hex in
                menu = nil
                if let existing { Task { @MainActor in await model.change(existing, color: hex) } }
                else { model.color = hex; post(.highlight(card: false, note: nil)) }
            },
            onCard: { note in
                menu = nil
                if let existing {
                    if let card { openCard(card) } else { post(.card(existing.id)) }
                } else { post(.highlight(card: true, note: note)) }
            },
            onNote: { note in
                menu = nil
                if let existing { Task { @MainActor in await model.change(existing, note: note) } }
                else { post(.highlight(card: false, note: note)) }
            },
            onDelete: existing.map { highlight in { menu = nil; Task { @MainActor in await model.remove(highlight) } } },
            onDismiss: { menu = nil })
    }

    private var toolbar: some View {
        HStack(spacing: 10) {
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
            Button { post(.highlight(card: false, note: nil)) } label: { Image(systemName: "highlighter") }
                .help("Highlight the selection (⌘⇧H)").keyboardShortcut("h", modifiers: [.command, .shift]).disabled(selectedText.isEmpty)
            Button { post(.highlight(card: true, note: nil)) } label: { Label("Make Card", systemImage: "rectangle.badge.plus") }
                .help("Highlight the selection and make a card from it (⌘E)").keyboardShortcut("e", modifiers: .command).disabled(selectedText.isEmpty)
            Button { post(.noteMenu) } label: { Image(systemName: "square.and.pencil") }
                .help("Highlight with a note (⌘⇧E)").keyboardShortcut("e", modifiers: [.command, .shift]).disabled(selectedText.isEmpty)
            Toggle(isOn: $model.figureMode) { Image(systemName: "rectangle.dashed") }.toggleStyle(.button)
                .help("Figure tool: drag a box around a figure or table to make a card with its image")
            Button(action: toggleExpanded) { Image(systemName: expanded ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right") }
                .help(expanded ? "Back to reading beside the card" : "Reading workspace: the PDF fills the window")
            Button(action: close) { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }.help("Close the Reader")
        }
        .buttonStyle(.borderless)
        .padding(.horizontal, 12).padding(.vertical, 8)
    }

    static func nsColor(_ hex: String) -> NSColor {
        let c = ReaderDrawing.rgb(hex)
        return NSColor(srgbRed: c.red, green: c.green, blue: c.blue, alpha: 1)
    }
}

/// What the reader's buttons and menu ask the PDF view to do.
enum PDFReaderRequest {
    case highlight(card: Bool, note: String?)
    case card(String)
    /// Open the floating menu with its note field, for the current selection.
    case noteMenu
}

extension Notification.Name {
    static let notebauerReaderRequest = Notification.Name("notebauerReaderRequest")
}

// MARK: The PDF view

/// PDFKit's view with Notebauer's highlights drawn on it, the floating menu over a selection or a
/// clicked highlight, and a figure tool (drag a box) when the model's figure mode is on.
struct PDFReaderView: NSViewRepresentable {
    @ObservedObject var model: ReaderModel
    @Binding var selectedText: String
    @Binding var menu: ReaderMenuState?
    let makeCard: (ReaderHighlight, Data?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> ReaderPDFView {
        let view = ReaderPDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displaysPageBreaks = true
        view.document = model.document
        let coordinator = context.coordinator
        view.onArea = { [weak coordinator] page, rect in coordinator?.addArea(page: page, rect: rect) }
        view.onMouseUp = { [weak coordinator] in coordinator?.mouseUp() }
        view.onMouseDown = { [weak coordinator] point in coordinator?.mouseDown(at: point) }
        NotificationCenter.default.addObserver(coordinator, selector: #selector(Coordinator.selectionChanged(_:)), name: .PDFViewSelectionChanged, object: view)
        NotificationCenter.default.addObserver(coordinator, selector: #selector(Coordinator.requested(_:)), name: .notebauerReaderRequest, object: nil)
        coordinator.view = view
        coordinator.drawHighlights()
        DispatchQueue.main.async { coordinator.watchScrolling() }
        return view
    }

    func updateNSView(_ view: ReaderPDFView, context: Context) {
        context.coordinator.parent = self
        view.figureMode = model.figureMode
        if context.coordinator.drawn != model.highlights { context.coordinator.drawHighlights() }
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
        /// The highlights as last drawn (redrawn when any changes: added, recoloured, deleted).
        var drawn: [ReaderHighlight] = []
        var revealed: UUID?
        private var annotations: [(annotation: PDFAnnotation, id: String)] = []
        private var clicked: ReaderHighlight?
        init(_ parent: PDFReaderView) { self.parent = parent }

        @objc func selectionChanged(_ note: Notification) {
            let text = view?.currentSelection?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if parent.selectedText != text { parent.selectedText = text }
            if text.isEmpty, parent.menu?.existing == nil, parent.menu != nil { parent.menu = nil }
        }

        // MARK: The floating menu

        func mouseDown(at point: NSPoint) {
            clicked = nil
            if parent.menu != nil { parent.menu = nil }
            guard let view, let page = view.page(for: point, nearest: false) else { return }
            let onPage = view.convert(point, to: page)
            if let hit = annotations.first(where: { $0.annotation.page == page && $0.annotation.bounds.contains(onPage) }) {
                clicked = parent.model.highlights.first { $0.id == hit.id }
            }
        }

        func mouseUp() {
            guard let view else { return }
            if let selection = view.currentSelection, let page = selection.pages.first,
               let text = selection.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty {
                parent.menu = ReaderMenuState(rect: rectInView(selection.bounds(for: page), on: page), text: text)
            } else if let clicked, let page = view.document?.page(at: clicked.pageIndex) {
                let bounds = clicked.rects.reduce(CGRect.null) { $0.union($1) }
                parent.menu = ReaderMenuState(rect: rectInView(bounds, on: page), text: clicked.text, existing: clicked)
            }
        }

        /// A page rectangle in the view's coordinates, top-left origin (for SwiftUI).
        private func rectInView(_ rect: CGRect, on page: PDFPage) -> CGRect {
            guard let view else { return .zero }
            let r = view.convert(rect, from: page)
            return CGRect(x: r.minX, y: view.bounds.height - r.maxY, width: r.width, height: r.height)
        }

        /// The menu belongs to a spot on the page: scrolling hides it.
        func watchScrolling() {
            guard let clip = view?.documentView?.enclosingScrollView?.contentView else { return }
            clip.postsBoundsChangedNotifications = true
            NotificationCenter.default.addObserver(self, selector: #selector(scrolled), name: NSView.boundsDidChangeNotification, object: clip)
        }
        @objc private func scrolled() { if parent.menu != nil { parent.menu = nil } }

        // MARK: Requests from the toolbar, the menu and the list

        @objc func requested(_ note: Notification) {
            guard note.object as? UUID == parent.model.id, let request = note.userInfo?["request"] as? PDFReaderRequest else { return }
            switch request {
            case .highlight(let card, let text): highlightSelection(card: card, note: text)
            case .card(let id):
                guard let highlight = parent.model.highlights.first(where: { $0.id == id }) else { return }
                parent.makeCard(highlight, highlight.kind == .area ? image(of: highlight) : nil)
            case .noteMenu:
                mouseUp()
                if let state = parent.menu { parent.menu = ReaderMenuState(rect: state.rect, text: state.text, existing: state.existing, withNote: true) }
            }
        }

        /// Draws every highlight as a PDF highlight annotation (on screen only; files are untouched).
        func drawHighlights() {
            guard let document = view?.document else { return }
            for item in annotations { item.annotation.page?.removeAnnotation(item.annotation) }
            annotations = []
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
                    annotations.append((annotation, highlight.id))
                }
            }
            drawn = parent.model.highlights
        }

        func go(to highlight: ReaderHighlight) {
            guard let view, let page = view.document?.page(at: highlight.pageIndex) else { return }
            if let rect = highlight.rects.first {
                view.go(to: rect.insetBy(dx: -20, dy: -60), on: page)
            } else {
                view.go(to: page)
            }
        }

        func highlightSelection(card makeCard: Bool, note: String?) {
            guard let view, let selection = view.currentSelection,
                  let text = selection.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty,
                  let page = selection.pages.first, let document = view.document else { return }
            // One rect per line, on the selection's first page.
            let rects = selection.selectionsByLine().compactMap { line -> CGRect? in
                guard line.pages.first == page else { return nil }
                return line.bounds(for: page)
            }
            var draft = ReaderHighlight(id: "", kind: .text, pageIndex: document.index(for: page), pageLabel: parent.model.label(of: page),
                                        text: text, rects: rects.isEmpty ? [selection.bounds(for: page)] : rects)
            if let note, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { draft.note = note }
            let height = page.bounds(for: .mediaBox).height
            view.clearSelection()
            parent.menu = nil
            Task { @MainActor in
                guard let saved = await parent.model.add(draft, pageHeight: height) else { return }
                drawHighlights()
                if makeCard { parent.makeCard(saved, nil) }
            }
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

        /// The region of the page as a PNG (shared with the iPad).
        func image(of highlight: ReaderHighlight) -> Data? {
            guard let page = view?.document?.page(at: highlight.pageIndex), let rect = highlight.rects.first else { return nil }
            return ReaderDrawing.png(of: page, rect: rect)
        }
    }
}

/// PDFView with a figure tool: in figure mode, dragging draws a box and reports it in page coordinates.
/// Otherwise it reports clicks (to find a clicked highlight) and the end of a selection.
final class ReaderPDFView: PDFView {
    var figureMode = false { didSet { if !figureMode { box?.removeFromSuperview(); box = nil } } }
    var onArea: ((PDFPage, CGRect) -> Void)?
    var onMouseDown: ((NSPoint) -> Void)?
    var onMouseUp: (() -> Void)?
    private var start: NSPoint?
    private var box: NSView?

    override func mouseDown(with event: NSEvent) {
        guard figureMode else {
            onMouseDown?(convert(event.locationInWindow, from: nil))
            super.mouseDown(with: event)
            // If PDFView tracked the whole drag inside mouseDown, the button is already up.
            if NSEvent.pressedMouseButtons & 1 == 0 { onMouseUp?() }
            return
        }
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
        guard figureMode, let start else {
            super.mouseUp(with: event)
            onMouseUp?()
            return
        }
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
