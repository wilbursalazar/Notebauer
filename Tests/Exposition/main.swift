@testable import NotebauerCore
import Foundation

let vault = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
let suite = "NotebauerManuscriptTest-" + UUID().uuidString
let defaults = UserDefaults(suiteName: suite)!
defer { try? FileManager.default.removeItem(at: vault); defaults.removePersistentDomain(forName: suite) }
try FileManager.default.createDirectory(at: vault, withIntermediateDirectories: true)
let card = vault.appendingPathComponent("Evidence.md")
try Data("# Evidence".utf8).write(to: card)
let session = Exposition(defaults: defaults)
precondition(session.enter(vault: vault) && session.files.isEmpty && session.file == nil)
let original = "# A chapter\r\n\r\nAn argument supported by [[Evidence]]."
session.edit(original)
RunLoop.main.run(until: Date().addingTimeInterval(1))
let file = session.file!
precondition(file.lastPathComponent == "A chapter.md" && session.saved)
let firstData = try Data(contentsOf: file)
precondition(firstData == Data(original.utf8))
session.edit("# A different opening\n\nMore text.")
precondition(session.flush() && session.file == file)
session.newManuscript()
session.edit(original)
precondition(session.flush() && session.file != file && session.files.count == 2)
let returned = Exposition(defaults: defaults)
precondition(returned.enter(vault: vault) && returned.file == session.file && returned.text == original)
precondition(returned.open(file))
let external = "# Edited in another app"
try Data(external.utf8).write(to: file)
returned.refresh()
precondition(returned.text == external)
returned.edit("# My uncommitted change")
try Data("# Concurrent change".utf8).write(to: file)
precondition(!returned.flush() && !returned.problem.isEmpty)
let recovered = Exposition(defaults: defaults)
precondition(recovered.enter(vault: vault) && recovered.text == "# My uncommitted change")
precondition(recovered.flush(copy: true) && recovered.file != file && recovered.saved)
precondition(try! String(contentsOf: file) == "# Concurrent change")
precondition(try! String(contentsOf: recovered.file!) == "# My uncommitted change")
let snapshot = LibrarySnapshot.load(folder: vault)!
precondition(snapshot.cards.map(\.path) == ["Evidence"])
precondition(snapshot.updating(session.files, root: vault).cards.map(\.path) == ["Evidence"])
precondition(!SidebarFolders.paths(in: vault).contains(Exposition.directory))
precondition(!NotebauerVault.migrationPlan(root: vault, artifactFolders: [:]).steps.contains { Exposition.contains($0.from, in: vault) })
precondition(!recovered.open(card))
print("Manuscripts autosave, reopen, isolate references, preserve external edits, recover a draft and stay outside card organization.")

// Folders inside Exposition: a new manuscript saves in the folder it was started in, opens and
// reopens from there, follows a move, and the sidebar's catalog lists it with its folder.
let book = Exposition(defaults: defaults)
precondition(book.enter(vault: vault, restoring: false))
book.newManuscript(in: "My Book/Part One")
precondition(book.newManuscriptFolder == "My Book/Part One")
book.edit("# Chapter 1\n\nIt begins.")
precondition(book.flush())
let chapter = book.file!
precondition(chapter.deletingLastPathComponent().lastPathComponent == "Part One" && book.displayName(chapter) == "My Book/Part One/Chapter 1")
precondition(book.files.contains(chapter) && book.newManuscriptFolder == "")
precondition(book.open(file) && book.open(chapter) && book.text == "# Chapter 1\n\nIt begins.")
book.newManuscript(in: "../Escape")
precondition(book.newManuscriptFolder == "")   // never outside Exposition's folder
precondition(book.open(chapter))
let reopened = Exposition(defaults: defaults)
precondition(reopened.enter(vault: vault) && reopened.file?.standardizedFileURL.path == chapter.standardizedFileURL.path)
let shelf = Exposition.catalog(vault: vault)
precondition(shelf.folders == ["My Book", "My Book/Part One"])
precondition(shelf.cards.contains { $0.path == Exposition.directory + "/My Book/Part One/Chapter 1" && $0.title == "Chapter 1" })
precondition(shelf.cards.count == book.files.count)
// Moving the open manuscript (as the sidebar does): it keeps saving to the new place.
let partTwo = chapter.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Part Two", isDirectory: true)
try FileManager.default.createDirectory(at: partTwo, withIntermediateDirectories: true)
let movedChapter = partTwo.appendingPathComponent("Chapter 1.md")
try FileManager.default.moveItem(at: chapter, to: movedChapter)
book.relocate(from: chapter, to: movedChapter)
book.edit("# Chapter 1\n\nIt begins again.")
precondition(book.flush() && book.file == movedChapter && !FileManager.default.fileExists(atPath: chapter.path))
precondition(try! String(contentsOf: movedChapter) == "# Chapter 1\n\nIt begins again.")
precondition(LibrarySnapshot.load(folder: vault)!.cards.map(\.path) == ["Evidence"])
print("Manuscripts in Exposition's folders save there, reopen, follow moves and are listed with their folders.")

