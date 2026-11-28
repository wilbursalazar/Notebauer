import Foundation
import CoreGraphics
import CoreImage
import ImageIO
import Vision
import UniformTypeIdentifiers

// The Card Scanner add-on: photograph printed cards you've written on, and the handwriting
// comes back into the matching digital card. Everything runs on this device (Apple's Vision).

/// Notebauer's own add-ons: features that ship inside the app, off until you switch them on.
enum NotebauerAddons {
    struct Addon: Identifiable, Equatable {
        let id: String
        let name: String
        let summary: String
        /// The UserDefaults switch.
        let key: String
        var isEnabled: Bool { UserDefaults.standard.bool(forKey: key) }
    }

    static let cardScanner = Addon(
        id: "card-scanner", name: "Card Scanner",
        summary: "Photograph printed cards you've written on with your iPhone; your handwriting comes back into the matching card.",
        key: "notebauerAddon.cardScanner")

    static let included = [cardScanner]
}

// MARK: The code printed on cards

/// A small, faint square code printed in a card's corner: "nb:" and the card's permanent uid.
enum CardScanCode {
    static let prefix = "nb:"
    /// Settings ▸ Add-ons ▸ Card Scanner ▸ "Print a scan code on cards" (on unless switched off).
    static let printKey = "notebauerAddon.cardScanner.printCodes"

    /// Whether printed cards should carry a code right now.
    static var printsCodes: Bool {
        NotebauerAddons.cardScanner.isEnabled && (UserDefaults.standard.object(forKey: printKey) as? Bool ?? true)
    }

    static func payload(forCard text: String) -> String? {
        NotebauerFrontmatter.value("uid", in: text).map { prefix + $0 }
    }

    static func uid(fromPayload payload: String) -> String? {
        let trimmed = payload.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix(prefix) else { return nil }
        let uid = String(trimmed.dropFirst(prefix.count))
        return uid.range(of: "^[a-z0-9]{4,32}$", options: .regularExpression) != nil ? uid : nil
    }

    /// The code as rows of "1" (dark) and "0" (light), including a quiet border, for drawing as
    /// vector squares in pure black ink (so printers never mix colour inks for the gray).
    static func matrix(for payload: String) -> [String]? {
        guard let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        filter.setValue(Data(payload.utf8), forKey: "inputMessage")
        filter.setValue("M", forKey: "inputCorrectionLevel")
        guard let output = filter.outputImage else { return nil }
        let extent = output.extent.integral
        let width = Int(extent.width), height = Int(extent.height)
        guard width > 0, height > 0, width < 200 else { return nil }
        var pixels = [UInt8](repeating: 0, count: width * height)
        let context = CIContext(options: [.useSoftwareRenderer: true])
        context.render(output, toBitmap: &pixels, rowBytes: width, bounds: extent, format: .L8, colorSpace: CGColorSpaceCreateDeviceGray())
        var rows: [String] = []
        for y in 0..<height {
            rows.append(String((0..<width).map { pixels[y * width + $0] < 128 ? "1" : "0" }))
        }
        return rows
    }
}

// MARK: Reading a photo

/// One card found in a photo.
struct ScannedCard: Identifiable {
    struct Line: Equatable {
        var text: String
        /// Normalised box inside the card image (origin top-left, 0…1).
        var box: CGRect
        var confidence: Float
    }
    let id = UUID()
    /// The card, straightened and cropped.
    var image: CGImage
    /// The uid read from the printed code, if there was one.
    var uid: String?
    var lines: [Line]
}

enum CardScanReader {
    /// Loads a photo with its camera orientation applied (iPhone photos are often stored sideways).
    static func image(from data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                        kCGImageSourceThumbnailMaxPixelSize: 4096]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    /// Finds every card in a photo, straightens each one, and reads its code and its writing.
    static func read(_ photo: CGImage) -> [ScannedCard] {
        let crops = cards(in: photo)
        return crops.map { crop in
            let lines = recognizeText(in: crop)
            return ScannedCard(image: crop, uid: codes(in: crop).compactMap(CardScanCode.uid(fromPayload:)).first, lines: lines)
        }
    }

