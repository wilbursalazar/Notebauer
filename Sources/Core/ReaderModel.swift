import Foundation
import Combine
import PDFKit
import ImageIO
import UniformTypeIdentifiers

// MARK: The reading session

/// One PDF open in the Reader: its document, highlights (from Zotero, or the vault file for vault
/// PDFs) and the cards made from them.
@MainActor
final class ReaderModel: ObservableObject, Identifiable {
    let id = UUID()
    let source: ReaderSource
    let root: URL
    @Published private(set) var document: PDFDocument?
    /// The EPUB being read (book reader), when the source is an EPUB.
    @Published private(set) var book: EPUBBook?
    @Published private(set) var highlights: [ReaderHighlight] = []
    @Published var status = ""
    @Published var figureMode = false
    @Published var color = ReaderHighlight.yellow
    /// Asks the PDF view to show this highlight (page and position).
    @Published var reveal: (id: UUID, highlight: ReaderHighlight)?
    /// Where the reader was, so a PDF view made again (switching layouts) opens at the same place.
    var savedDestination: PDFDestination?
    private var serverID: String?
    private var vaultData: Data?
    private(set) var vaultFile = ReaderVaultFile()
    private let service = ZoteroAnnotationService()

    init(source: ReaderSource, root: URL) {
        self.source = source
        self.root = root
        if source.isBook {
            do { book = try EPUBBook.open(source.pdf) } catch { status = error.localizedDescription }
        } else {
            document = PDFDocument(url: source.pdf)
        }
        loadVaultFile()
    }

    var entryKey: String {
        if let zotero = source.zotero, let pdf = zotero.pdf { return ReaderVaultFile.zoteroKey(pdf) }
        return source.vaultPath ?? source.pdf.path
    }
    var entry: ReaderVaultFile.Entry { vaultFile.pdfs[entryKey] ?? .init() }
    func card(for highlight: ReaderHighlight) -> String? { entry.cards?[highlight.id] }
    /// The card made from a highlight, still found after it was renamed or moved: the remembered
    /// path when that card exists, else the card whose citation links to this highlight.
    func card(for highlight: ReaderHighlight, in cards: [LibraryCard]) -> String? {
        if let path = card(for: highlight), cards.contains(where: { $0.path == path }) { return path }
        let marker = "highlight=" + highlight.id
        return cards.first { $0.content.contains(marker) }?.path ?? card(for: highlight)
    }

    private func loadVaultFile() {
        vaultData = try? Data(contentsOf: ReaderVaultFile.url(root))
        vaultFile = ReaderVaultFile.read(root)
        if source.zotero == nil { highlights = entry.highlights }
    }

    /// Loads Zotero's annotations for a Zotero PDF.
    func load() async {
        guard let zotero = source.zotero, let attachment = zotero.pdf else { return }
        do {
            let result = try await service.list(attachment: attachment, library: zotero.library)
            highlights = result.highlights
            serverID = result.serverID
        } catch {
            status = (error as? LocalizedError)?.errorDescription ?? "Couldn't read highlights from Zotero."
        }
    }

    private func saveVault(_ change: (inout ReaderVaultFile.Entry) -> Void) {
        loadVaultFileQuietly()
        var file = vaultFile
        var entry = file.pdfs[entryKey] ?? .init()
        change(&entry)
        file.pdfs[entryKey] = entry
        do {
            try file.save(to: root, previous: vaultData, changes: VaultChanges(journalFolder: VaultChanges.defaultJournal))
            vaultFile = file
            vaultData = try? Data(contentsOf: ReaderVaultFile.url(root))
        } catch { status = "Couldn't save the highlight: \(error.localizedDescription)" }
    }
    private func loadVaultFileQuietly() {
        vaultData = try? Data(contentsOf: ReaderVaultFile.url(root))
        vaultFile = ReaderVaultFile.read(root)
    }

