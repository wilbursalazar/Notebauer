import SwiftUI
import UniformTypeIdentifiers

// MARK: The browser (list column)

/// Exposition's manuscripts and folders, browsed like Finder: a folder opens in place, the path
/// above leads back, and the order is yours (Arrange, then drag), saved in each folder's hidden
/// ".kaster-order" file as on the Mac. Manuscripts dropped on a folder move into it.
struct PadExpositionBrowser: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    @ObservedObject var manuscript: Exposition
    @State private var editMode = EditMode.inactive
    @State private var prompt: PadNamePrompt?
    @State private var trashing: URL?
    @State private var target: String?

    private var place: String { workspace.expositionPlace }

    var body: some View {
        let contents = workspace.manuscriptContents(place)
        List {
            if !place.isEmpty { pathBar }
            ForEach(rows(contents), id: \.self) { row in
                if row.hasPrefix("folder:") { folderRow(String(row.dropFirst(7))) }
                else if let card = contents.manuscripts.first(where: { $0.url.lastPathComponent == String(row.dropFirst(5)) }) { manuscriptRow(card) }
            }
            .onMove { from, to in reorder(contents, from, to) }
        }
        .listStyle(.plain)
        .environment(\.editMode, $editMode)
        .onDrop(of: [.text], isTargeted: nil) { providers in dropItems(providers, into: place) }
        .navigationTitle(place.isEmpty ? "Exposition" : (place as NSString).lastPathComponent)
        .overlay {
            if contents.folders.isEmpty && contents.manuscripts.isEmpty {
                ContentUnavailableView("No Manuscripts", systemImage: "doc.text", description: Text("Start one with the New Manuscript button, or make a folder for a book."))
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button(editMode.isEditing ? "Done" : "Arrange") { withAnimation { editMode = editMode.isEditing ? .inactive : .active } }
                Button { askNewFolder() } label: { Image(systemName: "folder.badge.plus") }.help("New Folder")
                Button { workspace.newManuscript(in: place) } label: { Image(systemName: "square.and.pencil") }.help("New Manuscript (⌘N)")
            }
        }
        .background {
            Button("") { goUp() }.keyboardShortcut(.upArrow, modifiers: .command).hidden()
        }
        .namePrompt($prompt)
        .confirmationDialog("Move “\(trashing?.deletingPathExtension().lastPathComponent ?? "")” to the Trash?",
                            isPresented: Binding(get: { trashing != nil }, set: { if !$0 { trashing = nil } }), titleVisibility: .visible) {
            Button("Move to Trash", role: .destructive) { if let trashing { workspace.trashManuscriptItem(trashing) }; trashing = nil }
        } message: {
            if let trashing, (try? trashing.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                let count = Exposition.scan(trashing).files.count
                Text(count == 0 ? "The folder is empty." : "The \(count) manuscript\(count == 1 ? "" : "s") in it go too. You can get them back from Recently Deleted in Files.")
            } else { Text("You can get it back from Recently Deleted in Files.") }
        }
        .animation(PadMotion.list, value: place)
    }

    private func rows(_ contents: (folders: [String], manuscripts: [LibraryCard])) -> [String] {
        contents.folders.map { "folder:" + $0 } + contents.manuscripts.map { "file:" + $0.url.lastPathComponent }
    }

    /// ‹ Exposition / My Book / Part One: each part leads back, and takes dropped manuscripts.
    private var pathBar: some View {
        let parts = place.split(separator: "/").map(String.init)
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                Button(action: goUp) { Image(systemName: "chevron.left").fontWeight(.semibold) }.buttonStyle(.borderless)
                crumb("Exposition", place: "")
                ForEach(parts.indices, id: \.self) { i in
                    Image(systemName: "chevron.compact.right").foregroundStyle(.tertiary)
                    crumb(parts[i], place: parts[...i].joined(separator: "/"), last: i == parts.count - 1)
                }
            }
            .font(.subheadline)
        }
        .listRowSeparator(.hidden)
    }

    private func crumb(_ title: String, place destination: String, last: Bool = false) -> some View {
        Button { if !last { browse(destination) } } label: {
            Text(title).fontWeight(last ? .semibold : .regular).foregroundStyle(last ? .primary : .secondary)
                .padding(.horizontal, 6).padding(.vertical, 3)
                .background(target == "crumb:" + destination ? Color.accentColor.opacity(0.2) : .clear, in: Capsule())
        }
        .buttonStyle(.borderless)
        .onDrop(of: [.text], isTargeted: Binding(get: { target == "crumb:" + destination }, set: { target = $0 ? "crumb:" + destination : nil })) { providers in
            dropItems(providers, into: destination)
        }
    }

    private func folderRow(_ path: String) -> some View {
        let name = (path as NSString).lastPathComponent
        let count = library.manuscripts.filter { $0.path.hasPrefix(Exposition.directory + "/" + path + "/") }.count
        return Button { browse(path) } label: {
            HStack {
                Label(name, systemImage: target == path ? "folder.fill" : "folder").foregroundStyle(.primary)
                Spacer()
                if count > 0 { Text("\(count)").font(.caption).foregroundStyle(.secondary) }
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
            }
            .contentShape(Rectangle())
        }
        .listRowBackground(target == path ? Color.accentColor.opacity(0.18) : nil)
        .draggable(PadDrag.manuscriptText(path, folder: true))
        .onDrop(of: [.text], isTargeted: Binding(get: { target == path }, set: { target = $0 ? path : (target == path ? nil : target) })) { providers in
            dropItems(providers, into: path)
        }
        .contextMenu {
            Button { browse(path) } label: { Label("Open", systemImage: "folder") }
            Divider()
            Button { workspace.newManuscript(in: path) } label: { Label("New Manuscript in \(name)", systemImage: "square.and.pencil") }
            Button { askNewFolder(in: path) } label: { Label("New Folder Inside \(name)…", systemImage: "folder.badge.plus") }
            Button { askRename(workspace.expositionURL(path)) } label: { Label("Rename Folder…", systemImage: "pencil") }
            moveMenu(for: workspace.expositionURL(path), current: (path as NSString).deletingLastPathComponent, itself: path)
            Divider()
            Button(role: .destructive) { trashing = workspace.expositionURL(path) } label: { Label("Move to Trash", systemImage: "trash") }
        }
    }

    private func manuscriptRow(_ card: LibraryCard) -> some View {
        let open = manuscript.file?.standardizedFileURL == card.url.standardizedFileURL
        return Button { _ = manuscript.open(card.url); workspace.detailRequest += 1 } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Image(systemName: "doc.text").foregroundStyle(open ? Color.accentColor : .secondary)
                    Text(card.title).fontWeight(open ? .semibold : .regular).foregroundStyle(.primary).lineLimit(1)
                }
                let preview = NotePreview.text(PadCardRow.readableLinks(card.content))
                if !preview.isEmpty { Text(preview).font(.caption).foregroundStyle(.secondary).lineLimit(2) }
                Text("\(KasterText.wordCount(card.content)) words").font(.caption2).foregroundStyle(.tertiary)
            }
            .padding(.vertical, 2)
            .contentShape(Rectangle())
        }
        .listRowBackground(open ? Color.accentColor.opacity(0.12) : nil)
        .draggable(PadDrag.manuscriptText(card.url.lastPathComponent, folder: false, place: place))
        .contextMenu {
            Button { _ = manuscript.open(card.url) } label: { Label("Open", systemImage: "doc.text") }
            moveMenu(for: card.url, current: place, itself: nil)
            Divider()
            Button { workspace.newManuscript(in: place) } label: { Label("New Manuscript Here", systemImage: "square.and.pencil") }
            Button { askNewFolder() } label: { Label("New Folder Here…", systemImage: "folder.badge.plus") }
            Button { askRename(card.url) } label: { Label("Rename…", systemImage: "pencil") }
            ShareLink(item: card.url) { Label("Share…", systemImage: "square.and.arrow.up") }
            Divider()
            Button(role: .destructive) { trashing = card.url } label: { Label("Move to Trash", systemImage: "trash") }
        }
    }

    @ViewBuilder private func moveMenu(for url: URL?, current: String, itself: String?) -> some View {
        if let url {
            Menu {
                Button("Exposition (top)") { workspace.moveManuscriptItems([url], into: "") }.disabled(current.isEmpty)
                ForEach(library.manuscriptFolders, id: \.self) { folder in
                    let inside = itself.map { folder == $0 || folder.hasPrefix($0 + "/") } ?? false
                    Button(folder) { workspace.moveManuscriptItems([url], into: folder) }.disabled(folder == current || inside)
                }
            } label: { Label("Move to", systemImage: "folder") }
        }
    }

    // MARK: Actions

    private func browse(_ destination: String) {
        withAnimation(PadMotion.pane) { workspace.expositionPlace = destination }
    }

    private func goUp() {
        guard !place.isEmpty else { return }
        browse((place as NSString).deletingLastPathComponent)
    }

    private func reorder(_ contents: (folders: [String], manuscripts: [LibraryCard]), _ from: IndexSet, _ to: Int) {
        var names = contents.folders.map { ($0 as NSString).lastPathComponent } + contents.manuscripts.map(\.url.lastPathComponent)
        names.move(fromOffsets: from, toOffset: to)
        // Folders stay above manuscripts (as listed); within each group the new order holds.
        let folderNames = Set(contents.folders.map { ($0 as NSString).lastPathComponent })
        let ordered = names.filter { folderNames.contains($0) } + names.filter { !folderNames.contains($0) }
        workspace.saveManuscriptOrder(ordered, in: place)
    }

    /// Manuscripts or folders dragged onto a folder (or a part of the path) move into it.
    private func dropItems(_ providers: [NSItemProvider], into destination: String) -> Bool {
        PadDrag.load(providers) { items in
            guard let base = workspace.expositionFolder, let root = workspace.root else { return }
            // Cards or card folders from the library become manuscripts here, after a question.
            let cards = items.filter { PadDrag.manuscript(from: $0) == nil }.compactMap { item -> URL? in
                if let folder = PadDrag.folder(from: item) { return root.appendingPathComponent(folder, isDirectory: true) }
                return library.index.card(path: item)?.url
            }
            if !cards.isEmpty { workspace.requestConversion(cards, into: destination) }
            let urls = items.compactMap(PadDrag.manuscript(from:)).compactMap { item -> URL? in
                item.folder && item.path == destination ? nil : base.appendingPathComponent(item.path, isDirectory: item.folder)
            }
            workspace.moveManuscriptItems(urls, into: destination)
        }
    }

    private func askNewFolder(in parent: String? = nil) {
        let inside = parent ?? place
        prompt = PadNamePrompt(title: "New Folder", message: inside.isEmpty ? "A folder in Exposition." : "A folder inside \((inside as NSString).lastPathComponent).",
                               action: "Create") { name in workspace.newManuscriptFolder(named: name, in: inside) }
    }

    private func askRename(_ url: URL?) {
        guard let url else { return }
        prompt = PadNamePrompt(title: "Rename", message: "Its place in the order stays.", initial: url.deletingPathExtension().lastPathComponent,
                               action: "Rename") { name in workspace.renameManuscriptItem(url, to: name) }
    }
}

