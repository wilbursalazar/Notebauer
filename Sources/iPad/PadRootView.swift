import SwiftUI
import UniformTypeIdentifiers

/// Library (smart lists and folders) │ cards │ the open card — the iPad version of the Mac's
/// three columns. Works with touch, Pencil, keyboard and trackpad.
struct PadRootView: View {
    @EnvironmentObject private var vault: VaultAccess
    @StateObject private var workspace = PadWorkspace()
    @State private var choosing = false
    @State private var selection: PadSelection? = .all
    @State private var query = ""
    @State private var columns = NavigationSplitViewVisibility.all

    enum PadSelection: Hashable { case all, folder(String), exposition }
    @AppStorage("cardifyAppearance") private var appearance = "system"
    @State private var showSettings = false

    var body: some View {
        Group {
            if vault.root == nil { welcome } else { main }
        }
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.folder]) { result in
            if case .success(let url) = result { vault.choose(url) }
        }
        .onChange(of: vault.path) { _, path in workspace.open(vault: path) }
        .onAppear { workspace.open(vault: vault.path) }
        .preferredColorScheme(PadTheme(stored: appearance).scheme)
        .tint(PadTheme(stored: appearance).accent)
        .sheet(isPresented: $showSettings) {
            PadSettings(vaultName: vault.root?.lastPathComponent ?? "", chooseVault: { choosing = true })
        }
        .sheet(isPresented: $workspace.showQuickOpen) {
            PadQuickOpen(cards: workspace.library.snapshot.cards) { card in
                workspace.openPath = card.path
                workspace.showQuickOpen = false
            }
        }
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

    private var main: some View {
        PadColumns(workspace: workspace, library: workspace.library, selection: $selection, query: $query,
                   columns: $columns, choose: { choosing = true }, settings: { showSettings = true })
    }
}