    func remember(card path: String, for highlight: ReaderHighlight) {
        saveVault { entry in
            var cards = entry.cards ?? [:]
            cards[highlight.id] = path
            entry.cards = cards
        }
        objectWillChange.send()
    }
    func rememberZettelParent(_ id: String) { saveVault { $0.zettelParent = id } }

    /// The printed page number of a page, else its PDF page number.
    func label(of page: PDFPage) -> String {
        guard let document else { return "" }
        let index = document.index(for: page)
        if let label = page.label, !label.isEmpty { return label }
        return String(index + 1)
    }

    /// Saves a highlight: in Zotero for Zotero PDFs (asking permission once), else in the vault.
    func add(_ draft: ReaderHighlight, pageHeight: CGFloat, offset: Int = 0) async -> ReaderHighlight? {
        var highlight = draft
        highlight.color = color
        // PDFKit reports infinite bounds for text off the page asked about; never save those.
        highlight.rects = highlight.rects.filter { $0.origin.x.isFinite && $0.origin.y.isFinite && $0.width.isFinite && $0.height.isFinite && $0.width > 0 }
        if let zotero = source.zotero, let attachment = zotero.pdf {
            do {
                if serverID == nil { serverID = try await service.list(attachment: attachment, library: zotero.library).serverID }
                guard let serverID else { status = "Zotero didn't answer."; return nil }
                let item = ZoteroAnnotations.item(for: highlight, attachment: attachment, pageHeight: pageHeight, offset: offset)
                do { highlight.id = try await service.create(item, library: zotero.library, serverID: serverID) }
                catch ZoteroAnnotationService.Failure.needsPermission {
                    highlight.id = try await service.create(item, library: zotero.library, serverID: serverID)
                }
                status = "Highlight saved in Zotero."
            } catch {
                status = (error as? LocalizedError)?.errorDescription ?? "Couldn't save the highlight in Zotero."
                return nil
            }
        } else {
            highlight.id = UUID().uuidString
            saveVault { $0.highlights.append(highlight) }
        }
        highlights.append(highlight)
        sortHighlights()
        return highlight
    }

    /// Book order: by page (chapter), then top to bottom (PDFs) or by position (EPUBs).
    private func sortHighlights() {
        let order = positions
        highlights.sort {
            if $0.pageIndex != $1.pageIndex { return $0.pageIndex < $1.pageIndex }
            if $0.cfi != nil || $1.cfi != nil { return (order[$0.id] ?? 0) < (order[$1.id] ?? 0) }
            return ($0.rects.first?.maxY ?? 0) > ($1.rects.first?.maxY ?? 0)
        }
    }
    /// EPUB highlights' character offsets in their chapters (from the book reader), for ordering.
    var positions: [String: Int] = [:]

    // MARK: Changing highlights

    /// Removes a highlight (from Zotero, or from the vault file). Its card, if any, stays.
    func remove(_ highlight: ReaderHighlight) async {
        if let zotero = source.zotero, zotero.pdf != nil {
            do {
                let serverID = try await currentServerID()
                do { try await service.delete(key: highlight.id, version: nil, library: zotero.library, serverID: serverID) }
                catch ZoteroAnnotationService.Failure.needsPermission {
                    try await service.delete(key: highlight.id, version: nil, library: zotero.library, serverID: serverID)
                }
            } catch {
                status = (error as? LocalizedError)?.errorDescription ?? "Couldn't remove the highlight from Zotero."
                return
            }
        } else {
            saveVault { $0.highlights.removeAll { $0.id == highlight.id } }
        }
        highlights.removeAll { $0.id == highlight.id }
        status = "Highlight removed." + (card(for: highlight) != nil ? " Its card stays in your vault." : "")
    }

