@testable import NotebauerApp
import AppKit
import SwiftUI

// Boards as in Obsidian Canvas: groups hold what's inside them (moving a group moves its cards),
// lines connect cards and stacks (once, either way round) and go when a card leaves; old boards
// without groups or lines still open. NOTEBAUER_SNAPSHOT_DIR saves a picture of the canvas.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    var board = NamedBoard(name: "Canvas")
    board.freeform = true
    let a = BoardPin(uid: nil, path: "Research/Clement of Rome", position: CGPoint(x: 60, y: 90))
    let b = BoardPin(uid: nil, path: "Research/Irenaeus", position: CGPoint(x: 520, y: 90))
    let c = BoardPin(uid: nil, path: "Research/Cyprian", position: CGPoint(x: 60, y: 520))
    board.pins = [a, b, c]
    board.groups = [BoardGroup(title: "Apostolic Fathers", frame: CGRect(x: 30, y: 40, width: 900, height: 380))]
    precondition(board.members(ofGroup: board.groups[0].id) == [a.id, b.id], "the group holds the cards inside it")
    board.moveGroup(board.groups[0].id, by: CGSize(width: 100, height: 20))
    precondition(board.pins[0].position == CGPoint(x: 160, y: 110) && board.pins[1].position == CGPoint(x: 620, y: 110), "its cards move with it")
    precondition(board.pins[2].position == CGPoint(x: 60, y: 520), "a card outside stays")
    board.connect(a.id, b.id); board.connect(b.id, a.id); board.connect(a.id, a.id)
    precondition(board.links.count == 1, "one line per pair, none to itself")
    board.connect(a.id, c.id)
    board.links[1].label = "taught"
    var removed = board
    removed.pins.removeAll { $0.id == c.id }
    removed.pruneLinks()
    precondition(removed.links.count == 1, "a line goes with its card")
    // Saved and read back; an old board (no groups or lines) still reads.
    let data = try! JSONEncoder().encode([board])
    precondition(try! JSONDecoder().decode([NamedBoard].self, from: data) == [board])
    let old = #"[{"id":"\#(UUID().uuidString)","name":"Old","pins":[],"freeform":true,"snap":false}]"#
    let read = try! JSONDecoder().decode([NamedBoard].self, from: Data(old.utf8))
    precondition(read[0].groups.isEmpty && read[0].links.isEmpty)

    // The canvas draws (and a picture, to look at).
    let vault = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-canvas-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: vault) }
    try! FileManager.default.createDirectory(at: vault.appendingPathComponent("Research"), withIntermediateDirectories: true)
    for title in ["Clement of Rome", "Irenaeus", "Cyprian"] {
        try! "# \(title)\n\nA father of the Church.\n".write(to: vault.appendingPathComponent("Research/\(title).md"), atomically: true, encoding: .utf8)
    }
    try! BoardFiles.save([board], replacing: [], at: BoardFiles.url(vault))
    let store = LibraryStore()
    store.scan(folder: vault.path)
    RunLoop.main.run(until: Date().addingTimeInterval(1))
    UserDefaults.standard.set(0.6, forKey: "kasterBoardZoom")
    final class Choice: ObservableObject { @Published var id: UUID?; init(_ id: UUID) { self.id = id } }
    let choice = Choice(board.id)
    struct Host: View {
        @ObservedObject var choice: Choice
        let root: URL; let store: LibraryStore
        var body: some View {
            BoardView(root: root, library: store, settings: BoardPrintSettings(size: 9, dots: false, portrait: false, engine: .typst, color: .black), selection: $choice.id, open: { _ in })
                .frame(width: 1100, height: 760)
        }
    }
    let host = NSHostingView(rootView: Host(choice: choice, root: vault, store: store))
    host.frame = CGRect(x: 0, y: 0, width: 1100, height: 760)
    let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    if ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] != nil { window.appearance = NSAppearance(named: .darkAqua); host.appearance = NSAppearance(named: .darkAqua) }
    window.makeKeyAndOrderFront(nil)
    RunLoop.main.run(until: Date().addingTimeInterval(2.5))
    host.layoutSubtreeIfNeeded()
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("board-canvas.png"))
    }
    // The native canvas: a drag moves a card (snapping to another's edge), a drag on empty space
    // chooses the cards it crosses, and a pinch zooms.
    func all<T: NSView>(_ type: T.Type, in view: NSView) -> [T] { (view as? T).map { [$0] } ?? [] + view.subviews.flatMap { all(type, in: $0) } }
    guard let canvas = all(BoardCanvas.CanvasView.self, in: host).first else { fatalError("no native canvas") }
    let zoomNow = BoardZoom.clamped(UserDefaults.standard.double(forKey: "kasterBoardZoom"))
    func event(_ type: NSEvent.EventType, at point: CGPoint, flags: NSEvent.ModifierFlags = []) -> NSEvent {
        NSEvent.mouseEvent(with: type, location: canvas.convert(point, to: nil), modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime,
                           windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
    }
    func drag(from a: CGPoint, to b: CGPoint, flags: NSEvent.ModifierFlags = []) {
        _ = canvas.handle(event(.leftMouseDown, at: a, flags: flags))
        for step in 1...8 {
            let t = CGFloat(step) / 8
            _ = canvas.handle(event(.leftMouseDragged, at: CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t), flags: flags))
        }
        _ = canvas.handle(event(.leftMouseUp, at: b, flags: flags))
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
    }
    func saved() -> NamedBoard { try! BoardFiles.read(BoardFiles.url(vault)).first { $0.id == board.id }! }
    let before = saved()
    let cyprian = before.pins.first { $0.path == "Research/Cyprian" }!
    let clement = before.pins.first { $0.path == "Research/Clement of Rome" }!
    // Cyprian sits below Clement; drag it right by about 150 points, a little off Clement's left edge.
    let grab = CGPoint(x: cyprian.position.x * zoomNow + 40, y: cyprian.position.y * zoomNow + 40)
    let along = (clement.position.x - cyprian.position.x) * zoomNow + 4   // 4 points past Clement's left edge
    drag(from: grab, to: CGPoint(x: grab.x + along, y: grab.y))
    let moved = saved().pins.first { $0.id == cyprian.id }!
    precondition(abs(moved.position.x - clement.position.x) < 0.5, "snapped to Clement's left edge: \(moved.position.x) vs \(clement.position.x)")
    precondition(abs(moved.position.y - cyprian.position.y) < 0.5, "same height: \(moved.position.y)")
    print("  dragged Cyprian: x \(Int(cyprian.position.x)) → \(Int(moved.position.x)) (snapped to Clement at \(Int(clement.position.x)))")
    // A drag across empty space chooses what it crosses (here both cards in the group).
    let groupFrame = saved().groups[0].frame
    drag(from: CGPoint(x: 8, y: (groupFrame.maxY + 30) * zoomNow), to: CGPoint(x: 1000, y: 10))
    precondition(canvas.parent?.chosen.count == 2, "a box across empty space chose the two cards: \(String(describing: canvas.parent?.chosen.count))")
    // (A pinch can't be synthesized in a test; zoom is checked by eye in the snapshot.)
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("board-canvas-after.png"))
    }
    UserDefaults.standard.removeObject(forKey: "kasterBoardZoom")
    print("Board canvas: groups move what's inside, lines connect cards, drags snap, a box chooses cards, old boards still open")
}
