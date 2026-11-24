import SwiftUI
import PDFKit

private actor BoardRenderer {
    static let shared = BoardRenderer()
    func render(_ card: LibraryCard, settings: BoardPrintSettings, index: LibraryIndex) -> Data? {
        guard !Task.isCancelled else { return nil }
        let portrait = settings.isPortrait(card)
        let prepared = KasterTypesetter.prepare(card.content, cardURL: card.url, links: false, linkNumbers: index.linkNumbers, linkTitles: index.linkTitles)
        if case .success(let data) = KasterTypesetter.render([prepared], layout: .card(portrait: portrait, fontSize: settings.size, dotGrid: settings.dots), engine: settings.engine, color: settings.color) { return data }
        return CardDocument(text: card.content, portrait: portrait, fontSize: settings.size, dotGrid: settings.dots).pdf()
    }
}

struct BoardPrintSettings {
    let size: Double
    let dots: Bool
    let portrait: Bool
    let engine: TypesetEngine
    let color: PrintColor
    func isPortrait(_ card: LibraryCard) -> Bool {
        KasterFrontmatter.value("orientation", in: card.content).map { $0 == "portrait" } ?? portrait
    }
}

private struct BoardFace: View {
    let card: LibraryCard
    let index: LibraryIndex
    let generation: Int
    let settings: BoardPrintSettings
    @State private var pages: [NSImage] = []
    @State private var page = 0
    var body: some View {
        VStack(spacing: 2) {
            if pages.indices.contains(page) {
                Image(nsImage: pages[page]).resizable().scaledToFit()
            } else { Text(card.title).foregroundStyle(.black).padding() }
            if pages.count > 1 {
                HStack {
                    Button { page -= 1 } label: { Image(systemName: "chevron.left") }.disabled(page == 0)
                    Text("\(page + 1) / \(pages.count)").font(.caption)
                    Button { page += 1 } label: { Image(systemName: "chevron.right") }.disabled(page + 1 == pages.count)
                }.foregroundStyle(.black).buttonStyle(.plain)
            }
        }.frame(width: settings.isPortrait(card) ? 130 : 215, height: settings.isPortrait(card) ? 215 : 135)
        .background(Color.white).shadow(radius: 2)
        .accessibilityLabel(card.title)
        .task(id: generation) {
            guard let data = await BoardRenderer.shared.render(card, settings: settings, index: index),
                  !Task.isCancelled, let pdf = PDFDocument(data: data) else { return }
            pages = (0..<pdf.pageCount).compactMap { pdf.page(at: $0)?.thumbnail(of: CGSize(width: 470,height: 470), for: .mediaBox) }
            page = 0
        }
    }
}

struct BoardView: View {
    let root: URL
    @ObservedObject var library: LibraryStore
    let settings: BoardPrintSettings
    let open: (URL) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var boards: [NamedBoard] = []
    @State private var selection: UUID?
    @State private var name = ""
    @State private var search = ""
    @State private var adding = false
    @State private var committing = false
    @State private var error = ""
    @State private var dragging: UUID?
    @State private var offset = CGSize.zero
    private var board: NamedBoard? { boards.first { $0.id == selection } }

    var body: some View {
        VStack(alignment: .leading) {
            HStack {
                Picker("Board", selection: $selection) {
                    if boards.isEmpty { Text("Choose a board").tag(Optional<UUID>.none) }
                    ForEach(boards) { Text($0.name).tag(Optional($0.id)) }
                }.frame(maxWidth: 260)
                TextField("New board name", text: $name).onSubmit(create)
                Button("Create", action: create).disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                Spacer()
                Button("Done") { dismiss() }
            }
            if let board {
                HStack {
                    Button("Add Cards…") { adding = true }.popover(isPresented: $adding) { addCards }
                    Picker("Layout", selection: Binding(get: { board.freeform }, set: { value in update { $0.freeform = value } })) {
                        Text("Ordered").tag(false)
                        Text("Freeform").tag(true)
                    }.pickerStyle(.segmented).frame(width: 200)
                    if board.freeform {
                        Toggle("Snap to grid", isOn: Binding(get: { board.snap }, set: { value in update { $0.snap = value } }))
                        Button("Commit Order…") { committing = true }.disabled(board.pins.isEmpty)
                    }
                }
                if board.freeform { canvas(board) } else { ordered(board) }
            } else { Spacer() }
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
        }.padding().frame(minWidth: 780, minHeight: 510)
        .onAppear(perform: load)
        .sheet(isPresented: $committing) {
            VStack(alignment: .leading) {
                Text("Commit reading order").font(.headline)
                Text("Rows read left to right, from top to bottom.")
                List(Array((board?.readingOrder ?? []).enumerated()), id: \.element.id) { item in
                    Text("\(item.offset + 1).  \(item.element.card(in: library.index)?.title ?? item.element.path)")
                }
                HStack { Button("Cancel") { committing = false }; Spacer()
                    Button("Commit Order") { update { $0.pins = $0.readingOrder }; committing = false }
                }
            }.padding().frame(width: 400,height: 360)
        }
    }

