import SwiftUI
import AppKit

// MARK: Tabs pulled out into their own windows (Chrome-style)

/// A card or a book pulled out of the main window into a window of its own.
struct TornOffWindow: Identifiable, Equatable {
    enum Kind {
        /// A card, kept as a linked tab (its own draft and autosave) shown in this window.
        case card(UUID)
        /// A PDF or EPUB in its own Reader.
        case reader(ReaderModel)
        /// A manuscript with its outline and stacks.
        case manuscript(TornManuscript)
    }
    let id = UUID()
    var kind: Kind
    /// Where it was dropped on screen (the window's top-left goes there).
    var origin: CGPoint?
    static func == (a: TornOffWindow, b: TornOffWindow) -> Bool { a.id == b.id }

    var reader: ReaderModel? { if case .reader(let model) = kind { return model }; return nil }
    var cardTab: UUID? { if case .card(let id) = kind { return id }; return nil }
    var manuscript: TornManuscript? { if case .manuscript(let m) = kind { return m }; return nil }

    /// What a torn-off tab carries when dragged back onto the main tab bar.
    static func dragText(_ id: UUID) -> String { "notebauer-window:" + id.uuidString }
    static func id(fromDrag text: String) -> UUID? {
        guard text.hasPrefix("notebauer-window:") else { return nil }
        return UUID(uuidString: String(text.dropFirst("notebauer-window:".count)))
    }
}

/// Keeps one Mac window per torn-off item, each showing `content(item)`, refreshed with the main
/// window's state. Closing a window reports it so its card is saved and let go.
struct TornOffWindowsPresenter: NSViewRepresentable {
    let items: [TornOffWindow]
    let title: (TornOffWindow) -> String
    let content: (TornOffWindow) -> AnyView
    let onClose: (UUID) -> Void
    /// Bring this window to the front (e.g. its book was opened again).
    var raise: UUID?

    func makeNSView(context: Context) -> NSView { NSView() }
    func makeCoordinator() -> Coordinator { Coordinator() }

    func updateNSView(_ view: NSView, context: Context) {
        let owner = context.coordinator
        owner.onClose = onClose
        let live = Set(items.map(\.id))
        for (id, entry) in owner.windows where !live.contains(id) {
            owner.closing.insert(id)
            entry.window.close()
            owner.windows.removeValue(forKey: id)
        }
        for item in items {
            if let entry = owner.windows[item.id] {
                entry.host.rootView = content(item)
                entry.window.title = title(item)
            } else {
                let host = NSHostingController(rootView: content(item))
                let window = NSWindow(contentViewController: host)
                window.styleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
                window.titlebarAppearsTransparent = true
                window.titleVisibility = .hidden
                window.title = title(item)
                window.isReleasedWhenClosed = false
                window.collectionBehavior.insert(.fullScreenPrimary)
                window.contentMinSize = NSSize(width: 420, height: 320)
                let isReader = item.reader != nil || item.manuscript != nil
                window.setContentSize(isReader ? NSSize(width: 1000, height: 760) : NSSize(width: 620, height: 640))
                if let origin = item.origin {
                    // The pointer lands on the window's tab, near its top-left, as in Chrome.
                    window.setFrameTopLeftPoint(NSPoint(x: origin.x - 60, y: origin.y + 12))
                } else if let main = view.window {
                    window.setFrameTopLeftPoint(NSPoint(x: main.frame.minX + 60, y: main.frame.maxY - 40))
                }
                window.delegate = owner
                owner.windows[item.id] = (window, host)
                window.makeKeyAndOrderFront(nil)
            }
        }
        if raise == nil { owner.raised = nil }
        if let raise, owner.raised != raise, let window = owner.windows[raise]?.window {
            owner.raised = raise
            if window.isMiniaturized { window.deminiaturize(nil) }
            window.makeKeyAndOrderFront(nil)
        }
    }

    static func dismantleNSView(_ view: NSView, coordinator: Coordinator) {
        for (id, entry) in coordinator.windows { coordinator.closing.insert(id); entry.window.close() }
        coordinator.windows = [:]
    }

    @MainActor final class Coordinator: NSObject, NSWindowDelegate {
        var windows: [UUID: (window: NSWindow, host: NSHostingController<AnyView>)] = [:]
        var closing: Set<UUID> = []
        var raised: UUID?
        var onClose: ((UUID) -> Void)?

        func windowWillClose(_ notification: Notification) {
            guard let window = notification.object as? NSWindow,
                  let id = windows.first(where: { $0.value.window === window })?.key else { return }
            windows.removeValue(forKey: id)
            if closing.remove(id) == nil { DispatchQueue.main.async { self.onClose?(id) } }
        }
    }
}