    /// The cards in a photo as straightened images; the whole photo when no card edge is found.
    static func cards(in photo: CGImage) -> [CGImage] {
        let request = VNDetectRectanglesRequest()
        request.minimumAspectRatio = 0.45   // short side ÷ long side: 3×5 is 0.6, 4×6 0.67
        request.maximumAspectRatio = 0.8
        request.minimumSize = 0.18
        request.minimumConfidence = 0.6
        request.quadratureTolerance = 25
        request.maximumObservations = 12
        try? VNImageRequestHandler(cgImage: photo, options: [:]).perform([request])
        let found = (request.results ?? []).filter { area($0) > 0.03 }
        // Rectangles inside another rectangle (a table drawn on a card) aren't cards.
        let outer = found.filter { inner in !found.contains { $0 !== inner && contains($0.boundingBox, inner.boundingBox) } }
        let ordered = outer.sorted { a, b in
            abs(a.boundingBox.midY - b.boundingBox.midY) > 0.1 ? a.boundingBox.midY > b.boundingBox.midY : a.boundingBox.minX < b.boundingBox.minX
        }
        let crops = ordered.compactMap { straighten(photo, $0) }
        return crops.isEmpty ? [photo] : crops
    }

    private static func area(_ r: VNRectangleObservation) -> CGFloat { r.boundingBox.width * r.boundingBox.height }
    private static func contains(_ a: CGRect, _ b: CGRect) -> Bool { a.insetBy(dx: -0.01, dy: -0.01).contains(b) && a != b }

    private static func straighten(_ photo: CGImage, _ r: VNRectangleObservation) -> CGImage? {
        let size = CGSize(width: photo.width, height: photo.height)
        func point(_ p: CGPoint) -> CIVector { CIVector(x: p.x * size.width, y: p.y * size.height) }
        let input = CIImage(cgImage: photo)
        guard let filter = CIFilter(name: "CIPerspectiveCorrection") else { return nil }
        filter.setValue(input, forKey: kCIInputImageKey)
        filter.setValue(point(r.topLeft), forKey: "inputTopLeft")
        filter.setValue(point(r.topRight), forKey: "inputTopRight")
        filter.setValue(point(r.bottomLeft), forKey: "inputBottomLeft")
        filter.setValue(point(r.bottomRight), forKey: "inputBottomRight")
        guard let output = filter.outputImage else { return nil }
        return CIContext().createCGImage(output, from: output.extent)
    }

    /// Payloads of the square codes in an image.
    static func codes(in image: CGImage) -> [String] {
        let request = VNDetectBarcodesRequest()
        request.symbologies = [.qr]
        try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        return (request.results ?? []).compactMap(\.payloadStringValue)
    }

    /// Printed text and handwriting, line by line, top to bottom.
    static func recognizeText(in image: CGImage) -> [ScannedCard.Line] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.minimumTextHeight = 0.015
        try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        let lines = (request.results ?? []).compactMap { observation -> ScannedCard.Line? in
            guard let best = observation.topCandidates(1).first else { return nil }
            let box = observation.boundingBox
            return ScannedCard.Line(text: best.string, box: CGRect(x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height),
                                    confidence: best.confidence)
        }
        return sortedReadingOrder(lines)
    }

    /// Top to bottom; lines at the same height left to right.
    static func sortedReadingOrder(_ lines: [ScannedCard.Line]) -> [ScannedCard.Line] {
        lines.sorted { a, b in
            abs(a.box.midY - b.box.midY) > min(a.box.height, b.box.height) * 0.6 ? a.box.midY < b.box.midY : a.box.minX < b.box.minX
        }
    }

    /// The photo of one card as a JPEG, for Attachments.
    static func jpeg(_ image: CGImage, quality: Double = 0.82) -> Data? {
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(destination) ? data as Data : nil
    }
}

// MARK: Matching a scan to a card, and telling print from handwriting

enum CardScanMatcher {
    enum How: Equatable { case code, number, title, none }
    struct Match {
        var card: LibraryCard?
        var how: How
        /// Other likely cards, best first (for the picker).
        var candidates: [LibraryCard]
    }

