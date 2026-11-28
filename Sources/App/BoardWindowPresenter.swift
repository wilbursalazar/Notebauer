import SwiftUI
import AppKit

/// Keeps the expanded board attached to the editor's vault and selection in a normal Mac window.
struct BoardWindowPresenter<Content: View>: NSViewRepresentable {
    @Binding var request: UUID?
    @ViewBuilder let content: () -> Content

    func makeNSView(context: Context) -> NSView { NSView() }
    func makeCoordinator() -> Coordinator { Coordinator() }

    func updateNSView(_ view: NSView, context: Context) {
        let owner = context.coordinator
        guard let request else { owner.window?.close(); return }
        owner.onClose = { closed in
            DispatchQueue.main.async { if self.request == closed { self.request = nil } }
        }
        if let host = owner.host { host.rootView = content() }
        else {
            let host = NSHostingController(rootView: content())
            let window = NSWindow(contentViewController: host)
            window.styleMask = [.titled, .closable, .miniaturizable, .resizable]
            window.title = "Notebauer Boards"
            window.isReleasedWhenClosed = false
            window.collectionBehavior.insert(.fullScreenPrimary)
            window.contentMinSize = NSSize(width: 500, height: 340)
            let screen = view.window?.screen?.visibleFrame ?? NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1200, height: 800)
            window.setContentSize(NSSize(width: min(1120, screen.width * 0.9), height: min(740, screen.height * 0.86)))
            window.center()
            window.setFrameAutosaveName("Notebauer Boards")
            window.delegate = owner
            owner.host = host
            owner.window = window
        }
        if owner.presented != request {
            owner.presented = request
            if owner.window?.isMiniaturized == true { owner.window?.deminiaturize(nil) }
            owner.window?.makeKeyAndOrderFront(nil)
        }
    }

    static func dismantleNSView(_ view: NSView, coordinator: Coordinator) {
        coordinator.window?.delegate = nil
        coordinator.window?.close()
    }

    final class Coordinator: NSObject, NSWindowDelegate {
        var window: NSWindow?
        var host: NSHostingController<Content>?
        var presented: UUID?
        var onClose: ((UUID) -> Void)?
        func windowWillClose(_ notification: Notification) {
            if let presented { onClose?(presented) }
            window = nil
            host = nil
            presented = nil
        }
    }
}
