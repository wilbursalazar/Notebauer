import SwiftUI
import AppKit
import Carbon.HIToolbox

// MARK: Menu bar commands (File and Card menus)

/// What the front window can do; the menus call it, and dim items it can't do right now.
struct NotebauerActions {
    var newCard: () -> Void
    var newItemTitle = "New Card"
    /// Where ⌘+ / ⌘− store the text size (nil = the whole interface's zoom).
    var textScaleKey: String? = nil
    var quickOpen: () -> Void
    var print: () -> Void
    var savePDF: () -> Void
    var open: (() -> Void)? = nil
    var saveAs: (() -> Void)? = nil
    var settings: (() -> Void)? = nil
    var navigateTree: ((CardTree.Direction) -> Void)? = nil
    var openBoards: () -> Void = {}
    var editDiagram: (() -> Void)? = nil
    var continueCard: (() -> Void)?
    var branchCard: (() -> Void)?
    var citeZotero: (() -> Void)?
    /// Opens a PDF in the Reader (from Zotero or the vault).
    var readPDF: (() -> Void)? = nil
    var readZotero: (() -> Void)? = nil
    var linkCard: (() -> Void)?
    var toggleLibrary: () -> Void
    var toggleCardList: () -> Void
}

private struct NotebauerActionsKey: FocusedValueKey { typealias Value = NotebauerActions }
extension FocusedValues {
    var notebauerActions: NotebauerActions? {
        get { self[NotebauerActionsKey.self] }
        set { self[NotebauerActionsKey.self] = newValue }
    }
}

