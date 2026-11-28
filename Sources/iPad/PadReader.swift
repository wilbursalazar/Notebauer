import SwiftUI
import UIKit
import PDFKit
import UniformTypeIdentifiers

// MARK: The reader screen

/// What the reader's buttons ask the PDF view to do.
struct PadReaderRequest: Equatable {
    enum Kind: Equatable { case highlight(card: Bool), card(String) }
    let kind: Kind
    let id = UUID()
}

/// The iPad Reader: a PDF from the vault beside the card (or filling the window), with the same
/// highlights and highlight → card as the Mac. Select text by touch (press and hold) and use
/// Highlight or Make Card (⌘⇧H, ⌘E); drag across text with Apple Pencil to highlight it; the
/// figure tool boxes a figure or table to make a card with its image.
struct PadReaderView: View {
    @ObservedObject var model: ReaderModel
    @ObservedObject var workspace: PadWorkspace
    var expanded: Bool
    @State private var selectedText = ""
    @State private var request: PadReaderRequest?
    @State private var showList = true
    @State private var narrowList = false
    @State private var parentID = ""

    var body: some View {
        GeometryReader { geometry in
            let wide = geometry.size.width > 640
            VStack(spacing: 0) {
                header(wide: wide)
                HStack(spacing: 0) {
                    PadPDFReaderView(model: model, selectedText: $selectedText, request: request,
                                     makeCard: { highlight, image in workspace.makeCard(highlight, image: image, model: model) })
                    if wide && showList {
                        Divider()
                        highlightList.frame(width: min(280, geometry.size.width * 0.34))
                    }
                }
                if !model.status.isEmpty {
                    Divider()
                    Text(model.status).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                        .padding(.horizontal, 12).padding(.vertical, 5).frame(maxWidth: .infinity, alignment: .leading)
                        .task(id: model.status) { try? await Task.sleep(for: .seconds(6)); model.status = "" }
                }
            }
            .sheet(isPresented: $narrowList) {
                NavigationStack {
                    highlightList.navigationTitle("Highlights").navigationBarTitleDisplayMode(.inline)
                        .toolbar { Button("Done") { narrowList = false } }
                }
                .presentationDetents([.medium, .large])
            }
            .background {
                Button("") { listToggle(wide: wide) }.keyboardShortcut("l", modifiers: [.command, .shift]).hidden()
            }
        }
        .background(Color(uiColor: .secondarySystemBackground))
        .confirmationDialog("Make which card?", isPresented: kindChoice, titleVisibility: .visible) {
            Button("Quick Card") { continueCard(mode: .quick) }
            Button("Research Card") { continueCard(mode: .research) }
            Button("Numbered Card") { continueCard(mode: .zettel) }
            Button("Cancel", role: .cancel) { workspace.cardChoice = nil }
        }
        .alert("Branch cards from this PDF under which card?", isPresented: parentChoice) {
            TextField("Card ID, e.g. 21/3", text: $parentID).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("Use This Card") {
                let id = parentID.trimmingCharacters(in: .whitespaces)
                guard let choice = workspace.cardChoice, !id.isEmpty else { workspace.cardChoice = nil; return }
                workspace.cardChoice = nil
                workspace.makeCard(choice.highlight, image: choice.image, model: choice.model, mode: .zettel, parent: id)
            }
            Button("Cancel", role: .cancel) { workspace.cardChoice = nil }
        } message: {
            Text("Each highlight becomes the next card in that branch (for example 21/3a, 21/3b…). Notebauer remembers it for this PDF.")
        }
        .onChange(of: workspace.cardChoice?.id) { _, _ in
            if case .parent(let suggested) = workspace.cardChoice?.step { parentID = suggested }
        }
    }

