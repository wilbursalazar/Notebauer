@testable import NotebauerApp
import AppKit
import SwiftUI

// Tear-off windows: a torn-off tab's drag carries its window, the presenter opens one window per
// item where it was dropped and closes those removed (without reporting them as closed by you),
// and closing a window yourself is reported. NOTEBAUER_SNAPSHOT_DIR saves the card window.
func wait(_ seconds: Double, until done: () -> Bool = { false }) {
    let end = Date().addingTimeInterval(seconds)
    while Date() < end, !done() { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let id = UUID()
    precondition(TornOffWindow.id(fromDrag: TornOffWindow.dragText(id)) == id)
    precondition(TornOffWindow.id(fromDrag: "some text") == nil && TornOffWindow.id(fromDrag: "notebauer-window:nope") == nil)

    var closed: [UUID] = []
    var items = [TornOffWindow(kind: .card(UUID()), origin: CGPoint(x: 400, y: 700))]
    final class Box { var view: AnyView = AnyView(EmptyView()) }
    let content: (TornOffWindow) -> AnyView = { item in
        AnyView(TornCardWindow(content: .constant("# Writing is thinking\n\nNotes grow by connection."), title: "Writing is thinking",
                               windowID: item.id, writable: true, editor: EditorState(), follow: { _ in }, moveToMain: {}))
    }
    func presenter() -> some View {
        TornOffWindowsPresenter(items: items, title: { _ in "Writing is thinking" }, content: content, onClose: { closed.append($0) })
    }
    let host = NSHostingView(rootView: AnyView(presenter()))
    let main = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 200, height: 100), styleMask: [.titled], backing: .buffered, defer: false)
    main.contentView = host
    wait(0.5)
    func tornWindows() -> [NSWindow] { NSApp.windows.filter { $0 !== main && $0.isVisible && $0.title == "Writing is thinking" } }
    precondition(tornWindows().count == 1, "one window per torn-off item")
    let window = tornWindows()[0]
    precondition(abs(window.frame.minX - 340) < 2 && abs(window.frame.maxY - 712) < 2, "opened where it was dropped: \(window.frame)")
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"], let view = window.contentView {
        view.appearance = NSAppearance(named: .aqua)
        wait(0.5)
        let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds)!
        view.cacheDisplay(in: view.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("torn-card.png"))
    }
    // Put back (removed from the list): the window closes, and that isn't reported as closed by you.
    let first = items[0].id
    items = []
    host.rootView = AnyView(presenter())
    wait(0.5)
    precondition(tornWindows().isEmpty && closed.isEmpty, "\(closed)")
    // A second window, closed with its close button: reported.
    items = [TornOffWindow(kind: .card(UUID()), origin: nil)]
    host.rootView = AnyView(presenter())
    wait(0.5)
    precondition(tornWindows().count == 1)
    tornWindows()[0].performClose(nil)
    wait(0.5) { !closed.isEmpty }
    precondition(closed == [items[0].id] && closed != [first])
    print("Tear-off windows: drag text, one window per item at the drop point, put back closes quietly, closing is reported")
}
