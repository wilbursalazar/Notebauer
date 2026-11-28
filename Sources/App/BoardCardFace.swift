import SwiftUI
import PDFKit

/// Counts for the board benchmark (NOTEBAUER_BOARD_BENCH); cheap enough to keep in normal use.
enum BoardStats {
    static var renders = 0
    static var prepares = 0
    static var lastRender = Date.distantPast
}

struct BoardPrintSettings: Equatable {
    let size: Double
    let dots: Bool
    let portrait: Bool
    let engine: TypesetEngine
    let color: PrintColor
    var themes = false
    var themeRight = false
    var linkNumbers = true
    func isPortrait(_ card: LibraryCard) -> Bool { NotebauerFrontmatter.value("orientation", in: card.content).map { $0.lowercased() == "portrait" } ?? portrait }
}

struct BoardCardFace: View {
    let card: LibraryCard
    @ObservedObject var images: BoardImages
    let settings: BoardPrintSettings
    let scale: CGFloat
    @State private var pdf: PDFDocument?
    @State private var page = 0
    @State private var pageImage: NSImage?
    @State private var showing: String?

    var body: some View {
        let portrait = settings.isPortrait(card)
        let width = (portrait ? 216 : 360) * scale
        let drawn = images.shown[card.path]
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(card.title).font(.system(size: 16 * scale, weight: .semibold)).lineLimit(2)
                Spacer(minLength: 0)
                if images.stale.contains(card.path) {
                    Text(images.drawing.contains(card.path) ? "Updating" : "Changed")
                        .font(.system(size: 10 * scale, weight: .semibold)).foregroundStyle(.white)
                        .padding(.horizontal, 6).padding(.vertical, 2).background(Color.orange, in: Capsule())
                        .help("This card changed since it was drawn. Press Refresh (⌘R) to redraw it.")
                }
            }.padding(.horizontal, 9).padding(.vertical, 5)
            Divider()
            Group {
                if let pageImage {
                    Image(nsImage: pageImage).resizable().scaledToFit()
                } else {
                    ZStack { Color.white; if images.drawing.contains(card.path) { ProgressView().controlSize(.small) } }
                }
            }.frame(width: width, height: (portrait ? 360 : 216) * scale)
            if let pdf, pdf.pageCount > 1 {
                HStack {
                    Button { display(page - 1, in: pdf) } label: { Image(systemName: "chevron.left") }.disabled(page == 0)
                    Text("Page \(page + 1) / \(pdf.pageCount)")
                    Button { display(page + 1, in: pdf) } label: { Image(systemName: "chevron.right") }.disabled(page + 1 == pdf.pageCount)
                }.buttonStyle(.plain).padding(4)
            }
        }.frame(width: width, alignment: .leading).foregroundStyle(.black).background(Color.white)
        // The card's colour label, as a thin bar along the top.
        .overlay(alignment: .top) {
            if let label = CardLabel.of(card.content) { Rectangle().fill(label.color.opacity(0.9)).frame(height: 4 * scale).allowsHitTesting(false) }
        }
        .onAppear { images.need(card); show(drawn) }
        .onDisappear { images.gone(card.path) }
        .onChange(of: card.content) { _ in images.need(card) }
        .onChange(of: drawn?.key) { _ in show(images.shown[card.path]) }
    }

    /// Shows a new drawing (PDF parsing happens only when the drawing itself changes).
    private func show(_ drawing: BoardImages.Drawing?) {
        guard let drawing, drawing.key != showing, let document = PDFDocument(data: drawing.data) else { return }
        showing = drawing.key
        pdf = document
        display(min(page, max(0, document.pageCount - 1)), in: document)
    }

    private func display(_ number: Int, in document: PDFDocument?) {
        page = number
        pageImage = document?.page(at: number)?.dataRepresentation.flatMap { NSImage(data: $0) }
    }
}

/// Scope the standard zoom keys to the board being used, including when it shares a window with the editor.
struct BoardZoomKeys: NSViewRepresentable {
    let embedded: Bool
    let change: (Int) -> Void
    /// ⌘Z (false) and ⇧⌘Z (true).
    var undo: ((Bool) -> Void)? = nil
    func makeNSView(context: Context) -> KeyArea { KeyArea() }
    func updateNSView(_ view: KeyArea, context: Context) { view.embedded = embedded; view.change = change; view.undo = undo }
    static func dismantleNSView(_ view: KeyArea, coordinator: ()) { view.stop() }

    final class KeyArea: NSView {
        var embedded = false
        var change: ((Int) -> Void)?
        var undo: ((Bool) -> Void)?
        private var monitoring: Any?
        private var boardActive = false
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            stop()
            guard window != nil else { return }
            monitoring = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .keyDown]) { [weak self] event in
                guard let self, let window = self.window, (event.window ?? NSApp.keyWindow) === window else { return event }
                if event.type != .keyDown {
                    self.boardActive = self.bounds.contains(self.convert(event.locationInWindow, from: nil))
                    return event
                }
                guard !self.embedded || self.boardActive else { return event }
                // Undo on the board, unless a text field (a card being edited, a search) has the keyboard.
                if let undo = self.undo, event.charactersIgnoringModifiers?.lowercased() == "z",
                   event.modifierFlags.intersection([.command, .option, .control]) == .command, !(window.firstResponder is NSText) {
                    undo(event.modifierFlags.contains(.shift))
                    return nil
                }
                guard event.modifierFlags.intersection([.command, .option, .control]) == .command else { return event }
                switch event.charactersIgnoringModifiers {
                case "=", "+": self.change?(1)
                case "-": self.change?(-1)
                case "0": self.change?(0)
                default: return event
                }
                return nil
            }
        }
        func stop() { if let monitoring { NSEvent.removeMonitor(monitoring); self.monitoring = nil } }
    }
}
