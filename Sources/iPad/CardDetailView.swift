import SwiftUI
import PDFKit
import UIKit

/// One card: its text, a live Typst preview, and printing. Saves go through Kaster's journaled
/// vault changes as a guarded update, so an edit made meanwhile on the Mac (arriving through
/// iCloud) is never overwritten: the save stops and the card reloads instead.
struct CardDetailView: View {
    let url: URL
    let root: URL
    @State private var text = ""
    @State private var baseline = Data()
    @State private var loaded = false
    @State private var status = ""
    @State private var pdf: Data?
    @State private var previewError = ""
    @State private var showPreview = true
    @State private var saveTask: Task<Void, Never>?
    @State private var renderTask: Task<Void, Never>?
    @AppStorage("fontSize") private var fontSize = 9.0
    @AppStorage("portrait") private var portrait = false
    @AppStorage("dotGrid") private var dotGrid = false

    var body: some View {
        GeometryReader { geometry in
            let wide = geometry.size.width > 760
            Group {
                if wide && showPreview {
                    HStack(spacing: 0) { editor; Divider(); preview.frame(width: geometry.size.width * 0.42) }
                } else if showPreview {
                    VStack(spacing: 0) { editor; Divider(); preview.frame(height: geometry.size.height * 0.4) }
                } else {
                    editor
                }
            }
        }
        .navigationTitle(KasterVault.displayTitle(for: url, text: text))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button { showPreview.toggle() } label: { Image(systemName: showPreview ? "rectangle.righthalf.inset.filled" : "rectangle") }
                    .help(showPreview ? "Hide Preview" : "Show Preview").keyboardShortcut("p", modifiers: [.command, .option])
                Button { printCard() } label: { Image(systemName: "printer") }
                    .help("Print Card").keyboardShortcut("p", modifiers: .command).disabled(pdf == nil)
            }
        }
        .safeAreaInset(edge: .bottom) {
            if !status.isEmpty { Text(status).font(.footnote).foregroundStyle(.secondary).padding(6) }
        }
        .task { load() }
        .onChange(of: text) { _, _ in
            guard loaded else { return }
            scheduleSave(); scheduleRender()
        }
        .onDisappear { saveTask?.cancel(); saveNow() }
    }

    private var editor: some View {
        TextEditor(text: $text)
            .font(.system(size: 17))
            .scrollContentBackground(.hidden)
            .padding(.horizontal, 12)
            .background(Color(uiColor: .systemBackground))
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
        } catch { status = "Couldn't open this card: \(error.localizedDescription)" }
    }

    private func scheduleSave() {
        saveTask?.cancel()
        saveTask = Task { try? await Task.sleep(for: .milliseconds(800)); if !Task.isCancelled { saveNow() } }
    }

    private func saveNow() {
        guard loaded else { return }
        let next = Data(text.utf8)
        guard next != baseline else { return }
        let change = VaultChange(summary: "Edit “\(url.deletingPathExtension().lastPathComponent)”",
                                 steps: [.update(url.path, from: baseline, to: next)])
        do {
            try VaultChanges(journalFolder: VaultChanges.defaultJournal).apply(change)
            baseline = next
            status = "Saved"
        } catch {
            status = "Not saved: this card changed elsewhere (perhaps on your Mac). Reopen it to see the latest."
        }
    }

    // MARK: Preview and printing

    private func scheduleRender() {
        renderTask?.cancel()
        renderTask = Task { try? await Task.sleep(for: .milliseconds(350)); if !Task.isCancelled { render() } }
    }

    private func render() {
        let source = text, cardURL = url
        let layout = TypesetLayout.card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        Task.detached(priority: .userInitiated) {
            let card = KasterTypesetter.prepare(source, cardURL: cardURL, links: false)
            let result = KasterTypesetter.render([card], layout: layout, engine: .typst)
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
        let controller = UIPrintInteractionController.shared
        let info = UIPrintInfo.printInfo()
        info.outputType = .grayscale
        info.jobName = KasterVault.displayTitle(for: url, text: text)
        controller.printInfo = info
        controller.printingItem = pdf
        controller.present(animated: true)
    }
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
