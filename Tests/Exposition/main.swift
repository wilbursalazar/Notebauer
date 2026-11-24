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
