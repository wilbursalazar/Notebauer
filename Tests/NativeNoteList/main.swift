@testable import NotebauerApp
import AppKit
import SwiftUI

// The native card list: an AppKit table showing each card's title, first lines and details;
// choosing one row opens that card; choosing several selects them for printing; the open card is
// selected when it changes elsewhere; the right-click menu is built for the clicked row.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    precondition(NotePreview.text("---\nuid: 1\n---\n# Title\n\nLuhmann kept **two** [[Boxes]] of notes.[^1]\n\n[^1]: Source.\n") == "Luhmann kept two Boxes of notes.")
    precondition(NotePreview.text("# Only a title\n") == "")

    let ids = ["Zettel/1-One", "Zettel/2-Two", "Quick/Three"]
    let models = [
        NoteRow(kind: .card, title: "One thinks in order to write", preview: "Writing is not what follows research; it is the medium of thinking itself, and notes are where it happens.", meta: "1 · Today", symbol: "number", favorite: true),
        NoteRow(kind: .card, title: "Branches grow from any card", preview: "A new idea sits beside the card it continues.", meta: "2 · Yesterday", symbol: "number"),
        NoteRow(kind: .card, title: "Quick thought", preview: "", meta: "Monday", symbol: "bolt"),
    ]
    var activated: [String] = []
    var printing: Set<String> = []
    var current: String? = "Zettel/2-Two"
    func list() -> NativeNoteList {
        NativeNoteList(ids: ids, version: "v", row: { models[$0] }, currentID: current, printSelection: printing,
                       onActivate: { activated.append($0) }, onPrintSelection: { printing = $0 },
                       menu: { id in id == nil ? [.item("New Card Here", nil) {}] : [.item("Open", nil) {}, .separator, .submenu("Move to", nil, [.item("Zettel", nil) {}])] },
                       onDrop: { _, _ in true })
    }
    let host = NSHostingView(rootView: AnyView(list().frame(width: 300, height: 400)))
    host.frame = CGRect(x: 0, y: 0, width: 300, height: 400)
    host.appearance = NSAppearance(named: .aqua)
    let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    RunLoop.main.run(until: Date().addingTimeInterval(0.5))
    func find(_ v: NSView) -> NSTableView? { if let t = v as? NSTableView { return t }; for s in v.subviews { if let f = find(s) { return f } }; return nil }
    guard let table = find(host) else { fatalError("no table") }
    precondition(table.numberOfRows == 3)
    precondition(table.selectedRowIndexes == [1], "the open card is selected: \(table.selectedRowIndexes)")
    precondition(activated.isEmpty, "showing the open card doesn't reopen it")
    // Choosing a row opens it.
    table.selectRowIndexes([0], byExtendingSelection: false)
    precondition(activated == ["Zettel/1-One"], "\(activated)")
    // Several rows: chosen for printing, nothing opens.
    table.selectRowIndexes([0, 2], byExtendingSelection: false)
    precondition(printing == ["Zettel/1-One", "Quick/Three"] && activated.count == 1, "\(printing)")
    // The open card changes elsewhere: its row is selected.
    printing = []; current = "Quick/Three"
    host.rootView = AnyView(list().frame(width: 300, height: 400))
    RunLoop.main.run(until: Date().addingTimeInterval(0.3))
    precondition(table.selectedRowIndexes == [2] && activated.count == 1)
    // Right-click: the menu for the clicked row (or the list's empty space).
    let menu = MenuEntry.menu([.item("Open", nil) {}, .separator, .submenu("Move to", nil, [.item("Zettel", nil) {}])])
    precondition(menu.items.map(\.title) == ["Open", "", "Move to"] && menu.items[2].submenu?.items.first?.title == "Zettel")
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("note-list.png"))
    }
    print("Native card list: rows render, choosing opens, several select for printing, the open card stays selected, menus build")
}
