import SwiftUI
import AppKit
import PDFKit
import CoreText

struct CardDocument {
    var text: String
    var portrait: Bool
    var fontSize: Double
    var dotGrid: Bool = false
    var documentPaper: CGSize?
    var pageSize: CGSize { documentPaper ?? (portrait ? CGSize(width: 216, height: 360) : CGSize(width: 360, height: 216)) }

    func pdf(includeLinks: Bool = false) -> Data? {
        let size = pageSize
        let inset: CGFloat = 27 // 3/8 inch, in PDF points
        let body = CGRect(x: inset, y: inset, width: size.width - 2 * inset, height: size.height - 2 * inset)
        let metadata = CardMetadata.parse(text)
        var idLine: CTLine?
        var idWidth: CGFloat = 0
        if let id = metadata.id {
            guard !id.contains(where: { $0.isNewline || $0.isASCII && $0.isWhitespace && $0 != " " }) else { return nil }
            var size: CGFloat = 6.5
            repeat {
                let attr = NSAttributedString(string: id, attributes: [.font: NSFont.systemFont(ofSize: size), .foregroundColor: NSColor(calibratedWhite: 0.40, alpha: 1)])
                idLine = CTLineCreateWithAttributedString(attr)
                idWidth = CGFloat(CTLineGetTypographicBounds(idLine!, nil, nil, nil))
                if idWidth <= body.width { break }
                size -= 0.5
            } while size >= 5
            guard idWidth <= body.width else { return nil }
        }
        // Frontmatter is normally followed by a separator newline. Start the
        // visible card at its first line so its title can share the ID row.
        let visibleBody = metadata.id == nil ? metadata.body : String(metadata.body.drop(while: { $0 == "\n" || $0 == "\r" }))
        let attributed = MarkdownRendering.render(visibleBody, fontSize: CGFloat(fontSize))
        let framesetter = CTFramesetterCreateWithAttributedString(attributed)
        let data = NSMutableData()
        guard let consumer = CGDataConsumer(data: data as CFMutableData) else { return nil }
        var media = CGRect(origin: .zero, size: size)
        guard let context = CGContext(consumer: consumer, mediaBox: &media, nil) else { return nil }
        var location = 0
        var pageIndex = 0
        var linkHits: [CardPreviewLinks.Hit] = []
        repeat {
            context.beginPDFPage(nil)
            context.setFillColor(NSColor.white.cgColor)
            context.fill(media)
            if dotGrid {
                context.saveGState()
                context.setFillColor(gray: 0.82, alpha: 1)
                for y in stride(from: body.minY + 3, through: body.maxY - 3, by: 12) {
                    for x in stride(from: body.minX + 3, through: body.maxX - 3, by: 12) {
                        context.fillEllipse(in: CGRect(x: x - 0.45, y: y - 0.45, width: 0.9, height: 0.9))
                    }
                }
                context.restoreGState()
            }
            context.saveGState()
            context.clip(to: body)
            if let idLine {
                context.textPosition = CGPoint(x: body.maxX - idWidth, y: body.maxY - 7)
                CTLineDraw(idLine, context)
            }
            // Draw the first line beside the ID, then use the full width below it.
            var consumed = 0
            var textBody = body
            if idLine != nil {
                let availableWidth = body.width - idWidth - 5
                if availableWidth >= 24 {
                    let typesetter = CTTypesetterCreateWithAttributedString(attributed)
                    let count = CTTypesetterSuggestLineBreak(typesetter, location, Double(availableWidth))
                    if count > 0 {
                        let line = CTTypesetterCreateLine(typesetter, CFRange(location: location, length: count))
                        var ascent: CGFloat = 0, descent: CGFloat = 0, leading: CGFloat = 0
                        CTLineGetTypographicBounds(line, &ascent, &descent, &leading)
                        let origin = CGPoint(x: body.minX, y: body.maxY - ascent)
                        context.textPosition = origin
                        CTLineDraw(line, context)
                        if includeLinks { CardPreviewLinks.collect(line: line, origin: origin, page: pageIndex, into: &linkHits) }
                        consumed = count
                        textBody.size.height -= max(9, ceil(ascent + descent + leading + 1.5))
                    } else {
                        textBody.size.height -= 12
                    }
                } else {
                    // Very long IDs can occupy the full width; keep their own row.
                    textBody.size.height -= 12
                }
            }
            if location + consumed < attributed.length {
                let path = CGPath(rect: textBody, transform: nil)
                let frame = CTFramesetterCreateFrame(framesetter, CFRange(location: location + consumed, length: 0), path, nil)
                CTFrameDraw(frame, context)
                if includeLinks { CardPreviewLinks.collect(frame: frame, page: pageIndex, into: &linkHits) }
                consumed += CTFrameGetVisibleStringRange(frame).length
            }
            context.restoreGState()
            context.endPDFPage()
            guard consumed > 0 else { context.closePDF(); return nil }
            location += consumed
            pageIndex += 1
        } while location < attributed.length
        context.closePDF()
        return includeLinks ? CardPreviewLinks.add(to: data as Data, hits: linkHits) : data as Data
    }
}

