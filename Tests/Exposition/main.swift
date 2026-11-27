@testable import KasterCore
import Foundation

let vault = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
let suite = "KasterManuscriptTest-" + UUID().uuidString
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
precondition(!KasterVault.migrationPlan(root: vault, artifactFolders: [:]).steps.contains { Exposition.contains($0.from, in: vault) })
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
