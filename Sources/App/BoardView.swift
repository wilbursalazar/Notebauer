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
    /// Card drawings: kept, refreshed when typing pauses, or with Refresh (⌘R). See BoardImages.
    @StateObject private var images = BoardImages()

    private enum NamePrompt: String, Identifiable { case board = "New Board", pile = "New Stack"; var id: Self { self } }
    private var inPane: Bool { embedded || expand != nil }
    private var board: NamedBoard? { shown.first { $0.id == selection } }
    /// Every board except folder boards whose folder no longer exists.
    @State private var shown: [NamedBoard] = []
    private var scale: CGFloat { EditorTextScale.clamped(zoom) }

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
                TextField(kind == .board ? "Board name" : "Stack name", text: $name)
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
        zoom = direction == 0 ? 1 : direction > 0 ? EditorTextScale.bigger(zoom) : EditorTextScale.smaller(zoom)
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

    private func canvas(_ b: NamedBoard) -> some View {
        let positions = b.pins.filter { $0.pileID == nil }.map(\.position) + b.piles.map(\.position)
        return ScrollView([.horizontal, .vertical]) {
            ZStack(alignment: .topLeading) {
                ForEach(b.pins.filter { $0.pileID == nil }) { pin in
                    face(pin, on: b).gesture(moveGesture(pin.id, from: pin.position, on: b))
                        .offset(pointOffset(pin.id, pin.position)).zIndex(dragging == pin.id ? .infinity : Double(pin.layer ?? 0))
                }
                ForEach(b.piles) { pile in
                    pileView(pile, on: b).gesture(moveGesture(pile.id, from: pile.position, on: b))
                        .offset(pointOffset(pile.id, pile.position)).zIndex(dragging == pile.id ? .infinity : Double(pile.layer))
                }
            }.frame(width: max(1250, (positions.map(\.x).max() ?? 0) + 700) * scale,
                    height: max(820, (positions.map(\.y).max() ?? 0) + 650) * scale, alignment: .topLeading)
            .coordinateSpace(name: "boardCanvas")
        }.background(Color.secondary.opacity(0.08))
    }
    private func pointOffset(_ id: UUID, _ point: CGPoint) -> CGSize {
        CGSize(width: point.x * scale + (dragging == id ? offset.width : 0), height: point.y * scale + (dragging == id ? offset.height : 0))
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
                    let location = CGPoint(x: value.location.x / scale, y: value.location.y / scale)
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
        var copy = boards; change(&copy[i]); return save(copy)
    }
    private func save(_ next: [NamedBoard]) -> Bool {
        do {
            try BoardFiles.save(next, replacing: boards, at: BoardFiles.url(root))
            boards = next; shown = BoardFiles.available(next, in: root); error = ""; return true
        }
        catch { self.error = "Could not save this board. \(error.localizedDescription)"; load(); return false }
    }
}