// MARK: Pulling a tab out

/// Drag a tab down (or up) out of its bar to pull it into its own window, as in Chrome: the tab
/// follows the pointer, and letting go away from the bar opens the window right there.
struct TearOffDrag: ViewModifier {
    let enabled: Bool
    let onTear: (CGPoint) -> Void
    @State private var offset: CGSize = .zero
    private let threshold: CGFloat = 34

    func body(content: Content) -> some View {
        if enabled {
            content
                .offset(offset)
                .opacity(abs(offset.height) > threshold ? 0.55 : 1)
                .gesture(
                    DragGesture(minimumDistance: 8, coordinateSpace: .global)
                        .onChanged { value in
                            // Mostly a pull away from the bar; sideways movement only follows a little.
                            offset = CGSize(width: value.translation.width * 0.3, height: value.translation.height)
                        }
                        .onEnded { value in
                            let pulled = abs(value.translation.height) > threshold
                            withAnimation(NotebauerMotion.pane) { offset = .zero }
                            if pulled { onTear(NSEvent.mouseLocation) }
                        }
                )
        } else {
            content
        }
    }
}

// MARK: A card in its own window

/// A torn-off card: its own editor with autosave, a tab you can drag back onto the main tab bar,
/// and Move to Main Window.
struct TornCardWindow: View {
    @Binding var content: String
    let title: String
    let windowID: UUID
    let writable: Bool
    let editor: EditorState
    let follow: (CardLinkTarget) -> Void
    let moveToMain: () -> Void
    @AppStorage("kasterEditorMode") private var editorMode = NotebauerEditorMode.live.rawValue

    var body: some View {
        VStack(spacing: 0) {
            TornWindowHeader(title: title, systemImage: "doc.text", windowID: windowID, moveToMain: moveToMain)
            MarkdownEditor(text: $content, editor: editor, onFollowLink: follow,
                           live: (NotebauerEditorMode(rawValue: editorMode) ?? .live) == .live)
                .disabled(!writable)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// The top of a torn-off window: its tab (drag it onto the main window's tab bar to put it back)
/// and Move to Main Window.
struct TornWindowHeader: View {
    let title: String
    let systemImage: String
    let windowID: UUID
    let moveToMain: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: systemImage).font(.system(size: 11)).foregroundStyle(.secondary)
                Text(title).font(.system(size: 12, weight: .semibold)).lineLimit(1)
            }
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(ChromeTabShape(radius: 8, flare: 6).fill(Color(nsColor: .textBackgroundColor)))
            .onDrag { NSItemProvider(object: TornOffWindow.dragText(windowID) as NSString) }
            .help("Drag onto the main window's tab bar to put it back")
            Spacer()
            Button(action: moveToMain) { Label("Move to Main Window", systemImage: "macwindow") }
                .buttonStyle(.borderless).font(.system(size: 11))
                .help("Put this back in the main window")
        }
        .padding(.leading, 78).padding(.trailing, 10).padding(.top, 6)
        .frame(height: 38, alignment: .bottom)
        .background(Color.primary.opacity(0.05))
        .overlay(alignment: .bottom) { Rectangle().fill(Color(nsColor: .separatorColor)).frame(height: 1) }
    }
}


// MARK: A manuscript in its own window

/// A manuscript pulled out of Exposition: its own document, editor and stacks.
@MainActor
final class TornManuscript: ObservableObject {
    let model = Exposition()
    let editor = EditorState()
    let stacks = ExpositionStacks()
    @Published var showOutline = true
    @Published var showStack = true
    @Published var rightTab = "stack"

    init?(root: URL, file: URL) {
        guard model.enter(vault: root, restoring: false), model.open(file) else { return nil }
    }
}

struct TornManuscriptWindow: View {
    @ObservedObject var torn: TornManuscript
    @ObservedObject var manuscript: Exposition
    let library: LibraryStore
    let root: URL?
    let windowID: UUID
    let followLink: (CardLinkTarget) -> Void
    let openCard: (LibraryCard) -> Void
    let moveToMain: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            TornWindowHeader(title: manuscript.title, systemImage: "text.alignleft", windowID: windowID, moveToMain: moveToMain)
            ManuscriptPanes(manuscript: manuscript, editor: torn.editor, library: library, stacks: torn.stacks, root: root,
                            showOutline: $torn.showOutline, showStack: $torn.showStack, rightTab: $torn.rightTab,
                            followLink: followLink, openCard: openCard) { _ in EmptyView() }
            if !manuscript.problem.isEmpty {
                Divider()
                Text(manuscript.problem).font(.caption).foregroundStyle(.secondary).padding(6)
            }
        }
    }
}
