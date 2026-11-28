@testable import NotebauerCore
import Foundation

// Files dragged in from Finder: notes move into the folder they were dropped on, PDFs and images
// into Attachments, other things stay where they are; one journaled change; links resolve.
let fm = FileManager.default
let base = fm.temporaryDirectory.appendingPathComponent("notebauer-import-\(UUID().uuidString)").resolvingSymlinksInPath()
let root = base.appendingPathComponent("Vault", isDirectory: true)
let finder = base.appendingPathComponent("Downloads", isDirectory: true)
let journal = base.appendingPathComponent("Journal", isDirectory: true)
try fm.createDirectory(at: root.appendingPathComponent("Zettel"), withIntermediateDirectories: true)
try fm.createDirectory(at: finder.appendingPathComponent("A folder"), withIntermediateDirectories: true)
defer { try? fm.removeItem(at: base) }
func put(_ url: URL, _ text: String) throws { try Data(text.utf8).write(to: url) }

try put(root.appendingPathComponent("Zettel/Idea.md"), "# Existing idea\n")
try put(root.appendingPathComponent("Zettel/Card.md"), "# Card\n")
try put(finder.appendingPathComponent("Idea.md"), "# Dropped idea\n")
try put(finder.appendingPathComponent("Plain note.txt"), "Some text\n")
try put(finder.appendingPathComponent("Lim report (draft).pdf"), "%PDF-1.4\n")
try put(finder.appendingPathComponent("photo.JPG"), "jpg")
try put(finder.appendingPathComponent("archive.zip"), "zip")

let dropped = ["Idea.md", "Plain note.txt", "Lim report (draft).pdf", "photo.JPG", "archive.zip", "A folder"]
    .map { finder.appendingPathComponent($0) } + [root.appendingPathComponent("Zettel/Card.md")]
precondition(VaultImport.kind(of: finder.appendingPathComponent("A folder", isDirectory: true)) == .folder, "folders come in whole")
let plan = VaultImport.plan(dropped, into: root.appendingPathComponent("Zettel", isDirectory: true), root: root)

// A taken name gets " 2"; .txt becomes a .md card; attachments go to Attachments (made once).
precondition(plan.notes.map { $0.to.lastPathComponent } == ["Idea 2.md", "Plain note.md"], "\(plan.notes)")
precondition(plan.notes.allSatisfy { $0.to.deletingLastPathComponent().lastPathComponent == "Zettel" })
precondition(plan.attachments.map { $0.to.lastPathComponent } == ["Lim report (draft).pdf", "photo.JPG"])
precondition(plan.attachments.allSatisfy { $0.to.deletingLastPathComponent().lastPathComponent == "Attachments" })
precondition(plan.change.steps.filter { if case .makeFolder = $0 { return true }; return false }.count == 1)
// The zip is left alone (the folder comes in whole); the card already in the vault is not part of it.
precondition(plan.skipped.sorted() == ["archive.zip"], "\(plan.skipped)")
precondition(plan.items.contains { $0.kind == .folder && $0.to.lastPathComponent == "A folder" })
precondition(!plan.items.contains { $0.from.lastPathComponent == "Card.md" })
precondition(plan.message.hasPrefix("Moved 2 notes, 2 attachments, 1 folder into Notebauer."), plan.message)
precondition(plan.message.contains("archive.zip"))

try VaultChanges(journalFolder: journal).apply(plan.change)
precondition(fm.fileExists(atPath: root.appendingPathComponent("Zettel/Idea 2.md").path))
let existing = try String(contentsOf: root.appendingPathComponent("Zettel/Idea.md"), encoding: .utf8)
precondition(existing == "# Existing idea\n", "never overwritten")
precondition(!fm.fileExists(atPath: finder.appendingPathComponent("Idea.md").path), "notes are moved, not copied")
precondition(fm.fileExists(atPath: root.appendingPathComponent("Attachments/Lim report (draft).pdf").path))
precondition(fm.fileExists(atPath: finder.appendingPathComponent("archive.zip").path))

