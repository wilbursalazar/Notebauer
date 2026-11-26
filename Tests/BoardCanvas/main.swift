@testable import KasterApp
import AppKit
import SwiftUI

// Boards as in Obsidian Canvas: groups hold what's inside them (moving a group moves its cards),
// lines connect cards and stacks (once, either way round) and go when a card leaves; old boards
// without groups or lines still open. KASTER_SNAPSHOT_DIR saves a picture of the canvas.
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
    let vault = FileManager.default.temporaryDirectory.appendingPathComponent("kaster-canvas-\(UUID().uuidString)", isDirectory: true)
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
    if ProcessInfo.processInfo.environment["KASTER_SNAPSHOT_DIR"] != nil { window.appearance = NSAppearance(named: .darkAqua); host.appearance = NSAppearance(named: .darkAqua) }
    window.makeKeyAndOrderFront(nil)
    RunLoop.main.run(until: Date().addingTimeInterval(2.5))
    host.layoutSubtreeIfNeeded()
    if let dir = ProcessInfo.processInfo.environment["KASTER_SNAPSHOT_DIR"] {
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("board-canvas.png"))
    }
    UserDefaults.standard.removeObject(forKey: "kasterBoardZoom")
    print("Board canvas: groups move what's inside, lines connect cards, old boards still open")
}