    private var addCards: some View {
        VStack {
            TextField("Find a card", text: $search)
            List(library.index.cards.filter { LibrarySearch.matches($0, query: search) }) { card in
                Button { update { b in
                    guard !b.pins.contains(where: { $0.card(in: library.index)?.path == card.path }) else { return }
                    let i = b.pins.count
                    b.pins.append(BoardPin(uid: KasterFrontmatter.value("uid", in: card.content), path: card.path,
                        position: CGPoint(x: 20 + i % 3 * 245, y: 20 + i / 3 * 250)))
                } } label: { Label(card.title, systemImage: board?.pins.contains { $0.card(in: library.index)?.path == card.path } == true ? "checkmark" : "plus") }
            }
        }.padding().frame(width: 330,height: 340)
    }

    @ViewBuilder private func face(_ pin: BoardPin) -> some View {
        Group {
            if let card = pin.card(in: library.index) {
                BoardFace(card: card, index: library.index, generation: library.generation, settings: settings)
                    .onTapGesture(count: 2) { open(card.url); dismiss() }
            } else { Text("Missing card · " + pin.path).frame(width: 210,height: 135) }
        }.contextMenu {
            Button("Remove from Board") { update { $0.pins.removeAll { $0.id == pin.id } } }
        }
    }

    private func ordered(_ board: NamedBoard) -> some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 225))], spacing: 16) {
                ForEach(board.pins) { pin in
                    face(pin).padding(4).draggable(pin.id.uuidString)
                        .dropDestination(for: String.self) { strings, _ in drop(strings, before: pin.id) }
                }
                if !board.pins.isEmpty {
                    Text("Drop at end").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 70)
                        .dropDestination(for: String.self) { strings, _ in drop(strings, before: nil) }
                }
            }.padding()
        }
    }

    private func drop(_ items: [String], before target: UUID?) -> Bool {
        guard let raw = items.first, let id = UUID(uuidString: raw), board?.pins.contains(where: { $0.id == id }) == true else { return false }
        update { $0.move(id, before: target) }; return true
    }

    private func canvas(_ board: NamedBoard) -> some View {
        ScrollView([.horizontal,.vertical]) {
            ZStack(alignment: .topLeading) {
                ForEach(board.pins) { pin in
                    face(pin).offset(x: pin.position.x + (dragging == pin.id ? offset.width : 0),
                                     y: pin.position.y + (dragging == pin.id ? offset.height : 0))
                        .gesture(DragGesture(coordinateSpace: .named("boardCanvas")).onChanged {
                            dragging = pin.id; offset = $0.translation
                        }.onEnded { value in
                            func coordinate(_ p: CGFloat) -> CGFloat { max(0, board.snap ? (p / 20).rounded() * 20 : p) }
                            update { b in
                                guard let i = b.pins.firstIndex(where: { $0.id == pin.id }) else { return }
                                b.pins[i].position = CGPoint(x: coordinate(pin.position.x + value.translation.width),
                                                            y: coordinate(pin.position.y + value.translation.height))
                            }
                            offset = .zero; dragging = nil
                        }).zIndex(dragging == pin.id ? 1 : 0)
                }
            }.frame(width: max(1250, (board.pins.map(\.position.x).max() ?? 0) + 650),
                    height: max(820, (board.pins.map(\.position.y).max() ?? 0) + 550), alignment: .topLeading)
            .coordinateSpace(name: "boardCanvas")
        }.background(Color.secondary.opacity(0.08))
    }

    private func load() {
        do {
            boards = try BoardFiles.read(BoardFiles.url(root))
            if !boards.contains(where: { $0.id == selection }) { selection = boards.first?.id }
        } catch { self.error = error.localizedDescription }
    }
    private func create() {
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty else { return }
        let b = NamedBoard(name: title)
        if save(boards + [b]) { selection = b.id; name = "" }
    }
    private func update(_ change: (inout NamedBoard) -> Void) {
        guard let index = boards.firstIndex(where: { $0.id == selection }) else { return }
        var copy = boards; change(&copy[index]); _ = save(copy)
    }
    private func save(_ next: [NamedBoard]) -> Bool {
        do { try BoardFiles.save(next, replacing: boards, at: BoardFiles.url(root)); boards = next; error = ""; return true }
        catch { self.error = "Could not save this board. \(error.localizedDescription)"; load(); return false }
    }
}
