import SwiftUI
import AppKit
import UniformTypeIdentifiers

/// One scanned card waiting for review.
struct ScanItem: Identifiable {
    let id = UUID()
    var scan: ScannedCard
    var cardPath: String?
    var how: CardScanMatcher.How
    var candidates: [String]
    var mode: CardScanEdit.Mode
    var handwriting: String
    var branchTitle: String
    /// Update mode: the whole card as you want it.
    var updatedText: String
    var include = true
}

/// The Card Scanner: photos in, a review of every card, then Save All (and Undo Last Scan).
@MainActor final class CardScannerModel: ObservableObject {
    static let shared = CardScannerModel()
    static let modeKey = "notebauerAddon.cardScanner.mode"

    @Published var items: [ScanItem] = []
    @Published var selection: ScanItem.ID?
    @Published var busy = ""
    @Published var message = ""
    @Published private(set) var cards: [LibraryCard] = []
    /// What the last Save All did, so it can be undone.
    @Published private(set) var lastSave: [(path: String, before: Data?, after: Data)] = []

    var vault: URL? {
        let folder = UserDefaults.standard.string(forKey: "notesFolder") ?? ""
        return folder.isEmpty ? nil : URL(fileURLWithPath: folder, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
    }

    func card(_ path: String?) -> LibraryCard? { path.flatMap { p in cards.first { $0.path == p } } }

    func loadCards() async {
        guard let vault else { message = "Choose your notes folder in Settings first."; return }
        busy = "Reading your cards…"
        cards = await Task.detached(priority: .userInitiated) { LibrarySnapshot.load(folder: vault)?.cards ?? [] }.value
        busy = ""
    }

    /// Photos or a scanned PDF (several pages, several cards per page).
    func add(_ data: [Data]) {
        guard !data.isEmpty else { return }
        busy = "Reading the cards…"; message = ""
        let cards = self.cards
        Task {
            if cards.isEmpty { await loadCards() }
            let library = self.cards
            let found: [ScannedCard] = await Task.detached(priority: .userInitiated) {
                data.flatMap { Self.images(from: $0) }.flatMap { CardScanReader.read($0) }
            }.value
            let mode = CardScanEdit.Mode(rawValue: UserDefaults.standard.string(forKey: Self.modeKey) ?? "") ?? .append
            for scan in found {
                let match = CardScanMatcher.match(scan, in: library)
                let printed = match.card?.content ?? ""
                let writing = CardScanMatcher.handwriting(scan.lines, printed: printed).joined(separator: "\n")
                var item = ScanItem(scan: scan, cardPath: match.card?.path, how: match.how, candidates: match.candidates.map(\.path),
                                    mode: mode, handwriting: writing, branchTitle: CardScanEdit.suggestedTitle(writing), updatedText: printed)
                if item.mode == .branch && match.card?.cardID == nil { item.mode = .append }
                items.append(item)
            }
            if selection == nil { selection = items.first?.id }
            busy = ""
            message = found.isEmpty ? "No cards were found in that photo." : "Found \(found.count) \(found.count == 1 ? "card" : "cards"). Check each one, then Save All."
        }
    }

    nonisolated static func images(from data: Data) -> [CGImage] {
        if data.starts(with: Array("%PDF".utf8)), let provider = CGDataProvider(data: data as CFData), let pdf = CGPDFDocument(provider) {
            return (1...max(pdf.numberOfPages, 1)).compactMap { index -> CGImage? in
                guard let page = pdf.page(at: index) else { return nil }
                let box = page.getBoxRect(.mediaBox), scale = 300.0 / 72
                let width = Int(box.width * scale), height = Int(box.height * scale)
                guard width > 0, height > 0, let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                                                     space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
                context.setFillColor(CGColor(gray: 1, alpha: 1)); context.fill(CGRect(x: 0, y: 0, width: width, height: height))
                context.scaleBy(x: scale, y: scale); context.drawPDFPage(page)
                return context.makeImage()
            }
        }
        return CardScanReader.image(from: data).map { [$0] } ?? []
    }

    /// Choosing another card for a scan re-reads which lines are handwriting.
    func setCard(_ path: String, for id: ScanItem.ID) {
        guard let index = items.firstIndex(where: { $0.id == id }), let card = card(path) else { return }
        items[index].cardPath = path
        let writing = CardScanMatcher.handwriting(items[index].scan.lines, printed: card.content).joined(separator: "\n")
        items[index].handwriting = writing
        items[index].branchTitle = CardScanEdit.suggestedTitle(writing)
        items[index].updatedText = card.content
        if items[index].mode == .branch && card.cardID == nil { items[index].mode = .append }
    }

    var readyCount: Int { items.filter { $0.include && $0.cardPath != nil }.count }

    // MARK: Saving

    func saveAll() {
        guard let vault else { message = "Choose your notes folder in Settings first."; return }
        let date = Date()
        var steps: [VaultChange.Step] = []
        var record: [(path: String, before: Data?, after: Data)] = []
        var reserved = Set<String>()
        func exists(_ url: URL) -> Bool { reserved.contains(url.path) || FileManager.default.fileExists(atPath: url.path) }
        let scans = vault.appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true).appendingPathComponent("Scans", isDirectory: true)
        if !FileManager.default.fileExists(atPath: scans.path) {
            let attachments = scans.deletingLastPathComponent()
            if !FileManager.default.fileExists(atPath: attachments.path) { steps.append(.makeFolder(attachments.path)) }
            steps.append(.makeFolder(scans.path))
        }
        var existingIDs = Set(cards.compactMap(\.cardID))
        var saved = 0, skipped: [String] = []
        for item in items where item.include {
            guard let card = card(item.cardPath), let old = try? Data(contentsOf: card.url), let oldText = String(data: old, encoding: .utf8) else { continue }
            // The photo, in Attachments/Scans.
            var scanPath: String?
            if let jpeg = CardScanReader.jpeg(item.scan.image) {
                let file = CardScanEdit.scanFile(in: vault, cardName: card.title, date: date, exists: exists)
                reserved.insert(file.path)
                steps.append(.write(file.path, jpeg)); record.append((file.path, nil, jpeg))
                scanPath = String(file.path.dropFirst(vault.path.count + 1))
            }
            switch item.mode {
            case .append:
                let new = Data(CardScanEdit.appending(item.handwriting, to: oldText, date: date, scan: scanPath).utf8)
                if new != old { steps.append(.update(card.url.path, from: old, to: new)); record.append((card.url.path, old, new)) }
            case .update:
                let new = Data(CardScanEdit.addingScan(scanPath, to: item.updatedText).utf8)
                if new != old { steps.append(.update(card.url.path, from: old, to: new)); record.append((card.url.path, old, new)) }
            case .branch:
                guard let parentID = card.cardID, let childID = try? LuhmannIDs.branch(of: parentID, existing: existingIDs),
                      let name = NotebauerVault.filename(mode: .zettel, id: childID, title: item.branchTitle) else {
                    skipped.append(card.title); continue
                }
                existingIDs.insert(childID)
                var target = card.url.deletingLastPathComponent().appendingPathComponent(name)
                var n = 2
                while exists(target) { target = card.url.deletingLastPathComponent().appendingPathComponent(name.replacingOccurrences(of: ".md", with: " \(n).md")); n += 1 }
                reserved.insert(target.path)
                let link = CardifyNote.shortestLink(for: card.path, among: cards.map(\.path))   // paths have no .md
                let text = CardScanEdit.branchCard(childID: childID, title: item.branchTitle, handwriting: item.handwriting, parentLink: link, date: date, scan: scanPath)
                let data = Data(text.utf8)
                steps.append(.write(target.path, data)); record.append((target.path, nil, data))
            }
            saved += 1
        }
        guard saved > 0 else { message = "Nothing to save: choose a card for each scan, or include at least one."; return }
        do {
            try VaultChanges(journalFolder: VaultChanges.defaultJournal).apply(VaultChange(summary: "Save \(saved) scanned \(saved == 1 ? "card" : "cards")", steps: steps))
            lastSave = record
            items.removeAll { item in item.include && item.cardPath != nil && !skipped.contains(card(item.cardPath)?.title ?? "") }
            selection = items.first?.id
            message = "Saved \(saved) \(saved == 1 ? "card" : "cards"). Photos are in Attachments ▸ Scans. File ▸ Undo Last Scan takes it back."
                + (skipped.isEmpty ? "" : " Couldn't branch: \(skipped.joined(separator: ", ")).")
            Task { await loadCards() }
        } catch {
            message = error.localizedDescription
        }
    }