/// The three columns. Observes the library directly so lists update as cards change.
struct PadColumns: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    @Binding var selection: PadRootView.PadSelection?
    @Binding var query: String
    @Binding var columns: NavigationSplitViewVisibility
    let choose: () -> Void
    let settings: () -> Void
    @AppStorage("cardifyAppearance") private var appearance = "system"
    private var theme: PadTheme { PadTheme(stored: appearance) }

    var body: some View {
        NavigationSplitView(columnVisibility: $columns) {
            List(selection: $selection) {
                Section("Library") {
                    Label("All Cards", systemImage: "square.stack").tag(PadRootView.PadSelection.all)
                        .onDrop(of: [.item], isTargeted: nil) { providers in workspace.importDropped(providers, into: ""); return true }
                }
                Section("Workspaces") {
                    Label("Exposition", systemImage: "text.alignleft").tag(PadRootView.PadSelection.exposition)
                }
                Section("Folders") {
                    ForEach(library.folderPaths.sorted { $0.localizedStandardCompare($1) == .orderedAscending }, id: \.self) { path in
                        Label((path as NSString).lastPathComponent, systemImage: "folder")
                            .padding(.leading, CGFloat(path.split(separator: "/").count - 1) * 14)
                            .tag(PadRootView.PadSelection.folder(path))
                            .onDrop(of: [.item], isTargeted: nil) { providers in workspace.importDropped(providers, into: path); return true }
                    }
                }
            }
            .navigationTitle("Kaster")
            .toolbar {
                ToolbarItem { Button(action: settings) { Image(systemName: "gearshape") }.help("Settings") }
            }
        } content: {
            if selection == .exposition {
                PadManuscriptList(manuscript: workspace.manuscript, open: { file in
                    _ = workspace.manuscript.open(file)
                }, new: { workspace.manuscript.newManuscript() })
            } else {
            List(cards, selection: $workspace.openPath) { item in
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.title).font(.body.weight(.medium)).lineLimit(1)
                    HStack(spacing: 6) {
                        if let id = item.cardID { Text(id).monospacedDigit() }
                        Text((item.path as NSString).deletingLastPathComponent)
                    }.font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                .padding(.vertical, 3)
                .tag(item.path)
                .contextMenu {
                    Button { workspace.openPath = item.path } label: { Label("Open", systemImage: "doc.text") }
                    Button { workspace.besidePath = item.path } label: { Label("Open Beside", systemImage: "rectangle.split.2x1") }
                }
            }
            .onDrop(of: [.item], isTargeted: nil) { providers in
                if case .folder(let path) = selection { workspace.importDropped(providers, into: path) } else { workspace.importDropped(providers, into: "") }
                return true
            }
            .overlay { if library.loading && cards.isEmpty { ProgressView("Reading cards…") } }
            .searchable(text: $query, prompt: "Search cards")
            .navigationTitle(listTitle)
            .toolbar {
                ToolbarItem(placement: .primaryAction) { newMenu }
            }
            }
        } detail: {
            if selection == .exposition {
                PadExpositionEditor(manuscript: workspace.manuscript, theme: theme)
            } else if let path = workspace.openPath, let item = library.snapshot.cards.first(where: { $0.path == path }), let root = workspace.root {
                HStack(spacing: 0) {
                    CardDetailView(url: item.url, root: root, workspace: workspace).id(item.url)
                    if let beside = workspace.besidePath, beside != path, let other = library.snapshot.cards.first(where: { $0.path == beside }) {
                        Divider()
                        CardDetailView(url: other.url, root: root, workspace: workspace, beside: true).id("beside-" + other.path)
                            .transition(.move(edge: .trailing).combined(with: .opacity))
                    }
                }
                .animation(.timingCurve(0, 0.55, 0.45, 1, duration: 0.2), value: workspace.besidePath)
            } else {
                ContentUnavailableView("No Card Selected", systemImage: "rectangle.on.rectangle",
                                       description: Text("Choose a card, press ⌘N for a new one, or ⌘K to find one."))
            }
        }
        #if DEBUG
        // Testing in the Simulator: KASTER_PAD_OPEN=<card title> opens that card once the library loads.
        .onChange(of: library.generation) { _, _ in
            guard workspace.openPath == nil, let title = ProcessInfo.processInfo.environment["KASTER_PAD_OPEN"] else { return }
            workspace.openPath = library.snapshot.cards.first { $0.title == title }?.path
            if let beside = ProcessInfo.processInfo.environment["KASTER_PAD_BESIDE"] {
                workspace.besidePath = library.snapshot.cards.first { $0.title == beside }?.path
            }
            if workspace.openPath != nil { columns = .detailOnly }
        }
        .onAppear {
            // KASTER_PAD_EXPOSITION=1 opens Exposition with its first manuscript.
            if ProcessInfo.processInfo.environment["KASTER_PAD_EXPOSITION"] != nil {
                selection = .exposition
                if let first = workspace.manuscript.files.first { _ = workspace.manuscript.open(first) }
                columns = .detailOnly
            }
        }
        #endif
        .background {
            // Keyboard shortcuts that work anywhere in the window.
            Button("") { workspace.showQuickOpen = true }.keyboardShortcut("k", modifiers: .command).hidden()
            Button("") { workspace.newCard(.zettel) }.keyboardShortcut("n", modifiers: .command).hidden()
        }
    }

    private var newMenu: some View {
        Menu {
            Button { workspace.newCard(.zettel) } label: { Label("New Zettel Card", systemImage: "number") }
            Button { workspace.newCard(.research) } label: { Label("New Research Card", systemImage: "quote.opening") }
            Button { workspace.newCard(.quick) } label: { Label("New Quick Card", systemImage: "bolt") }
        } label: { Image(systemName: "square.and.pencil") }
        .help("New Card (⌘N)")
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

/// ⌘K: find a card by title or ID and open it.
struct PadQuickOpen: View {
    let cards: [LibraryCard]
    let open: (LibraryCard) -> Void
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List(matches, id: \.path) { card in
                Button { open(card) } label: {
                    HStack {
                        if let id = card.cardID { Text(id).monospacedDigit().foregroundStyle(.secondary) }
                        Text(card.title)
                        Spacer()
                        Text((card.path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(.tertiary)
                    }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find a card")
            .onSubmit(of: .search) { if let first = matches.first { open(first) } }
            .navigationTitle("Quick Open").navigationBarTitleDisplayMode(.inline)
        }
    }

    private var matches: [LibraryCard] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return Array(cards.prefix(40)) }
        return cards.filter { $0.title.lowercased().contains(q) || ($0.cardID?.lowercased().hasPrefix(q) ?? false) }
            .sorted { a, b in
                let pa = a.title.lowercased().hasPrefix(q) || a.cardID?.lowercased() == q
                let pb = b.title.lowercased().hasPrefix(q) || b.cardID?.lowercased() == q
                return pa != pb ? pa : a.title.localizedStandardCompare(b.title) == .orderedAscending
            }
            .prefix(40).map { $0 }
    }
}
