@testable import NotebauerApp
import AppKit
import SwiftUI

// Stacks live in folders: a folder's stacks (on its folder board) show under it in the sidebar,
// above its subfolders; choosing one lists its cards in the stack's order; a folder's stack takes
// only that folder's cards; a manuscript's section stacks live in the manuscript's folder.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    // The logic.
    let research = ["Clement of Rome", "Irenaeus", "Cyprian"].map { title in
        LibraryCard(url: URL(fileURLWithPath: "/v/Research/\(title).md"), path: "Research/\(title)", title: title, cardID: nil, content: "# \(title)\n")
    }
    let outside = LibraryCard(url: URL(fileURLWithPath: "/v/Quick/Note.md"), path: "Quick/Note", title: "Note", cardID: nil, content: "# Note\n")
    var boards: [NamedBoard] = []
    let made = BoardStacks.newStack("Historical evidence", inFolder: "Research", in: &boards)
    precondition(boards.count == 1 && boards[0].sourceFolder == "Research", "the folder's board, made once")
    let again = BoardStacks.newStack("Councils", inFolder: "Research", in: &boards)
    precondition(boards.count == 1 && again.board == made.board, "same folder, same board")
    let added = BoardStacks.add([research[2], research[0], outside, research[1]], to: made.pile, onBoard: made.board, in: &boards)
    precondition(added == 3, "only the folder's cards join its stack: \(added)")
    precondition(boards[0].members(of: made.pile).map(\.path) == ["Research/Cyprian", "Research/Clement of Rome", "Research/Irenaeus"], "in the order added")
    precondition(BoardStacks.add([research[0]], to: made.pile, onBoard: made.board, in: &boards) == 0, "once each")
    var manuscript = NamedBoard(name: "Exposition · Draft"); manuscript.manuscript = "Workspaces/Exposition/Draft.md"
    manuscript.piles = [BoardPile(title: "Chapter 2", position: .zero)]
    boards.append(manuscript)
    let listed = BoardStacks.byFolder(boards)
    precondition(listed["Research"]?.map(\.title) == ["Historical evidence", "Councils"] && listed["Research"]?.first?.count == 3)
    precondition(listed["Workspaces/Exposition"]?.map(\.title) == ["Draft · Chapter 2"], "a manuscript's stacks live in its folder")

    // The sidebar: the stack shows under Research; choosing it lists its cards in order.
    let vault = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-stacks-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: vault) }
    try! FileManager.default.createDirectory(at: vault.appendingPathComponent("Research/Sub"), withIntermediateDirectories: true)
    for title in ["Clement of Rome", "Irenaeus", "Cyprian"] { try! "# \(title)\n\nText.\n".write(to: vault.appendingPathComponent("Research/\(title).md"), atomically: true, encoding: .utf8) }
    try! "# Deeper\n".write(to: vault.appendingPathComponent("Research/Sub/Deeper.md"), atomically: true, encoding: .utf8)
    var saved: [NamedBoard] = []
    let stack = BoardStacks.newStack("Historical evidence", inFolder: "Research", in: &saved)
    let files = research.map { LibraryCard(url: vault.appendingPathComponent($0.path + ".md"), path: $0.path, title: $0.title, cardID: nil, content: $0.content) }
    BoardStacks.add([files[2], files[0], files[1]], to: stack.pile, onBoard: stack.board, in: &saved)
    try! BoardFiles.save(saved, replacing: [], at: BoardFiles.url(vault))
    let store = LibraryStore()
    store.scan(folder: vault.path)
    RunLoop.main.run(until: Date().addingTimeInterval(1))
    let sidebar = CardSidebar(store: store, currentURL: nil, openURLs: [], draftTitle: "", draftID: nil, notesFolder: vault.path, saveFolder: vault.path,
                              refreshToken: UUID(), onOpen: { _ in true }, onOpenParallel: { _ in }, onReveal: { _ in }, onDuplicate: { _ in },
                              onRename: { _ in }, onTrash: { _ in }, onCopyPath: { _ in }, onMove: { _, _ in }, onNew: {}, onChooseFolder: {},
                              onSettings: {}, onPrint: { _, _ in }, lastPrint: Date(), onNewFolder: { _ in }, onRenameFolder: { _ in },
                              onNewCardIn: { _ in }, onNewFolderInFinder: { _ in }, onReorder: { _ in }, onOpenFolderBoard: { _ in }, onOpenBoards: { _ in },
                              initialSelection: .stack(board: stack.board, pile: stack.pile))
        .frame(width: 560, height: 600)
    let host = NSHostingView(rootView: sidebar)
    host.frame = CGRect(x: 0, y: 0, width: 560, height: 600)
    let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    UserDefaults.standard.set(true, forKey: "notebauerSidebarFolderExpanded.test")
    RunLoop.main.run(until: Date().addingTimeInterval(1))
    host.layoutSubtreeIfNeeded()
    func all<T: NSView>(_ type: T.Type, in view: NSView) -> [T] { (view as? T).map { [$0] } ?? [] + view.subviews.flatMap { all(type, in: $0) } }
    guard let outline = all(NSOutlineView.self, in: host).first else { fatalError("no library outline") }
    // Open Research to see inside it.
    for row in 0..<outline.numberOfRows {
        if let item = outline.item(atRow: row) as? LibraryOutlineItem, item.node.id == "folder:Research" { outline.expandItem(item) }
    }
    RunLoop.main.run(until: Date().addingTimeInterval(0.3))
    var ids: [String] = []
    for row in 0..<outline.numberOfRows { if let item = outline.item(atRow: row) as? LibraryOutlineItem { ids.append(item.node.id) } }
    let stackID = "stack:\(stack.board.uuidString):\(stack.pile.uuidString)"
    guard let stackRow = ids.firstIndex(of: stackID), let research = ids.firstIndex(of: "folder:Research"), let sub = ids.firstIndex(of: "folder:Research/Sub") else {
        fatalError("stack under its folder: \(ids)")
    }
    precondition(research < stackRow && stackRow < sub, "the stack sits under Research, above its subfolders: \(ids)")
    precondition(ids.firstIndex(of: "nav:manuscripts").map { $0 < research } == true, "Exposition is first in Folders: \(ids)")
    // The card list: the stack's cards in its order.
    guard let table = all(NSTableView.self, in: host).first(where: { !($0 is NSOutlineView) }) else { fatalError("no card list") }
    var titles: [String] = []
    for row in 0..<table.numberOfRows {
        if let cell = table.view(atColumn: 0, row: row, makeIfNecessary: true) { titles.append(all(NSTextField.self, in: cell).map(\.stringValue).first { !$0.isEmpty } ?? "") }
    }
    precondition(titles.filter { $0 != "Unsaved draft" }.prefix(3).map { $0 } == ["Cyprian", "Clement of Rome", "Irenaeus"], "the stack's order: \(titles)")
    // A card dropped on a theme takes it as its theme (its first tag).
    let tagged = "---\nuid: a\n---\n# Adoptionism\n\nText.\n\n#heresy #Christology\n"
    precondition(CardSyntax.settingTheme("councils", in: tagged) == "---\nuid: a\n---\n# Adoptionism\n\nText.\n\n#councils #heresy #Christology\n")
    precondition(CardSyntax.settingTheme("heresy", in: tagged) == nil, "already its theme")
    precondition(CardSyntax.settingTheme("quote", in: "# Plain\n\nNo tags here.\n") == "# Plain\n\nNo tags here.\n\n#quote\n", "no tags: a line of its own")
    precondition(CardSyntax.settingTheme("quote", in: "# Plain\n\n`#notatag` in code") == "# Plain\n\n`#notatag` in code\n\n#quote", "code isn't a tag")
    precondition(CardSyntax.firstTag(in: CardSyntax.settingTheme("councils", in: tagged)!) == "councils")
    // A folder linked to a manuscript section: its cards join and stay in step with it.
    do {
        let linkVault = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-link-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: linkVault) }
        try! FileManager.default.createDirectory(at: linkVault.appendingPathComponent("Evidence"), withIntermediateDirectories: true)
        for title in ["Clement", "Irenaeus"] { try! "# \(title)\n".write(to: linkVault.appendingPathComponent("Evidence/\(title).md"), atomically: true, encoding: .utf8) }
        try! "# Mine\n".write(to: linkVault.appendingPathComponent("Mine.md"), atomically: true, encoding: .utf8)
        func index() -> LibraryIndex { LibraryIndex(snapshot: LibrarySnapshot.load(folder: linkVault)!, root: linkVault) }
        var board = NamedBoard(name: "Exposition · Draft"); board.manuscript = "Workspaces/Exposition/Draft.md"
        let pile = BoardPile(title: "Chapter 2", position: .zero)
        board.piles = [pile]
        var idx = index()
        ManuscriptBoards.link(folder: "Evidence", to: pile.id, in: &board, cards: idx.cards, index: idx)
        precondition(Set(board.members(of: pile.id).map(\.path)) == ["Evidence/Clement", "Evidence/Irenaeus"], "the folder's cards joined")
        precondition(board.piles[0].folders == ["Evidence"])
        // A card added by hand, and your own order (Irenaeus first).
        _ = ManuscriptBoards.attach(idx.cards.first { $0.path == "Mine" }!, to: pile.id, in: &board)
        let irenaeus = board.members(of: pile.id).first { $0.path == "Evidence/Irenaeus" }!
        board.reorder(irenaeus.id, before: board.members(of: pile.id).first!.id, inStack: pile.id)
        // A new card in the folder arrives at the end; the order you set stays.
        try! "# Cyprian\n".write(to: linkVault.appendingPathComponent("Evidence/Cyprian.md"), atomically: true, encoding: .utf8)
        idx = index()
        ManuscriptBoards.syncLinkedFolders(&board, cards: idx.cards, index: idx)
        precondition(board.members(of: pile.id).map(\.path) == ["Evidence/Irenaeus", "Evidence/Clement", "Mine", "Evidence/Cyprian"], "\(board.members(of: pile.id).map(\.path))")
        // A card moved out of the folder leaves the stack; one taken out by hand stays out.
        try! FileManager.default.moveItem(at: linkVault.appendingPathComponent("Evidence/Clement.md"), to: linkVault.appendingPathComponent("Clement.md"))
        ManuscriptBoards.detach("Evidence/Cyprian", from: pile.id, in: &board)
        idx = index()
        ManuscriptBoards.syncLinkedFolders(&board, cards: idx.cards, index: idx)
        precondition(board.members(of: pile.id).map(\.path) == ["Evidence/Irenaeus", "Mine"], "moved out and taken out: \(board.members(of: pile.id).map(\.path))")
        // Unlinking takes the folder's cards out; the card added by hand stays.
        ManuscriptBoards.unlink(folder: "Evidence", from: pile.id, in: &board)
        precondition(board.members(of: pile.id).map(\.path) == ["Mine"] && board.piles[0].folders == nil, "unlinked")
        // Saved and read back.
        let data = try! JSONEncoder().encode([board])
        precondition(try! JSONDecoder().decode([NamedBoard].self, from: data) == [board])
        print("  linked folder: joins, keeps your order, follows the folder, unlinks")
    }

    print("Folder stacks: stacks live in their folders, listed in their own order; a folder's stack takes its folder's cards")
}
