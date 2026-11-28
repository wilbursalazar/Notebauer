import SwiftUI
import Combine
import AppKit

@MainActor final class EditorWindowCoordinator: ObservableObject {
    static let shared = EditorWindowCoordinator()
    @Published var pendingURL: URL?
    private(set) weak var window: NSWindow?
    private var closeObserver: NSObjectProtocol?

    func claim(_ candidate: NSWindow) -> Bool {
        if let window { return window === candidate }
        window = candidate
        closeObserver = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: candidate, queue: .main) { [weak self, weak candidate] _ in
            MainActor.assumeIsolated {
                guard let self, self.window === candidate else { return }
                self.window = nil
                if let observer = self.closeObserver { NotificationCenter.default.removeObserver(observer) }
                self.closeObserver = nil
            }
        }
        return true
    }

    func showExistingWindow() {
        guard let window else { return }
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
}

private struct EditorWindowProbe: NSViewRepresentable {
    var onClaim: () -> Void
    func makeNSView(context: Context) -> Probe { Probe(onClaim: onClaim) }
    func updateNSView(_ view: Probe, context: Context) { view.onClaim = onClaim }

    final class Probe: NSView {
        var onClaim: () -> Void
        init(onClaim: @escaping () -> Void) { self.onClaim = onClaim; super.init(frame: .zero) }
        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window else { return }
            let coordinator = EditorWindowCoordinator.shared
            if coordinator.claim(window) {
                DispatchQueue.main.async { [weak self, weak window] in
                    guard let self, let window, self.window === window, coordinator.window === window else { return }
                    self.onClaim()
                }
            } else {
                DispatchQueue.main.async { [weak window] in
                    window?.close()
                    coordinator.showExistingWindow()
                }
            }
        }
    }
}

private struct EditorWindowRoot: View {
    @State private var isEditor = false
    var body: some View {
        ZStack {
            if isEditor { ContentView() }
            EditorWindowProbe { isEditor = true }.frame(width: 0, height: 0)
        }
        .handlesExternalEvents(preferring: ["*"], allowing: ["*"])
        .onOpenURL { url in
            // Install buttons on notebauer.com/library.
            if url.scheme?.lowercased() == CommunityLibrary.urlScheme { LibraryInstaller.handle(url); return }
            EditorWindowCoordinator.shared.pendingURL = url
            EditorWindowCoordinator.shared.showExistingWindow()
        }
    }
}

struct CardifyApp: App {
    @NSApplicationDelegateAdaptor(NotebauerAppDelegate.self) private var appDelegate
    var body: some Scene {
        WindowGroup { EditorWindowRoot() }
            .windowStyle(.hiddenTitleBar)
            .commands {
                NotebauerMenuCommands()
                EditorTextSizeCommands()
            }
    }
}

/// View menu shortcuts for the main writing workspace.
struct EditorTextSizeCommands: Commands {
    @AppStorage(EditorTextScale.key) private var interfaceScale = 1.0
    @AppStorage(ExpositionStyle.textScaleKey) private var expositionScale = 1.0
    @FocusedValue(\.notebauerActions) private var actions
    /// In Exposition, ⌘+ / ⌘− size only the writing; elsewhere they zoom the whole interface.
    private var scale: Binding<Double> {
        actions?.textScaleKey == ExpositionStyle.textScaleKey ? $expositionScale : $interfaceScale
    }
    var body: some Commands {
        CommandGroup(after: .toolbar) {
            Button("Zoom In") { scale.wrappedValue = EditorTextScale.bigger(scale.wrappedValue) }
                .keyboardShortcut("=", modifiers: .command).disabled(scale.wrappedValue >= EditorTextScale.steps.last!)
            Button("Zoom Out") { scale.wrappedValue = EditorTextScale.smaller(scale.wrappedValue) }
                .keyboardShortcut("-", modifiers: .command).disabled(scale.wrappedValue <= EditorTextScale.steps.first!)
            Button("Actual Size") { scale.wrappedValue = 1 }
                .keyboardShortcut("0", modifiers: .command).disabled(scale.wrappedValue == 1)
        }
    }
}

final class TypingBenchmark {
    var keys: [Double] = []
    var previews: [Double] = []
    /// Keystroke → the main thread next waits for events, after SwiftUI's own updates have run:
    /// how long the app stays busy because of one keystroke (what makes typing feel slow).
    var settled: [Double] = []
    var activity: NSObjectProtocol?
    var extra: [String] = []
    /// Keystroke → a preview that includes it, measured while typing (what "snappy" means).
    var shown: [Double] = []
    private var unshown: [Date] = []
    private var previewWatch: AnyCancellable?
    /// Watches the typesetter: when a render publishes, every keystroke made before it started is showing.
    @MainActor func watch(_ typeset: TypesetPreview) {
        previewWatch = typeset.$generation.dropFirst().sink { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, let start = TypesetPreview.benchmark?.publishedStart else { return }
                let now = Date()
                self.shown += self.unshown.filter { $0 <= start }.map { now.timeIntervalSince($0) * 1000 }
                self.unshown.removeAll { $0 <= start }
            }
        }
    }
    private var pending: Date?
    private var busySince: Date?
    private var busy: TimeInterval = 0
    private var window: (start: Date, end: Date?)?
    private var observer: CFRunLoopObserver?

    /// Watches the main run loop from the first keystroke until `stop()`. The observer runs last
    /// in each pass, after SwiftUI flushes its transactions.
    func start() {
        window = (Date(), nil)
        let activities = CFRunLoopActivity.beforeWaiting.rawValue | CFRunLoopActivity.afterWaiting.rawValue
        observer = CFRunLoopObserverCreateWithHandler(nil, activities, true, CFIndex.max) { [weak self] _, activity in
            guard let self else { return }
            let now = Date()
            if activity == .beforeWaiting {
                if let since = self.busySince { self.busy += now.timeIntervalSince(since); self.busySince = nil }
                if let pending = self.pending { self.settled.append(now.timeIntervalSince(pending) * 1000); self.pending = nil }
            } else if activity == .afterWaiting {
                self.busySince = now
            }
        }
        CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
        busySince = Date()
    }
    func keystroke(at time: Date) { pending = time; unshown.append(time) }
    func stop() {
        if let observer { CFRunLoopRemoveObserver(CFRunLoopGetMain(), observer, .commonModes) }
        if let since = busySince { busy += Date().timeIntervalSince(since) }
        window?.end = Date()
    }

    func report(_ typeset: TypesetPreview.Benchmark?) {
        func summary(_ values: [Double]) -> String {
            let sorted = values.sorted(); guard !sorted.isEmpty else { return "none" }
            return String(format: "median %.0f ms, p90 %.0f ms, max %.0f ms (n=%d)", sorted[sorted.count / 2], sorted[Int(Double(sorted.count - 1) * 0.9)], sorted.last!, sorted.count)
        }
        let span = window.flatMap { w in w.end.map { $0.timeIntervalSince(w.start) } } ?? 0
        let lines = ["keystroke handling: " + summary(keys),
                     "keystroke→app idle again: " + summary(settled),
                     "keystroke→preview showing it (while typing): " + summary(shown),
                     String(format: "main thread busy while typing: %.0f%% of %.1f s", span > 0 ? busy / span * 100 : 0, span),
                     "keystroke→render starts: " + summary(typeset?.requested ?? []),
                     "render (Typst): " + summary(typeset?.rendered ?? []),
                     "last keystroke→preview updated: " + summary(previews)] + extra
        FileHandle.standardError.write(Data(lines.map { "NOTEBAUER_BENCH " + $0 + "\n" }.joined().utf8))
    }
}
