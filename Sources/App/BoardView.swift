import SwiftUI

struct BoardView: View {
    let root: URL
    @ObservedObject var library: LibraryStore
    let settings: BoardPrintSettings
    @Binding var selection: UUID?
    var embedded = false
    var expand: (() -> Void)? = nil
    let open: (URL) -> Void
    @AppStorage("kasterBoardZoom") private var zoom = 1.0
    @State private var boards: [NamedBoard] = []
    @State private var selectedPin: UUID?
    /// Cards chosen together (⌘- or Shift-click) to stack.
    @State private var chosenPins: Set<UUID> = []
    /// Stacks shown as their ordered list (the other side of a stack), to read and reorder.
    @State private var listedStacks: Set<UUID> = []
    @State private var adding = false
    @State private var naming: NamePrompt?
    @State private var name = ""
    @State private var search = ""
    @State private var committing = false
    @State private var deleting: NamedBoard?
    @State private var tree = false
    @State private var error = ""
    @State private var notice = ""
    @State private var dragging: UUID?
    @State private var offset = CGSize.zero
    // The canvas (as in Obsidian Canvas): where it's panned to, and what's being dragged.
    @State private var pan = CGSize.zero
    @State private var panStart: CGSize?
    @State private var canvasSize = CGSize.zero
    /// A group being moved, with the cards and stacks inside it.
    @State private var groupMembers: Set<UUID> = []
    @State private var resizing: UUID?
    /// A line being drawn from a card or stack to the pointer (in canvas coordinates).
    @State private var connecting: (from: UUID, to: CGPoint)?
    @State private var hovered: UUID?
    /// Card drawings: kept, refreshed when typing pauses, or with Refresh (⌘R). See BoardImages.
    @StateObject private var images = BoardImages()

