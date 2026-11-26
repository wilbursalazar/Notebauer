import SwiftUI
import AppKit

/// A vertical, folder-backed stack uses the same print face and card index
/// as Boards. Nothing here owns, copies or moves a research card.
struct ExpositionStacksView: View {
    let root: URL
    @ObservedObject var library: LibraryStore
    let settings: BoardPrintSettings
    let ids: [UUID]
    let attach: () -> Void
    let detach: (UUID) -> Void
    let open: (LibraryCard) -> Void
    let insertLink: (LibraryCard) -> Void
    let cite: (FootnoteSource) -> Void
    @State private var boards: [NamedBoard] = []
    @State private var problem = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("Section Research").font(.headline)
                Spacer()
                Button(action: attach) { Image(systemName: "folder.badge.plus") }.help("Attach Folder")
                Button(action: load) { Image(systemName: "arrow.clockwise") }.help("Refresh Stacks")
            }.padding(.horizontal, 10).padding(.top, 6)
            if !problem.isEmpty { Text(problem).font(.caption).foregroundStyle(.secondary).padding(8) }
            if ids.isEmpty {
                Text("Attach a Library folder to this section. Its cards will appear here.")
                    .foregroundStyle(.secondary).padding(12)
                Button("Attach Folder…", action: attach).padding(.horizontal, 12)
                Spacer()
            } else {
                GeometryReader { geometry in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 16) {
                            ForEach(ids, id: \.self) { id in
                                if let board = boards.first(where: { $0.id == id && $0.sourceFolder != nil }) {
                                    stack(board, width: geometry.size.width)
                                } else {
                                    HStack {
                                        Text("Research folder unavailable").foregroundStyle(.secondary).font(.caption)
                                        Spacer()
                                        Button("Detach") { detach(id) }
                                    }
                                }
                            }
                        }.padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
        .onAppear(perform: load)
        .onChange(of: ids) { _ in load() }
        .onChange(of: library.generation) { _ in load() }
    }

    @ViewBuilder private func stack(_ board: NamedBoard, width: CGFloat) -> some View {
        let cards = board.pins.compactMap { $0.card(in: library.index) }
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: "folder")
                Text((board.sourceFolder! as NSString).lastPathComponent).fontWeight(.semibold)
                    .help(board.sourceFolder!)
                Spacer()
                Text("\(cards.count)").foregroundStyle(.secondary)
                Menu {
                    Button("Show Folder in Finder") { NSWorkspace.shared.open(root.appendingPathComponent(board.sourceFolder!)) }
                    Button("Detach from Section") { detach(board.id) }
                } label: { Image(systemName: "ellipsis.circle") }.menuStyle(.borderlessButton)
            }
            if cards.isEmpty { Text("No cards in this folder yet.").font(.caption).foregroundStyle(.secondary) }
            ExpositionStackFaces(cards: cards, library: library, settings: settings,
                                 scale: max(0.2, min(1, (width - 24) / 360)), open: open,
                                 insertLink: insertLink, cite: cite, move: { card, earlier in move(card, in: board.id, earlier: earlier) })
                .id(board.id)
        }
    }

    private func load() {
        do {
            var next = BoardFiles.available(try BoardFiles.read(BoardFiles.url(root)), in: root)
            for i in next.indices where ids.contains(next[i].id) { next[i].syncFolder(with: library.index) }
            boards = next
            problem = ""
        } catch { problem = error.localizedDescription }
    }

    private func move(_ card: LibraryCard, in id: UUID, earlier: Bool) {
        do {
            let url = BoardFiles.url(root)
            let previous = try BoardFiles.read(url)
            var next = previous
            guard let i = next.firstIndex(where: { $0.id == id && $0.sourceFolder != nil }) else { return }
            next[i].syncFolder(with: library.index)
            guard let j = next[i].pins.firstIndex(where: { $0.card(in: library.index)?.path == card.path }) else { return }
            let k = j + (earlier ? -1 : 1)
            guard next[i].pins.indices.contains(k) else { return }
            next[i].pins.swapAt(j, k)
            try BoardFiles.save(next, replacing: previous, at: url)
            load()
        } catch { problem = error.localizedDescription }
    }
}

private struct ExpositionStackFaces: View {
    let cards: [LibraryCard]
    @ObservedObject var library: LibraryStore
    let settings: BoardPrintSettings
    let scale: CGFloat
    let open: (LibraryCard) -> Void
    let insertLink: (LibraryCard) -> Void
    let cite: (FootnoteSource) -> Void
    let move: (LibraryCard, Bool) -> Void
    @StateObject private var images = BoardImages()

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 10) {
            ForEach(cards) { card in
                VStack(alignment: .leading, spacing: 4) {
                    BoardCardFace(card: card, images: images, settings: settings, scale: scale)
                        .overlay(Rectangle().strokeBorder(Color(nsColor: NSColor.separatorColor)))
                        .onTapGesture(count: 2) { open(card) }
                    HStack {
                        Button("Open") { open(card) }
                        Button("Link") { insertLink(card) }.disabled(!card.canLink)
                        let sources = FootnoteSources.parse(card.content)
                        if !sources.isEmpty {
                            Menu("Cite") {
                                ForEach(sources) { source in
                                    Button(source.title) { cite(source) }
                                }
                            }.menuStyle(.borderlessButton)
                        }
                        Spacer(minLength: 2)
                        Menu {
                            Button("Move Earlier") { move(card, true) }
                            Button("Move Later") { move(card, false) }
                            Button("Copy Card Markdown") {
                                NSPasteboard.general.clearContents()
                                NSPasteboard.general.setString(card.content, forType: .string)
                            }
                            Button("Refresh Card Faces") { images.refreshNow() }
                        } label: { Image(systemName: "ellipsis") }.menuStyle(.borderlessButton)
                    }.font(.caption).buttonStyle(.borderless)
                }
            }
        }
        .onAppear { images.update(index: library.index, settings: settings); images.appear() }
        .onDisappear { images.disappear() }
        .onChange(of: library.generation) { _ in images.update(index: library.index, settings: settings) }
        .onChange(of: settings) { _ in images.update(index: library.index, settings: settings) }
    }
}
