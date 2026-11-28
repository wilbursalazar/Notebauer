@testable import NotebauerCore
import Foundation
import PDFKit

// Parity check: the built-in Typst library must typeset Notebauer's cards exactly as the bundled
// typst program does. Builds a real job (Notebauer's own card template, a CeTZ drawing from the
// bundled packages, math, an error case) and compares page counts, sizes and text.
let fm = FileManager.default
let packages = URL(fileURLWithPath: CommandLine.arguments[1])          // Resources/Typst/packages
let base = fm.temporaryDirectory.appendingPathComponent("notebauer-typst-check-\(UUID().uuidString)")
try fm.createDirectory(at: base, withIntermediateDirectories: true)
defer { try? fm.removeItem(at: base) }

func job(_ name: String, _ source: String) throws -> URL {
    let dir = base.appendingPathComponent(name, isDirectory: true)
    try fm.createDirectory(at: dir, withIntermediateDirectories: true)
    try source.write(to: dir.appendingPathComponent("main.typ"), atomically: true, encoding: .utf8)
    return dir
}
let card = """
#set page(width: 5in, height: 3in, margin: 0.3in)
#set text(font: "Libertinus Serif", size: 11pt)
#set par(justify: true)
= Writing is thinking
Luhmann treated each card as a partner in conversation. $integral_0^1 x^2 dif x = 1/3$
#import "@preview/cetz:0.5.3": canvas, draw
#canvas({ draw.circle((0, 0), radius: 0.4); draw.line((0, 0), (1, 0.5)) })
"""
let cards = [("card", card), ("plain", "#set page(width: 5in, height: 3in)\nHello, Notebauer.\n#pagebreak()\nSecond card.")]
var failures: [String] = []
for (name, source) in cards {
    let dir = try job(name, source)
    let embedded = EmbeddedTypst.compile(job: dir, output: dir.appendingPathComponent("embedded.pdf"), packages: packages)
    let program = Process()
    program.executableURL = URL(fileURLWithPath: CommandLine.arguments[2])  // the typst program
    program.arguments = ["compile", "main.typ", dir.appendingPathComponent("program.pdf").path, "--root", dir.path,
                         "--package-path", packages.path, "--package-cache-path", packages.path, "--ignore-system-fonts"]
    program.currentDirectoryURL = dir
    try program.run(); program.waitUntilExit()
    guard embedded.status == 0, let a = PDFDocument(url: dir.appendingPathComponent("embedded.pdf")),
          let b = PDFDocument(url: dir.appendingPathComponent("program.pdf")) else {
        failures.append("\(name): embedded status \(embedded.status) \(embedded.output)"); continue
    }
    if a.pageCount != b.pageCount { failures.append("\(name): pages \(a.pageCount) vs \(b.pageCount)") }
    for i in 0..<min(a.pageCount, b.pageCount) {
        if a.page(at: i)!.bounds(for: .mediaBox) != b.page(at: i)!.bounds(for: .mediaBox) { failures.append("\(name): page \(i) size differs") }
        if a.page(at: i)!.string != b.page(at: i)!.string { failures.append("\(name): page \(i) text differs") }
    }
    print("\(name): \(a.pageCount) page(s), embedded matches the typst program")
}
// Errors come back in the program's short format, which Notebauer's message cleanup reads.
let bad = try job("bad", "#set page(width: 5in, height: 3in)\nLine one\n#nonexistent-thing")
let failed = EmbeddedTypst.compile(job: bad, output: bad.appendingPathComponent("x.pdf"), packages: packages)
if failed.status == 0 || !failed.output.hasPrefix("main.typ:3:2: error: unknown variable") { failures.append("error format: \(failed.output)") }
print("error: \(failed.output.split(separator: "\n").first ?? "")")
print("Notebauer's message: \(NotebauerTypesetter.cleanTypstMessage(failed.output, cardCount: 1))")
// Speed: repeated compiles reuse fonts and the library.
let started = Date()
for _ in 0..<5 { _ = EmbeddedTypst.compile(job: base.appendingPathComponent("card"), output: base.appendingPathComponent("card/again.pdf"), packages: packages) }
print(String(format: "5 repeat compiles: %.0f ms each", Date().timeIntervalSince(started) / 5 * 1000))
if !failures.isEmpty { print("FAILED:\n" + failures.joined(separator: "\n")); exit(1) }
print("Built-in Typst matches the typst program")
