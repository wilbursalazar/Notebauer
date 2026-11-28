@testable import NotebauerApp
import AppKit
import SwiftUI

// The writing flow in Exposition: the outline lists #, ## and ### headings, each with its own
// stack of research; moving between sections or documents brings up their stacks; a passage
// becomes a card in one step (it joins its section's stack and links back); links to a manuscript
// and plain clicks on links work.
final class KeyWindow: NSWindow { override var isKeyWindow: Bool { true } }

MainActor.assumeIsolated {
    _ = NSApplication.shared
    let vault = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-flow-\(UUID().uuidString)", isDirectory: true)
    let folder = vault.appendingPathComponent(Exposition.directory, isDirectory: true)
    try! FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try! FileManager.default.createDirectory(at: vault.appendingPathComponent("Zettel"), withIntermediateDirectories: true)
    try! "# Clement of Rome\n\nBishop of Rome.\n".write(to: vault.appendingPathComponent("Zettel/Clement of Rome.md"), atomically: true, encoding: .utf8)
    let draft = "# Chapter 1\n\nOpening.\n\n# Chapter 2\n\n## Historical evidence\n\nThe earliest witnesses agree. Clement wrote to Corinth around 96.\n\n### Clement\n\nSee [[Clement of Rome]] for more.\n"
    try! draft.write(to: folder.appendingPathComponent("Draft.md"), atomically: true, encoding: .utf8)
    try! "# Other book\n\n## Part one\n".write(to: folder.appendingPathComponent("Other.md"), atomically: true, encoding: .utf8)
    defer { try? FileManager.default.removeItem(at: vault) }

    // The outline: all three levels.
    let sections = ManuscriptOutline.sections(in: draft)
    precondition(sections.map(\.title) == ["Chapter 1", "Chapter 2", "Historical evidence", "Clement"], "\(sections.map(\.title))")
    precondition(sections.map(\.level) == [1, 1, 2, 3], "### is a subsection")

    let defaults = UserDefaults(suiteName: "notebauer-flow-\(UUID().uuidString)")!
    let manuscript = Exposition(defaults: defaults)
    precondition(manuscript.enter(vault: vault, restoring: false))
    precondition(manuscript.open(folder.appendingPathComponent("Draft.md")))
    let library = LibraryStore()
    library.scan(folder: vault.path)
    let stacks = ExpositionStacks()
    let editor = EditorState()
    var followed: [CardLinkTarget] = []
    final class Flags: ObservableObject { @Published var outline = true; @Published var stack = true; @Published var tab = "stack" }
    let flags = Flags()
    struct Host: View {
        @ObservedObject var flags: Flags
        let manuscript: Exposition, editor: EditorState, library: LibraryStore, stacks: ExpositionStacks, root: URL
        let follow: (CardLinkTarget) -> Void
        var body: some View {
            ManuscriptPanes(manuscript: manuscript, editor: editor, library: library, stacks: stacks, root: root,
                            showOutline: $flags.outline, showStack: $flags.stack, rightTab: $flags.tab,
                            followLink: follow, openCard: { _ in }) { _ in EmptyView() }
                .frame(width: 1200, height: 760)
        }
    }
    let host = NSHostingView(rootView: Host(flags: flags, manuscript: manuscript, editor: editor, library: library, stacks: stacks,
                                            root: vault.resolvingSymlinksInPath().standardizedFileURL, follow: { followed.append($0) }))
    host.frame = CGRect(x: 0, y: 0, width: 1200, height: 760)
    let window = KeyWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    if ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] != nil {
        window.appearance = NSAppearance(named: .darkAqua); host.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = .windowBackgroundColor
        host.wantsLayer = true; host.layer?.backgroundColor = NSColor(srgbRed: 0.11, green: 0.11, blue: 0.12, alpha: 1).cgColor
    }
    window.makeKeyAndOrderFront(nil)
    let wait = { (s: Double) in RunLoop.main.run(until: Date().addingTimeInterval(s)) }
    wait(1.2)
    guard let view = editor.view as? LinkCompletionTextView else { fatalError("no editor") }
    window.makeFirstResponder(view)

    // Every section has its own stack on the manuscript's board, ### included.
    for section in sections { precondition(stacks.ref(forSection: section.key) != nil, "a stack for \(section.title)") }
    let evidence = stacks.ref(forSection: "Historical evidence")!, clement = stacks.ref(forSection: "Clement")!
    precondition(evidence != clement, "a subsection has a stack of its own")

    // A passage becomes a card: in Research, in its section's stack, linking back.
    let ns = view.string as NSString
    let passage = ns.range(of: "Clement wrote to Corinth around 96.")
    view.setSelectedRange(passage)
    wait(0.2)
    precondition(view.makeCard != nil, "Make Card from Selection is offered in the manuscript")
    let menu = view.menu(for: NSEvent.mouseEvent(with: .rightMouseDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!)
    precondition(menu?.items.first?.title == "Make Card from Selection", "in the right-click menu")
    view.makeCard?(passage)
    wait(0.8)
    let research = vault.appendingPathComponent("Research")
    let made = (try? FileManager.default.contentsOfDirectory(at: research, includingPropertiesForKeys: nil)) ?? []
    precondition(made.count == 1, "one card made in Research: \(made)")
    let content = try! String(contentsOf: made[0], encoding: .utf8)
    precondition(content.contains("Clement wrote to Corinth around 96.") && content.contains("From [[Draft#Historical evidence]]"), content)
    precondition(view.string == draft, "the writing stays as it was")
    let boards = try! BoardFiles.read(BoardFiles.url(vault))
    let board = boards.first { $0.id == evidence.board }!
    precondition(board.members(of: evidence.stack).contains { $0.path == "Research/" + made[0].lastPathComponent }, "joins the section's stack")
    print("  made: \(made[0].lastPathComponent) in Historical evidence's stack")

    // A plain click on a link (on a line you aren't editing) follows it.
    view.setSelectedRange(NSRange(location: 2, length: 0))
    wait(0.3)
    guard let manager = view.layoutManager, let container = view.textContainer else { fatalError() }
    let linkRange = (view.string as NSString).range(of: "[[Clement of Rome]]")
    manager.ensureLayout(for: container)
    let rect = manager.boundingRect(forGlyphRange: manager.glyphRange(forCharacterRange: NSRange(location: linkRange.location + 4, length: 3), actualCharacterRange: nil), in: container)
        .offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
    let point = view.convert(NSPoint(x: rect.midX, y: rect.midY), to: nil)
    let click = NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    view.mouseDown(with: click)
    precondition(followed == [.wiki("Clement of Rome")], "a plain click followed the link: \(followed)")
    // On the line you're editing, a click places the cursor instead.
    view.setSelectedRange(NSRange(location: linkRange.location - 2, length: 0))
    wait(0.3)
    precondition(view.followableLink(at: click) == nil, "editing the link's line: no jump")

    // The research pane: every section's stack at once (Follow mode by default).
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        _ = dir
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("exposition-flow.png"))
    }

    // Another document: its own sections and stacks.
    precondition(manuscript.open(folder.appendingPathComponent("Other.md")))
    wait(0.8)
    precondition(stacks.ref(forSection: "Part one") != nil && stacks.ref(forSection: "Historical evidence") == nil, "the other document's stacks")
    precondition(stacks.board?.id != evidence.board, "the other document's board")

    // The + picker: folders, stacks and boards, with their cards (a picture to look at).
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        let picker = StackAddPicker(title: "Historical evidence", cards: library.snapshot.cards, boards: stacks.boards, index: library.index,
                                    members: ["Zettel/Clement of Rome"], toggle: { _ in }, addAll: { _ in })
        let pickerHost = NSHostingView(rootView: picker.background(Color(nsColor: .windowBackgroundColor)))
        pickerHost.frame = CGRect(x: 0, y: 0, width: 380, height: 500)
        pickerHost.appearance = NSAppearance(named: .darkAqua)
        let pickerWindow = NSWindow(contentRect: pickerHost.frame, styleMask: [.titled], backing: .buffered, defer: false)
        pickerWindow.appearance = NSAppearance(named: .darkAqua)
        pickerWindow.contentView = pickerHost
        wait(0.5)
        let rep = pickerHost.bitmapImageRepForCachingDisplay(in: pickerHost.bounds)!
        pickerHost.cacheDisplay(in: pickerHost.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("stack-add-picker.png"))
    }

    // Dropping on a section: a card, a whole folder (in its order), or a stack (in its order).
    let zettel = vault.appendingPathComponent("Zettel", isDirectory: true)
    try! "# Irenaeus\n".write(to: zettel.appendingPathComponent("Irenaeus.md"), atomically: true, encoding: .utf8)
    library.scan(folder: vault.path)
    wait(1.0)
    let folderCards = StackDrops.cards(for: [zettel], root: vault, library: library.snapshot.cards, index: library.index) { _ in [] }
    precondition(Set(folderCards.map(\.title)) == ["Clement of Rome", "Irenaeus"], "a folder brings its cards: \(folderCards.map(\.title))")
    let stackLink = StackDrops.link(board: evidence.board, stack: evidence.stack)
    let fromStack = StackDrops.cards(for: [stackLink], root: vault, library: library.snapshot.cards, index: library.index) { ref in
        ref == evidence ? stacks.cards(at: ref, index: library.index) : []
    }
    precondition(fromStack.count == stacks.cards(at: evidence, index: library.index).count, "a stack brings its cards")
    let mixed = StackDrops.cards(for: [zettel, zettel.appendingPathComponent("Irenaeus.md")], root: vault, library: library.snapshot.cards, index: library.index) { _ in [] }
    precondition(mixed.count == 2, "each card once: \(mixed.map(\.title))")

    // A board from research cards: one stack per section, in order.
    let researchCards = library.snapshot.cards.filter { $0.path.hasPrefix("Zettel/") }
    let madeBoard = stacks.makeBoard(named: "Draft · Research", groups: [("Chapter 2", researchCards), ("Empty", [])])!
    let savedBoard = try! BoardFiles.read(BoardFiles.url(vault)).first { $0.id == madeBoard }!
    precondition(savedBoard.name == "Draft · Research" && savedBoard.piles.map(\.title) == ["Chapter 2"], "one stack per section with cards")
    precondition(savedBoard.members(of: savedBoard.piles[0].id).count == researchCards.count)

    // Card-from-passage titles.
    precondition(ManuscriptCards.title(for: "The earliest witnesses agree. More.") == "The earliest witnesses agree")
    precondition(ManuscriptCards.title(for: "one two three four five six seven eight nine ten") == "one two three four five six seven eight…")
    print("Exposition flow: ### in the outline, a stack per section and document, cards from passages, links followed")
}
