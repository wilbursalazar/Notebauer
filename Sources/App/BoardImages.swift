import SwiftUI
import CryptoKit

extension Notification.Name {
    /// Posted on every keystroke in a card editor, so background work (boards) can stay out of the way.
    static let notebauerDidType = Notification.Name("notebauerDidType")
}

/// Rendered board cards, kept in memory and on disk by what they print, so a board shows cards it
/// has drawn before at once, even after Notebauer restarts.
enum BoardImageCache {
    private static var memory: [String: Data] = [:]
    private static var pruned = false
    private static let lock = NSLock()   // drawings are cached from background threads

    static var folder: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        return support.appendingPathComponent(Bundle.main.bundleIdentifier ?? "Notebauer", isDirectory: true)
            .appendingPathComponent("Board Cache", isDirectory: true)
    }

    /// What a drawing depends on: the card's printable text (with the numbers and titles of the cards
    /// it links to), its orientation, the print settings, and the dates of any images it shows.
    static func key(_ card: TypesetCard, portrait: Bool, settings: BoardPrintSettings, imageDates: [String] = []) -> String {
        var parts: [String] = [card.markdown, card.id ?? "", card.theme ?? "", card.typst ?? ""]
        parts += ["\(portrait)", "\(settings.size)", "\(settings.dots)", settings.engine.rawValue, "\(settings.color)"]
        parts += ["\(settings.themes)", "\(settings.themeRight)", "\(settings.linkNumbers)"]
        parts += card.images.keys.sorted()
        parts += imageDates
        return SHA256.hash(data: Data(parts.joined(separator: "\u{1F}").utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func get(_ key: String) -> Data? {
        lock.lock(); let cached = memory[key]; lock.unlock()
        if let cached { return cached }
        guard let data = try? Data(contentsOf: folder.appendingPathComponent(key + ".pdf")) else { return nil }
        lock.lock(); memory[key] = data; lock.unlock()
        return data
    }

    static func put(_ data: Data, for key: String) {
        lock.lock(); memory[key] = data; let prune = !pruned; pruned = true; lock.unlock()
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: folder.appendingPathComponent(key + ".pdf"), options: .atomic)
        if prune { pruneDisk() }
    }

    /// Keeps the newest 1,500 drawings on disk.
    private static func pruneDisk(keep: Int = 1500) {
        DispatchQueue.global(qos: .background).async {
            let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
            guard files.count > keep else { return }
            let dated = files.map { ($0, (try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast) }
            for (url, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(keep) { try? FileManager.default.removeItem(at: url) }
        }
    }
}

/// Draws a board's cards without getting in the way of writing.
///
/// - A card is drawn once and kept (BoardImageCache): opening a board shows cards drawn before at once.
/// - Editing a card doesn't redraw it straight away. It is marked Changed, and redrawn once typing has
///   paused for `refreshDelay` seconds if that's set in Settings; by default only with Refresh (⌘R). When another card's
///   number or title changes, linking cards are checked at the same time and redrawn only if their
///   printed text changed.
/// - Drawing runs at low priority, two cards at a time, never while an editor preview is rendering or
///   within a second of a keystroke. A board that isn't on screen draws nothing.
/// - Changing a print setting redraws at once, since that's a deliberate choice.
final class BoardImages: ObservableObject {
    struct Drawing: Equatable { let key: String; let source: String; let data: Data }

    /// The drawing each card shows, by card path.
    @Published private(set) var shown: [String: Drawing] = [:]
    /// Cards whose text changed since they were drawn.
    @Published private(set) var stale: Set<String> = []
    @Published private(set) var drawing: Set<String> = []

    static let delayKey = "kasterBoardRefreshDelay"
    /// Seconds of no typing before changed cards redraw by themselves; 0 (the default) = only with Refresh.
    static var refreshDelay: TimeInterval { UserDefaults.standard.object(forKey: delayKey) as? Double ?? 0 }

    private var settings: BoardPrintSettings?
    private var index: LibraryIndex = .empty
    private var tables = ""                             // link numbers and titles, to notice changes
    private var cards: [String: LibraryCard] = [:]      // cards on screen, by path
    private var recheck: Set<String> = []               // drawn cards to check after a link change
    private var queue: [String] = []                    // paths waiting, in order
    private var active = 0
    private let maxActive = 2
    private var lastTyped = Date.distantPast
    private var idleTimer: DispatchWorkItem?
    private var retry: DispatchWorkItem?
    private var visible = false
    private var typing: NSObjectProtocol?

    init() {
        typing = NotificationCenter.default.addObserver(forName: .notebauerDidType, object: nil, queue: .main) { [weak self] _ in
            self?.typed()
        }
    }
    deinit { if let typing { NotificationCenter.default.removeObserver(typing) } }

    // MARK: What the board tells it

    func appear() { visible = true; pump() }
    func disappear() { visible = false; queue.removeAll(); idleTimer?.cancel(); retry?.cancel() }

    /// The library or print settings changed. Settings redraw at once; edits wait for a pause.
    func update(index: LibraryIndex, settings: BoardPrintSettings) {
        let first = self.settings == nil
        let settingsChanged = !first && self.settings != settings
        let tables = BoardImages.tables(index)
        let linksChanged = !self.tables.isEmpty && self.tables != tables
        self.index = index; self.settings = settings; self.tables = tables
        for (path, old) in cards {
            if let card = index.card(path: path) ?? NotebauerFrontmatter.value("uid", in: old.content).flatMap({ index.card(uid: $0) }) { cards[path] = card }
        }
        if first || settingsChanged {
            for path in cards.keys where settingsChanged || shown[path] == nil { enqueue(path, front: settingsChanged) }
            return
        }
        var waiting = false
        for (path, card) in cards {
            guard let drawn = shown[path] else { continue }
            if drawn.source != card.content { if stale.insert(path).inserted { waiting = true } }
            else if linksChanged { recheck.insert(path); waiting = true }
        }
        if waiting { scheduleIdleRefresh() }
    }

    /// A card face came on screen: show its drawing, or queue it.
    func need(_ card: LibraryCard) {
        cards[card.path] = card
        if let drawn = shown[card.path] {
            if drawn.source != card.content, stale.insert(card.path).inserted { scheduleIdleRefresh() }
        } else {
            enqueue(card.path, front: false)
        }
    }
    func gone(_ path: String) { cards.removeValue(forKey: path); queue.removeAll { $0 == path } }

    /// Redraw changed cards now.
    func refreshNow() {
        idleTimer?.cancel()
        for path in stale.union(recheck) { enqueue(path, front: false) }
        recheck.removeAll()
    }

    // MARK: Drawing

    private func enqueue(_ path: String, front: Bool) {
        queue.removeAll { $0 == path }
        if front { queue.insert(path, at: 0) } else { queue.append(path) }
        pump()
    }

    private func typed() {
        lastTyped = Date()
        if !stale.isEmpty || !recheck.isEmpty { scheduleIdleRefresh() }
    }

    private func scheduleIdleRefresh() {
        idleTimer?.cancel()
        let delay = Self.refreshDelay
        guard delay > 0 else { return }
        let work = DispatchWorkItem { [weak self] in self?.refreshNow() }
        idleTimer = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    /// Starts on queued cards while nothing more important is happening.
    private func pump() {
        guard visible, let settings else { return }
        guard Date().timeIntervalSince(lastTyped) > 1, TypesetPreview.activeRenders == 0 else {
            retry?.cancel()
            let work = DispatchWorkItem { [weak self] in self?.pump() }
            retry = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: work)
            return
        }
        while active < maxActive, !queue.isEmpty {
            let path = queue.removeFirst()
            guard let card = cards[path] else { continue }
            let index = index, current = shown[path]?.key
            active += 1
            drawing.insert(path)
            DispatchQueue.global(qos: .utility).async {
                let result = BoardImages.draw(card, settings: settings, index: index, unless: current)
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    self.active -= 1
                    self.drawing.remove(path)
                    // Keep the result only if the card hasn't changed again meanwhile.
                    if let result, self.cards[path]?.content == card.content {
                        self.shown[path] = Drawing(key: result.key, source: card.content, data: result.data ?? self.shown[path]?.data ?? Data())
                        self.stale.remove(path)
                    }
                    self.pump()
                }
            }
        }
    }

    /// The card's drawing: unchanged (data nil) if it prints exactly as `current`, from the cache,
    /// or freshly typeset.
    static func draw(_ card: LibraryCard, settings: BoardPrintSettings, index: LibraryIndex, unless current: String?) -> (key: String, data: Data?)? {
        let prepared = NotebauerTypesetter.prepare(card.content, cardURL: card.url, links: false, themes: settings.themes,
                                                linkNumbers: index.linkNumbers, linkTitles: index.linkTitles)
        DispatchQueue.main.async { BoardStats.prepares += 1 }
        let portrait = settings.isPortrait(card)
        let dates = prepared.images.values.sorted { $0.path < $1.path }.map {
            ((try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast).timeIntervalSince1970.description
        }
        let key = BoardImageCache.key(prepared, portrait: portrait, settings: settings, imageDates: dates)
        if key == current { return (key, nil) }
        if let cached = BoardImageCache.get(key) { return (key, cached) }
        DispatchQueue.main.async { BoardStats.renders += 1; BoardStats.lastRender = Date() }
        let data: Data?
        if case .success(let typeset) = NotebauerTypesetter.render([prepared], layout: .card(portrait: portrait, fontSize: settings.size, dotGrid: settings.dots), engine: settings.engine, color: settings.color) {
            data = typeset
        } else {
            data = CardDocument(text: card.content, portrait: portrait, fontSize: settings.size, dotGrid: settings.dots).pdf()
        }
        DispatchQueue.main.async { BoardStats.lastRender = Date() }
        guard let data else { return nil }
        BoardImageCache.put(data, for: key)
        return (key, data)
    }

    private static func tables(_ index: LibraryIndex) -> String {
        let pairs = index.linkNumbers.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }
            + index.linkTitles.sorted { $0.key < $1.key }.map { "\($0.key)~\($0.value)" }
        return SHA256.hash(data: Data(pairs.joined(separator: "\n").utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