struct PDFPreviewRevision: Equatable {
    let mode: String
    let content: String
    let portrait: Bool
    let fontSize: Double
    let dotGrid: Bool
    let filePath: String?
}

// Draw each page synchronously so replacing a PDF never exposes PDFKit's
// asynchronously tiled, temporarily blank document view while typing.
final class PreviewPagesView: NSView {
    var document: PDFDocument?
    var pageRects: [NSRect] = []
    var linkHandler: ((CardLinkTarget) -> Void)?
    var linksEnabled = false
    private var pressedLink: CardLinkTarget?
    /// Behind the pages: the theme's surround, or the window color.
    var surround: NSColor = .windowBackgroundColor { didSet { if surround != oldValue { needsDisplay = true } } }

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }
    override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); needsDisplay = true }

    override func draw(_ dirtyRect: NSRect) {
        surround.setFill()
        dirtyRect.fill()
        guard let document, let context = NSGraphicsContext.current?.cgContext else { return }
        for (index, rect) in pageRects.enumerated() where rect.intersects(dirtyRect) {
            guard let page = document.page(at: index), let pageRef = page.pageRef else { continue }
            let bounds = page.bounds(for: .mediaBox)
            guard bounds.width > 0, bounds.height > 0 else { continue }
            NSColor.white.setFill(); rect.fill()
            context.saveGState()
            context.translateBy(x: rect.minX, y: rect.maxY)
            context.scaleBy(x: rect.width / bounds.width, y: -rect.height / bounds.height)
            context.translateBy(x: -bounds.minX, y: -bounds.minY)
            context.drawPDFPage(pageRef)
            context.restoreGState()
            NSColor.separatorColor.withAlphaComponent(0.55).setStroke()
            let border = NSBezierPath(rect: rect.insetBy(dx: 0.5, dy: 0.5))
            border.lineWidth = 1
            border.stroke()
        }
    }

    func link(at point: NSPoint) -> CardLinkTarget? {
        guard linksEnabled, let document else { return nil }
        for (index, rect) in pageRects.enumerated() where rect.contains(point) {
            guard let page = document.page(at: index) else { return nil }
            let bounds = page.bounds(for: .mediaBox)
            let location = NSPoint(x: bounds.minX + (point.x - rect.minX) * bounds.width / rect.width,
                                   y: bounds.minY + (rect.maxY - point.y) * bounds.height / rect.height)
            for annotation in page.annotations.reversed() where annotation.bounds.contains(location) {
                guard let action = annotation.action as? PDFActionURL, let url = action.url else { continue }
                return CardPreviewLinks.target(from: url)
            }
        }
        return nil
    }
    override func mouseDown(with event: NSEvent) { pressedLink = link(at: convert(event.locationInWindow, from: nil)) }
    override func mouseUp(with event: NSEvent) {
        let released = link(at: convert(event.locationInWindow, from: nil))
        if let released, released == pressedLink { linkHandler?(released) }
        pressedLink = nil
    }
}

/// The card preview: scrolling moves through the cards; ⌘+scroll zooms around the pointer.
final class PreviewZoomScrollView: NSScrollView {
    var onWheel: ((NSEvent) -> Void)?

    static func zooms(_ event: NSEvent) -> Bool {
        event.modifierFlags.contains(.command) && event.scrollingDeltaY != 0 && abs(event.scrollingDeltaY) >= abs(event.scrollingDeltaX)
    }

