import SwiftUI
import PencilKit
import UniformTypeIdentifiers

// MARK: The boards (list column)

/// Every board in the vault: your boards, folder boards (a folder's cards, kept in step) and
/// manuscript boards (Exposition's section stacks). The same boards the Mac shows.
struct PadBoardList: View {
    @ObservedObject var workspace: PadWorkspace
    @State private var prompt: PadNamePrompt?
    @State private var deleting: NamedBoard?

    var body: some View {
        let boards = workspace.shownBoards
        List(selection: $workspace.boardSelection) {
            section("Boards", boards.filter { $0.sourceFolder == nil && $0.manuscript == nil }, symbol: "rectangle.3.group")
            section("Folder Boards", boards.filter { $0.sourceFolder != nil }, symbol: "folder")
            section("Manuscripts", boards.filter { $0.manuscript != nil }, symbol: "text.alignleft")
        }
        .listStyle(.plain)
        .navigationTitle("Boards")
        .overlay {
            if boards.isEmpty {
                ContentUnavailableView("No Boards", systemImage: "rectangle.3.group",
                                       description: Text("Make a board, or long-press a folder and choose Open Folder as Board."))
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { askNewBoard() } label: { Image(systemName: "plus") }.help("New Board")
            }
        }
        .onAppear { workspace.loadBoards() }
        .namePrompt($prompt)
        .confirmationDialog("Delete “\(deleting?.name ?? "")”?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
            Button("Delete Board", role: .destructive) {
                if let board = deleting {
                    workspace.updateBoards("delete board") { $0.removeAll { $0.id == board.id } }
                    if workspace.boardSelection == board.id { workspace.boardSelection = nil }
                }
                deleting = nil
            }
        } message: { Text("This removes the board and its stacks. The cards stay in your library.") }
    }

    @ViewBuilder private func section(_ title: String, _ boards: [NamedBoard], symbol: String) -> some View {
        if !boards.isEmpty {
            Section(title) {
                ForEach(boards) { board in
                    HStack {
                        Label(board.manuscript != nil ? board.name.replacingOccurrences(of: "Exposition · ", with: "") : board.name, systemImage: symbol)
                        Spacer()
                        Text("\(board.pins.count)").font(.caption).foregroundStyle(.secondary)
                    }
                    .tag(board.id)
                    .contextMenu {
                        Button { askRename(board) } label: { Label("Rename…", systemImage: "pencil") }
                        Button(role: .destructive) { deleting = board } label: { Label("Delete Board…", systemImage: "trash") }
                    }
                }
            }
        }
    }

    private func askNewBoard() {
        prompt = PadNamePrompt(title: "New Board", message: "Arrange cards in order or freely, in stacks and groups.", action: "Create") { name in
            let board = NamedBoard(name: name)
            workspace.updateBoards("new board") { $0.append(board) }
            workspace.boardSelection = board.id
        }
    }

    private func askRename(_ board: NamedBoard) {
        prompt = PadNamePrompt(title: "Rename Board", message: "", initial: board.name, action: "Rename") { name in
            workspace.updateBoards("rename board") { boards in
                if let i = boards.firstIndex(where: { $0.id == board.id }) { boards[i].name = name }
            }
        }
    }
}

// MARK: A board (detail)