    private var kindChoice: Binding<Bool> {
        Binding(get: { workspace.cardChoice?.model === model && workspace.cardChoice?.step == .kind },
                set: { if !$0, workspace.cardChoice?.step == .kind { workspace.cardChoice = nil } })
    }
    private var parentChoice: Binding<Bool> {
        Binding(get: { if workspace.cardChoice?.model === model, case .parent = workspace.cardChoice?.step { return true } else { return false } },
                set: { if !$0, case .parent = workspace.cardChoice?.step { workspace.cardChoice = nil } })
    }
    private func continueCard(mode: NotebauerMode) {
        guard let choice = workspace.cardChoice else { return }
        workspace.cardChoice = nil
        // Let the dialog close before a possible second question (the branch's parent card).
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(350))
            workspace.makeCard(choice.highlight, image: choice.image, model: choice.model, mode: mode)
        }
    }

    private func listToggle(wide: Bool) { if wide { withAnimation(.easeOut(duration: 0.18)) { showList.toggle() } } else { narrowList = true } }

    private func header(wide: Bool) -> some View {
        HStack(spacing: 16) {
            Image(systemName: "book").foregroundStyle(.secondary)
            Text(model.source.title).font(.headline).lineLimit(1)
            Spacer(minLength: 4)
            Button { request = PadReaderRequest(kind: .highlight(card: false)) } label: { Image(systemName: "highlighter") }
                .help("Highlight the Selection (⌘⇧H)").keyboardShortcut("h", modifiers: [.command, .shift]).disabled(selectedText.isEmpty)
            Button { request = PadReaderRequest(kind: .highlight(card: true)) } label: { Image(systemName: "rectangle.badge.plus") }
                .help("Make a Card from the Selection (⌘E)").keyboardShortcut("e", modifiers: .command).disabled(selectedText.isEmpty)
            Button { model.figureMode.toggle() } label: {
                Image(systemName: "rectangle.dashed").padding(4)
                    .background(model.figureMode ? Color.accentColor.opacity(0.2) : .clear, in: RoundedRectangle(cornerRadius: 6))
            }.help("Figure Tool: drag a box around a figure or table to make a card with its image")
            Menu {
                ForEach(ReaderHighlight.colors, id: \.self) { hex in
                    Button { model.color = hex } label: {
                        Label(ReaderDrawing.colorName(hex), systemImage: model.color == hex ? "checkmark.circle.fill" : "circle.fill")
                    }
                }
            } label: { Circle().fill(Color(uiColor: Self.uiColor(model.color))).frame(width: 18, height: 18) }
                .help("Highlight Colour")
            Button { listToggle(wide: wide) } label: { Image(systemName: "list.bullet.rectangle") }.help("Highlights (⇧⌘L)")
            Button { workspace.readerExpanded.toggle() } label: {
                Image(systemName: expanded ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
            }.help(expanded ? "Read Beside the Card" : "Reading Workspace: the PDF fills the window")
            Button { workspace.closeReader() } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                .help("Close the Reader")
        }
        .font(.body).padding(.horizontal, 16).padding(.vertical, 10)
        .background(.bar)
        .overlay(alignment: .bottom) { Divider() }
    }

    private var highlightList: some View {
        List {
            Section("Highlights (\(model.highlights.count))") {
                if model.highlights.isEmpty {
                    Text("Press and hold to select text, then tap Make Card or Highlight. With Apple Pencil, drag across text to highlight it. The figure tool boxes figures and tables.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                ForEach(model.highlights) { highlight in
                    VStack(alignment: .leading, spacing: 5) {
                        HStack(spacing: 6) {
                            Circle().fill(Color(uiColor: Self.uiColor(highlight.color))).frame(width: 9, height: 9)
                            Text("p. \(highlight.pageLabel)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                            Spacer()
                            if let card = model.card(for: highlight) {
                                Button { narrowList = false; workspace.openCard(path: card) } label: { Label("Card", systemImage: "doc.text") }
                                    .buttonStyle(.borderless).font(.caption)
                            } else {
                                Button { request = PadReaderRequest(kind: .card(highlight.id)) } label: { Label("Make Card", systemImage: "rectangle.badge.plus") }
                                    .buttonStyle(.borderless).font(.caption)
                            }
                        }
                        Text(highlight.kind == .area ? "Figure" : highlight.text).font(.callout).lineLimit(3)
                    }
                    .padding(.vertical, 2)
                    .contentShape(Rectangle())
                    .onTapGesture { narrowList = false; model.show(highlight) }
                }
            }
        }
        .listStyle(.insetGrouped)
    }

    static func uiColor(_ hex: String) -> UIColor {
        let c = ReaderDrawing.rgb(hex)
        return UIColor(red: c.red, green: c.green, blue: c.blue, alpha: 1)
    }
}

// MARK: The PDF view

/// PDFKit's view with Notebauer's highlights drawn on it (on screen only; the PDF file is never
/// changed), highlighting from the selection or an Apple Pencil stroke, and the figure tool.
struct PadPDFReaderView: UIViewRepresentable {
    @ObservedObject var model: ReaderModel
    @Binding var selectedText: String
    var request: PadReaderRequest?
    let makeCard: (ReaderHighlight, Data?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> PadReaderPDFView {
        let view = PadReaderPDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displaysPageBreaks = true
        view.pageShadowsEnabled = true
        view.backgroundColor = .secondarySystemBackground
        view.document = model.document
        view.onArea = { [weak coordinator = context.coordinator] page, rect in coordinator?.addArea(page: page, rect: rect) }
        view.onPencilHighlight = { [weak coordinator = context.coordinator] selection in coordinator?.highlight(selection, card: false) }
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.selectionChanged(_:)),
                                               name: .PDFViewSelectionChanged, object: view)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.pageChanged(_:)),
                                               name: .PDFViewPageChanged, object: view)
        context.coordinator.view = view
        context.coordinator.drawHighlights()
        context.coordinator.handled = request?.id
        if let destination = model.savedDestination {
            DispatchQueue.main.async { view.go(to: destination) }
        }
        return view
    }

    func updateUIView(_ view: PadReaderPDFView, context: Context) {
        let coordinator = context.coordinator
        coordinator.parent = self
        view.figureMode = model.figureMode
        if coordinator.drawnCount != model.highlights.count { coordinator.drawHighlights() }
        if let reveal = model.reveal, reveal.id != coordinator.revealed {
            coordinator.revealed = reveal.id
            DispatchQueue.main.async { coordinator.go(to: reveal.highlight) }
        }
        if let request, request.id != coordinator.handled {
            coordinator.handled = request.id
            DispatchQueue.main.async { coordinator.perform(request.kind) }
        }
    }

    static func dismantleUIView(_ view: PadReaderPDFView, coordinator: Coordinator) {
        coordinator.parent.model.savedDestination = view.currentDestination
        NotificationCenter.default.removeObserver(coordinator)
    }

    @MainActor final class Coordinator: NSObject {
        var parent: PadPDFReaderView
        weak var view: PadReaderPDFView?
        var drawnCount = -1
        var revealed: UUID?
        var handled: UUID?
        private var drawn: [PDFAnnotation] = []
        init(_ parent: PadPDFReaderView) { self.parent = parent }

        @objc func selectionChanged(_ note: Notification) {
            let text = view?.currentSelection?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if parent.selectedText != text { parent.selectedText = text }
        }

        @objc func pageChanged(_ note: Notification) {
            if let destination = view?.currentDestination { parent.model.savedDestination = destination }
        }

        func perform(_ kind: PadReaderRequest.Kind) {
            switch kind {
            case .highlight(let card):
                if let selection = view?.currentSelection { highlight(selection, card: card) }
            case .card(let id):
                guard let highlight = parent.model.highlights.first(where: { $0.id == id }) else { return }
                parent.makeCard(highlight, highlight.kind == .area ? image(of: highlight) : nil)
            }
        }

        /// Draws every highlight as a PDF annotation, on screen only.
        func drawHighlights() {
            guard let document = view?.document else { return }
            for annotation in drawn { annotation.page?.removeAnnotation(annotation) }
            drawn = []
            for highlight in parent.model.highlights {
                guard let page = document.page(at: highlight.pageIndex) else { continue }
                for rect in highlight.rects {
                    let annotation = PDFAnnotation(bounds: rect, forType: highlight.kind == .area ? .square : .highlight, withProperties: nil)
                    let color = PadReaderView.uiColor(highlight.color)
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
            if let rect = highlight.rects.first { view.go(to: rect.insetBy(dx: -20, dy: -80), on: page) } else { view.go(to: page) }
        }

        /// Saves a text highlight from a selection (one rect per line on its first page); with
        /// `card`, makes its card too.
        func highlight(_ selection: PDFSelection, card: Bool) {
            guard let view, let document = view.document,
                  let text = selection.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty,
                  let page = selection.pages.first else { return }
            let rects = selection.selectionsByLine().compactMap { line -> CGRect? in
                guard line.pages.first == page else { return nil }
                return line.bounds(for: page)
            }
            let draft = ReaderHighlight(id: "", kind: .text, pageIndex: document.index(for: page), pageLabel: parent.model.label(of: page),
                                        text: text, rects: rects.isEmpty ? [selection.bounds(for: page)] : rects)
            let height = page.bounds(for: .mediaBox).height
            view.clearSelection()
            Task { @MainActor in
                guard let saved = await parent.model.add(draft, pageHeight: height) else { return }
                drawHighlights()
                if card { parent.makeCard(saved, nil) }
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

        func image(of highlight: ReaderHighlight) -> Data? {
            guard let page = view?.document?.page(at: highlight.pageIndex), let rect = highlight.rects.first else { return nil }
            return ReaderDrawing.png(of: page, rect: rect)
        }
    }
}

/// PDFView with Apple Pencil highlighting (a Pencil stroke across text selects and highlights
/// it; fingers still scroll and select) and the figure tool (any touch drags a box).
final class PadReaderPDFView: PDFView {
    var figureMode = false {
        didSet {
            guard figureMode != oldValue else { return }
            figureLayer.isHidden = !figureMode
            box.removeFromSuperview()
        }
    }
    var onArea: ((PDFPage, CGRect) -> Void)?
    var onPencilHighlight: ((PDFSelection) -> Void)?
    private let figureLayer = UIView()
    private let box = UIView()
    private var figureStart: CGPoint?
    private var pencilStart: (page: PDFPage, point: CGPoint)?
    private var tunedScrolling = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        figureLayer.backgroundColor = .clear
        figureLayer.isHidden = true
        figureLayer.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        figureLayer.addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(figurePan(_:))))
        addSubview(figureLayer)
        box.layer.borderColor = tintColor.cgColor
        box.layer.borderWidth = 2
        box.backgroundColor = tintColor.withAlphaComponent(0.12)
        box.isUserInteractionEnabled = false
        let pencil = UIPanGestureRecognizer(target: self, action: #selector(pencilPan(_:)))
        pencil.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.pencil.rawValue)]
        addGestureRecognizer(pencil)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        figureLayer.frame = bounds
        bringSubviewToFront(figureLayer)
        // The Pencil highlights; fingers (and the trackpad) scroll.
        if !tunedScrolling, let scroll = firstScrollView(in: self) {
            tunedScrolling = true
            scroll.panGestureRecognizer.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue),
                                                            NSNumber(value: UITouch.TouchType.indirectPointer.rawValue)]
        }
    }

    private func firstScrollView(in view: UIView) -> UIScrollView? {
        for sub in view.subviews {
            if let scroll = sub as? UIScrollView { return scroll }
            if let found = firstScrollView(in: sub) { return found }
        }
        return nil
    }

    override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        if g.view === self, g is UIPanGestureRecognizer, g.allowedTouchTypes.contains(NSNumber(value: UITouch.TouchType.pencil.rawValue)) {
            return !figureMode
        }
        return super.gestureRecognizerShouldBegin(g)
    }

    @objc private func pencilPan(_ gesture: UIPanGestureRecognizer) {
        let point = gesture.location(in: self)
        switch gesture.state {
        case .began:
            // A drag is recognised only after some movement: start where the stroke touched down.
            let translation = gesture.translation(in: self)
            let origin = CGPoint(x: point.x - translation.x, y: point.y - translation.y)
            guard let page = page(for: origin, nearest: true) else { return }
            pencilStart = (page, convert(origin, to: page))
        case .changed:
            guard let start = pencilStart, let page = page(for: point, nearest: true), let document else { return }
            let selection = document.selection(from: start.page, at: start.point, to: page, at: convert(point, to: page))
            setCurrentSelection(selection, animate: false)
        case .ended:
            defer { pencilStart = nil }
            guard let selection = currentSelection, !(selection.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
            onPencilHighlight?(selection)
        default:
            pencilStart = nil
            clearSelection()
        }
    }

    @objc private func figurePan(_ gesture: UIPanGestureRecognizer) {
        let point = gesture.location(in: self)
        switch gesture.state {
        case .began:
            let translation = gesture.translation(in: self)
            let origin = CGPoint(x: point.x - translation.x, y: point.y - translation.y)
            figureStart = origin
            box.frame = CGRect(x: min(origin.x, point.x), y: min(origin.y, point.y), width: abs(translation.x), height: abs(translation.y))
            addSubview(box)
        case .changed:
            guard let start = figureStart else { return }
            box.frame = CGRect(x: min(start.x, point.x), y: min(start.y, point.y), width: abs(point.x - start.x), height: abs(point.y - start.y))
        case .ended:
            defer { figureStart = nil; box.removeFromSuperview() }
            guard let start = figureStart else { return }
            let center = CGPoint(x: (start.x + point.x) / 2, y: (start.y + point.y) / 2)
            guard let page = page(for: center, nearest: true) else { return }
            let a = convert(start, to: page), b = convert(point, to: page)
            onArea?(page, CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(b.x - a.x), height: abs(b.y - a.y)))
        default:
            figureStart = nil
            box.removeFromSuperview()
        }
    }
}

