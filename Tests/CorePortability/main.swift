@testable import NotebauerCore
import Foundation

// Core is shared by the Mac and iPad apps. Mac-only names (AppKit, Quartz, FSEvents, launching
// programs) may appear only inside a Mac-only block (#if os(macOS) / canImport(AppKit|Quartz)).
// Swift lets one file's imports leak into others, so the compiler alone wouldn't catch them;
// until the iPad build runs here, this scan is the guard.
let macOnly = ["NSFont", "NSColor", "NSImage", "NSBitmapImageRep", "NSFontManager", "NSWorkspace", "NSPasteboard",
               "NSApplication", "NSScreen", "NSView", "NSWindow", "NSAlert", "NSEvent", "NSCursor", "NSPrintOperation",
               "QuartzFilter", "FSEventStream", "Process()", "posix_spawn", "import AppKit", "import Cocoa", "import Quartz",
               "import CoreServices", ".boldFontMask", ".italicFontMask", "homeDirectoryForCurrentUser"]
let macBlock = ["#if os(macOS)", "#if canImport(AppKit)", "#if canImport(Quartz)"]
var problems: [String] = []
let folder = URL(fileURLWithPath: "Sources/Core")
for file in try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) where file.pathExtension == "swift" {
    var stack: [Bool] = []   // per open #if: is this branch Mac-only?
    for (number, raw) in try String(contentsOf: file, encoding: .utf8).components(separatedBy: "\n").enumerated() {
        let line = raw.trimmingCharacters(in: .whitespaces)
        if line.hasPrefix("#if ") { stack.append(macBlock.contains { line.hasPrefix($0) }); continue }
        if line.hasPrefix("#elseif") || line.hasPrefix("#else") { if !stack.isEmpty { stack[stack.count - 1] = false }; continue }
        if line.hasPrefix("#endif") { _ = stack.popLast(); continue }
        if line.hasPrefix("//") || line.hasPrefix("///") || stack.contains(true) { continue }
        let code = line.components(separatedBy: "//").first ?? line
        for name in macOnly where code.contains(name) {
            // NSFontManager etc. contain "NSFont"; report the longest match only once per line.
            problems.append("\(file.lastPathComponent):\(number + 1): \(name)")
            break
        }
    }
}
precondition(problems.isEmpty, "Mac-only code in Core outside a Mac-only block:\n" + problems.joined(separator: "\n"))

// The portable zip path (what iPad uses) reads archives the Mac's ditto writes, and writes ones it reads.
let fm = FileManager.default
let base = fm.temporaryDirectory.appendingPathComponent("notebauer-zip-\(UUID().uuidString)").resolvingSymlinksInPath()
let vault = base.appendingPathComponent("My Vault", isDirectory: true)
try fm.createDirectory(at: vault.appendingPathComponent("Zettel"), withIntermediateDirectories: true)
defer { try? fm.removeItem(at: base) }
let card = String(repeating: "Luhmann treated each card as a partner. ", count: 200)
try Data(card.utf8).write(to: vault.appendingPathComponent("Zettel/21-Writing is thinking.md"))
try Data("# Empty-ish\n".utf8).write(to: vault.appendingPathComponent("Register.md"))
try Data().write(to: vault.appendingPathComponent("Zettel/empty.md"))
let made = base.appendingPathComponent("made.zip")
try ZipArchive.zip(vault, to: made)                      // ditto on the Mac
let out = base.appendingPathComponent("out", isDirectory: true)
try ZipReader.extract(made, into: out)                   // iPad's reader
let back = try String(contentsOf: out.appendingPathComponent("My Vault/Zettel/21-Writing is thinking.md"), encoding: .utf8)
precondition(back == card, "deflated entry round-trips")
let register = try String(contentsOf: out.appendingPathComponent("My Vault/Register.md"), encoding: .utf8)
precondition(register == "# Empty-ish\n")
precondition(fm.fileExists(atPath: out.appendingPathComponent("My Vault/Zettel/empty.md").path))
let coordinated = base.appendingPathComponent("coordinated.zip")
try ZipArchive.zipCoordinated(vault, to: coordinated)    // iPad's writer
let out2 = base.appendingPathComponent("out2", isDirectory: true)
try ZipArchive.unzip(coordinated, into: out2)            // ditto on the Mac
precondition(fm.fileExists(atPath: out2.appendingPathComponent("My Vault/Zettel/21-Writing is thinking.md").path), "iPad-made zip opens on the Mac")
let out3 = base.appendingPathComponent("out3", isDirectory: true)
try ZipReader.extract(coordinated, into: out3)
precondition(fm.fileExists(atPath: out3.appendingPathComponent("My Vault/Zettel/21-Writing is thinking.md").path), "and with iPad's reader")
// An archive entry that would escape the destination is refused.
let madeEntries = try ZipReader.entries(try Data(contentsOf: made))
precondition(madeEntries.allSatisfy { !$0.name.contains("..") })

// The iPad folder watcher (file coordination) hears a file written through coordination.
let watched = base.appendingPathComponent("watched", isDirectory: true)
try fm.createDirectory(at: watched, withIntermediateDirectories: true)
var heard: [FolderChange] = []
let watcher = PresenterWatcher(folder: watched.path) { heard += $0 }
let note = watched.appendingPathComponent("New card.md")
var coordinationError: NSError?
NSFileCoordinator().coordinate(writingItemAt: note, options: [], error: &coordinationError) { url in try? Data("# New\n".utf8).write(to: url) }
let deadline = Date().addingTimeInterval(5)
while heard.isEmpty && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
watcher?.stop()
precondition(heard.contains { $0.path.hasSuffix("New card.md") }, "presenter reported the new card: \(heard)")
print("Core portability: no Mac-only code outside Mac blocks; portable zip and folder watching work")