    private enum NamePrompt: String, Identifiable { case board = "New Board", pile = "New Stack", group = "New Group"; var id: Self { self } }
    private var inPane: Bool { embedded || expand != nil }
    private var board: NamedBoard? { shown.first { $0.id == selection } }
    /// Every board except folder boards whose folder no longer exists.
    @State private var shown: [NamedBoard] = []
    /// Zoom: the canvas goes from far out (30%) to close up (300%).
    private var scale: CGFloat { BoardZoom.clamped(zoom) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Picker("Board", selection: $selection) {
                    if shown.isEmpty { Text("Boards").tag(Optional<UUID>.none) }
                    ForEach(shown) { Text($0.name).tag(Optional($0.id)) }
                }.labelsHidden().accessibilityLabel("Choose board")
                Menu {
                    Button("New Board…") { prompt(.board) }
                    Button("Delete Board…", role: .destructive) { deleting = board }.disabled(board == nil)
                    if let board {
                        Divider()
                        Button("New Stack…") { prompt(.pile) }
                        Button("New Group…") { prompt(.group) }
                        Toggle("Snap to grid", isOn: Binding(get: { board.snap }, set: { value in update { $0.snap = value } }))
                        Button("Commit Reading Order…") { committing = true }.disabled(!board.freeform || board.pins.isEmpty)
                    }
                } label: { Image(systemName: "ellipsis.circle") }.fixedSize().help("Board actions")
                Spacer(minLength: 2)
                if let expand { Button(action: expand) { Image(systemName: "arrow.up.left.and.arrow.down.right") }.help("Expand board") }
            }
            if let board {
                Picker("Board view", selection: Binding(get: { tree ? "tree" : board.freeform ? "free" : "ordered" }, set: { value in
                    tree = value == "tree"
                    if !tree { update { $0.freeform = value == "free" } }
                })) {
                    Text("Ordered").tag("ordered"); Text("Freeform").tag("free"); Text("Tree").tag("tree")
                }.labelsHidden().pickerStyle(.segmented)
                HStack(spacing: 4) {
                    if let folder = board.sourceFolder {
                        Label(folder, systemImage: "folder").lineLimit(1).help("Cards in this folder and its subfolders appear automatically")
                    } else { Button("Add / Remove…") { adding = true }.popover(isPresented: $adding) { cardPicker } }
                    Spacer(minLength: 0)
                    Button { images.refreshNow() } label: {
                        Label(images.stale.isEmpty ? "Refresh" : "Refresh (\(images.stale.count))", systemImage: "arrow.clockwise")
                    }
                    .keyboardShortcut("r", modifiers: .command)
                    .help(images.stale.isEmpty ? "Cards are up to date (⌘R)" : "Redraw the \(images.stale.count) changed card\(images.stale.count == 1 ? "" : "s") now (⌘R)")
                    Button { adjustZoom(-1) } label: { Image(systemName: "minus.magnifyingglass") }.help("Zoom out (⌘−)")
                    Button(EditorTextScale.label(zoom)) { adjustZoom(0) }.buttonStyle(.plain).help("Actual size (⌘0)")
                    Button { adjustZoom(1) } label: { Image(systemName: "plus.magnifyingglass") }.help("Zoom in (⌘+)")
                }.controlSize(.small)
                if tree {
                    CardTreeView(library: library, boardCards: board.pins.compactMap { $0.card(in: library.index) }
                        .filter { library.index.mode(of: $0) == .zettel }, scale: scale, open: openCard)
                } else if board.freeform { canvas(board) }
                else { ordered(board) }
            } else {
                Spacer()
                Button("Create a Board…") { prompt(.board) }.frame(maxWidth: .infinity)
                Spacer()
            }
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            if !notice.isEmpty {
                Text(notice).font(.caption).foregroundStyle(.secondary)
                    .task(id: notice) { try? await Task.sleep(nanoseconds: 4_000_000_000); notice = "" }
            }
        }.padding(inPane ? 6 : 14)
        .frame(minWidth: inPane ? nil : 500, maxWidth: .infinity, minHeight: inPane ? nil : 340, maxHeight: .infinity)
        // A folder dragged in (from the sidebar or Finder) becomes a stack of its cards; cards join the board.
        .dropDestination(for: URL.self) { urls, _ in dropFiles(urls) }
        .background(BoardZoomKeys(embedded: inPane, change: adjustZoom))
        .onAppear {
            library.watch(folder: root.path)
            if !library.loading && library.loadedFolder != root.resolvingSymlinksInPath().standardizedFileURL.path { library.scan(folder: root.path) }
            load()
            images.update(index: library.index, settings: settings)
            images.appear()
        }
        .onDisappear { images.disappear() }
        // A save doesn't redraw the board: changed cards are marked and redrawn when typing pauses.
        .onChange(of: library.generation) { _ in load(); images.update(index: library.index, settings: settings) }
        .onChange(of: settings) { _ in images.update(index: library.index, settings: settings) }
        .onChange(of: selection) { _ in selectedPin = nil; chosenPins = []; dragging = nil; tree = false; load() }
        .sheet(item: $naming) { kind in
            VStack(alignment: .leading) {
                Text(kind.rawValue).font(.headline)
                TextField(kind == .board ? "Board name" : kind == .group ? "Group name" : "Stack name", text: $name)
                HStack { Button("Cancel") { naming = nil }; Spacer()
                    Button("Create") { create(kind) }.keyboardShortcut(.defaultAction).disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }.padding().frame(width: 300)
        }
        .alert(item: $deleting) { target in
            Alert(title: Text("Delete “\(target.name)”?"), message: Text("This removes the board and its stacks. The cards stay in your library."),
                  primaryButton: .destructive(Text("Delete Board")) {
                      if save(boards.filter { $0.id != target.id }) { selection = shown.first?.id }
                  }, secondaryButton: .cancel())
        }
        .sheet(isPresented: $committing) {
            VStack(alignment: .leading) {
                Text("Commit reading order").font(.headline)
                Text("Rows read left to right, from top to bottom. Cards in a stack stay together.")
                List(Array((board?.readingOrder ?? []).enumerated()), id: \.element.id) { item in
                    Text("\(item.offset + 1).  \(item.element.card(in: library.index)?.title ?? item.element.path)")
                }
                HStack { Button("Cancel") { committing = false }; Spacer()
                    Button("Commit Order") { update { $0.pins = $0.readingOrder }; committing = false }
                }
            }.padding().frame(width: 400, height: 360)
        }
    }

    private func adjustZoom(_ direction: Int) {
        zoom = direction == 0 ? 1 : Double(BoardZoom.clamped(direction > 0 ? zoom * 1.2 : zoom / 1.2))
    }
    private func openCard(_ url: URL) { open(url) }

    private var cardPicker: some View {
        VStack {
            TextField("Find a card", text: $search)
            List(library.index.cards.filter { LibrarySearch.matches($0, query: search) }) { card in
                let pin = board?.pins.first { $0.card(in: library.index)?.path == card.path }
                Button {
                    update { b in
                        if let pin { b.pins.removeAll { $0.id == pin.id } }
                        else {
                            let entry = BoardPin(uid: KasterFrontmatter.value("uid", in: card.content), path: card.path,
                                                 position: nextPosition(b))
                            b.pins.append(entry); b.raise(entry.id)
                        }
                    }
                } label: {
                    HStack {
                        Text(card.title); Spacer()
                        Image(systemName: pin == nil ? "plus.circle" : "minus.circle")
                    }.contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel("\(pin == nil ? "Add" : "Remove") \(card.title)")
            }
            Button("Done") { adding = false }
        }.padding().frame(width: 340, height: 360)
    }

    private func nextPosition(_ b: NamedBoard) -> CGPoint {
        let i = b.pins.filter { $0.pileID == nil }.count + b.piles.count
        return CGPoint(x: 20 + i % 2 * 400, y: 20 + i / 2 * 325)
    }
    private func select(_ id: UUID) {
        selectedPin = id
        update { $0.raise(id) }
    }

    /// A click chooses a card; ⌘- or Shift-click adds it to (or takes it from) the cards chosen
    /// together, ready to stack (right-click ▸ Stack Together).
    private func tap(_ id: UUID) {
        let flags = NSEvent.modifierFlags
        if flags.contains(.command) || flags.contains(.shift) {
            if chosenPins.contains(id) { chosenPins.remove(id) } else { chosenPins.insert(id) }
            if let current = selectedPin, !chosenPins.isEmpty, current != id, !chosenPins.contains(current), flags.contains(.shift) || flags.contains(.command) {
                chosenPins.insert(current)
            }
        } else {
            chosenPins = [id]
        }
        select(id)
    }

    @ViewBuilder private func face(_ pin: BoardPin, on b: NamedBoard) -> some View {
        Group {
            if let card = pin.card(in: library.index) {
                BoardCardFace(card: card, images: images, settings: settings, scale: scale)
                    .onTapGesture(count: 2) { openCard(card.url) }
            } else { Text("Missing card · " + pin.path).frame(width: 225 * scale, height: 110 * scale).background(.regularMaterial) }
        }
        // A crisp edge, like a card on a desk. (A blurred shadow here read as a glow around every card.)
        .overlay {
            let marked = selectedPin == pin.id || (chosenPins.count > 1 && chosenPins.contains(pin.id))
            Rectangle().strokeBorder(marked ? Color.accentColor : Color.black.opacity(0.18), lineWidth: marked ? 2 : 0.75).allowsHitTesting(false)
        }
        .contentShape(Rectangle())
        .simultaneousGesture(TapGesture().onEnded { tap(pin.id) })
        .contextMenu {
            if chosenPins.count > 1 && chosenPins.contains(pin.id) {
                Button("Stack Together (\(chosenPins.count) cards)…") { prompt(.pile) }
                if b.freeform { Button("Group Together (\(chosenPins.count))…") { prompt(.group) } }
            } else {
                Button("New Stack with This Card…") { selectedPin = pin.id; chosenPins = [pin.id]; prompt(.pile) }
            }
            if !b.piles.isEmpty {
                Menu("Move to Stack") {
                    ForEach(b.piles) { pile in Button(pile.title) { update { $0.put(pin.id, in: pile.id); $0.freeform = true } } }
                }
            }
            if pin.pileID != nil { Button("Take Out of Stack") { update { $0.put(pin.id, in: nil) } } }
            if b.sourceFolder == nil { Button("Remove from Board") { update { $0.pins.removeAll { $0.id == pin.id } } } }
        }
    }

    private func ordered(_ b: NamedBoard) -> some View {
        GeometryReader { geometry in
            ScrollView([.horizontal, .vertical]) {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 360 * scale), alignment: .top)], spacing: 16) {
                    ForEach(b.pins) { pin in
                        VStack(alignment: .leading, spacing: 3) {
                            if let group = b.piles.first(where: { $0.id == pin.pileID }) { Text(group.title).font(.caption.bold()) }
                            face(pin, on: b)
                        }.draggable(pin.id.uuidString)
                        .dropDestination(for: String.self) { items, _ in drop(items, before: pin.id) }
                    }
                    if !b.pins.isEmpty {
                        Text("Drop at end").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 55)
                            .dropDestination(for: String.self) { items, _ in drop(items, before: nil) }
                    }
                }.padding(8).frame(width: max(geometry.size.width, 360 * scale + 16))
            }
        }
    }

    private func drop(_ items: [String], before target: UUID?) -> Bool {
        guard let raw = items.first, let id = UUID(uuidString: raw), board?.pins.contains(where: { $0.id == id }) == true else { return false }
        update { $0.move(id, before: target) }; return true
    }

    private func pileView(_ pile: BoardPile, on b: NamedBoard) -> some View {
        let members = b.members(of: pile.id)
        let top = b.topCard(in: pile.id)
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(pile.title).font(.system(size: 17 * scale, weight: .semibold)).lineLimit(2)
                Spacer()
                if let top, let i = members.firstIndex(where: { $0.id == top.id }) {
                    Button { select(members[(i + members.count - 1) % members.count].id) } label: { Image(systemName: "chevron.left") }.disabled(members.count < 2)
                    Text("\(i + 1)/\(members.count)").monospacedDigit()
                    Button { select(members[(i + 1) % members.count].id) } label: { Image(systemName: "chevron.right") }.disabled(members.count < 2)
                }
                Button {
                    withAnimation(KasterMotion.fold) { if listedStacks.contains(pile.id) { listedStacks.remove(pile.id) } else { listedStacks.insert(pile.id) } }
                } label: { Image(systemName: listedStacks.contains(pile.id) ? "list.bullet.circle.fill" : "list.bullet") }
                    .buttonStyle(.borderless)
                    .help(listedStacks.contains(pile.id) ? "Hide the stack's order" : "Show the stack in order, to reorder its cards")
            }.padding(6).background(.regularMaterial)
            .contextMenu { stackMenu(pile, on: b) }
            if listedStacks.contains(pile.id) { stackOrder(pile, members: members, top: top) }
            if let top { face(top, on: b).id(top.id) }
            else { Text("Drop cards here").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 68 * scale) }
        }.frame(width: 360 * scale).background(.thinMaterial)
    }

    // MARK: The canvas (freeform), as in Obsidian Canvas

    /// Drag the background (or scroll) to move around, pinch or ⌘-scroll to zoom; drag cards and
    /// stacks; groups hold what's inside them; drag from a card's ⊕ to another to connect them.
    private func canvas(_ b: NamedBoard) -> some View {
        GeometryReader { geometry in
            ZStack(alignment: .topLeading) {
                Color.secondary.opacity(0.08).contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 2).onChanged { value in
                        if panStart == nil { panStart = pan }
                        let start = panStart ?? pan
                        pan = CGSize(width: start.width + value.translation.width, height: start.height + value.translation.height)
                    }.onEnded { _ in panStart = nil })
                    .onTapGesture { selectedPin = nil; chosenPins = [] }
                ForEach(b.groups) { group in groupView(group, on: b) }
                linkLines(b).allowsHitTesting(false)
                ForEach(b.links) { link in linkHandle(link, on: b) }
                ForEach(b.pins.filter { $0.pileID == nil }) { pin in
                    face(pin, on: b).gesture(moveGesture(pin.id, from: pin.position, on: b))
                        .overlay(alignment: .trailing) { connectHandle(pin.id, on: b) }
                        .onHover { inside in hovered = inside ? pin.id : (hovered == pin.id ? nil : hovered) }
                        .offset(pointOffset(pin.id, pin.position)).zIndex(dragging == pin.id ? .infinity : Double(pin.layer ?? 0))
                }
                ForEach(b.piles) { pile in
                    pileView(pile, on: b).gesture(moveGesture(pile.id, from: pile.position, on: b))
                        .overlay(alignment: .trailing) { connectHandle(pile.id, on: b) }
                        .onHover { inside in hovered = inside ? pile.id : (hovered == pile.id ? nil : hovered) }
                        .offset(pointOffset(pile.id, pile.position)).zIndex(dragging == pile.id ? .infinity : Double(pile.layer))
                }
                if let connecting, let from = liveRect(connecting.from, on: b) {
                    Path { path in
                        path.move(to: CGPoint(x: from.maxX, y: from.midY)); path.addLine(to: connecting.to)
                    }
                    .stroke(Color.accentColor, style: StrokeStyle(lineWidth: 2, dash: [6, 4])).allowsHitTesting(false).zIndex(.infinity)
                }
            }
            .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
            .clipped()
            .coordinateSpace(name: "boardCanvas")
            .background(CanvasScrollZoom(pan: $pan, zoom: $zoom))
            .onAppear { canvasSize = geometry.size }
            .onChange(of: geometry.size) { canvasSize = $0 }
            .overlay(alignment: .bottomTrailing) {
                if pan != .zero {
                    Button { withAnimation(KasterMotion.pane) { pan = .zero } } label: { Label("Back to Start", systemImage: "scope") }
                        .controlSize(.small).padding(10).help("Move back to the top-left of the board")
                }
            }
        }
    }

    /// A board point (unscaled) from a point on the canvas.
    private func boardPoint(_ point: CGPoint) -> CGPoint {
        CGPoint(x: (point.x - pan.width) / scale, y: (point.y - pan.height) / scale)
    }

    /// The size a card or stack takes on the board (unscaled).
    private func itemRect(_ id: UUID, on b: NamedBoard) -> CGRect? {
        if let pin = b.pins.first(where: { $0.id == id && $0.pileID == nil }) {
            let portrait = pin.card(in: library.index).map { settings.isPortrait($0) } ?? false
            return CGRect(origin: pin.position, size: portrait ? CGSize(width: 216, height: 395) : CGSize(width: 360, height: 250))
        }
        if let pile = b.piles.first(where: { $0.id == id }) {
            let top = b.topCard(in: pile.id)?.card(in: library.index)
            return CGRect(origin: pile.position, size: CGSize(width: 360, height: top.map { settings.isPortrait($0) ? 440 : 300 } ?? 100))
        }
        return nil
    }

    /// Where a card or stack is drawn right now, on the canvas (moving with a drag).
    private func liveRect(_ id: UUID, on b: NamedBoard) -> CGRect? {
        guard let rect = itemRect(id, on: b) else { return nil }
        let shift = (dragging == id || groupMembers.contains(id)) ? offset : .zero
        return CGRect(x: rect.minX * scale + pan.width + shift.width, y: rect.minY * scale + pan.height + shift.height,
                      width: rect.width * scale, height: rect.height * scale)
    }

    private func pointOffset(_ id: UUID, _ point: CGPoint) -> CGSize {
        let moving = dragging == id || groupMembers.contains(id)
        return CGSize(width: point.x * scale + pan.width + (moving ? offset.width : 0), height: point.y * scale + pan.height + (moving ? offset.height : 0))
    }

    // Groups

    private func groupView(_ group: BoardGroup, on b: NamedBoard) -> some View {
        let moving = dragging == group.id
        let size = CGSize(width: max(160, group.frame.width * scale + (resizing == group.id ? offset.width : 0)),
                          height: max(100, group.frame.height * scale + (resizing == group.id ? offset.height : 0)))
        return ZStack(alignment: .topLeading) {
            RoundedRectangle(cornerRadius: 10).fill(Color.accentColor.opacity(0.05))
                .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.accentColor.opacity(0.35), lineWidth: 1.5))
                .allowsHitTesting(false)
            Text(group.title).font(.system(size: 15 * scale, weight: .semibold)).foregroundStyle(.secondary)
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(RoundedRectangle(cornerRadius: 6).fill(Color.accentColor.opacity(0.12)))
                .padding(8)
                .contentShape(Rectangle())
                .gesture(DragGesture(coordinateSpace: .named("boardCanvas")).onChanged { value in
                    if dragging != group.id { dragging = group.id; groupMembers = b.members(ofGroup: group.id) }
                    offset = value.translation
                }.onEnded { value in
                    let delta = CGSize(width: value.translation.width / scale, height: value.translation.height / scale)
                    update { $0.moveGroup(group.id, by: delta) }
                    dragging = nil; groupMembers = []; offset = .zero
                })
                .onTapGesture(count: 2) { renameGroup(group) }
                .contextMenu {
                    Button("Rename Group…") { renameGroup(group) }
                    Button("Delete Group (Cards Stay)", role: .destructive) { update { $0.groups.removeAll { $0.id == group.id } } }
                }
                .help("Drag to move the group and what's in it. Double-click to rename.")
            Image(systemName: "arrow.up.left.and.arrow.down.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(.tertiary)
                .frame(width: 22, height: 22).contentShape(Rectangle())
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
                .gesture(DragGesture(coordinateSpace: .named("boardCanvas")).onChanged { value in
                    resizing = group.id; offset = value.translation
                }.onEnded { value in
                    update { board in
                        guard let i = board.groups.firstIndex(where: { $0.id == group.id }) else { return }
                        board.groups[i].frame.size = CGSize(width: max(160, group.frame.width + value.translation.width / scale),
                                                            height: max(100, group.frame.height + value.translation.height / scale))
                    }
                    resizing = nil; offset = .zero
                })
                .help("Drag to resize the group")
        }
        .frame(width: size.width, height: size.height)
        .offset(x: group.frame.minX * scale + pan.width + (moving ? offset.width : 0), y: group.frame.minY * scale + pan.height + (moving ? offset.height : 0))
        .zIndex(-1000)
    }

    private func renameGroup(_ group: BoardGroup) {
        guard let title = askText("Rename Group", initial: group.title) else { return }
        update { board in if let i = board.groups.firstIndex(where: { $0.id == group.id }) { board.groups[i].title = title } }
    }

    private func askText(_ title: String, initial: String, placeholder: String = "") -> String? {
        let alert = NSAlert()
        alert.messageText = title
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        field.stringValue = initial; field.placeholderString = placeholder
        alert.accessoryView = field
        alert.addButton(withTitle: "OK"); alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        return field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // Lines between cards

    /// Where a line leaves a box, heading toward a point.
    private func edge(of rect: CGRect, toward point: CGPoint) -> CGPoint {
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let dx = point.x - center.x, dy = point.y - center.y
        guard dx != 0 || dy != 0 else { return center }
        let t = min(dx == 0 ? .infinity : (rect.width / 2) / abs(dx), dy == 0 ? .infinity : (rect.height / 2) / abs(dy))
        return CGPoint(x: center.x + dx * t, y: center.y + dy * t)
    }

    private func linkEnds(_ link: BoardLink, on b: NamedBoard) -> (CGPoint, CGPoint)? {
        guard let from = liveRect(link.from, on: b), let to = liveRect(link.to, on: b) else { return nil }
        return (edge(of: from, toward: CGPoint(x: to.midX, y: to.midY)), edge(of: to, toward: CGPoint(x: from.midX, y: from.midY)))
    }

    private func linkLines(_ b: NamedBoard) -> some View {
        Canvas { context, _ in
            for link in b.links {
                guard let (start, end) = linkEnds(link, on: b) else { continue }
                var path = Path()
                path.move(to: start); path.addLine(to: end)
                context.stroke(path, with: .color(Color.primary.opacity(0.55)), lineWidth: 2)
                // An arrowhead at the far end.
                let angle = atan2(end.y - start.y, end.x - start.x), size: CGFloat = 10
                var head = Path()
                head.move(to: end)
                head.addLine(to: CGPoint(x: end.x - size * cos(angle - .pi / 7), y: end.y - size * sin(angle - .pi / 7)))
                head.addLine(to: CGPoint(x: end.x - size * cos(angle + .pi / 7), y: end.y - size * sin(angle + .pi / 7)))
                head.closeSubpath()
                context.fill(head, with: .color(Color.primary.opacity(0.65)))
            }
        }
    }

    /// The line's middle: its label (if any), and a handle to label or delete it.
    @ViewBuilder private func linkHandle(_ link: BoardLink, on b: NamedBoard) -> some View {
        if let (start, end) = linkEnds(link, on: b) {
            let middle = CGPoint(x: (start.x + end.x) / 2, y: (start.y + end.y) / 2)
            Group {
                if let label = link.label, !label.isEmpty {
                    Text(label).font(.system(size: 12 * scale)).padding(.horizontal, 7).padding(.vertical, 3)
                        .background(Capsule().fill(.regularMaterial))
                } else {
                    Circle().fill(Color.secondary.opacity(0.8)).frame(width: 9, height: 9).padding(6)
                }
            }
            .contentShape(Rectangle())
            .fixedSize()
            .alignmentGuide(.leading) { $0.width / 2 }.alignmentGuide(.top) { $0.height / 2 }
            .offset(x: middle.x, y: middle.y)
            .onTapGesture(count: 2) { labelLink(link) }
            .contextMenu {
                Button("Label…") { labelLink(link) }
                Button("Delete Line", role: .destructive) { update { $0.links.removeAll { $0.id == link.id } } }
            }
            .help("Double-click to label this line; right-click to delete it")
            .zIndex(5000)
        }
    }

    private func labelLink(_ link: BoardLink) {
        guard let label = askText("Label the Line", initial: link.label ?? "", placeholder: "Label (optional)") else { return }
        update { board in if let i = board.links.firstIndex(where: { $0.id == link.id }) { board.links[i].label = label.isEmpty ? nil : label } }
    }

    /// ⊕ at a card's edge (on hover or when chosen): drag it to another card or stack to connect them.
    @ViewBuilder private func connectHandle(_ id: UUID, on b: NamedBoard) -> some View {
        if hovered == id || selectedPin == id || connecting?.from == id {
            Image(systemName: "plus.circle.fill").font(.system(size: 18)).foregroundStyle(Color.accentColor)
                .background(Circle().fill(.background))
                .offset(x: 9)
                .gesture(DragGesture(coordinateSpace: .named("boardCanvas")).onChanged { value in
                    connecting = (id, value.location)
                }.onEnded { value in
                    let point = boardPoint(value.location)
                    let target = b.placed.filter { $0.id != id }.compactMap { item in itemRect(item.id, on: b).map { (item.id, $0) } }
                        .last { $0.1.contains(point) }?.0
                    if let target { update { $0.connect(id, target) } }
                    connecting = nil
                })
                .help("Drag to another card or stack to connect them")
        }
    }

    private func moveGesture(_ id: UUID, from start: CGPoint, on b: NamedBoard) -> some Gesture {
        DragGesture(coordinateSpace: .named("boardCanvas")).onChanged { value in
            dragging = id; offset = value.translation
        }.onEnded { value in
            func placed(_ n: CGFloat) -> CGFloat { max(0, b.snap ? (n / 20).rounded() * 20 : n) }
            let point = CGPoint(x: placed(start.x + value.translation.width / scale), y: placed(start.y + value.translation.height / scale))
            update { board in
                if let i = board.piles.firstIndex(where: { $0.id == id }) { board.piles[i].position = point }
                else if let i = board.pins.firstIndex(where: { $0.id == id }) {
                    board.pins[i].position = point
                    let location = boardPoint(value.location)
                    let hits = board.piles.filter { pile in
                        let card = board.topCard(in: pile.id)?.card(in: library.index)
                        let height: CGFloat = card.map { settings.isPortrait($0) ? 440 : 300 } ?? 100
                        return CGRect(origin: pile.position, size: CGSize(width: 360, height: height)).contains(location)
                    }
                    if let group = hits.max(by: { $0.layer < $1.layer }) { board.put(id, in: group.id) }
                    selectedPin = id
                }
                board.raise(id)
            }
            dragging = nil; offset = .zero
        }
    }

    private func prompt(_ kind: NamePrompt) { name = ""; naming = kind }

    // MARK: A stack in order (the other side of the same stack)

    /// The stack's cards in order: drag a row onto another to put it before; click to bring it to the top.
    private func stackOrder(_ pile: BoardPile, members: [BoardPin], top: BoardPin?) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(members.enumerated()), id: \.element.id) { index, pin in
                HStack(spacing: 6) {
                    Text("\(index + 1)").font(.caption.monospacedDigit()).foregroundStyle(.secondary).frame(width: 18, alignment: .trailing)
                    Text(pin.card(in: library.index)?.title ?? pin.path).lineLimit(1)
                    Spacer(minLength: 0)
                    Image(systemName: "line.3.horizontal").font(.caption).foregroundStyle(.tertiary)
                }
                .font(.system(size: 12 * scale))
                .padding(.horizontal, 8).padding(.vertical, 4)
                .background(top?.id == pin.id ? Color.accentColor.opacity(0.14) : Color.clear)
                .contentShape(Rectangle())
                .onTapGesture { select(pin.id) }
                .draggable(pin.id.uuidString)
                .dropDestination(for: String.self) { items, _ in reorderStack(pile.id, items, before: pin.id) }
            }
            Text("Drop here to put a card last").font(.caption).foregroundStyle(.tertiary)
                .frame(maxWidth: .infinity, minHeight: 22)
                .dropDestination(for: String.self) { items, _ in reorderStack(pile.id, items, before: nil) }
        }
        .padding(.vertical, 4)
        .background(.regularMaterial.opacity(0.6))
    }

    private func reorderStack(_ stack: UUID, _ items: [String], before target: UUID?) -> Bool {
        guard let raw = items.first, let id = UUID(uuidString: raw) else { return false }
        return update { $0.reorder(id, before: target, inStack: stack) }
    }

    // MARK: A stack's menu: unstack, or send its cards to a manuscript section

    @ViewBuilder private func stackMenu(_ pile: BoardPile, on b: NamedBoard) -> some View {
        let manuscripts = manuscriptOutlines()
        if !manuscripts.isEmpty && b.manuscript == nil {
            Menu("Use in Manuscript") {
                ForEach(manuscripts, id: \.path) { item in
                    Menu(item.title) {
                        if item.sections.isEmpty { Text("Add # or ## headings to this manuscript first") }
                        ForEach(item.sections) { section in
                            Button((section.level == 2 ? "    " : "") + section.title) { send(pile, on: b, to: item, section: section) }
                        }
                    }
                }
            }
            Divider()
        }
        Button("Unstack") { update { $0.unstack(pile.id) } }
    }

    /// Exposition's manuscripts and their sections (read when the menu opens).
    private func manuscriptOutlines() -> [(path: String, title: String, sections: [ManuscriptSection])] {
        let folder = root.resolvingSymlinksInPath().standardizedFileURL.appendingPathComponent(Exposition.directory, isDirectory: true)
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)) ?? []
        return files.filter { $0.pathExtension.lowercased() == "md" }
            .sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
            .compactMap { url in
                guard let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
                return (Exposition.directory + "/" + url.lastPathComponent, url.deletingPathExtension().lastPathComponent, ManuscriptOutline.sections(in: text))
            }
    }

    private func send(_ pile: BoardPile, on b: NamedBoard, to manuscript: (path: String, title: String, sections: [ManuscriptSection]), section: ManuscriptSection) {
        let cards = b.members(of: pile.id).compactMap { $0.card(in: library.index) }
        var next = boards
        let joined = BoardStacks.send(cards, toManuscript: manuscript.path, title: manuscript.title, sections: manuscript.sections, section: section.key, in: &next)
        if save(next) {
            error = ""
            notice = joined == 0 ? "Those cards are already in “\(section.title)”." : "\(joined) card\(joined == 1 ? "" : "s") joined “\(section.title)” in \(manuscript.title)."
        }
    }
    private func create(_ kind: NamePrompt) {
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty else { return }
        if kind == .board {
            let newBoard = NamedBoard(name: title)
            guard save(boards + [newBoard]) else { return }
            selection = newBoard.id
        } else if kind == .group {
            guard let b = board else { return }
            // Around the chosen cards, or in the middle of what you see.
            let chosen = chosenPins.compactMap { itemRect($0, on: b) }
            let frame: CGRect
            if chosen.count > 1, let first = chosen.first {
                frame = chosen.dropFirst().reduce(first) { $0.union($1) }.insetBy(dx: -28, dy: -28).offsetBy(dx: 0, dy: -16)
            } else {
                let middle = boardPoint(CGPoint(x: canvasSize.width / 2, y: canvasSize.height / 2))
                frame = CGRect(x: max(0, middle.x - 350), y: max(0, middle.y - 240), width: 700, height: 480)
            }
            guard update({ $0.groups.append(BoardGroup(title: title, frame: frame)); $0.freeform = true }) else { return }
            chosenPins = []
        } else {
            let together = chosenPins.count > 1 ? Array(chosenPins) : selectedPin.map { [$0] } ?? []
            let saved = update { b in
                if together.isEmpty {
                    let group = BoardPile(title: title, position: nextPosition(b))
                    b.piles.append(group)
                    b.raise(group.id); b.freeform = true
                } else {
                    b.stack(pins: together, titled: title)
                }
            }
            chosenPins = []
            guard saved else { return }
            tree = false
        }
        naming = nil
    }
    private func load() {
        do {
            let read = try BoardFiles.read(BoardFiles.url(root))
            if read != boards { boards = read }
            let available = BoardFiles.available(boards, in: root)
            if available != shown { shown = available }
            if !shown.contains(where: { $0.id == selection }) { selection = shown.first?.id }
            guard !library.loading, library.loadedFolder == root.resolvingSymlinksInPath().standardizedFileURL.path,
                  let i = boards.firstIndex(where: { $0.id == selection && $0.sourceFolder != nil }) else { return }
            var next = boards
            next[i].syncFolder(with: library.index) { pin in
                FileManager.default.fileExists(atPath: root.appendingPathComponent(pin.path + ".md").path)
            }
            if boards != next {
                try BoardFiles.save(next, replacing: boards, at: BoardFiles.url(root))
                boards = next; shown = BoardFiles.available(next, in: root)
            }
            error = ""
        } catch { self.error = error.localizedDescription }
    }
    /// Folders become stacks of their cards on this board (or a new board named after the folder
    /// when none is open, or this one shows a folder by itself); card files are added to the board.
    private func dropFiles(_ urls: [URL]) -> Bool {
        let base = root.resolvingSymlinksInPath().standardizedFileURL
        var next = boards
        var target = board.flatMap { $0.sourceFolder == nil ? $0.id : nil }
        var stacked: [String] = [], added = 0
        for url in urls {
            let file = url.resolvingSymlinksInPath().standardizedFileURL
            guard let path = KasterVault.relativePath(of: file, in: base) else { continue }
            var directory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: file.path, isDirectory: &directory) else { continue }
            if directory.boolValue {
                target = BoardStacks.folderStack(path, cards: library.snapshot.cards, onto: target, in: &next)
                stacked.append(path.isEmpty ? "Notes" : (path as NSString).lastPathComponent)
            } else if let card = library.index.cards.first(where: { $0.path == path }) {
                if target == nil { next.append(NamedBoard(name: "Board")); target = next.last?.id }
                guard let i = next.firstIndex(where: { $0.id == target }),
                      !next[i].pins.contains(where: { $0.card(in: library.index)?.path == card.path }) else { continue }
                let pin = BoardPin(uid: KasterFrontmatter.value("uid", in: card.content), path: card.path, position: nextPosition(next[i]))
                next[i].pins.append(pin); next[i].raise(pin.id); added += 1
            }
        }
        guard (!stacked.isEmpty || added > 0), save(next) else { return false }
        if selection != target { selection = target }
        var parts: [String] = []
        if !stacked.isEmpty { parts.append("Stacked \(stacked.map { "“\($0)”" }.joined(separator: ", "))") }
        if added > 0 { parts.append("added \(added) card\(added == 1 ? "" : "s")") }
        notice = parts.joined(separator: "; ") + "."
        return true
    }

    @discardableResult private func update(_ change: (inout NamedBoard) -> Void) -> Bool {
        guard let i = boards.firstIndex(where: { $0.id == selection }) else { return false }
        var copy = boards; change(&copy[i]); copy[i].pruneLinks(); return save(copy)
    }
    private func save(_ next: [NamedBoard]) -> Bool {
        do {
            try BoardFiles.save(next, replacing: boards, at: BoardFiles.url(root))
            boards = next; shown = BoardFiles.available(next, in: root); error = ""; return true
        }
        catch { self.error = "Could not save this board. \(error.localizedDescription)"; load(); return false }
    }
}