    override func scrollWheel(with event: NSEvent) {
        guard Self.zooms(event), let onWheel else {
            super.scrollWheel(with: event)
            return
        }
        onWheel(event)
    }
}

final class StablePDFPreviewView: NSView {
    let scrollView = PreviewZoomScrollView()
    let pagesView = PreviewPagesView()
    private var displayedRevision: PDFPreviewRevision?
    private var displayedData: Data?
    private var zoom: CGFloat = 1
    private var interfaceViewport: (scale: CGFloat, size: CGSize)?
    private var pinnedFitWidth: CGFloat?

    /// A workspace zoom changes the surrounding controls. Hold the current PDF magnification
    /// across that change; an ordinary pane resize resumes fitting the available space.
    func setInterfaceViewport(scale: CGFloat, size: CGSize) {
        if let previous = interfaceViewport {
            if scale != previous.scale, let pageWidth = pagesView.pageRects.first?.width {
                pinnedFitWidth = pageWidth / zoom
            } else if scale == previous.scale && size != previous.size {
                pinnedFitWidth = nil
            }
        }
        interfaceViewport = (scale, size)
    }
    /// Documents fill the pane's width and scroll; cards fit the whole page in view.
    var fitWidth = false

    func setSurround(_ color: NSColor) { scrollView.backgroundColor = color; pagesView.surround = color }

    override init(frame: NSRect) {
        super.init(frame: frame)
        scrollView.borderType = .noBorder
        scrollView.drawsBackground = true
        scrollView.backgroundColor = .windowBackgroundColor
        scrollView.hasVerticalScroller = true
        scrollView.autohidesScrollers = true
        scrollView.autoresizingMask = [.width, .height]
        scrollView.documentView = pagesView
        scrollView.onWheel = { [weak self] event in self?.zoom(with: event) }
        addSubview(scrollView)
    }
    required init?(coder: NSCoder) { nil }
    override func layout() {
        super.layout()
        scrollView.frame = bounds
        layoutPages()
    }
    func setLinkHandler(_ handler: @escaping (CardLinkTarget) -> Void) { pagesView.linkHandler = handler }
    func update(data: Data?, revision: PDFPreviewRevision?) {
        guard let data else { pagesView.linksEnabled = false; return }
        if let displayedData, (revision != nil ? revision == displayedRevision : displayedRevision == nil && data == displayedData) {
            pagesView.linksEnabled = true
            return
        }
        guard let document = PDFDocument(data: data) else { pagesView.linksEnabled = false; return }
        let sameCard = displayedData != nil && displayedRevision?.mode == revision?.mode && displayedRevision?.filePath == revision?.filePath
        if !sameCard { zoom = 1; pinnedFitWidth = nil }
        pagesView.linksEnabled = false
        pagesView.document = document
        displayedData = data; displayedRevision = revision
        layoutPages(resetScroll: !sameCard)
        pagesView.needsDisplay = true
        pagesView.linksEnabled = true
    }
    func cancelPending() { pagesView.linksEnabled = false; pagesView.linkHandler = nil }

    private func zoom(with event: NSEvent) {
        guard !pagesView.pageRects.isEmpty else { return }
        let delta = max(-25, min(25, event.scrollingDeltaY))
        let factor = pow(event.hasPreciseScrollingDeltas ? 1.012 : 1.18, delta)
        let next = min(4, max(0.5, zoom * factor))
        guard next != zoom else { return }
        let clip = scrollView.contentView
        let origin = clip.bounds.origin
        let point = pagesView.convert(event.locationInWindow, from: nil)
        let offset = NSPoint(x: point.x - origin.x, y: point.y - origin.y)
        let page = pagesView.pageRects.firstIndex(where: { $0.contains(point) })
        let position = page.map { index in
            let rect = pagesView.pageRects[index]
            return NSPoint(x: (point.x - rect.minX) / rect.width, y: (point.y - rect.minY) / rect.height)
        }
        zoom = next
        layoutPages()
        if let page, let position, pagesView.pageRects.indices.contains(page) {
            let rect = pagesView.pageRects[page]
            let desired = NSPoint(x: rect.minX + position.x * rect.width - offset.x,
                                  y: rect.minY + position.y * rect.height - offset.y)
            clip.scroll(to: clip.constrainBoundsRect(NSRect(origin: desired, size: clip.bounds.size)).origin)
            scrollView.reflectScrolledClipView(clip)
        }
    }

