import SwiftUI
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
            EditorWindowCoordinator.shared.pendingURL = url
            EditorWindowCoordinator.shared.showExistingWindow()
        }
    }
}

struct CardifyApp: App {
    @NSApplicationDelegateAdaptor(KasterAppDelegate.self) private var appDelegate
    var body: some Scene {
        WindowGroup { EditorWindowRoot() }
            .windowStyle(.hiddenTitleBar)
            .commands {
                KasterMenuCommands()
                EditorTextSizeCommands()
            }
    }
}

/// View ▸ Bigger / Smaller / Actual Size: the editor's on-screen text size only.
struct EditorTextSizeCommands: Commands {
    @AppStorage(EditorTextScale.key) private var editorScale = 1.0
    var body: some Commands {
        CommandGroup(after: .toolbar) {
            Button("Bigger Editor Text") { editorScale = EditorTextScale.bigger(editorScale) }
                .keyboardShortcut("=", modifiers: .command).disabled(editorScale >= EditorTextScale.steps.last!)
            Button("Smaller Editor Text") { editorScale = EditorTextScale.smaller(editorScale) }
                .keyboardShortcut("-", modifiers: .command).disabled(editorScale <= EditorTextScale.steps.first!)
            Button("Normal Editor Text") { editorScale = 1 }
                .keyboardShortcut("0", modifiers: .command).disabled(editorScale == 1)
        }
    }
}

final class TypingBenchmark {
    var keys: [Double] = []
    var previews: [Double] = []
    var activity: NSObjectProtocol?
    func report(_ typeset: TypesetPreview.Benchmark?) {
        func summary(_ values: [Double]) -> String {
            let sorted = values.sorted(); guard !sorted.isEmpty else { return "none" }
            return String(format: "median %.0f ms, p90 %.0f ms, max %.0f ms (n=%d)", sorted[sorted.count / 2], sorted[Int(Double(sorted.count - 1) * 0.9)], sorted.last!, sorted.count)
        }
        let lines = ["keystroke handling: " + summary(keys),
                     "keystroke→render starts: " + summary(typeset?.requested ?? []),
                     "render (Typst): " + summary(typeset?.rendered ?? []),
                     "keystroke→preview updated: " + summary(previews)]
        FileHandle.standardError.write(Data(lines.map { "KASTER_BENCH " + $0 + "\n" }.joined().utf8))
    }
}
