import SwiftUI
import PDFKit
import UIKit

/// One card: the Live editor, a live Typst preview, and printing. Saves go through Notebauer's
/// journaled vault changes as a guarded update, so an edit made meanwhile on the Mac (arriving
/// through iCloud) is never overwritten: the save stops and says so instead. When the title
/// changes, the file is renamed to match and links to it follow.
struct CardDetailView: View {
    @State var url: URL
    let root: URL
    @ObservedObject var workspace: PadWorkspace
    /// The card opened beside the main one: no preview by default, and a close button.
    var beside = false
    @AppStorage("cardifyAppearance") private var appearance = "system"
    @State private var text = ""
    @State private var baseline = Data()
    @State private var loaded = false
    @State private var pdf: Data?
    @State private var previewError = ""
    @State private var showPreview = true
    @State private var saveTask: Task<Void, Never>?
    @State private var renderTask: Task<Void, Never>?
    @State private var completion: [String] = []
    @State private var chosenLink: PadLinkInsert?
    @State private var exporting: PDFExport?
    @AppStorage("fontSize") private var fontSize = 9.0
    @AppStorage("portrait") private var portrait = false
    @AppStorage("dotGrid") private var dotGrid = false

    init(url: URL, root: URL, workspace: PadWorkspace, beside: Bool = false) {
        _url = State(initialValue: url)
        self.root = root
        self.workspace = workspace
        self.beside = beside
        _showPreview = State(initialValue: !beside)
    }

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
        .modifier(MainCardChrome(active: !beside, title: NotebauerVault.displayTitle(for: url, text: text)) { toolbar })
        .safeAreaInset(edge: .top) { if beside { besideHeader } }
        .safeAreaInset(edge: .bottom) {
            if !workspace.status.isEmpty {
                Text(workspace.status).font(.footnote).foregroundStyle(.secondary).padding(6)
                    .task(id: workspace.status) { try? await Task.sleep(for: .seconds(5)); workspace.status = "" }
            }
        }
        .task { load() }
        .onChange(of: text) { _, _ in
            guard loaded else { return }
            scheduleSave(); scheduleRender()
        }
        .onDisappear { saveTask?.cancel(); saveNow(rename: false) }
        .sheet(item: $exporting) { export in ShareSheet(items: [export.url]) }
    }

    private var besideHeader: some View {
        HStack(spacing: 14) {
            Text(NotebauerVault.displayTitle(for: url, text: text)).font(.headline).lineLimit(1)
            Spacer()
            Button { showPreview.toggle() } label: { Image(systemName: showPreview ? "rectangle.bottomhalf.inset.filled" : "rectangle") }
                .help(showPreview ? "Hide Preview" : "Show Preview")
            Menu {
                Button { printCard() } label: { Label("Print Card", systemImage: "printer") }
                Button { exportPDF() } label: { Label("Save PDF…", systemImage: "doc.richtext") }
            } label: { Image(systemName: "printer") }.disabled(pdf == nil)
            Button { saveNow(rename: false); workspace.besidePath = nil } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                .help("Close This Card")
        }
        .font(.body).padding(.horizontal, 16).padding(.vertical, 10)
        .background(.bar)
        .overlay(alignment: .bottom) { Divider() }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if CardMetadata.parse(text).id != nil {
                Button { saveNow(rename: true); workspace.newZettel(from: text, branch: false) } label: { Image(systemName: "arrow.down.to.line") }
                    .help("Continue: the next card at this level (⌘⌥↓)").keyboardShortcut(.downArrow, modifiers: [.command, .option])
                Button { saveNow(rename: true); workspace.newZettel(from: text, branch: true) } label: { Image(systemName: "arrow.turn.down.right") }
                    .help("Branch: a card one level deeper (⌘⌥→)").keyboardShortcut(.rightArrow, modifiers: [.command, .option])
            }
            Button { showPreview.toggle() } label: { Image(systemName: showPreview ? "rectangle.righthalf.inset.filled" : "rectangle") }
                .help(showPreview ? "Hide Preview" : "Show Preview").keyboardShortcut("p", modifiers: [.command, .option])
            Menu {
                Button { printCard() } label: { Label("Print Card", systemImage: "printer") }
                Button { exportPDF() } label: { Label("Save PDF…", systemImage: "doc.richtext") }
            } label: { Image(systemName: "printer") }
                .disabled(pdf == nil)
        }
    }

    private var editor: some View {
        PadMarkdownEditor(text: $text, scale: 1.13, palette: PadTheme(stored: appearance).editor, linkTitles: workspace.linkTitles,
                          onFollowLink: { target in saveNow(rename: false); workspace.follow(target, from: url) },
                          onOpenLink: { address in saveNow(rename: false); workspace.openLink(address, from: url) },
                          completion: $completion, insertLink: chosenLink)
            .background(PadTheme(stored: appearance).backdrop.ignoresSafeArea())
            .background {
                Button("") { printCard() }.keyboardShortcut("p", modifiers: .command).hidden()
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
            if let pdf { PDFPreview(data: pdf) }
            else if !previewError.isEmpty { Text(previewError).font(.footnote).foregroundStyle(.secondary).padding() }
            else { ProgressView() }
        }
    }

    // MARK: Loading and saving

    private func load() {
        do {
            let data = try CardFiles.diskContents(at: url) ?? Data()
            text = try CardFiles.decodeMarkdown(data)
            baseline = data
            loaded = true
            render()
        } catch { workspace.status = "Couldn't open this card: \(error.localizedDescription)" }
    }

    private func scheduleSave() {
        saveTask?.cancel()
        saveTask = Task { try? await Task.sleep(for: .milliseconds(900)); if !Task.isCancelled { saveNow(rename: true) } }
    }

    private func saveNow(rename: Bool) {
        guard loaded else { return }
        let next = Data(text.utf8)
        if next != baseline {
            let change = VaultChange(summary: "Edit “\(url.deletingPathExtension().lastPathComponent)”",
                                     steps: [.update(url.path, from: baseline, to: next)])
            do {
                try workspace.changes.apply(change)
                baseline = next
                workspace.library.refresh(files: [url], folder: root.path)
            } catch {
                workspace.status = "Not saved: this card changed elsewhere (perhaps on your Mac). Reopen it to see the latest."
                return
            }
        }
        if rename, let moved = workspace.renameToTitle(url, text: text) {
            url = moved
            workspace.openPath = NotebauerVault.relativePath(of: moved, in: root).map { ($0 as NSString).deletingPathExtension }
        }
    }

    // MARK: Preview, printing and PDF

    private func scheduleRender() {
        renderTask?.cancel()
        renderTask = Task { try? await Task.sleep(for: .milliseconds(300)); if !Task.isCancelled { render() } }
    }

    private func render() {
        let source = text, cardURL = url
        let layout = TypesetLayout.card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        Task.detached(priority: .userInitiated) {
            let card = NotebauerTypesetter.prepare(source, cardURL: cardURL, links: false)
            let result = NotebauerTypesetter.render([card], layout: layout, engine: .typst)
            await MainActor.run {
                switch result {
                case .success(let data): pdf = data; previewError = ""
                case .failure(let error): previewError = error.localizedDescription
                }
            }
        }
    }

    private func printCard() {
        guard let pdf else { return }
        CardPrinter.print(pdf, title: NotebauerVault.displayTitle(for: url, text: text), portrait: portrait)
    }

    private func exportPDF() {
        guard let pdf else { return }
        let name = NotebauerVault.cleanTitle(NotebauerVault.displayTitle(for: url, text: text))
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

/// Prints on index cards: asks AirPrint for 3×5 in paper (5×3 landscape), the size Notebauer typesets.
enum CardPrinter {
    final class Delegate: NSObject, UIPrintInteractionControllerDelegate {
        let size: CGSize
        init(size: CGSize) { self.size = size }
        func printInteractionController(_ controller: UIPrintInteractionController, choosePaper paperList: [UIPrintPaper]) -> UIPrintPaper {
            UIPrintPaper.bestPaper(forPageSize: size, withPapersFrom: paperList)
        }
    }
    private static var delegate: Delegate?

    static func print(_ pdf: Data, title: String, portrait: Bool) {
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
        controller.present(animated: true)
    }
}

/// The share sheet (Save to Files, AirDrop, Mail…).
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

/// A PDF on screen (PDFKit), fitted to the space.
struct PDFPreview: UIViewRepresentable {
    let data: Data
    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.backgroundColor = .clear
        return view
    }
    func updateUIView(_ view: PDFView, context: Context) {
        if view.document?.dataRepresentation() != data { view.document = PDFDocument(data: data) }
    }
}