/// One board, as on the Mac: Ordered (cards in reading order), Freeform (a canvas to arrange
/// cards, stacks, groups and lines, with pinch to zoom) or Tree (its numbered cards' branches).
/// With Apple Pencil, draw and write on the canvas; the drawing is kept beside the board.
struct PadBoardView: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    let boardID: UUID
    @StateObject private var images = PadBoardImages()
    @StateObject private var drag = PadCanvasDrag()
    @AppStorage("kasterBoardZoom") private var zoom = 1.0
    @AppStorage("kasterPadBoardFingerDraws") private var fingerDrawsSetting = false
    @Environment(\.horizontalSizeClass) private var sizeClass
    /// A phone has no Apple Pencil, so a finger always draws there.
    private var fingerDraws: Bool { fingerDrawsSetting || PadDevice.isPhone }
    @State private var tree = false
    @State private var selected: UUID?
    @State private var chosen: Set<UUID> = []
    @State private var choosing = false
    @State private var connecting = false
    @State private var connectFrom: UUID?
    @State private var drawingMode = false
    @State private var listed: Set<UUID> = []
    @State private var prompt: PadNamePrompt?
    @State private var adding = false
    @State private var committing = false
    @State private var fitRequest = 0
    @State private var undoStack: [[NamedBoard]] = []
    @State private var redoStack: [[NamedBoard]] = []
    @State private var openCard: PadCardSession?
    @State private var drawingData = Data()

    private var board: NamedBoard? { workspace.shownBoards.first { $0.id == boardID } }

    var body: some View {
        Group {
            if let board {
                VStack(spacing: 0) {
                    header(board)
                    Divider()
                    if tree {
                        CardTreeView(library: library, boardCards: board.pins.compactMap { $0.card(in: library.index) }
                            .filter { library.index.mode(of: $0) == .zettel }, open: { url in workspace.open(url); workspace.place = .all })
                    } else if board.freeform {
                        canvas(board)
                    } else {
                        ordered(board)
                    }
                }
            } else {
                ContentUnavailableView("No Board Selected", systemImage: "rectangle.3.group", description: Text("Choose a board, or make one with +."))
            }
        }
        .navigationTitle(board?.name.replacingOccurrences(of: "Exposition · ", with: "") ?? "Boards")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { syncFolders(); loadDrawing() }
        .onChange(of: boardID) { _, _ in selected = nil; chosen = []; undoStack = []; redoStack = []; loadDrawing() }
        .onChange(of: library.generation) { _, _ in syncFolders() }
        .namePrompt($prompt)
        .sheet(isPresented: $adding) { if let board { PadBoardCardPicker(library: library, board: board) { change in update(change) } } }
        .sheet(isPresented: $committing) { if let board { commitSheet(board) } }
        .sheet(item: $openCard) { session in PadCardSheet(session: session, workspace: workspace) }
        .onDrop(of: [.text], isTargeted: nil) { providers in
            PadDrag.load(providers) { paths in addCards(paths.compactMap { library.index.card(path: $0) }, at: nil) }
        }
        .background {
            Button("") { undo(redo: false) }.keyboardShortcut("z", modifiers: .command).hidden()
            Button("") { undo(redo: true) }.keyboardShortcut("z", modifiers: [.command, .shift]).hidden()
            Button("") { zoom = min(3, zoom * 1.2) }.keyboardShortcut("=", modifiers: .command).hidden()
            Button("") { zoom = max(0.3, zoom / 1.2) }.keyboardShortcut("-", modifiers: .command).hidden()
            Button("") { zoom = 1 }.keyboardShortcut("0", modifiers: .command).hidden()
        }
    }

    // MARK: Header

    private func viewPicker(_ board: NamedBoard) -> some View {
        Picker("View", selection: Binding(get: { tree ? "tree" : board.freeform ? "free" : "ordered" }, set: { value in
            tree = value == "tree"
            if !tree { update { $0.freeform = value == "free" } }
            if value != "free" { drawingMode = false }
        })) {
            Text("Ordered").tag("ordered"); Text("Freeform").tag("free"); Text("Tree").tag("tree")
        }
    }

    private func header(_ board: NamedBoard) -> some View {
        HStack(spacing: 12) {
            if sizeClass == .compact { viewPicker(board).pickerStyle(.menu).fixedSize() } else { viewPicker(board).pickerStyle(.segmented).fixedSize() }
            if let folder = board.sourceFolder, sizeClass != .compact {
                Label(folder, systemImage: "folder").font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            if board.freeform && !tree {
                Toggle(isOn: $choosing) { Image(systemName: "checkmark.circle") }.toggleStyle(.button).help("Choose several cards (to stack or group them)")
                Toggle(isOn: Binding(get: { connecting }, set: { connecting = $0; connectFrom = nil })) { Image(systemName: "point.topleft.down.to.point.bottomright.curvepath") }
                    .toggleStyle(.button).help("Connect: tap a card, then another, to draw a line between them")
                Toggle(isOn: $drawingMode) { Image(systemName: "pencil.tip.crop.circle") }.toggleStyle(.button).help("Draw on the board with Apple Pencil")
                if sizeClass != .compact {
                    Button { fitRequest += 1 } label: { Image(systemName: "arrow.up.left.and.down.right.magnifyingglass") }.help("Fit the whole board on screen")
                }
            }
            if sizeClass != .compact {
                Button { undo(redo: false) } label: { Image(systemName: "arrow.uturn.backward") }.disabled(undoStack.isEmpty).help("Undo (⌘Z)")
                Button { undo(redo: true) } label: { Image(systemName: "arrow.uturn.forward") }.disabled(redoStack.isEmpty).help("Redo (⇧⌘Z)")
            }
            Menu {
                if sizeClass == .compact {
                    Button { undo(redo: false) } label: { Label("Undo", systemImage: "arrow.uturn.backward") }.disabled(undoStack.isEmpty)
                    Button { undo(redo: true) } label: { Label("Redo", systemImage: "arrow.uturn.forward") }.disabled(redoStack.isEmpty)
                    if board.freeform && !tree { Button { fitRequest += 1 } label: { Label("Fit Board on Screen", systemImage: "arrow.up.left.and.down.right.magnifyingglass") } }
                    Divider()
                }
                if board.sourceFolder == nil { Button { adding = true } label: { Label("Add or Remove Cards…", systemImage: "plus.rectangle.on.rectangle") } }
                Button { askNewStack(with: Array(chosen)) } label: { Label(chosen.count > 1 ? "Stack the \(chosen.count) Chosen Cards…" : "New Stack…", systemImage: "square.stack.3d.up") }
                if board.freeform { Button { askNewGroup() } label: { Label(chosen.count > 1 ? "Group the \(chosen.count) Chosen…" : "New Group…", systemImage: "rectangle.dashed") } }
                Toggle(isOn: Binding(get: { board.snap }, set: { value in update { $0.snap = value } })) { Label("Snap to Grid", systemImage: "grid") }
                if board.freeform && !PadDevice.isPhone { Toggle(isOn: $fingerDrawsSetting) { Label("Draw with Finger Too", systemImage: "hand.draw") } }
                Button { committing = true } label: { Label("Commit Reading Order…", systemImage: "list.number") }.disabled(!board.freeform || board.pins.isEmpty)
                Divider()
                Button { workspace.printCards(board.readingOrder.compactMap { $0.card(in: library.index) }, label: "on \(board.name)") } label: {
                    Label("Print the Board's Cards", systemImage: "printer")
                }.disabled(board.pins.isEmpty)
                Menu {
                    Button { zoom = max(0.3, zoom / 1.2) } label: { Label("Zoom Out", systemImage: "minus.magnifyingglass") }
                    Button { zoom = 1 } label: { Label("Actual Size", systemImage: "1.magnifyingglass") }
                    Button { zoom = min(3, zoom * 1.2) } label: { Label("Zoom In", systemImage: "plus.magnifyingglass") }
                } label: { Label("Zoom (\(Int(zoom * 100))%)", systemImage: "magnifyingglass") }
            } label: { Image(systemName: "ellipsis.circle") }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
    }

    // MARK: Ordered

    private func ordered(_ board: NamedBoard) -> some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 300 * zoom), alignment: .top)], spacing: 16) {
                ForEach(board.pins) { pin in
                    VStack(alignment: .leading, spacing: 3) {
                        if let pile = board.piles.first(where: { $0.id == pin.pileID }) { Text(pile.title).font(.caption.bold()).foregroundStyle(.secondary) }
                        face(pin, on: board, width: 300 * zoom)
                    }
                    .draggable(pin.id.uuidString)
                    .dropDestination(for: String.self) { items, _ in reorder(items, before: pin.id) }
                }
                if !board.pins.isEmpty {
                    Text("Drop here to put a card last").foregroundStyle(.tertiary).frame(maxWidth: .infinity, minHeight: 60)
                        .dropDestination(for: String.self) { items, _ in reorder(items, before: nil) }
                }
            }
            .padding(16)
        }
        .overlay { if board.pins.isEmpty { emptyBoard(board) } }
    }

    private func reorder(_ items: [String], before target: UUID?) -> Bool {
        if let raw = items.first, let id = UUID(uuidString: raw), board?.pins.contains(where: { $0.id == id }) == true {
            update { $0.move(id, before: target) }; return true
        }
        let cards = items.flatMap(PadDrag.paths(in:)).compactMap { library.index.card(path: $0) }
        guard !cards.isEmpty else { return false }
        addCards(cards, at: nil)
        return true
    }

    private func emptyBoard(_ board: NamedBoard) -> some View {
        ContentUnavailableView {
            Label("An Empty Board", systemImage: "rectangle.3.group")
        } description: {
            Text(board.sourceFolder == nil ? "Drag cards here from the card list, or add them." : "Cards in this folder appear here.")
        } actions: {
            if board.sourceFolder == nil { Button("Add Cards…") { adding = true } }
        }
    }

    // MARK: Freeform

    private func canvas(_ board: NamedBoard) -> some View {
        let frames = itemFrames(board)
        let size = CGSize(width: max(3000, (frames.map(\.rect.maxX).max() ?? 0) + 900),
                          height: max(2200, (frames.map(\.rect.maxY).max() ?? 0) + 700))
        return PadZoomCanvas(size: size, zoom: $zoom, frames: frames, groups: board.groups, snap: board.snap, drag: drag,
                             drawing: drawingData, drawingEnabled: drawingMode, fingerDraws: fingerDraws, fitRequest: fitRequest,
                             move: moveItems, moveGroup: { id, delta in update { $0.moveGroup(id, by: delta) } },
                             resizeGroup: { id, size in update { b in if let i = b.groups.firstIndex(where: { $0.id == id }) { b.groups[i].frame.size = size } } },
                             saveDrawing: saveDrawing) {
            canvasContent(board, frames: frames, size: size)
        }
        .overlay(alignment: .bottom) {
            if connecting {
                Text(connectFrom == nil ? "Tap a card or stack to start a line." : "Now tap the card or stack to connect it to.")
                    .font(.footnote).padding(.horizontal, 14).padding(.vertical, 8).background(.regularMaterial, in: Capsule()).padding(14)
            } else if drawingMode {
                Text(PadDevice.isPhone ? "Drawing: one finger draws; two fingers move the board." : fingerDraws ? "Drawing: Pencil or finger draws; two fingers move the board." : "Drawing with Apple Pencil. Fingers still move cards and the board.")
                    .font(.footnote).padding(.horizontal, 14).padding(.vertical, 8).background(.regularMaterial, in: Capsule()).padding(14)
            }
        }
        .overlay { if board.pins.isEmpty && board.piles.isEmpty && board.groups.isEmpty { emptyBoard(board) } }
    }

    private func canvasContent(_ board: NamedBoard, frames: [PadCanvasItem], size: CGSize) -> some View {
        ZStack(alignment: .topLeading) {
            Color.clear.frame(width: size.width, height: size.height)
                .contentShape(Rectangle())
                .onTapGesture { selected = nil; if !choosing { chosen = [] } }
            if board.snap {
                Canvas { context, canvasSize in
                    var grid = Path()
                    stride(from: 0, through: canvasSize.width, by: 40).forEach { grid.move(to: CGPoint(x: $0, y: 0)); grid.addLine(to: CGPoint(x: $0, y: canvasSize.height)) }
                    stride(from: 0, through: canvasSize.height, by: 40).forEach { grid.move(to: CGPoint(x: 0, y: $0)); grid.addLine(to: CGPoint(x: canvasSize.width, y: $0)) }
                    context.stroke(grid, with: .color(.secondary.opacity(0.08)), lineWidth: 1)
                }
                .frame(width: size.width, height: size.height).allowsHitTesting(false)
            }
            ForEach(board.groups) { group in groupView(group) }
            links(board, frames: frames)
            ForEach(frames.sorted { $0.layer < $1.layer }) { item in
                Group {
                    if let pile = board.piles.first(where: { $0.id == item.id }) { pileView(pile, on: board) }
                    else if let pin = board.pins.first(where: { $0.id == item.id }) { face(pin, on: board, width: item.rect.width) }
                }
                .offset(x: item.rect.minX + (drag.offsets[item.id]?.width ?? 0), y: item.rect.minY + (drag.offsets[item.id]?.height ?? 0))
                .shadow(color: .black.opacity(drag.offsets[item.id] == nil ? 0 : 0.25), radius: 10, y: 6)
            }
            ForEach(board.links) { link in linkLabel(link, frames: frames) }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
    }

    /// Where each loose card and stack sits on the canvas, and how big it is (as on the Mac).
    private func itemFrames(_ board: NamedBoard) -> [PadCanvasItem] {
        var items: [PadCanvasItem] = []
        for pin in board.pins where pin.pileID == nil {
            let portrait = pin.card(in: library.index).map { PadCardSession.isPortrait($0.content) } ?? false
            items.append(PadCanvasItem(id: pin.id, rect: CGRect(origin: pin.position, size: portrait ? CGSize(width: 216, height: 400) : CGSize(width: 360, height: 256)), layer: pin.layer ?? 0, isStack: false))
        }
        for pile in board.piles {
            let top = board.topCard(in: pile.id)?.card(in: library.index)
            var height: CGFloat = top.map { PadCardSession.isPortrait($0.content) ? 444 : 300 } ?? 110
            if listed.contains(pile.id) { height += CGFloat(board.members(of: pile.id).count) * 30 + 30 }
            items.append(PadCanvasItem(id: pile.id, rect: CGRect(origin: pile.position, size: CGSize(width: 360, height: height)), layer: pile.layer, isStack: true))
        }
        return items
    }

    private func links(_ board: NamedBoard, frames: [PadCanvasItem]) -> some View {
        let centers = Dictionary(frames.map { item -> (UUID, CGPoint) in
            let offset = drag.offsets[item.id] ?? .zero
            return (item.id, CGPoint(x: item.rect.midX + offset.width, y: item.rect.midY + offset.height))
        }, uniquingKeysWith: { a, _ in a })
        return Canvas { context, _ in
            for link in board.links {
                guard let a = centers[link.from], let b = centers[link.to] else { continue }
                var path = Path()
                path.move(to: a); path.addLine(to: b)
                context.stroke(path, with: .color(.accentColor.opacity(0.6)), lineWidth: 2)
            }
        }
        .allowsHitTesting(false)
    }

    private func linkLabel(_ link: BoardLink, frames: [PadCanvasItem]) -> some View {
        let a = frames.first { $0.id == link.from }, b = frames.first { $0.id == link.to }
        let point = CGPoint(x: ((a?.rect.midX ?? 0) + (b?.rect.midX ?? 0)) / 2, y: ((a?.rect.midY ?? 0) + (b?.rect.midY ?? 0)) / 2)
        return Group {
            if let label = link.label, !label.isEmpty {
                Text(label).font(.caption).padding(.horizontal, 8).padding(.vertical, 4).background(.regularMaterial, in: Capsule())
            } else {
                Circle().fill(Color.secondary.opacity(0.8)).frame(width: 12, height: 12).padding(8)
            }
        }
        .contentShape(Rectangle())
        .fixedSize()
        .position(point)
        .onTapGesture { askLinkLabel(link) }
        .contextMenu {
            Button { askLinkLabel(link) } label: { Label("Label…", systemImage: "character.cursor.ibeam") }
            Button(role: .destructive) { update { $0.links.removeAll { $0.id == link.id } } } label: { Label("Delete Line", systemImage: "trash") }
        }
        .opacity(a == nil || b == nil ? 0 : 1)
    }

    private func groupView(_ group: BoardGroup) -> some View {
        let offset = drag.offsets[group.id] ?? .zero
        let size = drag.sizes[group.id] ?? group.frame.size
        return ZStack(alignment: .topLeading) {
            RoundedRectangle(cornerRadius: 12).fill(Color.accentColor.opacity(0.05))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color.accentColor.opacity(0.35), lineWidth: 1.5))
            Text(group.title).font(.headline).foregroundStyle(.secondary)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(RoundedRectangle(cornerRadius: 8).fill(Color.accentColor.opacity(0.12)))
                .padding(8)
                .contextMenu {
                    Button { askRenameGroup(group) } label: { Label("Rename Group…", systemImage: "pencil") }
                    Button(role: .destructive) { update { $0.groups.removeAll { $0.id == group.id } } } label: { Label("Delete Group (Cards Stay)", systemImage: "trash") }
                }
            Image(systemName: "arrow.up.left.and.arrow.down.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                .frame(width: 34, height: 34)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
        }
        .frame(width: size.width, height: size.height)
        .offset(x: group.frame.minX + offset.width, y: group.frame.minY + offset.height)
    }

    // MARK: Cards and stacks

    private func face(_ pin: BoardPin, on board: NamedBoard, width: CGFloat) -> some View {
        let card = pin.card(in: library.index)
        let marked = selected == pin.id || chosen.contains(pin.id) || connectFrom == pin.id
        return PadBoardCardFace(card: card, missing: pin.path, images: images, index: library.index, width: width)
            .overlay { Rectangle().strokeBorder(marked ? Color.accentColor : Color.black.opacity(0.18), lineWidth: marked ? 3 : 0.75).allowsHitTesting(false) }
            .contentShape(Rectangle())
            .onTapGesture(count: 2) { if let card { open(card) } }
            .onTapGesture { tap(pin.id) }
            .contextMenu { cardMenu(pin, card: card, on: board) }
    }

    @ViewBuilder private func cardMenu(_ pin: BoardPin, card: LibraryCard?, on board: NamedBoard) -> some View {
        if let card {
            Button { open(card) } label: { Label("Open", systemImage: "doc.text") }
            Button { workspace.place = .all; workspace.openPath = card.path } label: { Label("Open in Library", systemImage: "rectangle.stack") }
        }
        if chosen.count > 1 && chosen.contains(pin.id) {
            Button { askNewStack(with: Array(chosen)) } label: { Label("Stack Together (\(chosen.count))…", systemImage: "square.stack.3d.up") }
            if board.freeform { Button { askNewGroup() } label: { Label("Group Together (\(chosen.count))…", systemImage: "rectangle.dashed") } }
        } else {
            Button { askNewStack(with: [pin.id]) } label: { Label("New Stack with This Card…", systemImage: "square.stack.3d.up") }
        }
        if !board.piles.isEmpty {
            Menu {
                ForEach(board.piles) { pile in Button(pile.title) { update { $0.put(pin.id, in: pile.id); $0.freeform = true } } }
            } label: { Label("Move to Stack", systemImage: "arrow.right.square") }
        }
        if pin.pileID != nil { Button { update { $0.put(pin.id, in: nil) } } label: { Label("Take Out of Stack", systemImage: "square.and.arrow.up.on.square") } }
        if let card { Button { workspace.printCards([card], label: "") } label: { Label("Print", systemImage: "printer") } }
        if board.sourceFolder == nil {
            Divider()
            Button(role: .destructive) { update { $0.pins.removeAll { $0.id == pin.id }; $0.pruneLinks() } } label: { Label("Remove from Board", systemImage: "minus.circle") }
        }
    }

    private func pileView(_ pile: BoardPile, on board: NamedBoard) -> some View {
        let members = board.members(of: pile.id)
        let top = board.topCard(in: pile.id)
        let marked = selected == pile.id || chosen.contains(pile.id) || connectFrom == pile.id
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text(pile.title).font(.headline).lineLimit(2)
                Spacer()
                if let top, let i = members.firstIndex(where: { $0.id == top.id }), members.count > 1 {
                    Button { update { $0.raise(members[(i + members.count - 1) % members.count].id) } } label: { Image(systemName: "chevron.left") }
                    Text("\(i + 1)/\(members.count)").monospacedDigit().font(.caption)
                    Button { update { $0.raise(members[(i + 1) % members.count].id) } } label: { Image(systemName: "chevron.right") }
                }
                Button { withAnimation(PadMotion.pane) { if listed.contains(pile.id) { listed.remove(pile.id) } else { listed.insert(pile.id) } } } label: {
                    Image(systemName: listed.contains(pile.id) ? "list.bullet.circle.fill" : "list.bullet")
                }
            }
            .buttonStyle(.borderless)
            .padding(10).background(.regularMaterial)
            .onTapGesture { tap(pile.id) }
            .contextMenu { stackMenu(pile, on: board) }
            if listed.contains(pile.id) { stackOrder(pile, members: members, top: top) }
            if let top { face(top, on: board, width: 360).id(top.id) }
            else { Text("Drop cards here").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 64) }
        }
        .frame(width: 360)
        .background(.thinMaterial)
        .overlay { if marked { Rectangle().strokeBorder(Color.accentColor, lineWidth: 3).allowsHitTesting(false) } }
        .dropDestination(for: String.self) { items, _ in
            let cards = items.flatMap(PadDrag.paths(in:)).compactMap { library.index.card(path: $0) }
            guard !cards.isEmpty else { return false }
            update { b in
                for card in cards {
                    if let folder = b.sourceFolder, !card.path.hasPrefix(folder + "/") { continue }
                    if b.members(of: pile.id).contains(where: { $0.path == card.path }) { continue }
                    if let loose = b.pins.first(where: { $0.path == card.path }) { b.put(loose.id, in: pile.id) }
                    else { _ = ManuscriptBoards.attach(card, to: pile.id, in: &b) }
                }
            }
            return true
        }
    }

    /// The stack's cards in order: drag to reorder; tap to bring one to the top.
    private func stackOrder(_ pile: BoardPile, members: [BoardPin], top: BoardPin?) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(members.enumerated()), id: \.element.id) { index, pin in
                HStack(spacing: 6) {
                    Text("\(index + 1)").font(.caption.monospacedDigit()).foregroundStyle(.secondary).frame(width: 20, alignment: .trailing)
                    Text(pin.card(in: library.index)?.title ?? pin.path).lineLimit(1)
                    Spacer(minLength: 0)
                    Image(systemName: "line.3.horizontal").font(.caption).foregroundStyle(.tertiary)
                }
                .font(.subheadline)
                .padding(.horizontal, 10).frame(height: 30)
                .background(top?.id == pin.id ? Color.accentColor.opacity(0.14) : Color.clear)
                .contentShape(Rectangle())
                .onTapGesture { update { $0.raise(pin.id) } }
                .draggable(pin.id.uuidString)
                .dropDestination(for: String.self) { items, _ in
                    guard let raw = items.first, let id = UUID(uuidString: raw) else { return false }
                    update { $0.reorder(id, before: pin.id, inStack: pile.id) }; return true
                }
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private func stackMenu(_ pile: BoardPile, on board: NamedBoard) -> some View {
        Button { askRenameStack(pile) } label: { Label("Rename Stack…", systemImage: "pencil") }
        Button { workspace.printCards(board.members(of: pile.id).compactMap { $0.card(in: library.index) }, label: "in \(pile.title)") } label: {
            Label("Print This Stack", systemImage: "printer")
        }
        let manuscripts = library.manuscripts
        if board.manuscript == nil && !manuscripts.isEmpty {
            Menu {
                ForEach(manuscripts) { manuscript in
                    let sections = ManuscriptOutline.sections(in: manuscript.content)
                    if !sections.isEmpty {
                        Menu(manuscript.title) {
                            ForEach(sections) { section in
                                Button(String(repeating: "  ", count: section.level - 1) + section.title) {
                                    let cards = board.members(of: pile.id).compactMap { $0.card(in: library.index) }
                                    var sent = 0
                                    workspace.updateBoards("send to manuscript") { boards in
                                        sent = BoardStacks.send(cards, toManuscript: KasterVault.relativePath(of: manuscript.url, in: workspace.root!) ?? manuscript.path,
                                                                title: manuscript.title, sections: sections, section: section.key, in: &boards)
                                    }
                                    workspace.status = "Sent \(sent) card\(sent == 1 ? "" : "s") to \(section.title) in \(manuscript.title)."
                                }
                            }
                        }
                    }
                }
            } label: { Label("Use in Manuscript", systemImage: "text.alignleft") }
        }
        if board.manuscript == nil {
            Divider()
            Button(role: .destructive) { update { $0.unstack(pile.id); $0.pruneLinks() } } label: { Label("Unstack", systemImage: "square.stack.3d.down.right") }
        }
    }

    // MARK: Actions

    private func tap(_ id: UUID) {
        if connecting {
            if let from = connectFrom {
                if from != id { update { $0.connect(from, id) } }
                connectFrom = nil
            } else { connectFrom = id }
            return
        }
        if choosing {
            if chosen.contains(id) { chosen.remove(id) } else { chosen.insert(id) }
        } else {
            chosen = [id]
        }
        selected = id
        update(record: false) { $0.raise(id) }
    }

    private func open(_ card: LibraryCard) {
        guard let root = workspace.root else { return }
        openCard = PadCardSession(url: card.url, root: root, workspace: workspace)
    }

    /// Cards and stacks let go on the canvas: their new places. A card let go on a stack joins it.
    private func moveItems(_ positions: [UUID: CGPoint], dropPoint: CGPoint?) {
        update { board in
            for (id, point) in positions {
                if let i = board.piles.firstIndex(where: { $0.id == id }) { board.piles[i].position = point }
                else if let i = board.pins.firstIndex(where: { $0.id == id }) { board.pins[i].position = point }
            }
            if positions.count == 1, let id = positions.keys.first, let location = dropPoint, board.pins.contains(where: { $0.id == id }) {
                let hits = board.piles.filter { pile in
                    let card = board.topCard(in: pile.id)?.card(in: library.index)
                    let height: CGFloat = card.map { PadCardSession.isPortrait($0.content) ? 440 : 300 } ?? 110
                    return CGRect(origin: pile.position, size: CGSize(width: 360, height: height)).contains(location)
                }
                if let pile = hits.max(by: { $0.layer < $1.layer }) { board.put(id, in: pile.id) }
            }
            for id in positions.keys { board.raise(id) }
        }
    }

    private func addCards(_ cards: [LibraryCard], at point: CGPoint?) {
        guard !cards.isEmpty, let board, board.sourceFolder == nil else { return }
        update { b in
            for card in cards where !b.pins.contains(where: { $0.path == card.path }) {
                let pin = BoardPin(uid: KasterFrontmatter.value("uid", in: card.content), path: card.path, position: point ?? b.nextPosition)
                b.pins.append(pin); b.raise(pin.id)
            }
        }
        workspace.status = cards.count == 1 ? "Added “\(cards[0].title)” to the board." : "Added \(cards.count) cards to the board."
    }

    /// Changes this board (and remembers the old boards for Undo).
    private func update(record: Bool = true, _ change: (inout NamedBoard) -> Void) {
        let before = workspace.boards
        var changed = false
        workspace.updateBoards { boards in
            guard let i = boards.firstIndex(where: { $0.id == boardID }) else { return }
            let old = boards[i]
            change(&boards[i])
            changed = boards[i] != old
        }
        if changed && record {
            undoStack.append(before)
            if undoStack.count > 60 { undoStack.removeFirst() }
            redoStack = []
        }
    }

    private func undo(redo: Bool) {
        guard let target = redo ? redoStack.popLast() : undoStack.popLast() else { return }
        let current = workspace.boards
        workspace.updateBoards("undo") { $0 = target }
        if redo { undoStack.append(current) } else { redoStack.append(current) }
    }

    /// A folder board (and stacks linked to folders) follow the library as cards come and go.
    private func syncFolders() {
        guard let board else { return }
        guard board.sourceFolder != nil || board.piles.contains(where: { ($0.folders ?? []).isEmpty == false }) else { return }
        let index = library.index, cards = library.snapshot.cards
        guard !index.cards.isEmpty else { return }
        update(record: false) { b in
            if b.sourceFolder != nil { b.syncFolder(with: index) }
            ManuscriptBoards.syncLinkedFolders(&b, cards: cards, index: index)
        }
    }

    private func askNewStack(with ids: [UUID]) {
        prompt = PadNamePrompt(title: "New Stack", message: ids.isEmpty ? "An empty stack to drop cards on." : "The chosen cards go in it, in board order.", action: "Create") { name in
            update { b in
                if ids.isEmpty { b.piles.append(BoardPile(title: name, position: b.nextPosition)); b.freeform = true }
                else { b.stack(pins: ids.filter { id in b.pins.contains { $0.id == id } }, titled: name) }
            }
            chosen = []
        }
    }

    private func askNewGroup() {
        let ids = chosen
        prompt = PadNamePrompt(title: "New Group", message: "A labelled area: moving it moves what's inside.", action: "Create") { name in
            update { b in
                let rects = itemFrames(b).filter { ids.contains($0.id) }.map(\.rect)
                let frame = rects.isEmpty ? CGRect(origin: b.nextPosition, size: CGSize(width: 800, height: 600))
                    : rects.reduce(rects[0]) { $0.union($1) }.insetBy(dx: -30, dy: -60)
                b.groups.append(BoardGroup(title: name, frame: CGRect(x: max(0, frame.minX), y: max(0, frame.minY), width: frame.width, height: frame.height)))
            }
            chosen = []
        }
    }

    private func askRenameGroup(_ group: BoardGroup) {
        prompt = PadNamePrompt(title: "Rename Group", message: "", initial: group.title, action: "Rename") { name in
            update { b in if let i = b.groups.firstIndex(where: { $0.id == group.id }) { b.groups[i].title = name } }
        }
    }

    private func askRenameStack(_ pile: BoardPile) {
        prompt = PadNamePrompt(title: "Rename Stack", message: "", initial: pile.title, action: "Rename") { name in
            update { b in if let i = b.piles.firstIndex(where: { $0.id == pile.id }) { b.piles[i].title = name } }
        }
    }

    private func askLinkLabel(_ link: BoardLink) {
        prompt = PadNamePrompt(title: "Label the Line", message: "Leave it empty for no label.", initial: link.label ?? "", action: "OK") { label in
            update { b in if let i = b.links.firstIndex(where: { $0.id == link.id }) { b.links[i].label = label.isEmpty ? nil : label } }
        }
    }

    private func commitSheet(_ board: NamedBoard) -> some View {
        NavigationStack {
            List(Array(board.readingOrder.enumerated()), id: \.element.id) { item in
                Text("\(item.offset + 1).  \(item.element.card(in: library.index)?.title ?? item.element.path)")
            }
            .navigationTitle("Commit Reading Order").navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .top) {
                Text("Rows read left to right, from top to bottom. Cards in a stack stay together.").font(.footnote).foregroundStyle(.secondary).padding()
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { committing = false } }
                ToolbarItem(placement: .confirmationAction) { Button("Commit Order") { update { $0.pins = $0.readingOrder }; committing = false } }
            }
        }
    }

    // MARK: The Pencil drawing (kept beside the board, never in the Mac's board file)

    private var drawingURL: URL? {
        workspace.root?.appendingPathComponent(".kaster-board-drawings", isDirectory: true).appendingPathComponent(boardID.uuidString + ".drawing")
    }

    private func loadDrawing() {
        drawingData = drawingURL.flatMap { try? Data(contentsOf: $0) } ?? Data()
    }

    private func saveDrawing(_ data: Data) {
        guard let url = drawingURL, data != drawingData else { return }
        let previous = drawingData
        drawingData = data
        var steps: [VaultChange.Step] = []
        let folder = url.deletingLastPathComponent()
        if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
        steps.append(FileManager.default.fileExists(atPath: url.path) ? .update(url.path, from: previous, to: data) : .write(url.path, data))
        do { try workspace.changes.apply(VaultChange(summary: "Draw on the board", steps: steps)) }
        catch { workspace.status = "Couldn't save the drawing: \(error.localizedDescription)" }
    }
}

