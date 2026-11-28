import SwiftUI
import PDFKit
import CryptoKit

/// Board cards drawn as they print (Typst), kept in memory and on disk by what they print, so a
/// board shows cards it has drawn before at once. Two at a time, at low priority; a card is
/// drawn again only when its printed text or the print settings change.
@MainActor
final class PadBoardImages: ObservableObject {
    @Published private(set) var images: [String: UIImage] = [:]
    @Published private(set) var drawing: Set<String> = []
    private var keys: [String: String] = [:]          // card path → key of the image shown
    private var queue: [(path: String, card: LibraryCard)] = []
    private var active = 0

    nonisolated private static var folder: URL {
        (FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory)
            .appendingPathComponent("Board Cards", isDirectory: true)
    }

    struct Settings: Equatable { var fontSize: Double; var dotGrid: Bool; var color: String }
    nonisolated static var settings: Settings {
        let d = UserDefaults.standard
        return Settings(fontSize: d.object(forKey: "fontSize") as? Double ?? 9, dotGrid: d.bool(forKey: "dotGrid"),
                        color: d.string(forKey: "kasterPrintMode") ?? "")
    }

    nonisolated static func key(_ card: LibraryCard, settings: Settings) -> String {
        let parts = [card.content, "\(PadCardSession.isPortrait(card.content))", "\(settings.fontSize)", "\(settings.dotGrid)", settings.color]
        return SHA256.hash(data: Data(parts.joined(separator: "\u{1F}").utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// The card is on screen: show its drawing, drawing it first if needed.
    func need(_ card: LibraryCard, index: LibraryIndex) {
        let key = Self.key(card, settings: Self.settings)
        guard keys[card.path] != key else { return }
        if let data = try? Data(contentsOf: Self.folder.appendingPathComponent(key + ".png")), let image = UIImage(data: data) {
            images[card.path] = image; keys[card.path] = key; return
        }
        queue.removeAll { $0.path == card.path }
        queue.append((card.path, card))
        pump(index: index)
    }

    private func pump(index: LibraryIndex) {
        while active < 2, !queue.isEmpty {
            let (path, card) = queue.removeFirst()
            let settings = Self.settings
            let key = Self.key(card, settings: settings)
            active += 1
            drawing.insert(path)
            Task.detached(priority: .utility) {
                let image = Self.draw(card, settings: settings, index: index)
                if let image, let png = image.pngData() {
                    try? FileManager.default.createDirectory(at: Self.folder, withIntermediateDirectories: true)
                    try? png.write(to: Self.folder.appendingPathComponent(key + ".png"), options: .atomic)
                }
                await MainActor.run {
                    self.active -= 1
                    self.drawing.remove(path)
                    if let image { self.images[path] = image; self.keys[path] = key }
                    self.pump(index: index)
                }
            }
        }
    }

    nonisolated static func draw(_ card: LibraryCard, settings: Settings, index: LibraryIndex) -> UIImage? {
        let portrait = PadCardSession.isPortrait(card.content)
        let prepared = NotebauerTypesetter.prepare(card.content, cardURL: card.url, links: false, linkNumbers: index.linkNumbers, linkTitles: index.linkTitles)
        guard case .success(let data) = NotebauerTypesetter.render([prepared], layout: .card(portrait: portrait, fontSize: settings.fontSize, dotGrid: settings.dotGrid),
                                                                 engine: .typst, color: PrintColor.stored(settings.color)),
              let page = PDFDocument(data: data)?.page(at: 0) else { return nil }
        let size = portrait ? CGSize(width: 432, height: 720) : CGSize(width: 720, height: 432)
        return page.thumbnail(of: size, for: .cropBox)
    }
}