    /// Changes a highlight's note and/or colour (in Zotero, or in the vault file).
    @discardableResult
    func change(_ highlight: ReaderHighlight, note: String? = nil, color: String? = nil) async -> ReaderHighlight? {
        var changed = highlight
        if let note { changed.note = note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : note }
        if let color { changed.color = color }
        if let zotero = source.zotero, zotero.pdf != nil {
            var fields: [String: Any] = [:]
            if note != nil { fields["annotationComment"] = changed.note ?? "" }
            if let color { fields["annotationColor"] = color }
            do {
                let serverID = try await currentServerID()
                do { try await service.update(key: highlight.id, fields: fields, library: zotero.library, serverID: serverID) }
                catch ZoteroAnnotationService.Failure.needsPermission {
                    try await service.update(key: highlight.id, fields: fields, library: zotero.library, serverID: serverID)
                }
            } catch {
                status = (error as? LocalizedError)?.errorDescription ?? "Couldn't change the highlight in Zotero."
                return nil
            }
        } else {
            saveVault { entry in
                if let i = entry.highlights.firstIndex(where: { $0.id == highlight.id }) { entry.highlights[i] = changed }
            }
        }
        if let i = highlights.firstIndex(where: { $0.id == highlight.id }) { highlights[i] = changed }
        return changed
    }

    private func currentServerID() async throws -> String {
        if let serverID { return serverID }
        guard let zotero = source.zotero, let attachment = zotero.pdf else { throw ZoteroAnnotationService.Failure.notRunning }
        let found = try await service.list(attachment: attachment, library: zotero.library).serverID
        serverID = found
        guard let found else { throw ZoteroAnnotationService.Failure.notRunning }
        return found
    }

    func show(_ highlight: ReaderHighlight) { reveal = (UUID(), highlight) }
    func show(page: Int?, highlight id: String?) {
        if let id, let found = highlights.first(where: { $0.id == id }) { show(found); return }
        if book != nil, let page {
            show(ReaderHighlight(id: "", kind: .text, pageIndex: max(0, page - 1), pageLabel: "", text: "", rects: []))
            return
        }
        if let page, let document, let target = document.page(at: max(0, page - 1)) {
            let draft = ReaderHighlight(id: "", kind: .text, pageIndex: document.index(for: target), pageLabel: label(of: target), text: "", rects: [])
            show(draft)
        }
    }
}


// MARK: Making the card

extension ReaderModel {
    /// Writes the card for a highlight (and a figure's image into Attachments) as one journaled
    /// change, remembers it, and returns its file. `id` numbers a Zettel card.
    func makeCard(_ highlight: ReaderHighlight, image: Data?, mode: NotebauerMode, id: String?) throws -> URL {
        let root = self.root.resolvingSymlinksInPath().standardizedFileURL
        let fm = FileManager.default
        let folder = root.appendingPathComponent(mode.folder, isDirectory: true)
        let raw = highlight.kind == .area ? "Figure from \(source.title), \(highlight.pageLabel)" : HighlightCards.title(from: highlight.text)
        let title = NotebauerVault.cleanTitle(raw).isEmpty ? "Highlight" : NotebauerVault.cleanTitle(raw)
        var name = NotebauerVault.filename(mode: mode, id: id, title: title) ?? "\(title).md"
        var n = 2
        while fm.fileExists(atPath: folder.appendingPathComponent(name).path) {
            name = NotebauerVault.filename(mode: mode, id: id, title: "\(title) \(n)") ?? "\(title) \(n).md"; n += 1
        }
        let cardURL = folder.appendingPathComponent(name)
        var steps: [VaultChange.Step] = []
        if !fm.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
        var imageLink: String?
        if let image {
            let attachments = root.appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true)
            if !fm.fileExists(atPath: attachments.path) { steps.append(.makeFolder(attachments.path)) }
            let base = NotebauerVault.cleanTitle("\(source.title) p\(highlight.pageLabel) figure")
            var imageURL = attachments.appendingPathComponent(base + ".png")
            var i = 2
            while fm.fileExists(atPath: imageURL.path) { imageURL = attachments.appendingPathComponent("\(base) \(i).png"); i += 1 }
            steps.append(.write(imageURL.path, image))
            imageLink = "!" + VaultImport.link(to: imageURL, from: cardURL, root: root)
        }
        var body = HighlightCards.card(highlight, source: source, mode: mode, title: title, image: imageLink)
        if let id, let withID = NoteEditing.setID(id, in: body) { body = withID }
        steps.append(.write(cardURL.path, Data(body.utf8)))
        try VaultChanges(journalFolder: VaultChanges.defaultJournal).apply(VaultChange(summary: "Card from \(source.title), p. \(highlight.pageLabel)", steps: steps))
        if let path = NotebauerVault.relativePath(of: cardURL, in: root) { remember(card: (path as NSString).deletingPathExtension, for: highlight) }
        status = "Made \(id.map { "card \($0)" } ?? "a card"): \(title)."
        return cardURL
    }

    /// The next numbered card in this PDF's branch (under its remembered parent).
    func nextZettelID(parent: String) -> String? {
        try? LuhmannIDs.branch(of: parent, existing: (try? BranchIDs.existing(in: [root])) ?? [])
    }
}


