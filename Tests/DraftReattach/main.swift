@testable import NotebauerCore
import Foundation

// At launch, a remembered draft goes back over its file only when the file is exactly as
// Notebauer last saved it. Otherwise the file wins and the draft is kept aside.
let saved = "# Reading cards\n\nFirst version.\n"
let savedData = Data(saved.utf8)
let savedDigest = DraftReattach.digest(savedData)

// The draft equals the file: nothing to decide.
precondition(DraftReattach.decide(draft: saved, disk: saved, diskData: savedData, lastSaved: nil) == .reattach)
precondition(DraftReattach.decide(draft: saved, disk: saved, diskData: savedData, lastSaved: "stale") == .reattach)

// Unsaved edits to an unchanged file come back (and are then autosaved).
let edited = "# Reading cards\n\nFirst version, edited before quitting.\n"
precondition(DraftReattach.decide(draft: edited, disk: saved, diskData: savedData, lastSaved: savedDigest) == .reattach,
             "unsaved edits to an unchanged file are kept")

// The file changed while Notebauer was closed (Obsidian, iCloud, a restore): the disk version wins,
// even though the draft looks like the same card.
let newer = "# Reading cards\n\nEdited in another app.\n"
precondition(DraftReattach.decide(draft: saved, disk: newer, diskData: Data(newer.utf8), lastSaved: savedDigest) == .keepDisk,
             "a stale draft never overwrites a newer file")

// The remembered file now points at another card (its digest is the old card's): the draft
// must not be written there.
let other = "# Link before you file\n\nA different card.\n"
precondition(DraftReattach.decide(draft: saved, disk: other, diskData: Data(other.utf8), lastSaved: savedDigest) == .keepDisk,
             "another card's draft is never written into this file")

// Remembered by an older Notebauer with no digest: only a draft of visibly the same card comes back.
precondition(DraftReattach.decide(draft: edited, disk: saved, diskData: savedData, lastSaved: nil) == .reattach)
precondition(DraftReattach.decide(draft: saved, disk: other, diskData: Data(other.utf8), lastSaved: nil) == .keepDisk,
             "with no digest, another card's draft is not put back")
precondition(DraftReattach.decide(draft: "no title", disk: "also none", diskData: Data("also none".utf8), lastSaved: nil) == .keepDisk)

// Digests round-trip through the stored JSON.
let json = DraftReattach.json(from: ["markdown": savedData, "outline": Data("- a\n".utf8)])
let read = DraftReattach.digests(from: json)
precondition(read["markdown"] == savedDigest && read["outline"] == DraftReattach.digest(Data("- a\n".utf8)) && read.count == 2)
precondition(DraftReattach.digests(from: "").isEmpty && DraftReattach.digests(from: "not json").isEmpty)

// Kept drafts are named after the card and time, and never replace one another.
let folder = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-recovered-\(UUID().uuidString)", isDirectory: true)
defer { try? FileManager.default.removeItem(at: folder) }
let card = URL(fileURLWithPath: "/vault/Research/Reading cards.md")
let moment = Date(timeIntervalSince1970: 1_795_000_000)
let first = try! DraftReattach.preserve(saved, for: card, in: folder, now: moment)
let second = try! DraftReattach.preserve(edited, for: card, in: folder, now: moment)
precondition(first.lastPathComponent.hasPrefix("Reading cards (unsaved draft, ") && first.pathExtension == "md", first.lastPathComponent)
precondition(first != second && second.lastPathComponent.hasSuffix(" 2).md"), second.lastPathComponent)
precondition(try! String(contentsOf: first, encoding: .utf8) == saved && (try! String(contentsOf: second, encoding: .utf8)) == edited)

print("Draft reattach: unsaved edits return, newer files and other cards are never overwritten, drafts are kept passed")