/// The canvas's trackpad and mouse: scroll to move around, pinch or ⌘-scroll to zoom (about the
/// pointer). Only inside the canvas, and only in its window.
struct CanvasScrollZoom: NSViewRepresentable {
    @Binding var pan: CGSize
    @Binding var zoom: Double
    func makeNSView(context: Context) -> Area { Area() }
    func updateNSView(_ view: Area, context: Context) {
        view.onPan = { delta in pan = CGSize(width: pan.width + delta.width, height: pan.height + delta.height) }
        view.onZoom = { factor, point in
            let old = BoardZoom.clamped(zoom)
            let next = BoardZoom.clamped(old * factor)
            guard next != old else { return }
            // Keep the point under the pointer where it is.
            let ratio = next / old
            pan = CGSize(width: point.x - (point.x - pan.width) * ratio, height: point.y - (point.y - pan.height) * ratio)
            zoom = next
        }
    }
    static func dismantleNSView(_ view: Area, coordinator: ()) { view.stop() }

    final class Area: NSView {
        var onPan: ((CGSize) -> Void)?
        var onZoom: ((CGFloat, CGPoint) -> Void)?
        private var monitor: Any?
        override var isFlipped: Bool { true }
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            stop()
            guard window != nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.scrollWheel, .magnify]) { [weak self] event in
                guard let self, let window = self.window, event.window === window else { return event }
                let point = self.convert(event.locationInWindow, from: nil)
                guard self.bounds.contains(point) else { return event }
                if event.type == .magnify {
                    self.onZoom?(1 + event.magnification, point)
                } else if event.modifierFlags.contains(.command) {
                    self.onZoom?(1 + event.scrollingDeltaY * (event.hasPreciseScrollingDeltas ? 0.01 : 0.08), point)
                } else {
                    let factor: CGFloat = event.hasPreciseScrollingDeltas ? 1 : 10
                    self.onPan?(CGSize(width: event.scrollingDeltaX * factor, height: event.scrollingDeltaY * factor))
                }
                return nil
            }
        }
        func stop() { if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil } }
    }
}

enum BoardZoom {
    static func clamped(_ value: Double) -> CGFloat { CGFloat(min(3, max(0.3, value))) }
}