    private func layoutPages(resetScroll: Bool = false) {
        let size = scrollView.contentSize
        guard size.width > 0, size.height > 0 else { return }
        let oldOrigin = scrollView.contentView.bounds.origin
        var width = max(1, size.width - 20)
        if !fitWidth, let document = pagesView.document, document.pageCount == 1,
           let page = document.page(at: 0) {
            let bounds = page.bounds(for: .mediaBox)
            if bounds.height > 0 { width = min(width, max(1, size.height - 20) * bounds.width / bounds.height) }
        }
        width = (pinnedFitWidth ?? width) * zoom
        var heights: [CGFloat] = []
        if let document = pagesView.document {
            for index in 0..<document.pageCount {
                let bounds = document.page(at: index)?.bounds(for: .mediaBox) ?? .zero
                heights.append(bounds.width > 0 ? width * bounds.height / bounds.width : 0)
            }
        }
        let totalHeight = heights.reduce(0, +) + CGFloat(max(0, heights.count - 1)) * 12
        let documentWidth = max(size.width, width + 20)
        var y = fitWidth ? 10 : max(10, (size.height - totalHeight) / 2)
        pagesView.pageRects = heights.map { height in
            defer { y += height + 12 }
            return NSRect(x: (documentWidth - width) / 2, y: y, width: width, height: height)
        }
        pagesView.frame = NSRect(x: 0, y: 0, width: documentWidth, height: max(size.height, totalHeight + 20))
        let desired = resetScroll ? NSPoint.zero : oldOrigin
        let clip = scrollView.contentView
        clip.scroll(to: clip.constrainBoundsRect(NSRect(origin: desired, size: clip.bounds.size)).origin)
        scrollView.reflectScrolledClipView(clip)
        pagesView.needsDisplay = true
    }
}

struct PDFPreview: View {
    let data: Data?
    let revision: PDFPreviewRevision?
    let onFollowLink: (CardLinkTarget) -> Void
    let fitWidth: Bool
    @Environment(\.interfaceScale) private var interfaceScale
    init(data: Data?, revision: PDFPreviewRevision? = nil, fitWidth: Bool = false, onFollowLink: @escaping (CardLinkTarget) -> Void) {
        self.data = data; self.revision = revision; self.fitWidth = fitWidth; self.onFollowLink = onFollowLink
    }
    var body: some View {
        GeometryReader { geometry in
            let size = CGSize(width: geometry.size.width * interfaceScale, height: geometry.size.height * interfaceScale)
            NativePDFPreview(data: data, revision: revision, onFollowLink: onFollowLink, fitWidth: fitWidth,
                             interfaceScale: interfaceScale, viewport: size)
                .frame(width: size.width, height: size.height)
                .scaleEffect(1 / interfaceScale, anchor: .topLeading)
        }
    }
}

private struct NativePDFPreview: NSViewRepresentable {
    let data: Data?
    let revision: PDFPreviewRevision?
    let onFollowLink: (CardLinkTarget) -> Void
    let fitWidth: Bool
    let interfaceScale: CGFloat
    let viewport: CGSize
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue

    func makeNSView(context: Context) -> StablePDFPreviewView {
        let view = StablePDFPreviewView(); view.fitWidth = fitWidth
        view.setSurround(AppearancePreference.palette(for: appearance)?.nsSurround ?? .windowBackgroundColor)
        return view
    }
    func updateNSView(_ view: StablePDFPreviewView, context: Context) {
        view.fitWidth = fitWidth
        view.setSurround(AppearancePreference.palette(for: appearance)?.nsSurround ?? .windowBackgroundColor)
        view.setInterfaceViewport(scale: interfaceScale, size: viewport)
        view.setLinkHandler(onFollowLink)
        view.update(data: data, revision: revision)
    }
    static func dismantleNSView(_ view: StablePDFPreviewView, coordinator: ()) { view.cancelPending() }
}
