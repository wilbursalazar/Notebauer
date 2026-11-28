import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Typesetting

    /// Markdown that Notebauer typesets for the current card (habit trackers become a Typst grid).
    var typesetSource: String? {
        if isExposition { return nil }
        if let linked = activeLinkedTab { return linked.content }
        switch cardMode {
        case "markdown": return text
        case "outline": return outlineCard?.text
        case "habits": return tracker.markdown
        case "todos": return todo.printMarkdown
        default: return nil
        }
    }
    var engine: TypesetEngine { TypesetEngine.stored(typesetEngine) }
    var typesetRequest: TypesetPreview.Request? {
        guard inspectorTab == InspectorTab.preview.rawValue, besidePanes.groups.isEmpty || inspectorWithPanes,
              let source = typesetSource, NotebauerTypesetter.isAvailable(engine) else { return nil }
        return .init(text: source, cardURL: activeLinkedTab?.url ?? fileURL, portrait: portrait, fontSize: fontSize, dotGrid: dotGrid,
                     engine: engine, wantsDocument: previewStyle == PreviewStyle.document.rawValue, color: PrintColor.stored(printMode), themes: false,
                     flow: TextFlow(justify: justifyText, hyphenate: hyphenateText),
                     linkNumbers: .init(generation: library.generation, table: library.index.linkNumbers, titles: library.index.linkTitles), showLinkNumbers: linkNumbersOn, themeRight: false,
                     margin: (CardMargin(rawValue: cardMarginEighths) ?? .standard).points)
    }
    /// Diagnostics only: `NOTEBAUER_TYPING_BENCH=/path/card.md` opens that card, types into it like a
    /// person (one character every 120 ms) and prints keystroke→preview timings to stderr, then
    /// quits. Never runs in a normal launch.
    func runTypingBenchmarkIfRequested() {
        guard let path = ProcessInfo.processInfo.environment["NOTEBAUER_TYPING_BENCH"] else { return }
        let typist = TypingBenchmark()
        // Measure as if the window were in front: no App Nap or timer coalescing.
        typist.activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "Typing benchmark")
        NSApp.activate(ignoringOtherApps: true)
        Task { @MainActor in
            // When the library is ready to use (as an absolute time, so the caller can subtract its launch time).
            let waitStart = Date()
            while (library.loading || library.snapshot.cards.isEmpty) && Date().timeIntervalSince(waitStart) < 60 {
                try? await Task.sleep(nanoseconds: 20_000_000)
            }
            typist.extra.append(String(format: "library ready at %.3f (%d cards)", Date().timeIntervalSince1970, library.snapshot.cards.count))
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            // NOTEBAUER_OPEN_CARDS="a.md|b.md|c.md": time opening each card, then until its preview shows.
            if let list = ProcessInfo.processInfo.environment["NOTEBAUER_OPEN_CARDS"] { typist.extra += await benchmarkOpening(list) }
            // NOTEBAUER_BOARD_BENCH: open the board window first, time how long its cards take to
            // appear, then count board renders while typing and in the seconds after.
            let boardBench = ProcessInfo.processInfo.environment["NOTEBAUER_BOARD_BENCH"] != nil
            var boardLines: [String] = []
            if boardBench {
                let opened = Date()
                boardWindowRequest = UUID()
                while Date().timeIntervalSince(opened) < 120 {
                    try? await Task.sleep(nanoseconds: 100_000_000)
                    if BoardStats.renders > 0 && Date().timeIntervalSince(BoardStats.lastRender) > 3 { break }
                }
                boardLines.append(String(format: "board filled: %.1f s, %d card renders, %d prepares", BoardStats.lastRender.timeIntervalSince(opened), BoardStats.renders, BoardStats.prepares))
            }
            let rendersBefore = BoardStats.renders, preparesBefore = BoardStats.prepares
            _ = loadFile(URL(fileURLWithPath: path))
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            if let view = editor.view { view.setSelectedRange(NSRange(location: (view.string as NSString).length, length: 0)) }
            TypesetPreview.benchmark = TypesetPreview.Benchmark()
            typist.watch(typeset)
            typist.start()
            var spaces = 0
            for character in Array(" The quick brown fox jumps over the lazy dog and keeps on typing to test the preview.") {
                let start = Date()
                TypesetPreview.benchmark?.keystroke = start
                editor.insert(String(character))
                typist.keys.append(Date().timeIntervalSince(start) * 1000)
                typist.keystroke(at: start)
                // NOTEBAUER_TYPING_RHYTHM=human: quick letters with longer pauses between words, like real typing.
                // human-save: also a 1.5 s pause every sixth word, long enough for autosave to run mid-writing.
                let rhythm = ProcessInfo.processInfo.environment["NOTEBAUER_TYPING_RHYTHM"] ?? ""
                let human = rhythm.hasPrefix("human")
                if character == " " { spaces += 1 }
                let sentence = rhythm == "human-save" && character == " " && spaces % 6 == 0
                try? await Task.sleep(nanoseconds: sentence ? 1_500_000_000 : human ? (character == " " ? 320_000_000 : 85_000_000) : 120_000_000)
            }
            typist.stop()
            if boardBench { boardLines.append("board while typing: \(BoardStats.renders - rendersBefore) card renders, \(BoardStats.prepares - preparesBefore) prepares") }
            // The preview waits for a pause in typing: time it from the last keystroke.
            let lastKey = Date().addingTimeInterval(-0.12), generation = typeset.generation
            while typeset.generation == generation && Date().timeIntervalSince(lastKey) < 5 { try? await Task.sleep(nanoseconds: 2_000_000) }
            typist.previews.append(Date().timeIntervalSince(lastKey) * 1000)
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            if boardBench {
                let after = BoardStats.renders
                try? await Task.sleep(nanoseconds: 9_000_000_000)
                boardLines.append("board in the 9 s after typing: \(BoardStats.renders - after) card renders")
            }
            typist.extra += boardLines
            typist.report(TypesetPreview.benchmark)
            NSApp.terminate(nil)
        }
    }

    /// Diagnostics only: `NOTEBAUER_CLICK_PROBE=/path/card.md` opens that card, clicks on words through
    /// the app's real event route and prints where the cursor landed, then quits.
    func runClickProbeIfRequested() {
        guard let path = ProcessInfo.processInfo.environment["NOTEBAUER_CLICK_PROBE"] else { return }
        NSApp.activate(ignoringOtherApps: true)
        Task { @MainActor in
            let waitStart = Date()
            while library.loading && Date().timeIntervalSince(waitStart) < 30 { try? await Task.sleep(nanoseconds: 50_000_000) }
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            _ = loadFile(URL(fileURLWithPath: path))
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            let activeWait = Date()
            while !NSApp.isActive && Date().timeIntervalSince(activeWait) < 15 { try? await Task.sleep(nanoseconds: 100_000_000) }
            try? await Task.sleep(nanoseconds: 500_000_000)
            func log(_ s: String) { FileHandle.standardError.write(("CLICKPROBE " + s + "\n").data(using: .utf8)!) }
            guard let view = editor.view as? LinkCompletionTextView, let window = view.window, let manager = view.layoutManager, let container = view.textContainer else { log("no editor"); NSApp.terminate(nil); return }
            log("active \(NSApp.isActive) key \(window.isKeyWindow) responder \(String(describing: window.firstResponder.map { type(of: $0) }))")
            let words = (ProcessInfo.processInfo.environment["NOTEBAUER_CLICK_WORDS"] ?? "principalities|all creation|depth|love of God|After the quote|Romans").split(separator: "|").map(String.init)
            for word in words {
                let ns = view.string as NSString
                let found = ns.range(of: word)
                guard found.location != NSNotFound else { log("\(word): not in text"); continue }
                let index = found.location + min(3, found.length - 1)
                view.scrollRangeToVisible(NSRange(location: index, length: 0))
                try? await Task.sleep(nanoseconds: 300_000_000)
                let glyph = manager.glyphIndexForCharacter(at: index)
                let rect = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container).offsetBy(dx: view.textContainerOrigin.x, dy: view.textContainerOrigin.y)
                let inWindow = view.convert(NSPoint(x: rect.minX + 1, y: rect.midY), to: nil)
                let hit = window.contentView?.superview?.hitTest(inWindow)
                let before = view.selectedRange()
                let time = ProcessInfo.processInfo.systemUptime
                let down = NSEvent.mouseEvent(with: .leftMouseDown, location: inWindow, modifierFlags: [], timestamp: time, windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
                let up = NSEvent.mouseEvent(with: .leftMouseUp, location: inWindow, modifierFlags: [], timestamp: time + 0.08, windowNumber: window.windowNumber, context: nil, eventNumber: 2, clickCount: 1, pressure: 0)!
                NSApp.postEvent(up, atStart: false)
                // An app in the background ignores clicks; then hand the click to the view under it.
                if NSApp.isActive { NSApp.sendEvent(down) } else { hit?.mouseDown(with: down) }
                try? await Task.sleep(nanoseconds: 600_000_000)
                let after = view.selectedRange()
                log("\(word): wanted \(index) before \(before.location) got \(after.location)\(abs(after.location - index) > 2 ? "  ✗ MISSED" : "  ✓") hit \(hit.map { String(describing: type(of: $0)) } ?? "nil")")
            }
            NSApp.terminate(nil)
        }
    }

    /// Typing benchmark: opens each card in turn and times the open and its first preview.
    @MainActor func benchmarkOpening(_ list: String) async -> [String] {
        var lines: [String] = []
        var calls: [Double] = [], shown: [Double] = []
        var steps: [String] = []
        for path in list.split(separator: "|") {
            let generation = typeset.generation, start = Date()
            TypesetPreview.benchmark = TypesetPreview.Benchmark(); TypesetPreview.benchmark?.keystroke = start
            // Busy stretches of the main run loop after opening (each is one pass of work).
            var stretches: [(Double, Double)] = []
            var since: Date? = Date()
            let activities = CFRunLoopActivity.beforeWaiting.rawValue | CFRunLoopActivity.afterWaiting.rawValue
            let watcher = CFRunLoopObserverCreateWithHandler(nil, activities, true, CFIndex.max) { _, activity in
                let now = Date()
                if activity == .beforeWaiting, let s = since { stretches.append((s.timeIntervalSince(start) * 1000, now.timeIntervalSince(s) * 1000)); since = nil }
                else if activity == .afterWaiting { since = now }
            }
            CFRunLoopAddObserver(CFRunLoopGetMain(), watcher, .commonModes)
            _ = loadFile(URL(fileURLWithPath: String(path)))
            calls.append(Date().timeIntervalSince(start) * 1000)
            while typeset.generation == generation && Date().timeIntervalSince(start) < 5 { try? await Task.sleep(nanoseconds: 2_000_000) }
            shown.append(Date().timeIntervalSince(start) * 1000)
            CFRunLoopRemoveObserver(CFRunLoopGetMain(), watcher, .commonModes)
            let long = stretches.filter { $0.1 >= 15 }.map { String(format: "%.0f@%.0f", $0.1, $0.0) }
            lines.append("busy stretches ≥15 ms after opening (duration@start): " + long.joined(separator: " "))
            let b = TypesetPreview.benchmark
            let queued: [String] = (b?.requested ?? []).map { String(format: "%.0f", $0) }
            let renders: [String] = (b?.rendered ?? []).map { String(format: "%.0f", $0) }
            let published: [String] = (b?.publishedAt ?? []).map { String(format: "%.0f", $0.timeIntervalSince(start) * 1000) }
            let events: [String] = (b?.events ?? []).map { String(format: "%@+%.0f", $0.1, $0.0.timeIntervalSince(start) * 1000) }
            steps.append("queued +\(queued.joined(separator: "/")), render \(renders.joined(separator: "/")), published +\(published.joined(separator: "/")) ms; events \(events.joined(separator: " "))")
            try? await Task.sleep(nanoseconds: 800_000_000)
        }
        lines.append("opening steps: " + steps.joined(separator: " | "))
        lines.append("open card: " + calls.map { String(format: "%.0f", $0) }.joined(separator: ", ") + " ms; until its preview shows: " + shown.map { String(format: "%.0f", $0) }.joined(separator: ", ") + " ms")
        return lines
    }

    func refreshTypeset() { typeset.update(typesetRequest) }
    var currentPreviewData: Data? {
        if typesetRequest != nil { return typeset.cardPDF }
        return previewPDF
    }
    var currentPreviewRevision: PDFPreviewRevision {
        guard typesetRequest != nil else { return previewRevision }
        return PDFPreviewRevision(mode: cardMode, content: "typeset-\(typeset.generation)", portrait: portrait, fontSize: fontSize, dotGrid: dotGrid, filePath: fileURL?.standardizedFileURL.path)
    }

    /// The PDF that prints or exports: typeset for cards, the artifact's own renderer otherwise.
    /// If typesetting fails, offer the basic renderer so printing is never blocked.
    /// `forPrinting`: a printed card carries the Card Scanner's code when that add-on is on.
    func outputPDF(forPrinting: Bool = false) -> Data? {
        guard let source = isExposition ? manuscript.text : typesetSource else { return activePDF }
        let document = isExposition || (previewStyle == PreviewStyle.document.rawValue && (cardMode == "markdown" || activeLinkedTab != nil))
        let paper = NSPrintInfo.shared.paperSize
        let paperSize = CGSize(width: min(paper.width, paper.height), height: max(paper.width, paper.height))
        let layout: TypesetLayout = document ? .document(fontSize: 11, paper: paperSize) : .card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        func basicPDF() -> Data? {
            document ? CardDocument(text: source, portrait: true, fontSize: 11, documentPaper: paperSize).pdf() : activePDF
        }
        guard NotebauerTypesetter.isAvailable(engine) else { return basicPDF() }
        var card = NotebauerTypesetter.prepare(source, cardURL: isExposition ? manuscript.file : activeLinkedTab?.url ?? fileURL, links: false, linkNumbers: library.index.linkNumbers, linkTitles: library.index.linkTitles)
        if forPrinting, !document, CardScanCode.printsCodes {
            card.scanCode = CardScanCode.payload(forCard: source).flatMap(CardScanCode.matrix(for:))
        }
        switch NotebauerTypesetter.render([card], layout: layout, engine: engine, color: PrintColor.stored(printMode)) {
        case .success(let data): return data
        case .failure(let failure):
            let alert = NSAlert()
            alert.messageText = "This card couldn't be typeset"
            alert.informativeText = "\(failure.localizedDescription)\n\nYou can fix the card, or print it now with the basic renderer (no math or table layout)."
            alert.addButton(withTitle: "Use Basic Renderer"); alert.addButton(withTitle: "Cancel")
            return alert.runModal() == .alertFirstButtonReturn ? basicPDF() : nil
        }
    }
}