    static func match(_ scan: ScannedCard, in cards: [LibraryCard]) -> Match {
        if let uid = scan.uid, let card = cards.first(where: { NotebauerFrontmatter.value("uid", in: $0.content) == uid }) {
            return Match(card: card, how: .code, candidates: [])
        }
        let texts = scan.lines.map(\.text)
        // A printed card number ("21/1a") in the top lines.
        let numbers = Set(texts.prefix(6).flatMap { $0.split(whereSeparator: { $0 == " " || $0 == "·" }).map(String.init) }
            .map { $0.trimmingCharacters(in: .punctuationCharacters.subtracting(CharacterSet(charactersIn: "/"))) }
            .filter { LuhmannIDs.isLuhmann($0) && $0.contains(where: \.isNumber) })
        let byNumber = cards.filter { card in card.cardID.map { numbers.contains($0) } ?? false }
        // The title is printed as the first heading: compare the first few lines with every title.
        let top = texts.prefix(4).map(normalized)
        let scored = cards.map { card -> (LibraryCard, Double) in
            let title = normalized(card.title)
            let best = top.map { similarity($0, title) }.max() ?? 0
            let numberBonus = byNumber.contains { $0.path == card.path } ? 1.0 : 0
            return (card, best + numberBonus)
        }.filter { $0.1 >= 0.55 }.sorted { $0.1 > $1.1 }
        guard let first = scored.first else { return Match(card: nil, how: .none, candidates: []) }
        let clear = scored.count == 1 || first.1 - scored[1].1 >= 0.25
        let how: How = byNumber.contains { $0.path == first.0.path } ? .number : .title
        return Match(card: clear ? first.0 : nil, how: clear ? how : .none, candidates: Array(scored.prefix(8).map(\.0)))
    }

    /// The lines that aren't the card's printed text: what you wrote by hand.
    static func handwriting(_ lines: [ScannedCard.Line], printed cardText: String) -> [String] {
        let printedWords = words(in: printableText(cardText))
        return lines.compactMap { line in
            let lineWords = words(in: line.text)
            guard !lineWords.isEmpty else { return nil }
            let known = lineWords.filter { printedWords.contains($0) }.count
            // Mostly printed words → a printed line (OCR splits and merges lines, so compare words).
            if Double(known) / Double(lineWords.count) >= 0.6 { return nil }
            // The card number or a code read as text.
            if lineWords.count == 1 && LuhmannIDs.isLuhmann(line.text.trimmingCharacters(in: .whitespaces)) { return nil }
            return line.text.trimmingCharacters(in: .whitespaces)
        }
    }

    /// What prints on the card: no header, no Markdown marks.
    static func printableText(_ text: String) -> String {
        var body = NotebauerTypesetter.stripFrontmatter(text)
        body = body.replacingOccurrences(of: "\\[\\[([^\\]|]+)\\|([^\\]]+)\\]\\]", with: "$2", options: .regularExpression)
        body = body.replacingOccurrences(of: "\\[\\[([^\\]]+)\\]\\]", with: "$1", options: .regularExpression)
        body = body.replacingOccurrences(of: "\\[([^\\]]*)\\]\\([^)]*\\)", with: "$1", options: .regularExpression)
        body = body.replacingOccurrences(of: "[#*_=`>~|-]", with: " ", options: .regularExpression)
        if let id = CardMetadata.parse(text).id { body += " " + id }
        return body
    }

    static func words(in text: String) -> [String] {
        text.lowercased().folding(options: .diacriticInsensitive, locale: nil)
            .components(separatedBy: CharacterSet.alphanumerics.inverted).filter { $0.count >= 2 || $0.first?.isNumber == true }
    }

    static func normalized(_ text: String) -> String { words(in: text).joined(separator: " ") }

    /// 0…1: how alike two short strings are (edit distance over the longer length).
    static func similarity(_ a: String, _ b: String) -> Double {
        if a.isEmpty || b.isEmpty { return 0 }
        if a == b { return 1 }
        let x = Array(a), y = Array(b)
        var previous = Array(0...y.count), current = [Int](repeating: 0, count: y.count + 1)
        for i in 1...x.count {
            current[0] = i
            for j in 1...y.count {
                current[j] = min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (x[i - 1] == y[j - 1] ? 0 : 1))
            }
            swap(&previous, &current)
        }
        return 1 - Double(previous[y.count]) / Double(max(x.count, y.count))
    }
}

