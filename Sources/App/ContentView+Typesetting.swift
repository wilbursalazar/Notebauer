import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Typesetting

    /// Markdown that Kaster typesets for the current card (habit trackers become a Typst grid).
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
              let source = typesetSource, KasterTypesetter.isAvailable(engine) else { return nil }
        return .init(text: source, cardURL: activeLinkedTab?.url ?? fileURL, portrait: portrait, fontSize: fontSize, dotGrid: dotGrid,
                     engine: engine, wantsDocument: previewStyle == PreviewStyle.document.rawValue, color: PrintColor.stored(printMode), themes: themesEnabled,
                     flow: TextFlow(justify: justifyText, hyphenate: hyphenateText),
                     linkNumbers: .init(generation: library.generation, table: library.index.linkNumbers, titles: library.index.linkTitles), showLinkNumbers: linkNumbersOn, themeRight: themeCorner == "right",
                     margin: (CardMargin(rawValue: cardMarginEighths) ?? .standard).points)
    }
    /// Diagnostics only: `KASTER_TYPING_BENCH=/path/card.md` opens that card, types into it like a
    /// person (one character every 120 ms) and prints keystroke→preview timings to stderr, then
    /// quits. Never runs in a normal launch.
    func runTypingBenchmarkIfRequested() {
        guard let path = ProcessInfo.processInfo.environment["KASTER_TYPING_BENCH"] else { return }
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
            // KASTER_OPEN_CARDS="a.md|b.md|c.md": time opening each card, then until its preview shows.
            if let list = ProcessInfo.processInfo.environment["KASTER_OPEN_CARDS"] { typist.extra += await benchmarkOpening(list) }
            // KASTER_BOARD_BENCH: open the board window first, time how long its cards take to
            // appear, then count board renders while typing and in the seconds after.
            let boardBench = ProcessInfo.processInfo.environment["KASTER_BOARD_BENCH"] != nil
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
                // KASTER_TYPING_RHYTHM=human: quick letters with longer pauses between words, like real typing.
                // human-save: also a 1.5 s pause every sixth word, long enough for autosave to run mid-writing.
                let rhythm = ProcessInfo.processInfo.environment["KASTER_TYPING_RHYTHM"] ?? ""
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
            typist.extra.append("Kaster's own cursor drawn \(LinkCompletionTextView.caretDrawn) times (app active: \(NSApp.isActive), key window: \(NSApp.keyWindow != nil))")
            typist.report(TypesetPreview.benchmark)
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
    func outputPDF() -> Data? {
        guard let source = isExposition ? manuscript.text : typesetSource else { return activePDF }
        let document = isExposition || (previewStyle == PreviewStyle.document.rawValue && (cardMode == "markdown" || activeLinkedTab != nil))
        let paper = NSPrintInfo.shared.paperSize
        let paperSize = CGSize(width: min(paper.width, paper.height), height: max(paper.width, paper.height))
        let layout: TypesetLayout = document ? .document(fontSize: 11, paper: paperSize) : .card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        func basicPDF() -> Data? {
            document ? CardDocument(text: source, portrait: true, fontSize: 11, documentPaper: paperSize).pdf() : activePDF
        }
        guard KasterTypesetter.isAvailable(engine) else { return basicPDF() }
        let card = KasterTypesetter.prepare(source, cardURL: isExposition ? manuscript.file : activeLinkedTab?.url ?? fileURL, links: false, linkNumbers: library.index.linkNumbers, linkTitles: library.index.linkTitles)
        switch KasterTypesetter.render([card], layout: layout, engine: engine, color: PrintColor.stored(printMode)) {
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