extension PadDrag {
    /// A manuscript or folder dragged in Exposition: "manuscript//<path inside Exposition>".
    static func manuscriptText(_ name: String, folder: Bool, place: String = "") -> String {
        prefix + (folder ? "mfolder//" : "manuscript//") + (folder || place.isEmpty ? name : place + "/" + name)
    }
    static func manuscript(from dragged: String) -> (path: String, folder: Bool)? {
        if dragged.hasPrefix("mfolder//") { return (String(dragged.dropFirst(9)), true) }
        if dragged.hasPrefix("manuscript//") { return (String(dragged.dropFirst(12)), false) }
        return nil
    }
}

// MARK: The manuscript (detail)

/// A manuscript, as on the Mac: the outline on the left (tap a section to go there, drag to
/// reorder sections with their text), the writing in a calm centred column with chapter tabs,
/// and the research on the right (each section's stack of cards).
struct PadManuscriptView: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var manuscript: Exposition
    @ObservedObject var library: LibraryStore
    @ObservedObject var stacks: ExpositionStacks
    let theme: PadTheme
    @AppStorage(ExpositionStyle.faceKey) private var face = EditorTypography.Face.sans.rawValue
    @AppStorage(ExpositionStyle.widthKey) private var width = ExpositionStyle.Width.medium.rawValue
    @AppStorage(ExpositionStyle.spacingKey) private var spacing = ExpositionStyle.Spacing.comfortable.rawValue
    @AppStorage(ExpositionStyle.textScaleKey) private var textScale = 1.0
    @AppStorage("kasterExpositionOutline") private var showOutline = true
    @AppStorage("kasterExpositionStack") private var showStack = true
    @AppStorage("kasterEditorMode") private var editorMode = "live"
    @State private var completion: [String] = []
    @State private var completionIndex = 0
    @State private var chosenLink: PadLinkInsert?
    @State private var handle = PadEditorHandle()
    @State private var caret = 0
    @State private var sections: [ManuscriptSection] = []
    @State private var scrollTo: String?
    @State private var openCard: PadCardSession?
    @State private var exporting: PDFExport?
    @State private var narrowPane: String?
    @State private var sectionTask: Task<Void, Never>?

    var body: some View {
        GeometryReader { geometry in
            let wide = geometry.size.width > 980
            let current = ManuscriptOutline.section(at: caret, in: sections)
            HStack(spacing: 0) {
                if showOutline && wide {
                    outline(current: current).frame(width: 230)
                    Divider()
                }
                writing(current: current)
                if showStack && wide {
                    Divider()
                    research(current: current).frame(width: min(360, geometry.size.width * 0.32))
                }
            }
            .toolbar { toolbar(wide: wide) }
            .sheet(item: Binding(get: { narrowPane.map { PadSheetID(id: $0) } }, set: { narrowPane = $0?.id })) { pane in
                NavigationStack {
                    Group {
                        if pane.id == "outline" { outline(current: current) } else { research(current: current) }
                    }
                    .navigationTitle(pane.id == "outline" ? "Outline" : "Research").navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { narrowPane = nil } } }
                }
                .presentationDetents([.medium, .large])
            }
        }
        .background(theme.backdrop.ignoresSafeArea())
        .navigationTitle(manuscript.title)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { refreshSections() }
        .onChange(of: manuscript.text) { _, _ in refreshSectionsSoon() }
        .onChange(of: manuscript.file) { _, _ in caret = 0; refreshSections() }
        .onChange(of: library.generation) { _, _ in workspace.syncStacks(sections: sections) }
        .onDisappear { _ = manuscript.flush() }
        .sheet(item: $openCard) { session in PadCardSheet(session: session, workspace: workspace) }
        .sheet(item: $exporting) { export in ShareSheet(items: [export.url]) }
        .background {
            // ⌘+ / ⌘− / ⌘0 size only the writing.
            Button("") { textScale = EditorTextScale.bigger(textScale) }.keyboardShortcut("=", modifiers: .command).hidden()
            Button("") { textScale = EditorTextScale.smaller(textScale) }.keyboardShortcut("-", modifiers: .command).hidden()
            Button("") { textScale = 1 }.keyboardShortcut("0", modifiers: .command).hidden()
            Button("") { withAnimation(PadMotion.pane) { showOutline.toggle() } }.keyboardShortcut("l", modifiers: [.command, .control]).hidden()
            Button("") { withAnimation(PadMotion.pane) { showStack.toggle() } }.keyboardShortcut("r", modifiers: [.command, .control]).hidden()
            Button("") { printManuscript() }.keyboardShortcut("p", modifiers: .command).hidden()
        }
    }

    @ToolbarContentBuilder private func toolbar(wide: Bool) -> some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            Button { if wide { withAnimation(PadMotion.pane) { showOutline.toggle() } } else { narrowPane = "outline" } } label: { Image(systemName: "list.bullet.indent") }
                .help("Outline (⌃⌘L)")
            Button { if wide { withAnimation(PadMotion.pane) { showStack.toggle() } } else { narrowPane = "research" } } label: { Image(systemName: "square.stack.3d.up") }
                .help("Research (⌃⌘R)")
            Menu {
                Button { printManuscript() } label: { Label("Print…", systemImage: "printer") }
                Button { savePDF() } label: { Label("Save PDF…", systemImage: "doc.richtext") }
                Divider()
                Button { makeBoard() } label: { Label("Make a Board from the Research", systemImage: "rectangle.3.group") }
                Button { workspace.newManuscript(in: workspace.expositionPlace) } label: { Label("New Manuscript", systemImage: "square.and.pencil") }
                Divider()
                Picker("Editor", selection: $editorMode) {
                    Text("Live").tag("live"); Text("Source").tag("source")
                }
            } label: { Image(systemName: "ellipsis.circle") }
        }
    }

    // MARK: Writing

    private func writing(current: ManuscriptSection?) -> some View {
        let scale = EditorTextScale.clamped(textScale)
        let chapters = sections.filter { $0.level == 1 }
        return VStack(spacing: 0) {
            if chapters.count > 1 {
                let chapter = chapters.last { $0.range.location <= (current?.range.location ?? 0) }?.key ?? chapters.first?.key
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 4) {
                        ForEach(chapters) { section in
                            Button { goTo(section) } label: {
                                Text(section.title).font(.subheadline.weight(section.key == chapter ? .semibold : .regular)).lineLimit(1)
                                    .padding(.horizontal, 12).padding(.vertical, 6)
                                    .background(section.key == chapter ? Color.accentColor.opacity(0.16) : .clear, in: Capsule())
                            }.buttonStyle(.plain)
                        }
                    }.padding(.horizontal, 12).padding(.vertical, 6)
                }
                Divider()
            }
            PadMarkdownEditor(text: Binding(get: { manuscript.text }, set: manuscript.edit),
                              typography: ExpositionStyle.typography(face: face, spacing: spacing), scale: scale,
                              palette: theme.editor, source: editorMode == "source", linkTitles: workspace.linkTitles,
                              onFollowLink: { target in if let file = manuscript.file { workspace.place = .all; workspace.follow(target, from: file) } },
                              completion: $completion, completionIndex: $completionIndex, insertLink: chosenLink,
                              handle: handle,
                              onSelectionChange: { caret = $0 },
                              onMakeCard: { range in
                                  let text = manuscript.text as NSString
                                  guard NSMaxRange(range) <= text.length else { return }
                                  workspace.makeCard(fromPassage: text.substring(with: range), section: ManuscriptOutline.section(at: range.location, in: sections))
                              },
                              columnWidth: ((ExpositionStyle.Width(rawValue: width) ?? .medium).points + 56) * scale)
                .id(manuscript.file?.path ?? "new")
                .overlay(alignment: .top) { completionList }
            HStack {
                if !manuscript.problem.isEmpty { Text(manuscript.problem).foregroundStyle(.red).lineLimit(1) }
                Spacer()
                if let current { Text(current.title).lineLimit(1) }
                Text("\(KasterText.wordCount(manuscript.text)) words")
                if manuscript.saved { Image(systemName: "checkmark.circle").accessibilityLabel("Saved") }
            }
            .font(.caption).foregroundStyle(.secondary).padding(.horizontal, 16).padding(.vertical, 6)
        }
    }

    @ViewBuilder private var completionList: some View {
        if !completion.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(completion.enumerated()), id: \.element) { index, title in
                    Button { chosenLink = PadLinkInsert(title: title) } label: {
                        Label(title, systemImage: "link").frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 8).padding(.horizontal, 12).contentShape(Rectangle())
                            .background(index == completionIndex ? Color.accentColor.opacity(0.18) : .clear)
                    }.buttonStyle(.plain)
                    Divider()
                }
            }
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
            .frame(maxWidth: 380).padding(.top, 8).shadow(radius: 8, y: 2)
        }
    }

    // MARK: Outline

    private func outline(current: ManuscriptSection?) -> some View {
        List {
            ForEach(sections) { section in
                Button { goTo(section) } label: {
                    HStack(spacing: 6) {
                        Text(section.title)
                            .font(section.level == 1 ? .body.weight(.semibold) : section.level == 2 ? .body : .subheadline)
                            .foregroundStyle(section.key == current?.key ? Color.accentColor : .primary)
                            .lineLimit(2)
                        Spacer(minLength: 0)
                        let count = stacks.ref(forSection: section.key).map { stacks.cards(at: $0, index: library.index).count } ?? 0
                        if count > 0 { Text("\(count)").font(.caption2).foregroundStyle(.secondary) }
                    }
                    .padding(.leading, CGFloat(section.level - 1) * 14)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .listRowBackground(section.key == current?.key ? Color.accentColor.opacity(0.12) : Color.clear)
                .onDrop(of: [.text], isTargeted: nil) { providers in
                    PadDrag.load(providers) { paths in attach(paths, to: section) }
                }
            }
            .onMove { from, to in moveSection(from, to) }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .overlay {
            if sections.isEmpty {
                Text("Headings (#, ##, ###) make the outline.").font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center).padding()
            }
        }
        .safeAreaInset(edge: .top) {
            HStack {
                Text("OUTLINE").font(.caption.weight(.semibold)).tracking(0.6).foregroundStyle(.secondary)
                Spacer()
            }.padding(.horizontal, 16).padding(.top, 10)
        }
    }

    // MARK: Research

    private func research(current: ManuscriptSection?) -> some View {
        PadResearchList(workspace: workspace, library: library, stacks: stacks, sections: sections, current: current?.key,
                        scrollTo: scrollTo,
                        open: { card in openCardSheet(card) },
                        insert: insert, cite: cite, jump: goTo)
    }

    // MARK: Actions

    private func refreshSections() {
        sections = ManuscriptOutline.sections(in: manuscript.text)
        workspace.syncStacks(sections: sections)
    }

    private func refreshSectionsSoon() {
        sectionTask?.cancel()
        sectionTask = Task {
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            let next = ManuscriptOutline.sections(in: manuscript.text)
            let renamed = next.map(\.key) != sections.map(\.key) || next.map(\.title) != sections.map(\.title)
            sections = next
            if renamed { workspace.syncStacks(sections: next) }
        }
    }

    private func goTo(_ section: ManuscriptSection) {
        handle.reveal(NSRange(location: NSMaxRange(section.range), length: 0))
        caret = NSMaxRange(section.range)
        scrollTo = section.key
        narrowPane = nil
    }

    /// Dragging a section in the outline moves its heading, text and subsections.
    private func moveSection(_ from: IndexSet, _ to: Int) {
        guard let index = from.first else { return }
        let key = sections[index].key
        let target = to < sections.count ? sections[to].key : nil
        guard let moved = ManuscriptOutline.moving(key, before: target, in: manuscript.text) else { return }
        handle.replaceAll(with: moved)
        workspace.status = "Moved “\(sections[index].title)”."
    }

    private func attach(_ paths: [String], to section: ManuscriptSection) {
        let cards = paths.compactMap { library.index.card(path: $0) }
        guard let ref = stacks.ref(forSection: section.key), !cards.isEmpty else { return }
        stacks.place(cards, before: nil, at: ref)
        workspace.status = cards.count == 1 ? "Added “\(cards[0].title)” to \(section.title)." : "Added \(cards.count) cards to \(section.title)."
    }

    private func insert(_ card: LibraryCard) {
        let result = ManuscriptInsertion.inserting(card: card.content, into: manuscript.text, at: handle.selection.location)
        apply(result.edits, caret: result.caret)
        workspace.status = "Inserted “\(card.title)”."
    }

    private func cite(_ card: LibraryCard) {
        let result = ManuscriptInsertion.citing(card: card.content, path: card.path, into: manuscript.text, at: handle.selection.location)
        apply(result.edits, caret: result.caret)
        workspace.status = "Cited “\(card.title)”."
    }

    /// Edits from Insert/Cite, applied from the end so earlier ranges stay right.
    private func apply(_ edits: [(range: NSRange, replacement: String)], caret: Int) {
        var text = manuscript.text as NSString
        for edit in edits.sorted(by: { $0.range.location > $1.range.location }) {
            text = text.replacingCharacters(in: edit.range, with: edit.replacement) as NSString
        }
        handle.replaceAll(with: text as String)
        handle.reveal(NSRange(location: caret, length: 0))
    }

    private func openCardSheet(_ card: LibraryCard) {
        guard let root = workspace.root else { return }
        openCard = PadCardSession(url: card.url, root: root, workspace: workspace)
    }

    private func makeBoard() {
        let groups = sections.compactMap { section -> (title: String, cards: [LibraryCard])? in
            guard let ref = stacks.ref(forSection: section.key) else { return nil }
            let cards = stacks.cards(at: ref, index: library.index)
            return cards.isEmpty ? nil : (section.title, cards)
        }
        guard !groups.isEmpty else { workspace.status = "The research is empty: add cards to a section's stack first."; return }
        if let id = stacks.makeBoard(named: manuscript.title + " · Research", groups: groups) {
            workspace.loadBoards()
            workspace.boardSelection = id
            workspace.place = .boards
            workspace.status = "Made the board “\(manuscript.title) · Research”."
        }
    }

    private func printManuscript() {
        _ = manuscript.flush()
        Task {
            switch await workspace.manuscriptPDF() {
            case .success(let pdf):
                let controller = UIPrintInteractionController.shared
                let info = UIPrintInfo.printInfo()
                info.jobName = manuscript.title
                info.outputType = .general
                controller.printInfo = info
                controller.delegate = nil
                controller.printingItem = pdf
                controller.present(animated: true)
            case .failure(let error): workspace.status = "Couldn't typeset the manuscript: \(error.localizedDescription)"
            }
        }
    }

    private func savePDF() {
        _ = manuscript.flush()
        Task {
            switch await workspace.manuscriptPDF() {
            case .success(let pdf):
                let file = FileManager.default.temporaryDirectory.appendingPathComponent(manuscript.title + ".pdf")
                if (try? pdf.write(to: file, options: .atomic)) != nil { exporting = PDFExport(url: file) }
            case .failure(let error): workspace.status = "Couldn't typeset the manuscript: \(error.localizedDescription)"
            }
        }
    }
}

