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

let folder = vault.appendingPathComponent("Sources", isDirectory: true)
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
try Data("# Source".utf8).write(to: folder.appendingPathComponent("Source.md"))
let boardID = try BoardFiles.openFolder("Sources", in: vault)
let draft = "# Chapter One\r\n\r\nFirst section.\r\n## Detail\r\nText.\r\n# Chapter Two\r\nSecond section."
let headings = ExpositionSection.headings(in: draft)
precondition(headings.count == 3 && headings.map(\.level) == [1, 2, 1])
let edit = headings[0].attachmentEdit(stacks: [boardID], in: draft)
let annotated = (draft as NSString).replacingCharacters(in: edit.range, with: edit.replacement)
let attached = ExpositionSection.headings(in: annotated)
precondition(attached[0].stacks == [boardID] && attached[0].anchor != nil)
precondition(ExpositionSection.publicationText(annotated) == draft)
let rename = (annotated as NSString).replacingCharacters(in: attached[0].heading, with: "# Renamed Chapter")
precondition(ExpositionSection.headings(in: rename)[0].anchor == attached[0].anchor)
let move = ExpositionSection.siblingMove(attached[0], earlier: false, in: annotated)!
let reordered = (annotated as NSString).replacingCharacters(in: move.range, with: move.replacement)
let reorderedSections = ExpositionSection.headings(in: reordered)
precondition(reorderedSections.map(\.title) == ["Chapter Two", "Chapter One", "Detail"])
precondition(reorderedSections[1].stacks == [boardID] && reorderedSections[1].anchor == attached[0].anchor)
let fenced = "\u{0060}\u{0060}\u{0060}md\n# Not a heading\n" + edit.replacement + "\u{0060}\u{0060}\u{0060}\n# Real heading"
precondition(ExpositionSection.headings(in: fenced).map(\.title) == ["Real heading"])
precondition(ExpositionSection.publicationText(fenced) == fenced)
let repeated = ExpositionSection.metadata(attached[0].anchor!, stacks: [boardID]) + "\n# A\n" + ExpositionSection.metadata(attached[0].anchor!, stacks: [boardID]) + "\n# B"
precondition(ExpositionSection.headings(in: repeated)[1].stacks.isEmpty)
let persisted = Exposition(defaults: defaults)
precondition(persisted.enter(vault: vault))
persisted.newManuscript()
persisted.edit(annotated)
precondition(persisted.flush())
let storedFile = persisted.file!
let reopened = Exposition(defaults: defaults)
precondition(reopened.enter(vault: vault) && reopened.file == storedFile)
precondition(reopened.sections[0].anchor == attached[0].anchor && reopened.sections[0].stacks == [boardID])
precondition(reopened.publicationText == draft)
reopened.selectSection(at: reopened.sections[2].heading.location)
precondition(reopened.activeSection?.title == "Chapter Two" && reopened.activeSection?.stacks.isEmpty == true)
print("Contextual research markers preserve section identity, order, publication text and folder references.")
