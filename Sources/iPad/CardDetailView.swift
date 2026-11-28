import SwiftUI
import PDFKit
import UIKit

/// One card: the Live editor, a live Typst preview, and printing. Saves go through Kaster's
/// journaled vault changes as a guarded update, so an edit made meanwhile on the Mac (arriving
/// through iCloud) is never overwritten: the save stops and says so instead. When the title
/// changes, the file is renamed to match and links to it follow.
struct CardDetailView: View {
    @ObservedObject var session: PadCardSession
    @ObservedObject var workspace: PadWorkspace
    /// The card opened beside the main one: no preview by default, and a close button.
    var beside = false
    @AppStorage("cardifyAppearance") private var appearance = "system"
    @AppStorage("kasterPadShowPreview") private var showMainPreview = true
    @State private var showBesidePreview = false
    @State private var completion: [String] = []
    @State private var chosenLink: PadLinkInsert?
    @State private var exporting: PDFExport?

    private var showPreview: Bool { beside ? showBesidePreview : showMainPreview }
    private func togglePreview() { if beside { showBesidePreview.toggle() } else { showMainPreview.toggle() } }

    var body: some View {
        GeometryReader { geometry in
            let wide = geometry.size.width > 760
            Group {
                if wide && showPreview {
                    HStack(spacing: 0) { editor; Divider(); preview.frame(width: geometry.size.width * 0.42) }
                } else if showPreview {
                    VStack(spacing: 0) { editor; Divider(); preview.frame(height: geometry.size.height * 0.36) }
                } else {
                    editor
                }
            }
        }
        // The main card uses the window's bar; a card beside it has its own slim header, so each
        // card's buttons sit with that card.
        .modifier(MainCardChrome(active: !beside, title: session.title) { toolbar })
        .safeAreaInset(edge: .top) { if beside { besideHeader } }
        .safeAreaInset(edge: .bottom) {
            if session.conflict {
                HStack {
                    Label("This card changed elsewhere, so your latest typing isn't saved.", systemImage: "exclamationmark.triangle")
                    Spacer()
                    Button("Reload") { session.discardAndReload() }.buttonStyle(.bordered)
                }
                .font(.footnote).padding(10).background(.bar)
            }
        }
        .sheet(item: $exporting) { export in ShareSheet(items: [export.url]) }
    }

    private var besideHeader: some View {
        HStack(spacing: 14) {
            Text(session.title).font(.headline).lineLimit(1)
            Spacer()
            Button(action: togglePreview) { Image(systemName: showPreview ? "rectangle.bottomhalf.inset.filled" : "rectangle") }
                .help(showPreview ? "Hide Preview" : "Show Preview")
            Menu {
                Button { workspace.openPath = session.path } label: { Label("Open as Main Card", systemImage: "arrow.left.square") }
                Button { printCard() } label: { Label("Print Card", systemImage: "printer") }
                Button { exportPDF() } label: { Label("Save PDF…", systemImage: "doc.richtext") }
            } label: { Image(systemName: "ellipsis.circle") }
            Button { session.save(rename: false); workspace.besidePath = nil } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                .help("Close This Card")
        }
        .font(.body).padding(.horizontal, 16).padding(.vertical, 10)
        .background(.bar)
        .overlay(alignment: .bottom) { Divider() }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if session.cardID != nil {
                Button { session.save(rename: true); workspace.newZettel(from: session.text, branch: false) } label: { Image(systemName: "arrow.down.to.line") }
                    .help("Continue: the next card at this level (⌘⌥↓)").keyboardShortcut(.downArrow, modifiers: [.command, .option])
                Button { session.save(rename: true); workspace.newZettel(from: session.text, branch: true) } label: { Image(systemName: "arrow.turn.down.right") }
                    .help("Branch: a card one level deeper (⌘⌥→)").keyboardShortcut(.rightArrow, modifiers: [.command, .option])
            }
            Button(action: togglePreview) { Image(systemName: showPreview ? "rectangle.righthalf.inset.filled" : "rectangle") }
                .help(showPreview ? "Hide Preview" : "Show Preview").keyboardShortcut("p", modifiers: [.command, .option])
            Menu {
                Button { printCard() } label: { Label("Print Card", systemImage: "printer") }
                Button { exportPDF() } label: { Label("Save PDF…", systemImage: "doc.richtext") }
            } label: { Image(systemName: "printer") }
                .disabled(session.pdf == nil)
        }
    }

    private var editor: some View {
        PadMarkdownEditor(text: $session.text, scale: 1.13, palette: PadTheme(stored: appearance).editor, linkTitles: workspace.linkTitles,
                          onFollowLink: { target in session.save(rename: false); workspace.follow(target, from: session.url) },
                          onOpenLink: { address in session.save(rename: false); workspace.openLink(address, from: session.url) },
                          completion: $completion, insertLink: chosenLink)
            .id(session.id)
            .background(PadTheme(stored: appearance).backdrop.ignoresSafeArea())
            .background {
                if !beside { Button("") { printCard() }.keyboardShortcut("p", modifiers: .command).hidden() }
            }
            .overlay(alignment: .top) {
                if !completion.isEmpty {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(completion, id: \.self) { title in
                            Button { chosenLink = PadLinkInsert(title: title) } label: {
                                Label(title, systemImage: "link").frame(maxWidth: .infinity, alignment: .leading)
                                    .padding(.vertical, 8).padding(.horizontal, 12).contentShape(Rectangle())
                            }.buttonStyle(.plain)
                            Divider()
                        }
                    }
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                    .frame(maxWidth: 380).padding(.top, 8).shadow(radius: 8, y: 2)
                }
            }
    }

    private var preview: some View {
        ZStack {
            Color(uiColor: .secondarySystemBackground)
            if let pdf = session.pdf { CardPagesPreview(data: pdf) }
            else if !session.previewError.isEmpty { Text(session.previewError).font(.footnote).foregroundStyle(.secondary).padding() }
            else { ProgressView() }
        }
    }

    // MARK: Printing and PDF

    private func printCard() {
        session.save(rename: false)
        guard let pdf = session.pdf else { return }
        CardPrinter.print(pdf, title: session.title, portrait: session.portrait) { done in
            if done { workspace.lastPrint = Date() }
        }
    }

    private func exportPDF() {
        guard let pdf = session.pdf else { return }
        let name = KasterVault.cleanTitle(session.title)
        let file = FileManager.default.temporaryDirectory.appendingPathComponent((name.isEmpty ? "Card" : name) + ".pdf")
        guard (try? pdf.write(to: file, options: .atomic)) != nil else { return }
        exporting = PDFExport(url: file)
    }
}