/// One card on a board: its title, then the card drawn as it prints, with its colour label.
struct PadBoardCardFace: View {
    let card: LibraryCard?
    let missing: String
    @ObservedObject var images: PadBoardImages
    let index: LibraryIndex
    let width: CGFloat

    var body: some View {
        if let card {
            let portrait = PadCardSession.isPortrait(card.content)
            VStack(alignment: .leading, spacing: 0) {
                Text(card.title).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                    .padding(.horizontal, 10).padding(.vertical, 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Divider()
                ZStack {
                    Color.white
                    if let image = images.images[card.path] { Image(uiImage: image).resizable().scaledToFit() }
                    else if images.drawing.contains(card.path) { ProgressView() }
                    else { Text(NotePreview.text(card.content)).font(.caption).foregroundStyle(.secondary).padding(10) }
                }
                .frame(width: width, height: width * (portrait ? 5.0 / 3.0 : 3.0 / 5.0))
            }
            .frame(width: width)
            .foregroundStyle(.black)
            .background(Color.white)
            .overlay(alignment: .top) {
                if let label = CardLabel.of(card.content) { Rectangle().fill(label.color.opacity(0.9)).frame(height: 5).allowsHitTesting(false) }
            }
            .onAppear { images.need(card, index: index) }
            .onChange(of: card.content) { _, _ in images.need(card, index: index) }
        } else {
            Text("Missing card · " + missing).font(.caption).frame(width: width, height: 110).background(.regularMaterial)
        }
    }
}

/// Adding cards to a board, or taking them off.
struct PadBoardCardPicker: View {
    @ObservedObject var library: LibraryStore
    let board: NamedBoard
    let change: ((inout NamedBoard) -> Void) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List(matches) { card in
                let pin = board.pins.first { $0.card(in: library.index)?.path == card.path }
                Button {
                    change { b in
                        if let pin { b.pins.removeAll { $0.id == pin.id }; b.pruneLinks() }
                        else {
                            let entry = BoardPin(uid: KasterFrontmatter.value("uid", in: card.content), path: card.path, position: b.nextPosition)
                            b.pins.append(entry); b.raise(entry.id)
                        }
                    }
                } label: {
                    HStack {
                        if let id = card.cardID { Text(id).monospacedDigit().foregroundStyle(.secondary) }
                        Text(card.title).foregroundStyle(.primary)
                        Spacer()
                        Image(systemName: pin == nil ? "plus.circle" : "checkmark.circle.fill").foregroundStyle(pin == nil ? Color.secondary : Color.accentColor)
                    }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find cards")
            .navigationTitle("Cards on “\(board.name)”").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private var matches: [LibraryCard] {
        let q = query.trimmingCharacters(in: .whitespaces)
        let list = q.isEmpty ? library.snapshot.cards : library.index.search(q)
        return Array(list.sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }.prefix(400))
    }
}