// A folder's order: by name until arranged; arranged names first, new ones after; renames keep
// their place; contents list folders first, then manuscripts, directly inside only.
precondition(ManuscriptOrder.arrange(["b.md", "a.md", "c.md"], saved: []) == ["a.md", "b.md", "c.md"])
precondition(ManuscriptOrder.arrange(["b.md", "a.md", "c.md", "d.md"], saved: ["c.md", "gone.md", "a.md"]) == ["c.md", "a.md", "b.md", "d.md"])
precondition(ManuscriptOrder.moving(["c.md"], before: "a.md", in: ["a.md", "b.md", "c.md"]) == ["c.md", "a.md", "b.md"])
precondition(ManuscriptOrder.moving(["a.md"], before: nil, in: ["a.md", "b.md", "c.md"]) == ["b.md", "c.md", "a.md"])
precondition(ManuscriptOrder.moving(["a.md"], before: "a.md", in: ["a.md", "b.md"]) == ["b.md", "a.md"])
let shelfRoot = vault.appendingPathComponent(Exposition.directory, isDirectory: true)
let bookFolder = shelfRoot.appendingPathComponent("My Book", isDirectory: true)
for name in ["Zeta.md", "Alpha.md"] { try Data("# \(name)".utf8).write(to: bookFolder.appendingPathComponent(name)) }
var listing = Exposition.catalog(vault: vault)
var inBook = ManuscriptOrder.contents(of: "My Book", folders: listing.folders, manuscripts: listing.cards, base: shelfRoot)
precondition(inBook.folders == ["My Book/Part One", "My Book/Part Two"])
precondition(inBook.manuscripts.map(\.title) == ["Alpha", "Zeta"])
try ManuscriptOrder.write(["Zeta.md", "Part Two", "Alpha.md", "Part One"], in: bookFolder)
precondition(Exposition.catalog(vault: vault).cards.count == listing.cards.count)   // the order file isn't a manuscript
inBook = ManuscriptOrder.contents(of: "My Book", folders: listing.folders, manuscripts: listing.cards, base: shelfRoot)
precondition(inBook.folders == ["My Book/Part Two", "My Book/Part One"] && inBook.manuscripts.map(\.title) == ["Zeta", "Alpha"])
let renamedZeta = bookFolder.appendingPathComponent("Omega.md")
try FileManager.default.moveItem(at: bookFolder.appendingPathComponent("Zeta.md"), to: renamedZeta)
ManuscriptOrder.renamed(from: bookFolder.appendingPathComponent("Zeta.md"), to: renamedZeta)
listing = Exposition.catalog(vault: vault)
inBook = ManuscriptOrder.contents(of: "My Book", folders: listing.folders, manuscripts: listing.cards, base: shelfRoot)
precondition(inBook.manuscripts.map(\.title) == ["Omega", "Alpha"])
let top = ManuscriptOrder.contents(of: "", folders: listing.folders, manuscripts: listing.cards, base: shelfRoot)
precondition(top.folders == ["My Book"] && !top.manuscripts.contains { $0.path.contains("My Book/") })
print("Exposition folders keep the order you arrange, list folders first and keep renamed items in place.")