struct PDFExport: Identifiable { let url: URL; var id: URL { url } }

/// The window's title and toolbar, for the main card only.
struct MainCardChrome<Items: ToolbarContent>: ViewModifier {
    let active: Bool
    let title: String
    @ToolbarContentBuilder let items: () -> Items
    func body(content: Content) -> some View {
        if active {
            content.navigationTitle(title).navigationBarTitleDisplayMode(.inline).toolbar(content: items)
        } else {
            content
        }
    }
}

/// Prints on index cards: asks AirPrint for 3×5 in paper (5×3 landscape), the size Kaster typesets.
enum CardPrinter {
    final class Delegate: NSObject, UIPrintInteractionControllerDelegate {
        let size: CGSize
        init(size: CGSize) { self.size = size }
        func printInteractionController(_ controller: UIPrintInteractionController, choosePaper paperList: [UIPrintPaper]) -> UIPrintPaper {
            UIPrintPaper.bestPaper(forPageSize: size, withPapersFrom: paperList)
        }
    }
    private static var delegate: Delegate?

    static func print(_ pdf: Data, title: String, portrait: Bool, done: @escaping (Bool) -> Void = { _ in }) {
        let controller = UIPrintInteractionController.shared
        let info = UIPrintInfo.printInfo()
        info.outputType = .grayscale
        info.jobName = title
        info.orientation = portrait ? .portrait : .landscape
        controller.printInfo = info
        // An index card: 3 × 5 inches (72 points per inch).
        delegate = Delegate(size: portrait ? CGSize(width: 216, height: 360) : CGSize(width: 360, height: 216))
        controller.delegate = delegate
        controller.printingItem = pdf
        controller.present(animated: true) { _, completed, _ in done(completed) }
    }
}

/// The share sheet (Save to Files, AirDrop, Mail…).
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

/// The typeset card on screen, drawn as pictures of its pages. (A PDFView here would take the
/// keyboard away from the editor each time the preview refreshes while you type.) The last
/// pages stay up until the new ones are drawn, so the preview never flickers.
struct CardPagesPreview: View {
    let data: Data
    @State private var pages: [UIImage] = []
    @State private var drawn: Data?
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                VStack(spacing: 14) {
                    ForEach(pages.indices, id: \.self) { i in
                        Image(uiImage: pages[i]).resizable().aspectRatio(contentMode: .fit)
                            .background(Color.white)
                            .shadow(color: .black.opacity(0.18), radius: 6, y: 2)
                            .accessibilityLabel("Card page \(i + 1)")
                    }
                }
                .padding(16)
                .frame(minHeight: geometry.size.height)
            }
            .task(id: "\(data.hashValue)|\(Int(geometry.size.width))") {
                let width = max(geometry.size.width - 32, 100)
                let scale = displayScale
                let source = data
                let images = await Task.detached(priority: .userInitiated) { CardPagesPreview.draw(source, width: width, scale: scale) }.value
                guard !Task.isCancelled else { return }
                pages = images
                drawn = source
            }
        }
    }

    nonisolated static func draw(_ data: Data, width: CGFloat, scale: CGFloat) -> [UIImage] {
        guard let document = PDFDocument(data: data) else { return [] }
        return (0..<document.pageCount).compactMap { index in
            guard let page = document.page(at: index) else { return nil }
            let bounds = page.bounds(for: .cropBox)
            let size = CGSize(width: width, height: width * bounds.height / max(bounds.width, 1))
            let format = UIGraphicsImageRendererFormat()
            format.scale = scale
            return UIGraphicsImageRenderer(size: size, format: format).image { context in
                UIColor.white.setFill()
                context.fill(CGRect(origin: .zero, size: size))
                let cg = context.cgContext
                cg.translateBy(x: 0, y: size.height)
                cg.scaleBy(x: size.width / bounds.width, y: -size.height / bounds.height)
                cg.translateBy(x: -bounds.minX, y: -bounds.minY)
                page.draw(with: .cropBox, to: cg)
            }
        }
    }
}