    /// Puts back what the last Save All changed, leaving any file you've edited since as it is.
    func undoLastScan() {
        guard !lastSave.isEmpty else { return }
        var steps: [VaultChange.Step] = []
        var leftAsIs: [String] = []
        for entry in lastSave.reversed() {
            let current = try? Data(contentsOf: URL(fileURLWithPath: entry.path))
            guard current == entry.after else { leftAsIs.append((entry.path as NSString).lastPathComponent); continue }
            if let before = entry.before { steps.append(.update(entry.path, from: entry.after, to: before)) } else { steps.append(.trash(entry.path)) }
        }
        do {
            try VaultChanges(journalFolder: VaultChanges.defaultJournal).apply(VaultChange(summary: "Undo the last scan", steps: steps))
            lastSave = []
            message = "Undid the last scan" + (leftAsIs.isEmpty ? "." : ". Left as they are, because they've changed since: \(leftAsIs.joined(separator: ", ")).")
            Task { await loadCards() }
        } catch { message = error.localizedDescription }
    }
}

// MARK: The window

@MainActor enum CardScannerWindow {
    private static var window: NSWindow?

    static func show() {
        if let window { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); return }
        let host = NSHostingView(rootView: CardScannerView(model: .shared))
        let made = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 980, height: 660), styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        made.title = "Scan Cards"
        made.contentView = host
        made.isReleasedWhenClosed = false
        made.setFrameAutosaveName("NotebauerCardScanner")
        made.minSize = NSSize(width: 760, height: 520)
        made.center()
        window = made
        made.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
}

