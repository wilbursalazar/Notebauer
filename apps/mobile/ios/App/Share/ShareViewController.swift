import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Share ▸ Notebauer in Safari and other apps: the browser clipper's window, as a sheet. It shows what will be saved,
/// ready to change; Notebauer makes the card when it is next in front (SharedClips).
@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private let clip = Clip()

    override func viewDidLoad() {
        super.viewDidLoad()
        let sheet = UIHostingController(rootView: ShareSheet(clip: clip, cancel: { [weak self] in
            self?.extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
        }, add: { [weak self] in
            guard let self else { return }
            do {
                try SharedClips.add(self.clip.saved)
                self.extensionContext?.completeRequest(returningItems: nil)
            } catch { self.clip.problem = "Couldn’t add this: \(error.localizedDescription)" }
        }))
        addChild(sheet)
        sheet.view.frame = view.bounds
        sheet.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(sheet.view)
        sheet.didMove(toParent: self)
        Task { await read() }
    }

    @MainActor private func read() async {
        let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
        for item in items {
            for provider in item.attachments ?? [] {
                if let page = await load(provider, .propertyList) as? [String: Any],
                   let found = page[NSExtensionJavaScriptPreprocessingResultsKey] as? [String: Any] {
                    clip.take(page: found)
                } else if let url = await load(provider, .url) as? URL, !url.isFileURL {
                    if clip.source.isEmpty { clip.source = url.absoluteString }
                } else if let text = await load(provider, .plainText) as? String {
                    // Some apps share a page's address as plain text.
                    if let url = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)), ["http", "https"].contains(url.scheme?.lowercased()) {
                        if clip.source.isEmpty { clip.source = url.absoluteString }
                    } else if clip.selection.isEmpty { clip.selection = text }
                }
            }
            if clip.title.isEmpty { clip.title = item.attributedTitle?.string ?? "" }
        }
        clip.ready()
    }

    private func load(_ provider: NSItemProvider, _ type: UTType) async -> Any? {
        guard provider.hasItemConformingToTypeIdentifier(type.identifier) else { return nil }
        return await withCheckedContinuation { done in
            provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { value, _ in done.resume(returning: value) }
        }
    }
}

final class Clip: ObservableObject {
    enum Part { case selection, page }
    @Published var title = ""
    @Published var source = ""
    @Published var selection = ""
    @Published var page = ""
    @Published var part = Part.page
    @Published var isReady = false
    @Published var problem = ""
    private var author = "", published = "", site = ""

    func take(page found: [String: Any]) {
        let text = { (name: String) in (found[name] as? String) ?? "" }
        title = text("title"); source = text("source"); selection = text("selection"); page = text("page")
        author = text("author"); published = text("published"); site = text("site")
    }

    func ready() {
        part = selection.isEmpty ? .page : .selection
        isReady = true
    }

    var text: String { part == .selection ? selection : page }
    var isEmpty: Bool { [title, source, text].allSatisfy { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } }
    /// The browser clipper's own form of a clip (core/capture.ts), so the app saves both the same way.
    var saved: [String: Any] {
        ["title": title, "author": author, "published": published, "site": site, "source": source,
         "text": text, "selection": part == .selection, "direct": true]
    }
}

struct ShareSheet: View {
    @ObservedObject var clip: Clip
    let cancel: () -> Void
    let add: () -> Void
    private let accent = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.71, green: 0.55, blue: 0.95, alpha: 1) : UIColor(red: 0.42, green: 0.25, blue: 0.75, alpha: 1) })

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                TextField("Title", text: $clip.title, axis: .vertical).font(.title3.weight(.semibold)).lineLimit(1...3)
                if !clip.selection.isEmpty && !clip.page.isEmpty {
                    Picker("What to add", selection: $clip.part) {
                        Text("Selection").tag(Clip.Part.selection)
                        Text("Page").tag(Clip.Part.page)
                    }.pickerStyle(.segmented)
                }
                Divider()
                TextEditor(text: clip.part == .selection ? $clip.selection : $clip.page).scrollContentBackground(.hidden)
                    .padding(.horizontal, -5).accessibilityLabel("Text")
                if !clip.problem.isEmpty { Text(clip.problem).font(.footnote).foregroundStyle(.red) }
                if !clip.source.isEmpty { Text(clip.source).font(.footnote).foregroundStyle(.secondary).lineLimit(1) }
            }
            .padding()
            .opacity(clip.isReady ? 1 : 0)
            .overlay { if !clip.isReady { ProgressView() } }
            .navigationTitle("Add to Notebauer").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: cancel) }
                ToolbarItem(placement: .confirmationAction) { Button("Add", action: add).disabled(!clip.isReady || clip.isEmpty) }
            }
        }
        .tint(accent)
    }
}
