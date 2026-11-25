import SwiftUI
import UniformTypeIdentifiers

/// Library (smart lists and folders) │ cards │ the open card — the iPad version of the Mac's
/// three columns. Works with touch, Pencil, keyboard and trackpad.
struct PadRootView: View {
    @EnvironmentObject private var vault: VaultAccess
    @StateObject private var library = LibraryStore()
    @State private var choosing = false
    @State private var selection: PadSelection? = .all
    @State private var card: String?
    @State private var query = ""
    @State private var columns = NavigationSplitViewVisibility.all

    enum PadSelection: Hashable { case all, folder(String) }

    var body: some View {
        Group {
            if vault.root == nil { welcome } else { workspace }
        }
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.folder]) { result in
            if case .success(let url) = result { vault.choose(url) }
        }
        .onChange(of: vault.path) { _, path in open(path) }
        .onAppear { open(vault.path) }
        #if DEBUG
        // Testing in the Simulator: KASTER_PAD_OPEN=<card title> opens that card once the library loads.
        .onChange(of: library.generation) { _, _ in
            guard card == nil, let title = ProcessInfo.processInfo.environment["KASTER_PAD_OPEN"] else { return }
            card = library.snapshot.cards.first { $0.title == title }?.path
            if card != nil { columns = .detailOnly }
        }
        #endif
    }

    private func open(_ path: String) {
        guard !path.isEmpty else { return }
        library.watch(folder: path)
        library.scan(folder: path)
    }

    private var welcome: some View {
        VStack(spacing: 16) {
            Image(systemName: "rectangle.stack").font(.system(size: 54)).foregroundStyle(.secondary)
            Text("Kaster").font(.largeTitle.bold())
            Text("Choose your notes folder: the same iCloud Drive folder your Mac uses keeps both in step.")
                .multilineTextAlignment(.center).foregroundStyle(.secondary).frame(maxWidth: 420)
            Button("Choose Notes Folder") { choosing = true }.buttonStyle(.borderedProminent).controlSize(.large)
            if !vault.problem.isEmpty { Text(vault.problem).foregroundStyle(.red) }
        }.padding()
    }

    private var workspace: some View {
        NavigationSplitView(columnVisibility: $columns) {
            List(selection: $selection) {
                Section("Library") {
                    Label("All Cards", systemImage: "square.stack").tag(PadSelection.all)
                }
                Section("Folders") {
                    ForEach(library.folderPaths.sorted { $0.localizedStandardCompare($1) == .orderedAscending }, id: \.self) { path in
                        Label((path as NSString).lastPathComponent, systemImage: "folder")
                            .padding(.leading, CGFloat(path.split(separator: "/").count - 1) * 14)
                            .tag(PadSelection.folder(path))
                    }
                }
            }
            .navigationTitle("Kaster")
            .toolbar {
                ToolbarItem { Button { choosing = true } label: { Image(systemName: "folder.badge.gearshape") }.help("Choose Notes Folder") }
            }
        } content: {
            List(cards, selection: $card) { item in
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.title).font(.body.weight(.medium)).lineLimit(1)
                    HStack(spacing: 6) {
                        if let id = item.cardID { Text(id).monospacedDigit() }
                        Text((item.path as NSString).deletingLastPathComponent)
                    }.font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                .padding(.vertical, 3)
                .tag(item.path)
            }
            .overlay { if library.loading && cards.isEmpty { ProgressView("Reading cards…") } }
            .searchable(text: $query, prompt: "Search cards")
            .navigationTitle(listTitle)
        } detail: {
            if let card, let item = library.snapshot.cards.first(where: { $0.path == card }), let root = vault.root {
                CardDetailView(url: item.url, root: root).id(item.path)
            } else {
                ContentUnavailableView("No Card Selected", systemImage: "rectangle.on.rectangle", description: Text("Choose a card from the list."))
            }
        }
    }

    private var listTitle: String {
        if case .folder(let path) = selection { return (path as NSString).lastPathComponent }
        return "All Cards"
    }

    private var cards: [LibraryCard] {
        var list = library.snapshot.cards
        if case .folder(let path) = selection { list = list.filter { ($0.path as NSString).deletingLastPathComponent == path } }
        let q = query.trimmingCharacters(in: .whitespaces)
        if !q.isEmpty { list = list.filter { $0.title.localizedCaseInsensitiveContains(q) || $0.content.localizedCaseInsensitiveContains(q) } }
        return list.sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
    }
}
