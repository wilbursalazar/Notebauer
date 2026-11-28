@testable import NotebauerCore
import Foundation
import CoreGraphics
import CoreText
import ImageIO

// Card Scanner: print a card with its code, photograph it (rasterize, add handwriting in a script
// font, set it on a desk at an angle), and read it back: the code, the match, the handwriting.
var failures = 0
func check(_ condition: Bool, _ message: String, line: Int = #line) {
    if !condition { failures += 1; print("✗ line \(line): \(message)") }
}
let defaults = UserDefaults.standard
let savedSwitch = defaults.object(forKey: NotebauerAddons.cardScanner.key)
defer { if let savedSwitch { defaults.set(savedSwitch, forKey: NotebauerAddons.cardScanner.key) } else { defaults.removeObject(forKey: NotebauerAddons.cardScanner.key) } }

// Codes print only with the add-on on (and its print option not switched off).
defaults.set(false, forKey: NotebauerAddons.cardScanner.key)
check(!CardScanCode.printsCodes, "off by default")
defaults.set(true, forKey: NotebauerAddons.cardScanner.key)
check(CardScanCode.printsCodes, "on with the add-on")
check(CardScanCode.uid(fromPayload: "nb:k7m2qpx4") == "k7m2qpx4" && CardScanCode.uid(fromPayload: "https://x") == nil, "payloads")
let card = """
---
card_id: "21/1"
uid: k7m2qpx4
---
# Fixed addresses

A card's number never changes, so links keep working and you can always find it again.
"""
check(CardScanCode.payload(forCard: card) == "nb:k7m2qpx4", "payload from the uid")
let matrix = CardScanCode.matrix(for: "nb:k7m2qpx4")!
check(matrix.count >= 21 && matrix.allSatisfy { $0.count == matrix.count }, "square code")

/// Renders page 1 of a PDF at `dpi` onto a gray "desk", rotated a little, with extra text drawn
/// in a handwriting font where `note` is given.
func photograph(_ pdf: Data, dpi: CGFloat = 300, note: String?, tilt: CGFloat = 0.06) -> CGImage {
    let page = CGPDFDocument(CGDataProvider(data: pdf as CFData)!)!.page(at: 1)!
    let box = page.getBoxRect(.mediaBox)
    let scale = dpi / 72
    let cardW = Int(box.width * scale), cardH = Int(box.height * scale)
    let space = CGColorSpaceCreateDeviceRGB()
    let cardCtx = CGContext(data: nil, width: cardW, height: cardH, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    cardCtx.setFillColor(CGColor(red: 0.99, green: 0.98, blue: 0.96, alpha: 1)); cardCtx.fill(CGRect(x: 0, y: 0, width: cardW, height: cardH))
    cardCtx.scaleBy(x: scale, y: scale); cardCtx.drawPDFPage(page)
    if let note {
        cardCtx.setFillColor(CGColor(red: 0.1, green: 0.15, blue: 0.45, alpha: 1))
        let font = CTFontCreateWithName("Noteworthy-Bold" as CFString, 15, nil)
        let attributes = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: CGColor(red: 0.1, green: 0.15, blue: 0.5, alpha: 1)] as CFDictionary
        var y: CGFloat = 70
        for line in note.split(separator: "\n") {
            let text = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, String(line) as CFString, attributes)!)
            cardCtx.textPosition = CGPoint(x: 40, y: y); CTLineDraw(text, cardCtx); y -= 20
        }
    }
    let cardImage = cardCtx.makeImage()!
    let deskW = Int(Double(cardW) * 1.5), deskH = Int(Double(cardH) * 1.7)
    let desk = CGContext(data: nil, width: deskW, height: deskH, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    desk.setFillColor(CGColor(red: 0.32, green: 0.27, blue: 0.22, alpha: 1)); desk.fill(CGRect(x: 0, y: 0, width: deskW, height: deskH))
    desk.translateBy(x: CGFloat(deskW) / 2, y: CGFloat(deskH) / 2); desk.rotate(by: tilt)
    desk.draw(cardImage, in: CGRect(x: -CGFloat(cardW) / 2, y: -CGFloat(cardH) / 2, width: CGFloat(cardW), height: CGFloat(cardH)))
    return desk.makeImage()!
}

let library = [
    LibraryCard(url: URL(fileURLWithPath: "/v/21-1-Fixed addresses.md"), path: "21-1-Fixed addresses.md", title: "Fixed addresses", cardID: "21/1", content: card),
    LibraryCard(url: URL(fileURLWithPath: "/v/21-2-Branching.md"), path: "21-2-Branching.md", title: "Branching inside the sequence", cardID: "21/2",
                content: "---\ncard_id: \"21/2\"\nuid: aaaa2222\n---\n# Branching inside the sequence\n\nA new card fits between 21/1 and 21/2.\n"),
    LibraryCard(url: URL(fileURLWithPath: "/v/Quick.md"), path: "Quick.md", title: "Groceries", cardID: nil, content: "# Groceries\n\nEggs, milk.\n"),
]

