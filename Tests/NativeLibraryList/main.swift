@testable import NotebauerApp
import AppKit
import SwiftUI

// The native Library: sections fold (and remember it), the current list is selected, choosing a
// row reports it (⌘ for combining tags), folders open as left, and drops land on folders only.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    var chosen: [(String, Bool)] = []
    var folded: [(String, Bool)] = []
    var expanded: [(String, Bool)] = []
    let nodes = [
        LibraryNode(id: "section:Library", kind: .group, title: "Library", children: [
            LibraryNode(id: "nav:all", kind: .nav, title: "All Cards", symbol: "square.stack", count: 12),
            LibraryNode(id: "action:search", kind: .action, title: "Search", symbol: "magnifyingglass", detail: "⌘F"),
        ]),
        LibraryNode(id: "section:Tags", kind: .group, title: "Tags", children: [
            LibraryNode(id: "tag:writing", kind: .tag, title: "writing", symbol: "number", count: 5),
        ]),
        LibraryNode(id: "section:Folders", kind: .group, title: "Folders", children: [
            LibraryNode(id: "folder:Zettel", kind: .folder, title: "Zettel", symbol: "folder", children: [
                LibraryNode(id: "folder:Zettel/Sub", kind: .folder, title: "Sub", symbol: "folder"),
            ]),
            LibraryNode(id: "folder:Quick", kind: .folder, title: "Quick", symbol: "folder"),
        ]),
    ]
    let list = NativeLibraryList(nodes: nodes, selectedID: "nav:all", collapsedSections: ["Tags"], expandedFolders: ["Zettel"],
                                 onSelect: { chosen.append(($0, $1)) }, onSectionFolded: { folded.append(($0, $1)) },
                                 onFolderExpanded: { expanded.append(($0, $1)) }, menu: { _ in [] }, dragURL: { _ in nil }, onDrop: { _, _ in true })
    let host = NSHostingView(rootView: AnyView(list.frame(width: 220, height: 400)))
    host.frame = CGRect(x: 0, y: 0, width: 220, height: 400)
    let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    RunLoop.main.run(until: Date().addingTimeInterval(0.5))
    func find(_ v: NSView) -> NSOutlineView? { if let t = v as? NSOutlineView { return t }; for s in v.subviews { if let f = find(s) { return f } }; return nil }
    guard let outline = find(host) else { fatalError("no outline") }
    func id(_ row: Int) -> String? { (outline.item(atRow: row) as? LibraryOutlineItem)?.node.id }
    let rows = (0..<outline.numberOfRows).compactMap(id)
    // Tags folded; Zettel open (Sub showing); Library and Folders open.
    precondition(rows == ["section:Library", "nav:all", "action:search", "section:Tags", "section:Folders", "folder:Zettel", "folder:Zettel/Sub", "folder:Quick"], "\(rows)")
    precondition(outline.selectedRow == 1, "the current list is selected")
    precondition(chosen.isEmpty && folded.isEmpty && expanded.isEmpty, "restoring the layout reports nothing")
    // Choosing a folder.
    outline.selectRowIndexes([7], byExtendingSelection: false)
    precondition(chosen.last?.0 == "folder:Quick", "\(chosen)")
    // Folding a section and a folder is reported (to be remembered).
    outline.collapseItem(outline.item(atRow: 0))
    precondition(folded.last?.0 == "Library" && folded.last?.1 == false, "\(folded)")
    if let zettel = (0..<outline.numberOfRows).first(where: { id($0) == "folder:Zettel" }) {
        outline.collapseItem(outline.item(atRow: zettel))
        precondition(expanded.last?.0 == "Zettel" && expanded.last?.1 == false, "\(expanded)")
    }
    print("Native Library: sections fold and remember, the current list is selected, rows report choices, folders keep their state")
}