struct CardScannerView: View {
    @ObservedObject var model: CardScannerModel
    @AppStorage(CardScannerModel.modeKey) private var lastMode = CardScanEdit.Mode.append.rawValue
    @State private var dropTargeted = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                ContinuityCameraButton { model.add($0) }.fixedSize()
                Button("Choose Photos…", action: choosePhotos).help("Photos or a scanned PDF of your cards")
                Spacer()
                if !model.busy.isEmpty { ProgressView().controlSize(.small); Text(model.busy).foregroundStyle(.secondary) }
                Button("Undo Last Scan") { model.undoLastScan() }.disabled(model.lastSave.isEmpty)
            }
            .padding(12)
            Divider()
            if model.items.isEmpty {
                empty
            } else {
                HSplitView {
                    List(selection: $model.selection) {
                        ForEach(model.items) { item in row(item).tag(item.id) }
                    }
                    .frame(minWidth: 220, idealWidth: 250, maxWidth: 320)
                    detail.frame(minWidth: 480)
                }
            }
            Divider()
            HStack {
                Text(model.message).font(.callout).foregroundStyle(.secondary).lineLimit(2)
                Spacer()
                Button("Clear") { model.items = []; model.selection = nil }.disabled(model.items.isEmpty)
                Button("Save All (\(model.readyCount))") { model.saveAll() }
                    .buttonStyle(.borderedProminent).modifier(CharcoalPrimaryTint())
                    .disabled(model.readyCount == 0 || !model.busy.isEmpty)
                    .keyboardShortcut(.defaultAction)
            }
            .padding(12)
        }
        .onDrop(of: [.image, .pdf, .fileURL], isTargeted: $dropTargeted, perform: drop)
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.accentColor, lineWidth: dropTargeted ? 3 : 0).padding(4))
        .task { if model.cards.isEmpty { await model.loadCards() } }
    }

    private var empty: some View {
        VStack(spacing: 14) {
            Image(systemName: "camera.viewfinder").font(.system(size: 44, weight: .light)).foregroundStyle(.secondary)
            Text("Scan the cards you've written on").font(.title2)
            Text("Click **Take Photo with iPhone**, lay one or more printed cards on a dark table, and snap. Each card's handwriting is read here, on your Mac, and you check it before anything is saved.")
                .multilineTextAlignment(.center).foregroundStyle(.secondary).frame(maxWidth: 460)
            Text("You can also drop photos or a scanned PDF here.").font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func row(_ item: ScanItem) -> some View {
        HStack(spacing: 8) {
            Image(decorative: item.scan.image, scale: 1).resizable().aspectRatio(contentMode: .fit).frame(width: 64, height: 40)
                .clipShape(RoundedRectangle(cornerRadius: 3)).opacity(item.include ? 1 : 0.4)
            VStack(alignment: .leading, spacing: 2) {
                Text(model.card(item.cardPath)?.title ?? "Which card?").lineLimit(1)
                    .foregroundStyle(item.cardPath == nil ? Color.orange : Color.primary)
                Text(!item.include ? "Skipped" : status(item)).font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func status(_ item: ScanItem) -> String {
        let how: String
        switch item.how {
        case .code: how = "Code"
        case .number: how = "Number"
        case .title: how = "Title"
        case .none: how = item.cardPath == nil ? "Not matched" : "Chosen"
        }
        return "\(how) · \(item.mode.title)"
    }

    @ViewBuilder private var detail: some View {
        if let id = model.selection, let index = model.items.firstIndex(where: { $0.id == id }) {
            ScanDetail(model: model, item: $model.items[index], lastMode: $lastMode)
        } else {
            Text("Choose a scan on the left.").foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func choosePhotos() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image, .pdf]
        panel.allowsMultipleSelection = true
        guard panel.runModal() == .OK else { return }
        model.add(panel.urls.compactMap { try? Data(contentsOf: $0) })
    }

    private func drop(_ providers: [NSItemProvider]) -> Bool {
        var loaded: [Data] = []
        let group = DispatchGroup()
        let lock = NSLock()
        for provider in providers {
            group.enter()
            if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                _ = provider.loadObject(ofClass: URL.self) { url, _ in
                    if let url, let data = try? Data(contentsOf: url) { lock.lock(); loaded.append(data); lock.unlock() }
                    group.leave()
                }
            } else {
                let type = provider.hasItemConformingToTypeIdentifier(UTType.pdf.identifier) ? UTType.pdf : UTType.image
                provider.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, _ in
                    if let data { lock.lock(); loaded.append(data); lock.unlock() }
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) { model.add(loaded) }
        return true
    }
}

/// The right side: the photo, which card it is, what to do with the handwriting.
private struct ScanDetail: View {
    @ObservedObject var model: CardScannerModel
    @Binding var item: ScanItem
    @Binding var lastMode: String
    @State private var choosing = false

    var body: some View {
        let card = model.card(item.cardPath)
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Image(decorative: item.scan.image, scale: 1).resizable().aspectRatio(contentMode: .fit)
                    .frame(maxWidth: .infinity, maxHeight: 280)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .shadow(color: .black.opacity(0.15), radius: 4, y: 2)
                HStack {
                    Text("Card").foregroundStyle(.secondary)
                    Button { choosing = true } label: {
                        HStack {
                            Text(card.map { ($0.cardID.map { "\($0) · " } ?? "") + $0.title } ?? "Choose the card…").lineLimit(1)
                            Image(systemName: "chevron.up.chevron.down").font(.caption)
                        }
                    }
                    .popover(isPresented: $choosing, arrowEdge: .bottom) {
                        CardChooser(cards: model.cards, suggested: item.candidates) { path in model.setCard(path, for: item.id); choosing = false }
                    }
                    Spacer()
                    Toggle("Include", isOn: $item.include).toggleStyle(.checkbox)
                }
                Picker("Handwriting", selection: Binding(get: { item.mode }, set: { item.mode = $0; lastMode = $0.rawValue })) {
                    Text("Append").tag(CardScanEdit.Mode.append)
                    Text("Branch").tag(CardScanEdit.Mode.branch).disabled(card?.cardID == nil)
                    Text("Update").tag(CardScanEdit.Mode.update)
                }
                .pickerStyle(.segmented)
                Text(explanation(card)).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                switch item.mode {
                case .append:
                    editor("What you wrote", text: $item.handwriting, minHeight: 120)
                case .branch:
                    TextField("Title of the new card", text: $item.branchTitle).textFieldStyle(.roundedBorder)
                    editor("What you wrote", text: $item.handwriting, minHeight: 120)
                case .update:
                    if !item.handwriting.isEmpty {
                        GroupBox("Read from the photo") {
                            Text(item.handwriting).font(.system(size: 13)).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    editor("The card as it should be", text: $item.updatedText, minHeight: 200)
                }
            }
            .padding(16)
        }
        .disabled(!item.include)
    }

    private func explanation(_ card: LibraryCard?) -> String {
        switch item.mode {
        case .append: return "Added at the end of the card under “Handwritten, \(CardScanEdit.dateLabel(Date()))”."
        case .branch: return card?.cardID == nil ? "Branching needs a card with a number." : "A new card numbered under \(card?.cardID ?? ""), linked to it. The original stays as it is."
        case .update: return "Edit the card to match what you corrected on paper; this replaces its text."
        }
    }

    private func editor(_ label: String, text: Binding<String>, minHeight: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).fontWeight(.medium)
            TextEditor(text: text).font(.system(size: 13)).frame(minHeight: minHeight)
                .overlay(RoundedRectangle(cornerRadius: 4).stroke(Color.secondary.opacity(0.3)))
        }
    }
}

/// Search every card; the likely ones first.
private struct CardChooser: View {
    let cards: [LibraryCard]
    let suggested: [String]
    let choose: (String) -> Void
    @State private var query = ""

    var body: some View {
        let words = CardScanMatcher.words(in: query)
        let matches = query.isEmpty
            ? suggested.compactMap { path in cards.first { $0.path == path } }
            : Array(cards.filter { card in
                let haystack = CardScanMatcher.normalized((card.cardID ?? "") + " " + card.title)
                return words.allSatisfy { haystack.contains($0) }
            }.prefix(60))
        VStack(alignment: .leading, spacing: 6) {
            TextField("Search cards", text: $query).textFieldStyle(.roundedBorder)
            if matches.isEmpty { Text(query.isEmpty ? "Type to search your cards." : "No cards match.").foregroundStyle(.secondary).padding(.vertical, 6) }
            List(matches, id: \.path) { card in
                Button { choose(card.path) } label: {
                    HStack { Text(card.cardID ?? "").foregroundStyle(.secondary).frame(width: 54, alignment: .leading); Text(card.title).lineLimit(1) }
                }.buttonStyle(.plain)
            }
            .frame(height: 260)
        }
        .padding(10).frame(width: 360)
    }
}

// MARK: Continuity Camera

/// "Take Photo with iPhone": AppKit's Continuity Camera menu (Take Photo / Scan Documents) for a
/// view that accepts images and PDFs.
struct ContinuityCameraButton: NSViewRepresentable {
    let received: ([Data]) -> Void

    func makeNSView(context: Context) -> CaptureView {
        let view = CaptureView()
        view.received = received
        let button = NSButton(title: "Take Photo with iPhone", image: NSImage(systemSymbolName: "iphone.rear.camera", accessibilityDescription: nil) ?? NSImage(),
                              target: view, action: #selector(CaptureView.showMenu(_:)))
        button.imagePosition = .imageLeading
        button.bezelStyle = .rounded
        button.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(button)
        NSLayoutConstraint.activate([button.leadingAnchor.constraint(equalTo: view.leadingAnchor), button.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                                     button.topAnchor.constraint(equalTo: view.topAnchor), button.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
        return view
    }

    func updateNSView(_ view: CaptureView, context: Context) { view.received = received }

    final class CaptureView: NSView, NSServicesMenuRequestor {
        var received: (([Data]) -> Void)?
        private static let types: [NSPasteboard.PasteboardType] = [.pdf, .tiff, .png, NSPasteboard.PasteboardType(UTType.jpeg.identifier), NSPasteboard.PasteboardType(UTType.heic.identifier)]

        override var acceptsFirstResponder: Bool { true }
        override var intrinsicContentSize: NSSize { subviews.first?.fittingSize ?? NSSize(width: 200, height: 24) }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            NSApp.registerServicesMenuSendTypes([], returnTypes: Self.types)
        }

        @objc func showMenu(_ sender: NSButton) {
            window?.makeFirstResponder(self)
            let menu = NSMenu()
            let item = NSMenuItem(title: "Import from iPhone or iPad", action: nil, keyEquivalent: "")
            item.identifier = NSMenuItem.importFromDeviceIdentifier
            menu.addItem(item)
            menu.popUp(positioning: nil, at: NSPoint(x: 0, y: sender.bounds.height + 4), in: sender)
        }

        override func validRequestor(forSendType sendType: NSPasteboard.PasteboardType?, returnType: NSPasteboard.PasteboardType?) -> Any? {
            if let returnType, Self.types.contains(returnType) { return self }
            return super.validRequestor(forSendType: sendType, returnType: returnType)
        }

        func readSelection(from pasteboard: NSPasteboard) -> Bool {
            var found: [Data] = []
            for item in pasteboard.pasteboardItems ?? [] {
                if let pdf = item.data(forType: .pdf) { found.append(pdf); continue }
                for type in Self.types.dropFirst() {
                    if let data = item.data(forType: type) { found.append(data); break }
                }
            }
            guard !found.isEmpty else { return false }
            received?(found)
            return true
        }

        func writeSelection(to pasteboard: NSPasteboard, types: [NSPasteboard.PasteboardType]) -> Bool { false }
    }
}