struct NotebauerMenuCommands: Commands {
    @FocusedValue(\.notebauerActions) private var actions
    @AppStorage("kasterEditorMode") private var editorMode = NotebauerEditorMode.live.rawValue
    @AppStorage(NotebauerAddons.cardScanner.key) private var cardScanner = false
    @ObservedObject private var scanner = CardScannerModel.shared

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button(actions?.newItemTitle ?? "New Card") { actions?.newCard() }.keyboardShortcut("n").disabled(actions == nil)
            Button("New Quick Card… (\(QuickCaptureHotKey.current.label))") { NotebauerAppDelegate.shared?.showCapture() }
            Button("Go to Card…") { actions?.quickOpen() }.keyboardShortcut("o").disabled(actions == nil)
            Divider()
            Button("Search All Cards…") { NotificationCenter.default.post(name: .notebauerSearchCards, object: nil) }
                .keyboardShortcut("f", modifiers: [.command, .option])
            Button("Open Markdown File…") { actions?.open?() }.keyboardShortcut("o", modifiers: [.command, .shift]).disabled(actions?.open == nil)
            if cardScanner {
                Divider()
                Button("Scan Cards with iPhone…") { CardScannerWindow.show() }
                Button("Undo Last Scan") { scanner.undoLastScan() }.disabled(scanner.lastSave.isEmpty)
            }
        }
        CommandGroup(after: .saveItem) {
            Button("Save As…") { actions?.saveAs?() }.keyboardShortcut("s", modifiers: [.command, .shift]).disabled(actions?.saveAs == nil)
        }
        // Find in the text you're in (the Mac's find bar).
        CommandGroup(after: .pasteboard) {
            Divider()
            Button("Find…") { NotebauerFind.perform(.showFindInterface) }.keyboardShortcut("f")
            Button("Find Next") { NotebauerFind.perform(.nextMatch) }.keyboardShortcut("g")
            Button("Find Previous") { NotebauerFind.perform(.previousMatch) }.keyboardShortcut("g", modifiers: [.command, .shift])
            Button("Use Selection for Find") { NotebauerFind.perform(.setSearchString) }.keyboardShortcut("e")
            Button("Find and Replace…") { NotebauerFind.perform(.showReplaceInterface) }.keyboardShortcut("f", modifiers: [.command, .option, .shift])
        }
        CommandMenu("Format") {
            Button("Bold") { NotebauerFormat.apply(.bold) }.keyboardShortcut("b")
            Button("Italic") { NotebauerFormat.apply(.italic) }.keyboardShortcut("i")
            Button("Underline") { NotebauerFormat.apply(.underline) }.keyboardShortcut("u")
            Button("Strikethrough") { NotebauerFormat.apply(.strike) }.keyboardShortcut("x", modifiers: [.command, .shift])
            Button("Highlight") { NotebauerFormat.apply(.highlight) }.keyboardShortcut("h", modifiers: [.command, .shift])
            Button("Inline Code") { NotebauerFormat.apply(.code) }.keyboardShortcut("c", modifiers: [.command, .option])
            Divider()
            Button("Heading 1") { NotebauerFormat.heading(1) }.keyboardShortcut("1")
            Button("Heading 2") { NotebauerFormat.heading(2) }.keyboardShortcut("2")
            Button("Heading 3") { NotebauerFormat.heading(3) }.keyboardShortcut("3")
            Button("Body Text") { NotebauerFormat.heading(0) }.keyboardShortcut("0", modifiers: [.command, .option])
            Divider()
            Button("Web Link") { NotebauerFormat.webLink() }.keyboardShortcut("k")
        }
        CommandGroup(replacing: .appSettings) {
            Button("Settings…") { actions?.settings?() }.keyboardShortcut(",").disabled(actions?.settings == nil)
        }
        CommandGroup(replacing: .printItem) {
            Button("Save PDF") { actions?.savePDF() }.keyboardShortcut("e", modifiers: [.command, .shift]).disabled(actions == nil)
            Button("Print…") { actions?.print() }.keyboardShortcut("p").disabled(actions == nil)
        }
        CommandMenu("Card") {
            Button("Boards") { actions?.openBoards() }.keyboardShortcut("b", modifiers: [.command, .option])
            Button("Parent Card") { actions?.navigateTree?(.parent) }.keyboardShortcut(.upArrow, modifiers: .control).disabled(actions?.navigateTree == nil)
            Button("First Child") { actions?.navigateTree?(.child) }.keyboardShortcut(.downArrow, modifiers: .control).disabled(actions?.navigateTree == nil)
            Button("Previous Sibling") { actions?.navigateTree?(.previous) }.keyboardShortcut(.leftArrow, modifiers: .control).disabled(actions?.navigateTree == nil)
            Button("Next Sibling") { actions?.navigateTree?(.next) }.keyboardShortcut(.rightArrow, modifiers: .control).disabled(actions?.navigateTree == nil)
            Divider()
            Button("Insert or Edit Diagram…") { actions?.editDiagram?() }.disabled(actions?.editDiagram == nil)
            Button("Continue") { actions?.continueCard?() }
                .keyboardShortcut(.downArrow, modifiers: [.command, .option]).disabled(actions?.continueCard == nil)
            Button("Branch") { actions?.branchCard?() }
                .keyboardShortcut(.rightArrow, modifiers: [.command, .option]).disabled(actions?.branchCard == nil)
            Divider()
            Button("Cite Zotero Source…") { actions?.citeZotero?() }
                .keyboardShortcut("f", modifiers: [.command, .shift]).disabled(actions?.citeZotero == nil)
            Divider()
            Button("Read from Zotero…") { actions?.readZotero?() }
                .keyboardShortcut("r", modifiers: [.command, .option]).disabled(actions?.readZotero == nil)
            Button("Open PDF or EPUB in Reader…") { actions?.readPDF?() }
                .disabled(actions?.readPDF == nil)
            Button("Link to Card…") { actions?.linkCard?() }.disabled(actions?.linkCard == nil)
        }
        CommandGroup(before: .sidebar) {
            Button("Cycle Library and Card List") { actions?.toggleLibrary() }.keyboardShortcut("1", modifiers: [.control, .command]).disabled(actions == nil)
            Button("Show or Hide Card List") { actions?.toggleCardList() }.keyboardShortcut("2", modifiers: [.control, .command]).disabled(actions == nil)
            // Live writing hides the Markdown symbols except on the line you're on; Source shows them all.
            Toggle("Show Markdown Source", isOn: Binding(get: { editorMode == NotebauerEditorMode.source.rawValue },
                                                        set: { editorMode = ($0 ? NotebauerEditorMode.source : .live).rawValue }))
                .keyboardShortcut("u", modifiers: [.command, .option])
            Divider()
        }
    }
}

// MARK: ⌘K Quick Open

struct QuickOpenView: View {
    @Environment(\.dismiss) private var dismiss
    let cards: [LibraryCard]
    let onOpen: (URL) -> Void
    @State private var query = ""
    @State private var selection = 0
    @FocusState private var focused: Bool

