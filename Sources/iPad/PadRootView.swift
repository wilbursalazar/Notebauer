import SwiftUI
import UniformTypeIdentifiers

/// Library (smart lists and folders) │ cards │ the open card — the iPad version of the Mac's
/// three columns. Works with touch, Pencil, keyboard and trackpad.
struct PadRootView: View {
    @EnvironmentObject private var vault: VaultAccess
    @StateObject private var workspace = PadWorkspace()
    @State private var choosing = false
    @State private var columns = NavigationSplitViewVisibility.all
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
                workspace.showQuickOpen = false
                if !(workspace.place?.isCardList ?? false) { workspace.place = .all }
                workspace.openPath = card.path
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
        PadColumns(workspace: workspace, library: workspace.library,
                   columns: $columns, choose: { choosing = true }, settings: { showSettings = true })
            .background {
                Button("") { showSettings = true }.keyboardShortcut(",", modifiers: .command).hidden()
            }
    }
}

/// The three columns: Library │ list │ the open card (or a workspace). Observes the library
/// directly so lists update as cards change.
struct PadColumns: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    @Binding var columns: NavigationSplitViewVisibility
    let choose: () -> Void
    let settings: () -> Void
    @AppStorage("cardifyAppearance") private var appearance = "system"
    @Environment(\.horizontalSizeClass) private var sizeClass
    /// On iPhone (and narrow iPad windows) the columns are screens; this is the one showing.
    @State private var compactColumn = NavigationSplitViewColumn.sidebar
    private var theme: PadTheme { PadTheme(stored: appearance) }
    private var place: PadPlace { workspace.place ?? .all }

    var body: some View {
        NavigationSplitView(columnVisibility: $columns, preferredCompactColumn: $compactColumn) {
            PadSidebar(workspace: workspace, library: library, place: $workspace.place, settings: settings)
                .padThemed(theme)
        } content: {
            Group {
            switch place {
            case .exposition:
                PadExpositionBrowser(workspace: workspace, library: library, manuscript: workspace.manuscript)
            case .boards:
                PadBoardList(workspace: workspace)
            case .pdfs:
                PadPDFList(workspace: workspace)
            default:
                PadCardList(workspace: workspace, library: library, place: place)
            }
            }
            .padThemed(theme)
        } detail: {
            detail
        }
        .overlay(alignment: .bottom) { statusLine }
        .sheet(isPresented: $workspace.showPDFPicker) { PadPDFPicker(workspace: workspace) }
        .sheet(item: $workspace.clipping) { draft in PadClipSheet(draft: draft, workspace: workspace) }
        // A page sent from a browser clipper, Shortcut or bookmarklet: cardifyresearch://clip?…
        .onOpenURL { url in if let draft = PadClipDraft.from(url) { workspace.clipping = draft } }
        .alert(workspace.pendingConversion.map { "Convert \($0.name) to Exposition?" } ?? "",
               isPresented: Binding(get: { workspace.pendingConversion != nil }, set: { if !$0 { workspace.pendingConversion = nil } }),
               presenting: workspace.pendingConversion) { conversion in
            Button("Convert") { workspace.convertToManuscripts(conversion.urls, into: conversion.place) }
            Button("Convert, and Don't Ask Again") {
                UserDefaults.standard.set(true, forKey: PadWorkspace.skipConversionWarningKey)
                workspace.convertToManuscripts(conversion.urls, into: conversion.place)
            }
            Button("Cancel", role: .cancel) {}
        } message: { conversion in
            Text("\(conversion.urls.count == 1 ? "It becomes a manuscript" : "They become manuscripts"): out of your cards (the card list, boards, stacks and search), into Exposition as a document. The text doesn't change. Move it back to a card folder to make it a card again.")
        }
        .sheet(item: $workspace.citationRequest) { request in
            PadCitationSheet(request: request) { citation in workspace.provideCitation(citation, for: request) }
        }
        .onChange(of: workspace.openPath) { _, path in
            if path != nil, place.isCardList || place == .pdfs { compactColumn = .detail }
        }
        .onChange(of: workspace.place) { _, _ in compactColumn = place.isCardList && workspace.openPath != nil ? .detail : .content }
        .onChange(of: workspace.manuscript.file) { _, file in if file != nil, place == .exposition { compactColumn = .detail } }
        .onChange(of: workspace.boardSelection) { _, id in if id != nil, place == .boards { compactColumn = .detail } }
        .onChange(of: workspace.reader?.id) { _, id in if id != nil { compactColumn = .detail } }
        .onChange(of: workspace.detailRequest) { _, _ in compactColumn = .detail }
        .onChange(of: compactColumn) { _, column in
            // Going back on iPhone closes what was open, so tapping it again opens it again.
            guard sizeClass == .compact, column != .detail else { return }
            if place.isCardList { workspace.openPath = nil }
            if place == .boards { workspace.boardSelection = nil }
        }
        .onChange(of: workspace.readerExpanded) { _, expanded in
            withAnimation(.easeOut(duration: 0.2)) { columns = expanded ? .detailOnly : .automatic }
        }
        #if DEBUG
        // Testing in the Simulator: KASTER_PAD_READ=<vault path of a PDF> opens it in the Reader
        // (KASTER_PAD_READ_EXPANDED=1 as the Reading workspace).
        .onChange(of: library.generation) { _, _ in
            let env = ProcessInfo.processInfo.environment
            guard !Self.debugRead, let pdf = env["KASTER_PAD_READ"], let root = workspace.root else { return }
            Self.debugRead = true
            workspace.openVaultPDF(root.appendingPathComponent(pdf))
            if env["KASTER_PAD_READ_EXPANDED"] != nil { workspace.readerExpanded = true }
        }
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
                workspace.place = .exposition
                if let first = workspace.manuscript.files.first { _ = workspace.manuscript.open(first) }
                columns = .detailOnly
            }
        }
        #endif
        .background {
            // Keyboard shortcuts that work anywhere in the window.
            Button("") { workspace.showQuickOpen = true }.keyboardShortcut("k", modifiers: .command).hidden()
            // ⌘O: Go to Card, as on the Mac.
            Button("") { workspace.showQuickOpen = true }.keyboardShortcut("o", modifiers: .command).hidden()
            Button("") { workspace.place = .boards }.keyboardShortcut("b", modifiers: [.command, .option]).hidden()
            Button("") { newCard() }.keyboardShortcut("n", modifiers: .command).hidden()
            Button("") { workspace.showPDFPicker = true }.keyboardShortcut("r", modifiers: [.command, .option]).hidden()
            Button("") { toggleColumns() }.keyboardShortcut("0", modifiers: [.command, .control]).hidden()
        }
    }

    @ViewBuilder private var detail: some View {
        if place == .boards {
            if let id = workspace.boardSelection {
                PadBoardView(workspace: workspace, library: library, boardID: id).id(id)
            } else {
                ContentUnavailableView("No Board Selected", systemImage: "rectangle.3.group", description: Text("Choose a board, or make one with +."))
            }
        } else if place == .exposition {
            PadManuscriptView(workspace: workspace, manuscript: workspace.manuscript, library: library, stacks: workspace.stacks, theme: theme)
        } else if workspace.reader != nil || workspace.main != nil {
            // The card, with the Reader (or a second card) beside it. The Reader keeps one place
            // in this layout so switching to the Reading workspace never rebuilds it.
            let reading = workspace.reader != nil && (workspace.readerExpanded || workspace.main == nil || sizeClass == .compact)
            HStack(spacing: 0) {
                if !reading, let main = workspace.main {
                    CardDetailView(session: main, workspace: workspace).id(main.id)
                    if workspace.reader == nil, sizeClass != .compact, let beside = workspace.beside {
                        Divider()
                        CardDetailView(session: beside, workspace: workspace, beside: true).id(beside.id)
                            .transition(.move(edge: .trailing).combined(with: .opacity))
                    }
                }
                if let reader = workspace.reader {
                    if !reading { Divider() }
                    PadReaderView(model: reader, workspace: workspace, expanded: reading).id(reader.id)
                        .transition(.move(edge: .trailing).combined(with: .opacity))
                }
            }
            .animation(PadMotion.pane, value: workspace.beside?.id)
            .animation(PadMotion.pane, value: workspace.reader?.id)
        } else {
            ContentUnavailableView("No Card Selected", systemImage: "rectangle.on.rectangle",
                                   description: Text("Choose a card, press ⌘N for a new one, or ⌘K to find one."))
        }
    }

    /// The last thing Kaster did or couldn't do, for a few seconds.
    @ViewBuilder private var statusLine: some View {
        if !workspace.status.isEmpty {
            Text(workspace.status)
                .font(.footnote).padding(.horizontal, 14).padding(.vertical, 8)
                .background(.regularMaterial, in: Capsule())
                .padding(.bottom, 12)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: workspace.status) { try? await Task.sleep(for: .seconds(5)); workspace.status = "" }
                .allowsHitTesting(false)
        }
    }

    private func newCard() {
        if case .folder(let path) = place { workspace.newCard(inFolder: path) }
        else if place == .exposition { workspace.newManuscript(in: workspace.expositionPlace) }
        else { workspace.newCard(workspace.preferredNewCardType) }
    }

    private func toggleColumns() {
        withAnimation(PadMotion.pane) { columns = columns == .detailOnly ? .all : .detailOnly }
    }

    #if DEBUG
    private static var debugRead = false
    #endif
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
