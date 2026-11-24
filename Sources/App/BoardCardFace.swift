import SwiftUI
import PDFKit

private struct BoardRefresh: Equatable {
    let generation: Int
    let settings: BoardPrintSettings
}

struct BoardPageInput: Equatable {
    let source: String
    let card: TypesetCard
    let settings: BoardPrintSettings

    func canReuse(_ previous: Self?) -> Bool {
        // Linked image files can change independently of the Markdown.
        card.images.isEmpty && self == previous
    }
}

private actor BoardRenderer {
    static let shared = BoardRenderer()
    func render(_ card: LibraryCard, settings: BoardPrintSettings, index: LibraryIndex,
                previous: BoardPageInput?) -> (BoardPageInput, Data)? {
        guard !Task.isCancelled else { return nil }
        let prepared = KasterTypesetter.prepare(card.content, cardURL: card.url, links: false, themes: settings.themes,
                                                linkNumbers: index.linkNumbers, linkTitles: index.linkTitles)
        let input = BoardPageInput(source: card.content, card: prepared, settings: settings)
        guard !input.canReuse(previous), !Task.isCancelled else { return nil }
        let portrait = settings.isPortrait(card)
        if case .success(let data) = KasterTypesetter.render([prepared], layout: .card(portrait: portrait, fontSize: settings.size, dotGrid: settings.dots), engine: settings.engine, color: settings.color) { return (input, data) }
        return CardDocument(text: card.content, portrait: portrait, fontSize: settings.size, dotGrid: settings.dots).pdf().map { (input, $0) }
    }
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
    func isPortrait(_ card: LibraryCard) -> Bool { KasterFrontmatter.value("orientation", in: card.content).map { $0.lowercased() == "portrait" } ?? portrait }
}

struct BoardCardFace: View {
    let card: LibraryCard
    let index: LibraryIndex
    let generation: Int
    let settings: BoardPrintSettings
    let scale: CGFloat
    @State private var rendered: BoardPageInput?
    @State private var pdf: PDFDocument?
    @State private var page = 0
    @State private var pageImage: NSImage?

    var body: some View {
        let portrait = settings.isPortrait(card)
        let width = (portrait ? 216 : 360) * scale
        VStack(alignment: .leading, spacing: 0) {
            Text(card.title).font(.system(size: 16 * scale, weight: .semibold)).lineLimit(2)
                .padding(.horizontal, 9).padding(.vertical, 5)
            Divider()
            Group {
                if let pageImage {
                    Image(nsImage: pageImage).resizable().scaledToFit()
                } else { Color.white }
            }.frame(width: width, height: (portrait ? 360 : 216) * scale)
            if let pdf, pdf.pageCount > 1 {
                HStack {
                    Button { display(page - 1, in: pdf) } label: { Image(systemName: "chevron.left") }.disabled(page == 0)
                    Text("Page \(page + 1) / \(pdf.pageCount)")
                    Button { display(page + 1, in: pdf) } label: { Image(systemName: "chevron.right") }.disabled(page + 1 == pdf.pageCount)
                }.buttonStyle(.plain).padding(4)
            }
        }.frame(width: width, alignment: .leading).foregroundStyle(.black).background(Color.white)
        .task(id: BoardRefresh(generation: generation, settings: settings)) {
            guard let (input, data) = await BoardRenderer.shared.render(card, settings: settings, index: index, previous: rendered),
                  !Task.isCancelled, let document = PDFDocument(data: data) else { return }
            rendered = input
            pdf = document
            display(min(page, max(0, document.pageCount - 1)), in: document)
        }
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
    func makeNSView(context: Context) -> KeyArea { KeyArea() }
    func updateNSView(_ view: KeyArea, context: Context) { view.embedded = embedded; view.change = change }
    static func dismantleNSView(_ view: KeyArea, coordinator: ()) { view.stop() }

    final class KeyArea: NSView {
        var embedded = false
        var change: ((Int) -> Void)?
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
                guard !self.embedded || self.boardActive,
                      event.modifierFlags.intersection([.command, .option, .control]) == .command else { return event }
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