    /// Ranked off the main thread after a short pause in typing (it scans every card's text).
    @State private var results: [LibraryCard] = []
    @State private var resultsQuery: String?

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("Open a card: title, ID or words", text: $query)
                    .textFieldStyle(.plain).font(.system(size: 17)).focused($focused)
                    .onSubmit(openSelected)
                    .onChange(of: query) { _ in selection = 0 }
            }
            .padding(14)
            Divider()
            ScrollViewReader { proxy in
                List {
                    ForEach(Array(results.enumerated()), id: \.element.path) { index, card in
                        HStack(spacing: 10) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(card.title.isEmpty ? card.path : card.title).font(.system(size: 13, weight: .medium)).lineLimit(1)
                                Text(card.path).font(.caption).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
                            }
                            Spacer()
                            if let id = card.cardID { Text(id).font(.caption.monospaced()).foregroundStyle(.secondary) }
                        }
                        .padding(.vertical, 2)
                        .contentShape(Rectangle())
                        .listRowBackground(index == selection ? Color.accentColor.opacity(0.22) : Color.clear)
                        .id(index)
                        .onTapGesture { selection = index; openSelected() }
                    }
                }
                .listStyle(.plain)
                .onChange(of: selection) { value in proxy.scrollTo(value) }
                .overlay {
                    if query.trimmingCharacters(in: .whitespaces).isEmpty {
                        Text("Type to find any card. ↑↓ choose, Return opens, Esc closes.").font(.callout).foregroundStyle(.secondary)
                    } else if results.isEmpty {
                        Text("No card matches “\(query)”.").font(.callout).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .frame(width: 560, height: 380)
        .background(QuickOpenKeys(onUp: { selection = max(0, selection - 1) }, onDown: { selection = min(max(results.count - 1, 0), selection + 1) }, onEscape: { dismiss() }))
        .onAppear { focused = true }
        .task(id: query) {
            if !query.isEmpty { do { try await Task.sleep(nanoseconds: 100_000_000) } catch { return } }
            let all = cards, text = query
            let ranked = await Task.detached(priority: .userInitiated) { QuickOpen.rank(all, query: text, limit: 40) }.value
            guard !Task.isCancelled else { return }
            results = ranked; resultsQuery = text
            selection = min(selection, max(ranked.count - 1, 0))
        }
    }

    private func openSelected() {
        // Return pressed before the ranking caught up with the typing: rank now.
        let current = resultsQuery == query ? results : QuickOpen.rank(cards, query: query, limit: 40)
        let index = resultsQuery == query ? selection : 0
        guard current.indices.contains(index) else { return }
        let url = current[index].url
        dismiss()
        onOpen(url)
    }
}

/// Arrow keys and Esc while the search field keeps focus.
private struct QuickOpenKeys: NSViewRepresentable {
    let onUp: () -> Void, onDown: () -> Void, onEscape: () -> Void
    final class Coordinator { var monitor: Any? }
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        context.coordinator.monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            guard event.window === view.window else { return event }
            switch Int(event.keyCode) {
            case kVK_UpArrow: onUp(); return nil
            case kVK_DownArrow: onDown(); return nil
            case kVK_Escape: onEscape(); return nil
            default: return event
            }
        }
        return view
    }
    func updateNSView(_ view: NSView, context: Context) {}
    static func dismantleNSView(_ view: NSView, coordinator: Coordinator) {
        if let monitor = coordinator.monitor { NSEvent.removeMonitor(monitor) }
    }
}

// MARK: Global capture shortcut

/// The from-anywhere shortcut that opens the capture panel (Settings ▸ General).
enum QuickCaptureHotKey: String, CaseIterable, Identifiable {
    case controlOptionSpace, controlOptionN, controlOptionK, controlShiftSpace, off
    static let key = "kasterCaptureHotKey"
    var id: String { rawValue }
    static var current: QuickCaptureHotKey { QuickCaptureHotKey(rawValue: UserDefaults.standard.string(forKey: key) ?? "") ?? .controlOptionSpace }

    var label: String {
        switch self {
        case .controlOptionSpace: return "⌃⌥Space"
        case .controlOptionN: return "⌃⌥N"
        case .controlOptionK: return "⌃⌥K"
        case .controlShiftSpace: return "⌃⇧Space"
        case .off: return "no shortcut"
        }
    }
    var carbon: (key: UInt32, modifiers: UInt32)? {
        switch self {
        case .controlOptionSpace: return (UInt32(kVK_Space), UInt32(controlKey | optionKey))
        case .controlOptionN: return (UInt32(kVK_ANSI_N), UInt32(controlKey | optionKey))
        case .controlOptionK: return (UInt32(kVK_ANSI_K), UInt32(controlKey | optionKey))
        case .controlShiftSpace: return (UInt32(kVK_Space), UInt32(controlKey | shiftKey))
        case .off: return nil
        }
    }
}

/// Registers the shortcut with macOS. A system hot key needs no Accessibility permission.
final class GlobalHotKey {
    private var ref: EventHotKeyRef?
    private var handler: EventHandlerRef?
    private let action: () -> Void

