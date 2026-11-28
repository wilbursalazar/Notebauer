@testable import NotebauerCore
import Foundation

// The Index: index cards are the subjects; Register.md converts into index cards through the
// journaled change engine (merging into an existing index card, then trashing the register).
let manager = FileManager.default
let root = manager.temporaryDirectory.appendingPathComponent("notebauer-index-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
let journal = manager.temporaryDirectory.appendingPathComponent("notebauer-index-journal-\(UUID().uuidString)", isDirectory: true)
try! manager.createDirectory(at: root.appendingPathComponent("Zettel"), withIntermediateDirectories: true)
defer { try? manager.removeItem(at: root); try? manager.removeItem(at: journal) }
func write(_ path: String, _ text: String) { try! Data(text.utf8).write(to: root.appendingPathComponent(path)) }
write("Zettel/1-1-Fixed addresses.md", "---\ncard_id: \"1/1\"\n---\n# Fixed addresses\n")
write("Zettel/4-Compounding.md", "---\ncard_id: \"4\"\n---\n# Compounding\n")
write("Zettel/Atomicity.md", "---\ncardify_index: true\n---\n# Atomicity\n\n- [[1-1-Fixed addresses]]\n")
write("Register.md", KeywordRegister.template + "- Atomicity: [[1-1-Fixed addresses]], [[4-Compounding]]\n- Compounding: [[4-Compounding]]\n- Numbering: [[1-1-Fixed addresses]]\n")
func index() -> LibraryIndex { LibraryIndex(snapshot: LibrarySnapshot.load(folder: root)!, root: root) }

// Subjects are index cards, A–Z; Register.md is not one.
precondition(NotebauerIndex.subjects(in: index()).map(\.title) == ["Atomicity"])

// Adding a link: after the last list line, never twice (matched by card name).
let added = NotebauerIndex.adding("4-Compounding", to: "# S\n\n- [[A]]\n\nNotes.")
precondition(added == "# S\n\n- [[A]]\n- [[4-Compounding]]\n\nNotes.", added)
precondition(NotebauerIndex.adding("Zettel/4-Compounding", to: added) == added, "The same card isn't added twice")
precondition(NotebauerIndex.adding("A", to: "# S") == "# S\n\n- [[A]]\n")
let fresh = NotebauerIndex.markdown(subject: "Memory", links: ["A", "B"])
precondition(IndexCardMetadata.isIndex(fresh) && fresh.contains("# Memory\n\n- [[A]]\n- [[B]]\n") && NotebauerFrontmatter.value("uid", in: fresh) != nil)

// Converting Register.md.
let registerText = try! String(contentsOf: root.appendingPathComponent("Register.md"), encoding: .utf8)
let conversion = NotebauerIndex.conversion(registerText: registerText, root: root, index: index())!
precondition(conversion.creates.map(\.subject) == ["Compounding", "Numbering"], "\(conversion.creates.map(\.subject))")
precondition(conversion.creates.allSatisfy { $0.url.deletingLastPathComponent().lastPathComponent == "Index" }, "New index cards go in Index/")
precondition(conversion.merges.map(\.subject) == ["Atomicity"], "A register keyword matching an index card merges into it")
precondition(conversion.merges[0].text.contains("- [[1-1-Fixed addresses]]\n- [[4-Compounding]]"), conversion.merges[0].text)
precondition(NotebauerIndex.conversion(registerText: KeywordRegister.template, root: root, index: index()) == nil, "An empty register needs no conversion")

try! VaultChanges(journalFolder: journal).apply(NotebauerIndex.change(for: conversion, registerText: registerText))
precondition(!manager.fileExists(atPath: root.appendingPathComponent("Register.md").path), "Register.md goes to the Trash")
precondition(NotebauerIndex.subjects(in: index()).map(\.title) == ["Atomicity", "Compounding", "Numbering"])
let numbering = NotebauerIndex.subjects(in: index()).first { $0.title == "Numbering" }!
precondition(NotebauerIndex.entries(of: numbering) == ["1-1-Fixed addresses"])

// Index links print each card's number (the paper Index finds cards in the box).
let printed = NotebauerTypesetter.prepare(numbering.content, links: false, linkNumbers: index().linkNumbers).markdown
precondition(printed.contains("1-1-Fixed addresses <kn>(1/1)</kn>"), printed)
print("Index: subjects, adding links, Register.md conversion, numbered entries passed")
