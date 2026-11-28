@testable import NotebauerApp
import AppKit
import SwiftUI

// Card Scanner, saving: Append, Branch and Update write the right files (and the photo), and
// Undo Last Scan puts everything back. With NOTEBAUER_SNAPSHOT_DIR set, also writes a picture
// of the review window.
var failures = 0
func check(_ condition: Bool, _ message: String, line: Int = #line) {
    if !condition { failures += 1; print("✗ line \(line): \(message)") }
}
func spin(until done: () -> Bool) {
    let limit = Date().addingTimeInterval(20)
    while !done() && Date() < limit { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
}

MainActor.assumeIsolated {
    _ = NSApplication.shared
    let vault = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-scan-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
    try! FileManager.default.createDirectory(at: vault.appendingPathComponent("Zettel"), withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: vault) }
    let cardA = vault.appendingPathComponent("Zettel/21-1-Fixed addresses.md")
    let cardB = vault.appendingPathComponent("Zettel/22-Eco.md")
    let textA = "---\ncard_id: \"21/1\"\nuid: k7m2qpx4\n---\n# Fixed addresses\n\nA card's number never changes.\n"
    let textB = "---\ncard_id: \"22\"\nuid: bbbb2222\n---\n# Eco\n\nQuote and response.\n"
    try! textA.write(to: cardA, atomically: true, encoding: .utf8)
    try! textB.write(to: cardB, atomically: true, encoding: .utf8)
    let savedFolder = UserDefaults.standard.string(forKey: "notesFolder")
    UserDefaults.standard.set(vault.path, forKey: "notesFolder")
    defer { if let savedFolder { UserDefaults.standard.set(savedFolder, forKey: "notesFolder") } else { UserDefaults.standard.removeObject(forKey: "notesFolder") } }

    let model = CardScannerModel.shared
    var loaded = false
    Task { await model.loadCards(); loaded = true }
    spin { loaded }
    check(model.cards.count == 2, "both cards loaded (\(model.cards.count))")

    // A small gray picture stands in for the photo.
    let context = CGContext(data: nil, width: 500, height: 300, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.setFillColor(CGColor(red: 0.95, green: 0.94, blue: 0.9, alpha: 1)); context.fill(CGRect(x: 0, y: 0, width: 500, height: 300))
    let photo = context.makeImage()!
    let scan = ScannedCard(image: photo, uid: "k7m2qpx4", lines: [.init(text: "Compare Eco", box: .zero, confidence: 1)])
    let pathA = model.cards.first { $0.title == "Fixed addresses" }!.path
    let pathB = model.cards.first { $0.title == "Eco" }!.path
    model.items = [
        ScanItem(scan: scan, cardPath: pathA, how: .code, candidates: [], mode: .append, handwriting: "Compare Eco", branchTitle: "Compare Eco", updatedText: textA),
        ScanItem(scan: scan, cardPath: pathA, how: .code, candidates: [], mode: .branch, handwriting: "Ask Luhmann's students", branchTitle: "Ask his students", updatedText: textA),
        ScanItem(scan: scan, cardPath: pathB, how: .title, candidates: [], mode: .update, handwriting: "", branchTitle: "", updatedText: textB.replacingOccurrences(of: "Quote and response.", with: "Quote, then your response.")),
        ScanItem(scan: scan, cardPath: nil, how: .none, candidates: [], mode: .append, handwriting: "unmatched", branchTitle: "", updatedText: ""),
    ]
    model.selection = model.items.first?.id

    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        let host = NSHostingView(rootView: CardScannerView(model: model).frame(width: 980, height: 660))
        host.frame = CGRect(x: 0, y: 0, width: 980, height: 660)
        host.appearance = NSAppearance(named: .aqua)
        let window = NSWindow(contentRect: host.frame, styleMask: .titled, backing: .buffered, defer: false)
        window.contentView = host
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("scanner-review.png"))
    }

    check(model.readyCount == 3, "three ready, one needs a card")
    model.saveAll()
    let newA = try! String(contentsOf: cardA, encoding: .utf8)
    check(newA.contains("A card's number never changes.\n\n*Handwritten, ") && newA.contains("\n\nCompare Eco\n"), "appended:\n\(newA)")
    check(NotebauerFrontmatter.value("scans", in: newA)?.hasPrefix("Attachments/Scans/Fixed addresses ") == true, "photo noted in the header")
    let branch = vault.appendingPathComponent("Zettel/21-1a-Ask his students.md")
    let branchText = (try? String(contentsOf: branch, encoding: .utf8)) ?? ""
    check(CardMetadata.parse(branchText).id == "21/1a" && branchText.contains("# Ask his students") && branchText.contains("Ask Luhmann's students") && branchText.contains("[[21-1-Fixed addresses]]"), "branch card:\n\(branchText)")
    check((try! String(contentsOf: cardB, encoding: .utf8)).contains("Quote, then your response."), "updated card")
    let photos = (try? FileManager.default.contentsOfDirectory(atPath: vault.appendingPathComponent("Attachments/Scans").path)) ?? []
    check(photos.count == 3 && photos.allSatisfy { $0.hasSuffix(".jpg") }, "three photos saved: \(photos)")
    check(model.items.count == 1 && model.items[0].cardPath == nil, "the unmatched scan stays for review")
    check(!model.lastSave.isEmpty, "undo is ready")

    model.undoLastScan()
    check((try! String(contentsOf: cardA, encoding: .utf8)) == textA, "append undone")
    check((try! String(contentsOf: cardB, encoding: .utf8)) == textB, "update undone")
    check(!FileManager.default.fileExists(atPath: branch.path), "branch card removed")
    let after = (try? FileManager.default.contentsOfDirectory(atPath: vault.appendingPathComponent("Attachments/Scans").path)) ?? []
    check(after.isEmpty, "photos removed: \(after)")
    model.items = []
}
if failures > 0 { print("✗ CardScannerSave: \(failures) failed"); exit(1) }
print("✓ CardScannerSave: append, branch, update, photos, and Undo Last Scan")