    init(action: @escaping () -> Void) {
        self.action = action
        var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let me = Unmanaged.passUnretained(self).toOpaque()
        InstallEventHandler(GetApplicationEventTarget(), { _, _, data in
            guard let data else { return noErr }
            let hotKey = Unmanaged<GlobalHotKey>.fromOpaque(data).takeUnretainedValue()
            DispatchQueue.main.async { hotKey.action() }
            return noErr
        }, 1, &type, me, &handler)
    }

    /// Returns false if another app already owns that shortcut.
    @discardableResult
    func register(_ choice: QuickCaptureHotKey) -> Bool {
        if let ref { UnregisterEventHotKey(ref); self.ref = nil }
        guard let carbon = choice.carbon else { return true }
        let id = EventHotKeyID(signature: OSType(0x4B535452), id: 1) // "KSTR"
        return RegisterEventHotKey(carbon.key, carbon.modifiers, id, GetApplicationEventTarget(), 0, &ref) == noErr
    }

    deinit {
        if let ref { UnregisterEventHotKey(ref) }
        if let handler { RemoveEventHandler(handler) }
    }
}

// MARK: Capture panel

/// A small floating panel over whatever app is in front: a title and a thought, Return saves a
/// Quick card, Esc closes. It never brings Notebauer's main window forward.
final class CapturePanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { close() }
}

struct CaptureView: View {
    let onSave: (String, String) -> Result<URL, QuickCapture.Failure>
    let onClose: () -> Void
    @State private var title = ""
    @State private var thought = ""
    @State private var message = ""
    @FocusState private var titleFocused: Bool
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "bolt.fill").foregroundStyle(AppearancePreference.tint(for: appearance) ?? .accentColor)
                Text("Quick card").font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
                Spacer()
                Text(message).font(.caption).foregroundStyle(message.hasPrefix("Saved") ? Color.secondary : Color.orange).lineLimit(1)
            }
            TextField("Title", text: $title)
                .textFieldStyle(.plain).font(.system(size: 18, weight: .semibold)).focused($titleFocused)
                .onSubmit(save)
            Divider()
            TextEditor(text: $thought)
                .font(.system(size: 14)).scrollContentBackground(.hidden).frame(minHeight: 70)
                .overlay(alignment: .topLeading) {
                    if thought.isEmpty { Text("A thought (optional)").font(.system(size: 14)).foregroundStyle(.tertiary).padding(.leading, 5).allowsHitTesting(false) }
                }
            HStack {
                Text("Return saves to Quick · ⌘Return from the thought · Esc closes").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Save", action: save).keyboardShortcut(.return, modifiers: .command)
            }
        }
        .padding(16)
        .frame(width: 440)
        .background(Rectangle().fill(AppearancePreference.backdrop(for: appearance)).opacity(AppearancePreference.palette(for: appearance) == nil ? 0 : 1))
        .preferredColorScheme(AppearancePreference.colorScheme(for: appearance))
        .onAppear { titleFocused = true }
    }

    private func save() {
        switch onSave(title, thought) {
        case .success(let url):
            message = "Saved \(url.deletingPathExtension().lastPathComponent)"
            title = ""; thought = ""
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { onClose() }
        case .failure(let failure):
            message = failure.localizedDescription
        }
    }
}

// MARK: App delegate: menu bar icon, capture shortcut, daily snapshots

final class NotebauerAppDelegate: NSObject, NSApplicationDelegate {
    static weak var shared: NotebauerAppDelegate?
    private var statusItem: NSStatusItem?
    private var hotKey: GlobalHotKey?
    private var panel: CapturePanel?
    private var snapshotTimer: Timer?
    private var defaultsObserver: NSObjectProtocol?
    private var registeredHotKey: QuickCaptureHotKey?

    func applicationDidFinishLaunching(_ notification: Notification) {
        Self.shared = self
        // Tests and the screenshot harness run without a status bar or global shortcut.
        guard Bundle.main.bundleURL.pathExtension == "app" else { return }
        installStatusItem()
        hotKey = GlobalHotKey { [weak self] in self?.showCapture() }
        applyHotKey()
        defaultsObserver = NotificationCenter.default.addObserver(forName: UserDefaults.didChangeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.applyHotKey()
        }
        // Today's snapshot shortly after launch, then a check every hour (it runs once a day).
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { Self.takeSnapshotIfDue() }
        snapshotTimer = Timer.scheduledTimer(withTimeInterval: 3600, repeats: true) { _ in Self.takeSnapshotIfDue() }
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let defaultsObserver { NotificationCenter.default.removeObserver(defaultsObserver) }
    }