// MARK: Putting the handwriting into the vault

enum CardScanEdit {
    enum Mode: String, CaseIterable, Identifiable {
        case append, branch, update
        var id: String { rawValue }
        var title: String {
            switch self { case .append: return "Append"; case .branch: return "Branch"; case .update: return "Update" }
        }
    }

    static func dateLabel(_ date: Date) -> String {
        let format = DateFormatter(); format.locale = Locale(identifier: "en_US_POSIX"); format.dateFormat = "d MMM yyyy"
        return format.string(from: date)
    }

    /// Remembers a scan photo in the card's header (never printed): `scans: a.jpg; b.jpg`.
    static func addingScan(_ path: String?, to text: String) -> String {
        guard let path, !path.isEmpty else { return text }
        let existing = NotebauerFrontmatter.value("scans", in: text).map { $0.components(separatedBy: "; ").filter { !$0.isEmpty } } ?? []
        guard !existing.contains(path) else { return text }
        return NotebauerFrontmatter.setting("scans", to: (existing + [path]).joined(separator: "; "), in: text) ?? text
    }

    /// The card with your handwriting added at the end under a quiet dated line.
    static func appending(_ handwriting: String, to text: String, date: Date, scan: String?) -> String {
        let note = handwriting.trimmingCharacters(in: .whitespacesAndNewlines)
        var result = text
        if !note.isEmpty {
            let newline = text.contains("\r\n") ? "\r\n" : "\n"
            while result.hasSuffix("\n") || result.hasSuffix("\r") || result.hasSuffix(" ") { result.removeLast() }
            result += newline + newline + "*Handwritten, \(dateLabel(date))*" + newline + newline
                + note.replacingOccurrences(of: "\n", with: newline) + newline
        }
        return addingScan(scan, to: result)
    }

    /// A new card numbered under `parentID`, holding the handwriting and linking to its parent.
    static func branchCard(childID: String, title: String, handwriting: String, parentLink: String, date: Date, scan: String?) -> String {
        var text = CardMetadata.frontmatter(childID) + "# \(title)\n\n"
            + handwriting.trimmingCharacters(in: .whitespacesAndNewlines) + "\n\n"
            + "Related: [[\(parentLink)]] — handwritten on the printed card, \(dateLabel(date)).\n"
        text = NotebauerFrontmatter.ensuringUID(in: text)
        return addingScan(scan, to: text)
    }

    /// A first line of handwriting as a card title.
    static func suggestedTitle(_ handwriting: String) -> String {
        let first = handwriting.split(whereSeparator: \.isNewline).first.map(String.init) ?? ""
        let words = first.split(separator: " ").prefix(8).joined(separator: " ")
        return words.trimmingCharacters(in: .punctuationCharacters.union(.whitespaces)).isEmpty ? "Handwritten note" : words
    }

    /// Where a scan photo goes: Attachments/Scans/<card name> <date>.jpg (never overwriting).
    static func scanFile(in vault: URL, cardName: String, date: Date, exists: (URL) -> Bool) -> URL {
        let folder = vault.appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true).appendingPathComponent("Scans", isDirectory: true)
        let format = DateFormatter(); format.locale = Locale(identifier: "en_US_POSIX"); format.dateFormat = "yyyy-MM-dd"
        let safe = cardName.components(separatedBy: CharacterSet(charactersIn: "/\\:?*\"<>|#[]")).joined(separator: " ")
            .trimmingCharacters(in: .whitespaces)
        let base = "\(safe.isEmpty ? "Card" : String(safe.prefix(80))) \(format.string(from: date))"
        var candidate = folder.appendingPathComponent(base + ".jpg")
        var n = 2
        while exists(candidate) { candidate = folder.appendingPathComponent("\(base) \(n).jpg"); n += 1 }
        return candidate
    }
}