// MARK: Shared drawing helpers (Mac and iPad)

enum ReaderDrawing {
    /// A highlight colour ("#ffd400") as sRGB components.
    static func rgb(_ hex: String) -> (red: CGFloat, green: CGFloat, blue: CGFloat) {
        let value = UInt32(hex.dropFirst(), radix: 16) ?? 0xffd400
        return (CGFloat((value >> 16) & 0xff) / 255, CGFloat((value >> 8) & 0xff) / 255, CGFloat(value & 0xff) / 255)
    }

    static func colorName(_ hex: String) -> String {
        ["#ffd400": "Yellow", "#ff6666": "Red", "#5fb236": "Green", "#2ea8e5": "Blue", "#a28ae5": "Purple"][hex] ?? hex
    }

    /// A region of a page as a PNG at 3× (sharp when printed), drawn on white without annotations.
    static func png(of page: PDFPage, rect: CGRect, scale: CGFloat = 3) -> Data? {
        let width = Int(rect.width * scale), height = Int(rect.height * scale)
        guard width > 0, height > 0,
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        context.scaleBy(x: scale, y: scale)
        context.translateBy(x: -rect.minX, y: -rect.minY)
        let saved = page.annotations
        for annotation in saved { page.removeAnnotation(annotation) }
        page.draw(with: .mediaBox, to: context)
        for annotation in saved { page.addAnnotation(annotation) }
        guard let image = context.makeImage() else { return nil }
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        return CGImageDestinationFinalize(destination) ? data as Data : nil
    }
}


// MARK: PDFs in the vault

enum VaultPDFs {
    /// Every PDF and EPUB in the vault (including ones iCloud hasn't downloaded yet), as vault
    /// paths, skipping hidden folders.
    static func list(in root: URL) -> [String] {
        let fm = FileManager.default
        guard let walker = fm.enumerator(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsPackageDescendants]) else { return [] }
        let base = root.resolvingSymlinksInPath().standardizedFileURL.path
        var found = Set<String>()
        for case let url as URL in walker {
            var name = url.lastPathComponent
            if (try? url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                if name.hasPrefix(".") { walker.skipDescendants() }
                continue
            }
            if name.hasPrefix("."), name.hasSuffix(".icloud") { name = String(name.dropFirst().dropLast(".icloud".count)) }
            guard ReaderLinks.isReadable(name) else { continue }
            let folder = url.deletingLastPathComponent().resolvingSymlinksInPath().standardizedFileURL.path
            guard folder.hasPrefix(base) else { continue }
            let relative = String(folder.dropFirst(base.count)).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            found.insert(relative.isEmpty ? name : relative + "/" + name)
        }
        return found.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// How many highlights each vault PDF has (from the Reader's vault file).
    static func highlightCounts(in root: URL) -> [String: Int] {
        ReaderVaultFile.read(root).pdfs.mapValues(\.highlights.count).filter { $0.value > 0 }
    }
}
