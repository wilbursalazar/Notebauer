@testable import NotebauerCore
import Foundation
import PDFKit

let manager = FileManager.default
let work = manager.temporaryDirectory.appendingPathComponent("notebauer-capture-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
defer { try? manager.removeItem(at: work) }
let vault = work.appendingPathComponent("My Vault", isDirectory: true)
try! manager.createDirectory(at: vault.appendingPathComponent("Zettel"), withIntermediateDirectories: true)

// MARK: Quick Open ranking
func card(_ path: String, _ title: String, id: String? = nil, text: String = "") -> LibraryCard {
    LibraryCard(url: vault.appendingPathComponent(path + ".md"), path: path, title: title, cardID: id, content: "# \(title)\n\n\(text)")
}
let cards = [
    card("Zettel/2-3-Retrieval beats rereading", "Retrieval beats rereading", id: "2/3"),
    card("Quick/Spaced retrieval practice", "Spaced retrieval practice"),
    card("Zettel/2-1b-Links make serendipity", "Links make serendipity", id: "2/1b", text: "retrieval of distant cards"),
    card("Research/Rereading feels productive", "Rereading feels productive"),
]
let ranked = QuickOpen.rank(cards, query: "retrieval").map(\.title)
precondition(ranked == ["Retrieval beats rereading", "Spaced retrieval practice", "Links make serendipity"], "\(ranked)")
precondition(QuickOpen.rank(cards, query: "2/1b").first?.title == "Links make serendipity")
precondition(QuickOpen.rank(cards, query: "rereading retrieval").map(\.title) == ["Retrieval beats rereading"])
precondition(QuickOpen.rank(cards, query: "  ").isEmpty && QuickOpen.rank(cards, query: "nothing like this").isEmpty)
precondition(QuickOpen.rank(cards, query: "re", limit: 2).count == 2)

// MARK: Capture panel saving
precondition(QuickCapture.save(title: "  ", body: "\n", root: vault) == .failure(.empty))
precondition(QuickCapture.save(title: "Idea", body: "", root: nil) == .failure(.noVault))
guard case .success(let first) = QuickCapture.save(title: "Notes fall apart without links", body: "Seen in the old vault.", root: vault) else { fatalError("capture failed") }
precondition(first.path.hasSuffix("/Quick/Notes fall apart without links.md"))
let saved = try! String(contentsOf: first, encoding: .utf8)
precondition(NotebauerFrontmatter.value("uid", in: saved) != nil, "captured cards get a permanent uid")
precondition(saved.contains("# Notes fall apart without links\n\nSeen in the old vault.\n"))
// The same title never overwrites: the second becomes "… 2".
guard case .success(let second) = QuickCapture.save(title: "Notes fall apart without links", body: "Again", root: vault) else { fatalError() }
precondition(second.lastPathComponent == "Notes fall apart without links 2.md")
precondition((try! String(contentsOf: first, encoding: .utf8)) == saved)
// No title: the thought's first line becomes the title; nothing at all typed: refused.
guard case .success(let untitled) = QuickCapture.save(title: "", body: "Ask why the index decays\nmore detail", root: vault) else { fatalError() }
precondition(untitled.lastPathComponent == "Ask why the index decays.md")
precondition(QuickCapture.title("", body: "", now: Date(timeIntervalSince1970: 0)).hasPrefix("Quick note "))
precondition(QuickCapture.title("A/B: test", body: "") == "A/B: test")
guard case .success(let slashed) = QuickCapture.save(title: "A/B: test", body: "", root: vault) else { fatalError() }
precondition(!slashed.lastPathComponent.contains("/") && !slashed.lastPathComponent.contains(":"))

// MARK: Daily snapshots
let base = work.appendingPathComponent("Snapshots", isDirectory: true)
let snapshots = VaultSnapshots(root: vault, base: base, keep: 3)
let day: TimeInterval = 86_400
let start = Date(timeIntervalSince1970: 1_790_000_000)
precondition(snapshots.isDue(now: start))
guard case .taken = snapshots.takeIfDue(now: start) else { fatalError("first snapshot failed") }
precondition(!snapshots.isDue(now: start) && snapshots.takeIfDue(now: start) == .notDue, "one snapshot per day")
for offset in 1...4 { guard case .taken = snapshots.takeIfDue(now: start.addingTimeInterval(Double(offset) * day)) else { fatalError() } }
let kept = snapshots.list()
precondition(kept.count == 3, "only the newest \(snapshots.keep) are kept: \(kept.map(\.url.lastPathComponent))")
precondition(kept.first!.date > kept.last!.date && kept.allSatisfy { $0.bytes > 0 })
// Two vaults with the same name never share snapshots.
let other = work.appendingPathComponent("elsewhere/My Vault", isDirectory: true)
try! manager.createDirectory(at: other, withIntermediateDirectories: true)
precondition(VaultSnapshots(root: other, base: base).folder != snapshots.folder)

// Restore: the vault comes back as it was, and the current one is set aside, never deleted.
let restoredFile = vault.appendingPathComponent("Quick/Notes fall apart without links.md")
try! Data("changed after the snapshot".utf8).write(to: restoredFile)
try! Data("new since".utf8).write(to: vault.appendingPathComponent("Quick/Later.md"))
guard case .success(let aside) = snapshots.restore(kept.first!, now: start) else { fatalError("restore failed") }
precondition((try! String(contentsOf: restoredFile, encoding: .utf8)) == saved, "restored text matches the snapshot")
precondition(!manager.fileExists(atPath: vault.appendingPathComponent("Quick/Later.md").path))
precondition(aside.lastPathComponent.hasPrefix("My Vault (before restore "))
precondition((try! String(contentsOf: aside.appendingPathComponent("Quick/Later.md"), encoding: .utf8)) == "new since", "the replaced vault is kept beside it")
// A broken snapshot changes nothing.
let bogus = VaultSnapshots.Snapshot(url: base.appendingPathComponent("missing.zip"), date: start, bytes: 0)
let before = try! manager.contentsOfDirectory(atPath: vault.appendingPathComponent("Quick").path).sorted()
guard case .failure = snapshots.restore(bogus) else { fatalError("bogus restore should fail") }
precondition(try! manager.contentsOfDirectory(atPath: vault.appendingPathComponent("Quick").path).sorted() == before)

// MARK: Habit trackers and to-dos typeset by Typst
var tracker = HabitTracker(title: "Daily \"writing\" #1", rows: [HabitRow(name: "Write one card", checked: [true, false, true, false, false, false, false]),
                                                               HabitRow(name: "Link it [twice] \\ $5", checked: Array(repeating: false, count: 7))])
let markup = tracker.typstMarkup
precondition(markup.contains("kcheck(true), kcheck(false), kcheck(true)"))
precondition(markup.contains("\"Daily \\\"writing\\\" #1\"") && markup.contains("\"Link it [twice] \\\\ $5\""), "names are Typst string literals")
precondition(markup.contains("table.header"), "the day header repeats on continuation cards")
let prepared = NotebauerTypesetter.prepare(tracker.markdown, links: false)
precondition(prepared.typst != nil, "a habit tracker file is laid out as a grid")
precondition(NotebauerTypesetter.prepare("# Notes\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n", links: false).typst == nil, "ordinary tables stay Markdown")
let source = NotebauerTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false))
precondition(source.contains("#let kcheck(done)") && source.contains("task-list-marker: checked => kcheck(checked)"))
if NotebauerTypesetter.isAvailable(.typst) {
    tracker.rows += (0..<30).map { HabitRow(name: "Habit number \($0) with a longer name", checked: Array(repeating: $0 % 2 == 0, count: 7)) }
    for portrait in [false, true] {
        guard case .success(let data) = NotebauerTypesetter.render([NotebauerTypesetter.prepare(tracker.markdown, links: false)], layout: .card(portrait: portrait, fontSize: 9, dotGrid: true), engine: .typst) else { fatalError("habit grid failed to typeset") }
        let pages = PDFDocument(data: data)!.pageCount
        precondition(pages >= 2, "a long tracker continues onto more cards")
        let text = PDFDocument(data: data)!.page(at: 1)!.string ?? ""
        precondition(text.contains("Mon") && text.contains("Sun"), "the day header repeats on the next card")
    }
    let todo = TodoList(title: "Errands", rows: [TodoItem(text: "Buy cards", done: true), TodoItem(text: "Print", done: false)])
    guard case .success(let data) = NotebauerTypesetter.render([NotebauerTypesetter.prepare(todo.printMarkdown, links: false)], layout: .card(portrait: false, fontSize: 9, dotGrid: false), engine: .typst) else { fatalError("to-do list failed to typeset") }
    precondition((PDFDocument(data: data)!.string ?? "").contains("Buy cards"))
}
print("Quick Open ranking, capture saving, daily snapshots with restore, and Typst habits and to-dos passed")