    /// Closing the last window keeps Notebauer running so the capture shortcut keeps working.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    private func applyHotKey() {
        let choice = QuickCaptureHotKey.current
        guard choice != registeredHotKey else { return }
        registeredHotKey = choice
        if hotKey?.register(choice) == false {
            NSLog("Notebauer: the capture shortcut \(choice.label) is used by another app")
        }
        statusItem?.menu?.item(withTag: 1)?.title = "New Quick Card (\(choice.label))"
    }

    private func installStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        let image = NSImage(systemSymbolName: "bolt.fill", accessibilityDescription: "Notebauer")
        image?.isTemplate = true
        item.button?.image = image
        item.button?.toolTip = "Notebauer"
        let menu = NSMenu()
        let capture = NSMenuItem(title: "New Quick Card (\(QuickCaptureHotKey.current.label))", action: #selector(captureFromMenu), keyEquivalent: "")
        capture.tag = 1; capture.target = self
        menu.addItem(capture)
        let open = NSMenuItem(title: "Open Notebauer", action: #selector(openNotebauer), keyEquivalent: "")
        open.target = self
        menu.addItem(open)
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Quit Notebauer", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        item.menu = menu
        statusItem = item
    }

    @objc private func captureFromMenu() { showCapture() }

    @objc func openNotebauer() {
        NSApp.activate(ignoringOtherApps: true)
        let windows = NSApp.windows.filter { $0.canBecomeMain && !($0 is CapturePanel) }
        if let window = windows.first(where: \.isVisible) ?? windows.first { window.makeKeyAndOrderFront(nil) }
        else { NSWorkspace.shared.open(Bundle.main.bundleURL) } // a reopen event makes SwiftUI open a window
    }

    static var vaultRoot: URL? {
        let defaults = UserDefaults.standard
        let folder = [defaults.string(forKey: "notesFolder"), defaults.string(forKey: "saveFolder")].compactMap { $0 }.first { !$0.isEmpty }
        return folder.map { URL(fileURLWithPath: $0, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL }
    }

    func showCapture() {
        if let panel, panel.isVisible { panel.makeKeyAndOrderFront(nil); return }
        let panel = CapturePanel(contentRect: NSRect(x: 0, y: 0, width: 440, height: 230),
                                 styleMask: [.titled, .closable, .fullSizeContentView, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isMovableByWindowBackground = true
        panel.level = .floating
        panel.isReleasedWhenClosed = false
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentView = NSHostingView(rootView: CaptureView(
            onSave: { title, thought in QuickCapture.save(title: title, body: thought, root: Self.vaultRoot) },
            onClose: { [weak panel] in panel?.close() }))
        panel.center()
        if let frame = panel.screen?.visibleFrame { panel.setFrameOrigin(NSPoint(x: frame.midX - 220, y: frame.maxY - frame.height * 0.28)) }
        self.panel = panel
        // A non-activating panel takes typing without bringing Notebauer's window forward.
        panel.makeKeyAndOrderFront(nil)
    }

    private static var snapshotting = false
    static func takeSnapshotIfDue() {
        guard !snapshotting, let root = vaultRoot else { return }
        let snapshots = VaultSnapshots(root: root)
        guard snapshots.isDue() else { return }
        snapshotting = true
        DispatchQueue.global(qos: .utility).async {
            let outcome = snapshots.takeIfDue()
            DispatchQueue.main.async {
                snapshotting = false
                if case .failed(let message) = outcome { NSLog("Notebauer snapshot failed: \(message)") }
            }
        }
    }
}


/// The Format menu acts on the text editor that has the keyboard.
@MainActor enum NotebauerFormat {
    private static var editor: LinkCompletionTextView? { NSApp.keyWindow?.firstResponder as? LinkCompletionTextView }
    static func apply(_ format: LinkCompletionTextView.SelectionFormat) { editor?.applyShortcut(format) }
    static func heading(_ level: Int) { editor?.setHeading(level) }
    static func webLink() { editor?.insertWebLink() }
}

/// Edit ▸ Find acts on the text the keyboard is in (an editor or a text field).
@MainActor enum NotebauerFind {
    static func perform(_ action: NSTextFinder.Action) {
        let item = NSMenuItem()
        item.tag = action.rawValue
        NSApp.sendAction(#selector(NSTextView.performFindPanelAction(_:)), to: nil, from: item)
    }
}


extension Notification.Name {
    /// ⌥⌘F: the card list's search, across every card.
    static let notebauerSearchCards = Notification.Name("notebauerSearchCards")
}