// Two files with the same name in one drop don't collide.
let other = base.appendingPathComponent("Other", isDirectory: true)
try fm.createDirectory(at: other, withIntermediateDirectories: true)
try put(other.appendingPathComponent("Same.md"), "a"); try put(finder.appendingPathComponent("Same.md"), "b")
let twins = VaultImport.plan([other.appendingPathComponent("Same.md"), finder.appendingPathComponent("Same.md")], into: root, root: root)
precondition(twins.items.map { $0.to.lastPathComponent } == ["Same.md", "Same 2.md"])

// The link inserted into a card is relative to the card and opens the file.
let card = root.appendingPathComponent("Zettel/Card.md")
let pdf = root.appendingPathComponent("Attachments/Lim report (draft).pdf")
let link = VaultImport.link(to: pdf, from: card, root: root)
precondition(link == "[Lim report (draft).pdf](../Attachments/Lim%20report%20%28draft%29.pdf)", link)
precondition(VaultImport.link(to: pdf, from: nil, root: root) == "[Lim report (draft).pdf](Attachments/Lim%20report%20%28draft%29.pdf)")
let target = String(link[link.range(of: "](")!.upperBound...].dropLast())
let resolved = CardLinkNavigation.resolve(.url(target), folder: root, currentFile: card)
guard case .external(let opened) = resolved else { fatalError("attachment link should open the file: \(target) → \(resolved)") }
precondition(opened.standardizedFileURL.path == pdf.standardizedFileURL.path, opened.path)
// Missing attachments and files outside the vault are not opened.
if case .external = CardLinkNavigation.resolve(.url("../Attachments/missing.pdf"), folder: root, currentFile: card) { fatalError("missing file opened") }
if case .external = CardLinkNavigation.resolve(.url("../../Downloads/archive.zip"), folder: root, currentFile: card) { fatalError("outside file opened") }
try put(finder.appendingPathComponent("outside.pdf"), "%PDF")
if case .external = CardLinkNavigation.resolve(.url("../../Downloads/outside.pdf"), folder: root, currentFile: card) { fatalError("outside PDF opened") }
// Note links still behave as before.
if case .failure(let message) = CardLinkNavigation.resolve(.url("notes.docx"), folder: root, currentFile: card) {
    precondition(message == "Only Markdown note links can be opened in Notebauer.")
} else { fatalError("non-note link should fail") }
print("Finder drops: notes and attachments move in safely, links open attachments")

// A folder dragged in from Finder comes in whole, with what's inside it.
do {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-folder-import-\(UUID().uuidString)", isDirectory: true)
    let vault = base.appendingPathComponent("Vault", isDirectory: true)
    let outside = base.appendingPathComponent("Research notes", isDirectory: true)
    try! FileManager.default.createDirectory(at: vault, withIntermediateDirectories: true)
    try! FileManager.default.createDirectory(at: outside.appendingPathComponent("Sub"), withIntermediateDirectories: true)
    try! "# A\n".write(to: outside.appendingPathComponent("A.md"), atomically: true, encoding: .utf8)
    try! "# B\n".write(to: outside.appendingPathComponent("Sub/B.md"), atomically: true, encoding: .utf8)
    defer { try? FileManager.default.removeItem(at: base) }
    precondition(VaultImport.kind(of: outside) == .folder)
    let plan = VaultImport.plan([outside], into: vault, root: vault)
    precondition(plan.items.count == 1 && plan.items[0].kind == .folder && plan.items[0].to.lastPathComponent == "Research notes", "\(plan.items)")
    try! VaultChanges(journalFolder: base.appendingPathComponent("journal")).apply(plan.change)
    precondition(FileManager.default.fileExists(atPath: vault.appendingPathComponent("Research notes/Sub/B.md").path), "moved in whole")
    print("Vault import: a folder comes in whole")
}