if NotebauerTypesetter.isAvailable(.typst) {
    let layout = TypesetLayout.card(portrait: false, fontSize: 10, dotGrid: false)
    // 1. With the code.
    var printed = NotebauerTypesetter.prepare(card, cardURL: nil, links: false)
    printed.scanCode = matrix
    guard case .success(let pdf) = NotebauerTypesetter.render([printed], layout: layout, engine: .typst) else { fatalError("typeset failed") }
    let photo = photograph(pdf, note: "Compare Eco on index cards\nand ask Luhmann's students")
    let scans = CardScanReader.read(photo)
    check(scans.count == 1, "one card found on the desk (found \(scans.count))")
    if let scan = scans.first {
        check(scan.uid == "k7m2qpx4", "the printed code is read (got \(scan.uid ?? "nothing"))")
        let match = CardScanMatcher.match(scan, in: library)
        check(match.card?.path == "21-1-Fixed addresses.md" && match.how == .code, "matched by its code")
        let written = CardScanMatcher.handwriting(scan.lines, printed: card)
        let joined = written.joined(separator: " ").lowercased()
        check(joined.contains("eco") && joined.contains("luhmann"), "handwriting found: \(written)")
        check(!joined.contains("number never changes"), "printed text isn't taken for handwriting: \(written)")
        print("  read lines: \(scan.lines.map(\.text))")
        print("  handwriting: \(written)")
    }

    // 2. Without a code: matched by the printed number and title.
    let plain = NotebauerTypesetter.prepare(card, cardURL: nil, links: false)
    guard case .success(let pdf2) = NotebauerTypesetter.render([plain], layout: layout, engine: .typst) else { fatalError("typeset failed") }
    let scans2 = CardScanReader.read(photograph(pdf2, note: nil, tilt: -0.04))
    check(scans2.first?.uid == nil, "no code on this one")
    if let scan = scans2.first {
        let match = CardScanMatcher.match(scan, in: library)
        check(match.card?.path == "21-1-Fixed addresses.md", "matched by number/title (\(match.how), lines: \(scan.lines.map(\.text)))")
        check(CardScanMatcher.handwriting(scan.lines, printed: card).isEmpty, "no handwriting on a clean card: \(CardScanMatcher.handwriting(scan.lines, printed: card))")
    }
} else {
    print("  (Typst unavailable: skipped the print-and-scan round trip)")
}

// Saving: append, branch, scans in the header.
let date = DateComponents(calendar: Calendar(identifier: .gregorian), year: 2026, month: 11, day: 28).date!
let appended = CardScanEdit.appending("Compare Eco\nAsk Luhmann", to: card, date: date, scan: "Attachments/Scans/Fixed addresses 2026-11-28.jpg")
check(appended.hasSuffix("again.\n\n*Handwritten, 28 Nov 2026*\n\nCompare Eco\nAsk Luhmann\n"), "appended under a dated line:\n\(appended)")
check(NotebauerFrontmatter.value("scans", in: appended) == "Attachments/Scans/Fixed addresses 2026-11-28.jpg", "scan remembered in the header")
let twice = CardScanEdit.addingScan("b.jpg", to: appended)
check(NotebauerFrontmatter.value("scans", in: twice) == "Attachments/Scans/Fixed addresses 2026-11-28.jpg; b.jpg", "several scans")
check(CardScanEdit.appending("   ", to: card, date: date, scan: nil) == card, "nothing to add leaves the card alone")
let branch = CardScanEdit.branchCard(childID: "21/1a", title: "Compare Eco", handwriting: "Compare Eco\nAsk Luhmann", parentLink: "21-1-Fixed addresses", date: date, scan: "x.jpg")
check(CardMetadata.parse(branch).id == "21/1a" && NotebauerFrontmatter.value("uid", in: branch) != nil, "branch card has its number and uid")
check(branch.contains("# Compare Eco") && branch.contains("[[21-1-Fixed addresses]]"), "branch card links its parent")
check(CardScanEdit.suggestedTitle("Compare Eco on index cards, and then much more words here\nsecond") == "Compare Eco on index cards, and then much", "title from first line")
let file = CardScanEdit.scanFile(in: URL(fileURLWithPath: "/v"), cardName: "21/1 Fixed: addresses", date: date) { $0.lastPathComponent == "21 1 Fixed  addresses 2026-11-28.jpg" }
check(file.path.hasPrefix("/v/Attachments/Scans/") && file.lastPathComponent.hasSuffix(" 2.jpg"), "scan files never overwrite: \(file.path)")

// Matching helpers.
check(CardScanMatcher.similarity("fixed addresses", "fixed adresses") > 0.9, "near spelling")
check(CardScanMatcher.similarity("groceries", "fixed addresses") < 0.4, "different titles")

if failures > 0 { print("✗ CardScanner: \(failures) failed"); exit(1) }
print("✓ CardScanner: printed codes, finding and straightening cards, matching, handwriting, saving")