// MARK: Choosing a PDF

/// The PDFs in the vault (tap one to read it), or one from Files (copied into Attachments).
struct PadPDFPicker: View {
    @ObservedObject var workspace: PadWorkspace
    @Environment(\.dismiss) private var dismiss
    @State private var pdfs: [String] = []
    @State private var query = ""
    @State private var importing = false

    var body: some View {
        NavigationStack {
            List {
                if pdfs.isEmpty {
                    Text("No PDFs in your notes folder yet. Add one from Files, or drag one onto a folder in the sidebar.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                ForEach(matches, id: \.self) { path in
                    Button {
                        dismiss()
                        if let root = workspace.root { workspace.openVaultPDF(root.appendingPathComponent(path)) }
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text((path as NSString).lastPathComponent).foregroundStyle(.primary)
                            Text((path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .searchable(text: $query, prompt: "Find a PDF")
            .navigationTitle("Read a PDF").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .primaryAction) { Button("From Files…") { importing = true } }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.pdf]) { result in
                guard case .success(let url) = result else { return }
                dismiss()
                workspace.readFromFiles(url)
            }
        }
        .task { pdfs = workspace.vaultPDFs() }
    }

    private var matches: [String] {
        let q = query.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? pdfs : pdfs.filter { $0.localizedCaseInsensitiveContains(q) }
    }
}

/// The citation for a vault PDF, asked once (kept in the vault with its highlights).
struct PadCitationSheet: View {
    let request: PadCitationRequest
    let done: (ManualCitation?) -> Void
    @State private var author = ""
    @State private var title = ""
    @State private var year = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Author (e.g. Ahrens)", text: $author)
                    TextField("Title", text: $title)
                    TextField("Year", text: $year).keyboardType(.numberPad)
                } footer: {
                    Text("Notebauer keeps this with your vault and uses it for every card from \(request.url.lastPathComponent).")
                }
            }
            .navigationTitle("How should cards cite this PDF?").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Open") { done(ManualCitation(author: author, title: title, year: year)) }
                }
            }
        }
        .onAppear { title = request.url.deletingPathExtension().lastPathComponent }
    }
}

struct PadCitationRequest: Identifiable {
    let id = UUID()
    let url: URL
    let page: Int?
    let highlight: String?
}

/// A card waiting on a question: which kind (Settings ▸ Reader ▸ Ask), or the branch's parent.
struct PadCardChoice: Identifiable {
    enum Step: Equatable { case kind, parent(suggested: String) }
    let id = UUID()
    let highlight: ReaderHighlight
    let image: Data?
    let model: ReaderModel
    let step: Step
}