struct PadSheetID: Identifiable { let id: String }

// MARK: Research

/// Every section's stack, in the outline's order: tap a card to read or edit it; long-press to
/// insert it into the manuscript, cite it, move it to another section or take it out. Cards
/// dragged here (from the card list, or another section) join that section's stack.
struct PadResearchList: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    @ObservedObject var stacks: ExpositionStacks
    let sections: [ManuscriptSection]
    let current: String?
    let scrollTo: String?
    let open: (LibraryCard) -> Void
    let insert: (LibraryCard) -> Void
    let cite: (LibraryCard) -> Void
    let jump: (ManuscriptSection) -> Void
    @State private var folded: Set<String> = []
    @State private var adding: PadAddRequest?
    @State private var target: String?

    var body: some View {
        ScrollViewReader { proxy in
            List {
                ForEach(sections) { section in
                    if let ref = stacks.ref(forSection: section.key) {
                        let cards = stacks.cards(at: ref, index: library.index)
                        Section {
                            if !folded.contains(section.key) {
                                ForEach(cards) { card in row(card, section: section, ref: ref) }
                                    .onMove { from, to in
                                        let moved = from.map { cards[$0] }
                                        let before = to < cards.count ? cards[to].path : nil
                                        stacks.place(moved, before: before, at: ref)
                                    }
                                if cards.isEmpty {
                                    Text("Drop cards here, or tap + to add some.").font(.footnote).foregroundStyle(.tertiary)
                                }
                            }
                        } header: {
                            header(section, ref: ref, count: cards.count)
                        }
                        .id(section.key)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .onChange(of: scrollTo) { _, key in
                guard let key else { return }
                folded.remove(key)
                withAnimation(PadMotion.pane) { proxy.scrollTo(key, anchor: .top) }
            }
            .overlay {
                if sections.isEmpty {
                    ContentUnavailableView("No Sections Yet", systemImage: "square.stack.3d.up",
                                           description: Text("Each heading (#, ##, ###) in the manuscript gets a stack of research cards here."))
                }
            }
        }
        .sheet(item: $adding) { request in
            PadStackAddPicker(workspace: workspace, library: library, title: request.title, members: Set(stacks.cards(at: request.ref, index: library.index).map(\.path))) { cards, remove in
                if remove { for card in cards { stacks.detach(card.path, at: request.ref) } }
                else { stacks.place(cards, before: nil, at: request.ref) }
            }
        }
    }

    private func header(_ section: ManuscriptSection, ref: StackRef, count: Int) -> some View {
        HStack(spacing: 6) {
            Button { withAnimation(PadMotion.pane) { if folded.contains(section.key) { folded.remove(section.key) } else { folded.insert(section.key) } } } label: {
                Image(systemName: folded.contains(section.key) ? "chevron.right" : "chevron.down").font(.caption.weight(.semibold))
            }.buttonStyle(.borderless)
            Button { jump(section) } label: {
                Text(section.title).font(.subheadline.weight(section.key == current ? .bold : .semibold))
                    .foregroundStyle(section.key == current ? Color.accentColor : .primary).lineLimit(1).textCase(nil)
            }.buttonStyle(.borderless)
            .padding(.leading, CGFloat(section.level - 1) * 10)
            Spacer()
            if count > 0 { Text("\(count)").font(.caption).foregroundStyle(.secondary) }
            Menu {
                Button { adding = PadAddRequest(ref: ref, title: section.title) } label: { Label("Add Cards…", systemImage: "plus") }
                Button { workspace.printCards(stacks.cards(at: ref, index: library.index), label: "in \(section.title)") } label: { Label("Print This Stack", systemImage: "printer") }
                    .disabled(count == 0)
                ForEach(stacks.folders(of: ref), id: \.self) { folder in
                    Button { stacks.unlink(folder: folder, from: ref) } label: { Label("Unlink “\((folder as NSString).lastPathComponent)”", systemImage: "link") }
                }
            } label: { Image(systemName: "plus.circle") }
        }
        .padding(.vertical, 2)
        .background(target == section.key ? Color.accentColor.opacity(0.15) : .clear, in: RoundedRectangle(cornerRadius: 6))
        .onDrop(of: [.text], isTargeted: Binding(get: { target == section.key }, set: { target = $0 ? section.key : nil })) { providers in
            PadDrag.load(providers) { paths in
                let cards = paths.compactMap { library.index.card(path: $0) }
                stacks.place(cards, before: nil, at: ref)
                if !cards.isEmpty { workspace.status = "Added \(cards.count == 1 ? "“\(cards[0].title)”" : "\(cards.count) cards") to \(section.title)." }
            }
        }
    }

    private func row(_ card: LibraryCard, section: ManuscriptSection, ref: StackRef) -> some View {
        Button { open(card) } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    if let id = card.cardID { Text(id).font(.caption).monospacedDigit().foregroundStyle(.secondary) }
                    Text(card.title).font(.subheadline.weight(.medium)).foregroundStyle(.primary).lineLimit(2)
                }
                let preview = NotePreview.text(PadCardRow.readableLinks(card.content))
                if !preview.isEmpty { Text(preview).font(.caption).foregroundStyle(.secondary).lineLimit(3) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .draggable(PadDrag.text([card.path]))
        .contextMenu {
            Button { open(card) } label: { Label("Open", systemImage: "doc.text") }
            Button { insert(card) } label: { Label("Insert into Manuscript", systemImage: "text.insert") }
            Button { cite(card) } label: { Label("Cite in Manuscript", systemImage: "quote.bubble") }
            Menu {
                ForEach(sections.filter { $0.key != section.key }) { other in
                    Button(String(repeating: "  ", count: other.level - 1) + other.title) {
                        if let to = stacks.ref(forSection: other.key) {
                            stacks.place([card], before: nil, at: to)
                            stacks.detach(card.path, at: ref)
                            workspace.status = "Moved “\(card.title)” to \(other.title)."
                        }
                    }
                }
            } label: { Label("Move to Section", systemImage: "arrow.right.square") }
            Divider()
            Button(role: .destructive) { stacks.detach(card.path, at: ref) } label: { Label("Remove from Stack", systemImage: "minus.circle") }
        }
        .swipeActions {
            Button(role: .destructive) { stacks.detach(card.path, at: ref) } label: { Label("Remove", systemImage: "minus.circle") }
            Button { insert(card) } label: { Label("Insert", systemImage: "text.insert") }.tint(.accentColor)
        }
    }
}

struct PadAddRequest: Identifiable {
    let id = UUID()
    let ref: StackRef
    let title: String
}

/// Adding cards to a stack: search every card, or take a folder's or another stack's cards at once.
struct PadStackAddPicker: View {
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    let title: String
    let members: Set<String>
    let change: (_ cards: [LibraryCard], _ remove: Bool) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var chosen: Set<String> = []
    @State private var view = "cards"

    var body: some View {
        NavigationStack {
            List {
                Picker("Show", selection: $view) {
                    Text("Cards").tag("cards"); Text("Folders").tag("folders"); Text("Stacks").tag("stacks")
                }
                .pickerStyle(.segmented).listRowBackground(Color.clear)
                switch view {
                case "folders":
                    ForEach(library.folderPaths.filter { !$0.hasPrefix(Exposition.directory) }.sorted { $0.localizedStandardCompare($1) == .orderedAscending }, id: \.self) { folder in
                        let cards = library.index.sortedByOrder(library.snapshot.cards.filter { $0.path.hasPrefix(folder + "/") })
                        Button { change(cards, false); dismiss() } label: {
                            HStack { Label(folder, systemImage: "folder"); Spacer(); Text("Add \(cards.count)").font(.caption).foregroundStyle(.secondary) }
                        }.disabled(cards.isEmpty)
                    }
                case "stacks":
                    ForEach(workspace.stackListings, id: \.pile) { listing in
                        let cards = workspace.stackCards(board: listing.boardID, pile: listing.pile)
                        Button { change(cards, false); dismiss() } label: {
                            HStack { Label("\(listing.title) · \(listing.board)", systemImage: "square.stack.3d.up"); Spacer(); Text("Add \(cards.count)").font(.caption).foregroundStyle(.secondary) }
                        }.disabled(cards.isEmpty)
                    }
                default:
                    ForEach(matches) { card in
                        let inStack = members.contains(card.path)
                        Button {
                            if inStack { change([card], true) } else if chosen.contains(card.path) { chosen.remove(card.path) } else { chosen.insert(card.path) }
                        } label: {
                            HStack {
                                Image(systemName: inStack ? "checkmark.circle.fill" : chosen.contains(card.path) ? "checkmark.circle" : "circle")
                                    .foregroundStyle(inStack || chosen.contains(card.path) ? Color.accentColor : .secondary)
                                if let id = card.cardID { Text(id).monospacedDigit().foregroundStyle(.secondary) }
                                Text(card.title).foregroundStyle(.primary)
                                Spacer()
                                Text((card.path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(.tertiary)
                            }
                        }
                    }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find cards")
            .navigationTitle("Add to \(title)").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add \(chosen.count)") { change(library.snapshot.cards.filter { chosen.contains($0.path) }, false); dismiss() }.disabled(chosen.isEmpty)
                }
            }
        }
    }

    private var matches: [LibraryCard] {
        let q = query.trimmingCharacters(in: .whitespaces)
        let list = q.isEmpty ? library.snapshot.cards : library.index.search(q)
        return Array(list.sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }.prefix(300))
    }
}

/// A card opened from the research, in a sheet: the editor with its preview.
struct PadCardSheet: View {
    @ObservedObject var session: PadCardSession
    @ObservedObject var workspace: PadWorkspace
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            CardDetailView(session: session, workspace: workspace)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { session.save(rename: true); dismiss() } } }
        }
        .onDisappear { session.save(rename: true) }
    }
}
