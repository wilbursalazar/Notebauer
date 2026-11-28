import Foundation
import ImageIO
#if canImport(Quartz)
import Quartz
#endif
import CryptoKit
import PDFKit

// Notebauer typesets cards with Typst (bundled) or, optionally, LaTeX via Pandoc + XeLaTeX.
// Cards stay Markdown on disk: tables are GitHub-style pipes, math is $LaTeX$ / $$LaTeX$$.
enum TypesetEngine: String, CaseIterable, Identifiable {
    case typst, latex
    var id: String { rawValue }
    var title: String { self == .typst ? "Typst (built in)" : "LaTeX (Pandoc + XeLaTeX)" }
    static func stored(_ value: String) -> TypesetEngine { TypesetEngine(rawValue: value) ?? .typst }
}

/// Black only: every mark uses black ink alone (K in CMYK), images in grayscale, links black.
/// Color: black text and tables, purple links, images as they are.
enum PrintColor: String, CaseIterable, Identifiable {
    case black, color
    var id: String { rawValue }
    var title: String { self == .black ? "Black only" : "Color" }
    static func stored(_ value: String) -> PrintColor { PrintColor(rawValue: value) ?? .black }
}

/// How card text lines up (Settings ▸ Cards): justified or ragged-right, with or without hyphens.
/// The white margin around a printed card, in eighths of an inch (Settings ▸ Text on cards).
enum CardMargin: Int, CaseIterable, Identifiable {
    case narrow = 2, standard = 3, wide = 4
    static let key = "kasterCardMargin"
    var id: Int { rawValue }
    /// Points (72 per inch): 18, 27 or 36.
    var points: Double { Double(rawValue) * 9 }
    var title: String {
        switch self {
        case .narrow: return "2/8 in (more text per card)"
        case .standard: return "3/8 in"
        case .wide: return "4/8 in"
        }
    }
    static var stored: CardMargin { CardMargin(rawValue: UserDefaults.standard.integer(forKey: key)) ?? .standard }
}

struct TextFlow: Equatable {
    static let justifyKey = "kasterJustify"
    static let hyphenateKey = "kasterHyphenate"
    var justify = true
    var hyphenate = false

    /// The saved choice: justified without hyphens unless changed.
    static var stored: TextFlow {
        let defaults = UserDefaults.standard
        return TextFlow(justify: defaults.object(forKey: justifyKey) as? Bool ?? true,
                        hyphenate: defaults.object(forKey: hyphenateKey) as? Bool ?? false)
    }

    /// Typst paragraph settings. Justified text may tighten or loosen letter spacing a hair, so
    /// short 3×5 lines stay even without splitting words or opening wide gaps.
    var typstParagraph: String {
        justify
            ? "justify: true, justification-limits: (spacing: (min: 80%, max: 150%), tracking: (min: -0.012em, max: 0.025em))"
            : "justify: false"
    }
    /// The same for the LaTeX engine (Pandoc justifies by default).
    var latexPreamble: String {
        (justify ? "" : "\\raggedright\n") + (hyphenate ? "" : "\\hyphenpenalty=10000\n\\exhyphenpenalty=10000\n\\emergencystretch=3em")
    }
}

enum TypesetLayout: Equatable {
    case card(portrait: Bool, fontSize: Double, dotGrid: Bool)
    case document(fontSize: Double, paper: CGSize? = nil)
}

struct TypesetCard: Equatable {
    var markdown: String      // Body only: frontmatter removed, wiki links rewritten
    var id: String?
    var images: [String: URL] // name inside the job folder -> source file
    var theme: String? = nil  // Holiday–Greene theme (first #tag) when Themes is on
    /// Settings → Cards → Theme corner: print the theme top-right, sharing the corner with the number.
    var themeRight: Bool = false
    var typst: String? = nil  // Typst markup laid out by Notebauer (habit trackers) instead of Markdown
    /// Card Scanner: the code printed faintly in the bottom-right corner, as rows of "1"/"0".
    var scanCode: [String]? = nil
    /// The card holds ```typst blocks (drawings, plots, diagrams), so the graphics packages load.
    var graphics: Bool {
        // A drawing already rendered to SVG (live preview) is just an image: no drawing packages needed.
        markdown.components(separatedBy: "<!--raw-typst\n").dropFirst().contains {
            !($0.hasPrefix("#block(width: 100%, move(dx: -") && $0.prefix(200).contains(NotebauerTypesetter.drawingPrefix))
        }
    }
}

enum TypesetError: LocalizedError, Equatable {
    case engineMissing(String)
    case failed(String)
    var errorDescription: String? {
        switch self {
        case .engineMissing(let message), .failed(let message): return message
        }
    }
}

enum NotebauerTypesetter {
    static let cmarker = "@preview/cmarker:0.1.10"
    static let mitex = "@preview/mitex:0.2.7"

    // MARK: Locating engines

    static func typstExecutable() -> URL? {
        var candidates: [URL] = []
        if let bundled = Bundle.main.resourceURL?.appendingPathComponent("typst/typst") { candidates.append(bundled) }
        candidates += ["/opt/homebrew/bin/typst", "/usr/local/bin/typst", "\(NSHomeDirectory())/.cargo/bin/typst"].map(URL.init(fileURLWithPath:))
        return candidates.first { FileManager.default.isExecutableFile(atPath: $0.path) }
    }

    static func packageDirectory() -> URL? {
        let fm = FileManager.default
        let environment = ProcessInfo.processInfo.environment
        if let override = environment["NOTEBAUER_TYPST_PACKAGE_PATH"] ?? environment["KASTER_TYPST_PACKAGE_PATH"], !override.isEmpty {
            return URL(fileURLWithPath: override, isDirectory: true)
        }
        if let bundled = Bundle.main.resourceURL?.appendingPathComponent("typst/packages"), fm.fileExists(atPath: bundled.path) { return bundled }
        // Development builds and tests run from the repository checkout: look up from this file.
        var folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        for _ in 0..<4 {
            folder = folder.deletingLastPathComponent()
            let packages = folder.appendingPathComponent("Resources/Typst/packages")
            if fm.fileExists(atPath: packages.path) { return packages }
        }
        return nil
    }

    static func latexTools() -> (pandoc: URL, texbin: URL)? {
        let fm = FileManager.default
        let pandoc = ["/opt/homebrew/bin/pandoc", "/usr/local/bin/pandoc"].map(URL.init(fileURLWithPath:)).first { fm.isExecutableFile(atPath: $0.path) }
        let texbin = ["/Library/TeX/texbin", "/usr/local/texlive/bin/universal-darwin", "/opt/homebrew/bin"].map { URL(fileURLWithPath: $0, isDirectory: true) }
            .first { fm.isExecutableFile(atPath: $0.appendingPathComponent("xelatex").path) }
        guard let pandoc, let texbin else { return nil }
        return (pandoc, texbin)
    }

    private static var availability: [TypesetEngine: Bool] = [:]
    private static let availabilityLock = NSLock()
    static func isAvailable(_ engine: TypesetEngine) -> Bool {
        availabilityLock.lock(); defer { availabilityLock.unlock() }
        if let known = availability[engine] { return known }
        let value = checkAvailable(engine)
        availability[engine] = value
        return value
    }
    private static func checkAvailable(_ engine: TypesetEngine) -> Bool {
        switch engine {
        case .typst: return typstExecutable() != nil && packageDirectory() != nil
        case .latex: return latexTools() != nil
        }
    }

    // MARK: Preparing Markdown

    /// Converts a stored card into the Markdown the engines read.
    /// `links: true` keeps clickable in-app links (preview); print output shows plain labels.
    /// The first #tag in the card body — its Holiday–Greene theme.
    static func firstTag(in text: String) -> String? { CardSyntax.firstTag(in: text) }

    /// `linkNumbers` (from `LibraryIndex.linkNumbers`) prints each linked card's number after the
    /// link when "Print card numbers after links" is on; nil leaves links as they are.
    static func prepare(_ text: String, cardURL: URL? = nil, links: Bool, themes: Bool? = nil, linkNumbers: [String: String]? = nil, linkTitles: [String: String] = [:]) -> TypesetCard {
        let normalized = text.replacingOccurrences(of: "\r\n", with: "\n")
        let metadata = CardMetadata.parse(normalized)
        var body = stripFrontmatter(normalized)
        // With Themes on, the first #tag prints as the card's header, so it isn't repeated in the body.
        // Themes (a first tag printed as a header) were retired; folders do that grouping.
        let showTheme = themes ?? false
        let theme = showTheme ? firstTag(in: normalized) : nil
        if theme != nil { body = CardSyntax.removingFirstTag(from: body) }
        body = body.replacingOccurrences(of: "^\\n+", with: "", options: .regularExpression)
        body = rewriteWikiLinks(body, links: links, numbers: linkNumbersEnabled ? linkNumbers : nil, titles: linkTitles)
        body = rewriteZoteroLinks(body, links: links)
        body = body.replacingOccurrences(of: "==(?=\\S)([^=\\n]+?)(?<=\\S)==", with: "<mark>$1</mark>", options: .regularExpression)
        var images: [String: URL] = [:]
        body = rewriteImages(body, base: cardURL?.deletingLastPathComponent(), into: &images)
        body = typstBlocks(body)
        let id = metadata.id ?? cardURL.flatMap { BranchIDs.luhmannFilenameID(for: $0) ?? BranchIDs.filenameID(for: $0) }
        // A habit tracker is laid out as a weekly grid rather than a plain Markdown table.
        let typst = HabitTracker.fromMarkdown(body)?.typstMarkup
        return TypesetCard(markdown: body, id: id, images: images, theme: theme,
                           themeRight: UserDefaults.standard.string(forKey: "kasterThemeCorner") == "right", typst: typst)
    }

    /// A fenced ```typst block is Typst code drawn on the card (a plot, diagram or drawing):
    /// it becomes a raw-Typst block for the Markdown reader. Other code blocks stay code.
    static func typstBlocks(_ text: String) -> String {
        guard text.contains("```typst") || text.contains("~~~typst") else { return text }
        let pattern = try! NSRegularExpression(pattern: "^(```|~~~)typst[ \\t]*\\n([\\s\\S]*?)^\\1[ \\t]*$", options: [.anchorsMatchLines])
        let ns = text as NSString
        var result = text
        for match in pattern.matches(in: text, range: NSRange(location: 0, length: ns.length)).reversed() {
            // "-->" would end the comment early; a zero-width joiner keeps it apart without changing the code's meaning.
            let code = ns.substring(with: match.range(at: 2)).replacingOccurrences(of: "-->", with: "--\u{2060}>")
            result = (result as NSString).replacingCharacters(in: match.range, with: "<!--raw-typst\n" + code + "-->")
        }
        return result
    }

    /// Removes a leading YAML block ("---" … "---" or "...").
    static func stripFrontmatter(_ text: String) -> String {
        var source = text
        if source.hasPrefix("\u{FEFF}") { source.removeFirst() }
        let lines = source.components(separatedBy: "\n")
        guard lines.count > 1, CardSyntax.isFrontmatterOpening(lines[0]) else { return text }
        for index in 1..<lines.count where CardSyntax.isFrontmatterClosing(lines[index]) {
            return lines[(index + 1)...].joined(separator: "\n")
        }
        return text
    }

    /// The Luhmann number of the card a [[link]] points to, from `LibraryIndex.linkNumbers`:
    /// an exact path, or a file name only one card has. Nil for unnumbered or missing cards.
    static func linkNumber(for destination: String, in numbers: [String: String]) -> String? {
        var target = String(destination.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)[0]).trimmingCharacters(in: .whitespaces)
        if target.lowercased().hasSuffix(".md") { target = String(target.dropLast(3)) }
        let lowered = target.lowercased()
        if let id = numbers["path:" + lowered] { return id }
        return target.contains("/") ? nil : numbers["name:" + lowered]
    }

    /// Whether "Print card numbers after links" is on (Settings; on unless switched off).
    static var linkNumbersEnabled: Bool { UserDefaults.standard.object(forKey: "kasterLinkNumbers") as? Bool ?? true }

    static func rewriteWikiLinks(_ text: String, links: Bool, numbers: [String: String]? = nil, titles: [String: String] = [:]) -> String {
        let ns = text as NSString
        var result = ""
        var last = 0
        for link in CardSyntax.wikiLinks(in: text) {
            result += ns.substring(with: NSRange(location: last, length: link.range.location - last))
            // A link shows the card's name, not its folder path ("Zettel/Idea" → "Idea").
            let target = link.target
            let escaped = target.displayTitle(titles).replacingOccurrences(of: "[", with: "\\[").replacingOccurrences(of: "]", with: "\\]")
            if links, let action = CardPreviewLinks.action(for: .wiki(target.destination)) {
                result += "[\(escaped)](\(action.absoluteString))"
            } else {
                result += escaped
            }
            // "Fixed addresses (1/1)": the linked card's number, in a lighter black, unless the
            // link text already shows it. The number follows the link, so the link stays clickable.
            if let numbers, let id = linkNumber(for: target.destination, in: numbers),
               !target.label.localizedCaseInsensitiveContains(id) {
                result += " <kn>(\(id))</kn>"
            }
            last = NSMaxRange(link.range)
        }
        result += ns.substring(from: last)
        return result
    }

    /// Zotero links ([42](zotero://open-pdf/…)) are clickable in the preview and plain text in print.
    static func rewriteZoteroLinks(_ text: String, links: Bool) -> String {
        guard text.contains("](zotero://"),
              let regex = try? NSRegularExpression(pattern: "(?<!!)\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\((zotero://[^)\\s]+)\\)") else { return text }
        let ns = text as NSString
        var result = "", last = 0
        for match in regex.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            result += ns.substring(with: NSRange(location: last, length: match.range.location - last))
            let label = ns.substring(with: match.range(at: 1))
            if links, let action = CardPreviewLinks.action(for: .url(ns.substring(with: match.range(at: 2)))) {
                result += "[\(label)](\(action.absoluteString))"
            } else {
                result += label
            }
            last = NSMaxRange(match.range)
        }
        return result + ns.substring(from: last)
    }

    // Typst can only read files inside the job folder, so local images are copied in.
    static func rewriteImages(_ text: String, base: URL?, into images: inout [String: URL]) -> String {
        guard let regex = try? NSRegularExpression(pattern: "!\\[([^\\]]*)\\]\\((<[^>]+>|[^)\\s]+)\\)") else { return text }
        let ns = text as NSString
        var result = ""
        var last = 0
        for match in regex.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            result += ns.substring(with: NSRange(location: last, length: match.range.location - last))
            let alt = ns.substring(with: match.range(at: 1))
            var source = ns.substring(with: match.range(at: 2))
            if source.hasPrefix("<") { source = String(source.dropFirst().dropLast()) }
            let decoded = source.removingPercentEncoding ?? source
            var file: URL?
            if decoded.hasPrefix("file://") { file = URL(string: source) }
            else if decoded.hasPrefix("/") { file = URL(fileURLWithPath: decoded) }
            else if !decoded.contains("://"), let base { file = base.appendingPathComponent(decoded) }
            if let file, FileManager.default.isReadableFile(atPath: file.path) {
                let name = "img-\(images.count).\(file.pathExtension.isEmpty ? "png" : file.pathExtension.lowercased())"
                images[name] = file
                result += "![\(alt)](\(name))"
            } else {
                result += alt.isEmpty ? "" : "*[\(alt)]*"
            }
            last = NSMaxRange(match.range)
        }
        result += ns.substring(from: last)
        return result
    }

    // MARK: Rendering

    /// Synchronous; call off the main thread for previews.
    static func render(_ cards: [TypesetCard], layout: TypesetLayout, engine: TypesetEngine, color: PrintColor = .black) -> Result<Data, TypesetError> {
        guard !cards.isEmpty else { return .failure(.failed("Nothing to typeset.")) }
        let job = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-typeset-\(UUID().uuidString)", isDirectory: true)
        do { try FileManager.default.createDirectory(at: job, withIntermediateDirectories: true) }
        catch { return .failure(.failed("Could not create a temporary folder: \(error.localizedDescription)")) }
        defer { try? FileManager.default.removeItem(at: job) }
        for card in cards {
            for (name, source) in card.images {
                let destination = job.appendingPathComponent(name)
                // Reused drawings stay vector; the card's own gray-tone pass covers them.
                if color == .black, !name.hasPrefix(drawingPrefix), writeGrayscale(source, to: destination) { continue }
                try? FileManager.default.copyItem(at: source, to: destination)
            }
        }
        switch engine {
        case .typst: return renderTypst(cards, layout: layout, job: job, color: color)
        case .latex: return renderLaTeX(cards, layout: layout, job: job, color: color)
        }
    }

    // MARK: Reused drawings (live preview)

    static let drawingPrefix = "notebauer-drawing-"

    static var drawingCache: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true).appendingPathComponent("Library/Application Support")
        return support.appendingPathComponent(Bundle.main.bundleIdentifier ?? "Notebauer", isDirectory: true)
            .appendingPathComponent("Drawing Cache", isDirectory: true)
    }

    /// The width text runs at in a layout: the page minus its side margins.
    static func textWidth(_ layout: TypesetLayout) -> (width: Double, fontSize: Double) {
        switch layout {
        case .card(let portrait, let fontSize, _): return ((portrait ? 216 : 360) - 2 * CardMargin.stored.points, fontSize)
        case .document(let fontSize, let paper): return ((paper.map { Double($0.width) } ?? 396) - 64.8, fontSize)
        }
    }

    /// Room on each side of a reused drawing, so anything that runs into the card's margin (as it
    /// may in a full render) isn't cut off.
    static let drawingBleed = 24.0

    /// Live preview: each ```typst drawing on the card is rendered once (as a small PDF), at the exact width and
    /// type size it has on the card, and reused while the person types elsewhere. Typesetting the card
    /// then skips the drawing packages, so a card with plots or diagrams previews about as fast as plain
    /// text (≈30 ms instead of ≈600 ms). Printing and Save PDF always typeset the drawing itself.
    /// A drawing that can't be rendered on its own is left in place.
    static func reusingDrawings(_ card: TypesetCard, layout: TypesetLayout, color: PrintColor) -> TypesetCard {
        guard card.markdown.contains("<!--raw-typst\n"), card.typst == nil else { return card }
        let pattern = try! NSRegularExpression(pattern: "<!--raw-typst\n([\\s\\S]*?)-->")
        let ns = card.markdown as NSString
        var result = card
        var markdown = card.markdown
        for match in pattern.matches(in: card.markdown, range: NSRange(location: 0, length: ns.length)).reversed() {
            let code = ns.substring(with: match.range(at: 1))
            if code.hasPrefix("#block(width: 100%, move(dx: -") && code.contains(drawingPrefix) { continue }
            guard let (name, file) = drawing(code, layout: layout, color: color) else { continue }
            result.images[name] = file
            let bleed = Int(drawingBleed)
            markdown = (markdown as NSString).replacingCharacters(in: match.range, with:
                "<!--raw-typst\n#block(width: 100%, move(dx: -\(bleed)pt, image(\"\(name)\", width: 100% + \(2 * bleed)pt)))\n-->")
        }
        result.markdown = markdown
        return result
    }

    private static let drawingLock = NSLock()

    /// One drawing as a PDF, from the cache or rendered now. The page is the card's text width plus
    /// `drawingBleed` on each side, so the image drops into the card at the size the drawing would
    /// have had. Black only: the drawing is turned gray here, before it goes on the card.
    static func drawing(_ code: String, layout: TypesetLayout, color: PrintColor) -> (name: String, file: URL)? {
        let (width, fontSize) = textWidth(layout)
        let key = SHA256.hash(data: Data(["drawing-v2", code, "\(width)", "\(fontSize)", "\(color)", graphicsImports].joined(separator: "\u{1F}").utf8))
            .map { String(format: "%02x", $0) }.joined()
        let name = drawingPrefix + key + ".pdf"
        let file = drawingCache.appendingPathComponent(name)
        if FileManager.default.fileExists(atPath: file.path) { return (name, file) }
        guard TypstEngine.isAvailable, let packages = packageDirectory() else { return nil }
        let job = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-drawing-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: job) }
        do {
            try FileManager.default.createDirectory(at: job, withIntermediateDirectories: true)
            try code.write(to: job.appendingPathComponent("drawing.typ"), atomically: true, encoding: .utf8)
            try Data("[]".utf8).write(to: job.appendingPathComponent("ids.json"))
            // Black only: plots in black and grays, as on the printed card (same helper as renderTypst).
            if color == .black { try blackPlotModule.write(to: job.appendingPathComponent("kplot.typ"), atomically: true, encoding: .utf8) }
            // The card's own preamble (fonts, size, ink, scope), with a page that is just the drawing.
            let source = typstSource(cardCount: 0, layout: layout, color: color, graphics: true)
                + "#set page(width: \(width + 2 * drawingBleed)pt, height: auto, margin: (x: \(drawingBleed)pt, y: 1.5pt), background: none, fill: none)\n"
                + "#eval(read(\"drawing.typ\"), mode: \"markup\", scope: kscope)\n"
            try source.write(to: job.appendingPathComponent("main.typ"), atomically: true, encoding: .utf8)
        } catch { return nil }
        let output = job.appendingPathComponent("out.pdf")
        let compiled = TypstEngine.compile(job: job, output: output, packages: packages)
        guard compiled.status == 0, let rendered = try? Data(contentsOf: output) else { return nil }
        let svg = color == .black ? (grayscalePDF(rendered) ?? rendered) : rendered
        drawingLock.lock(); defer { drawingLock.unlock() }
        try? FileManager.default.createDirectory(at: drawingCache, withIntermediateDirectories: true)
        guard (try? svg.write(to: file, options: .atomic)) != nil else { return nil }
        return (name, file)
    }

    /// Black-only printing: images are converted to grayscale before typesetting.
    static func writeGrayscale(_ source: URL, to destination: URL) -> Bool {
        guard let imageSource = CGImageSourceCreateWithURL(source as CFURL, nil),
              let cg = CGImageSourceCreateImageAtIndex(imageSource, 0, nil),
              let context = CGContext(data: nil, width: cg.width, height: cg.height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
        context.setFillColor(gray: 1, alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
        context.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
        guard let gray = context.makeImage() else { return false }
        guard let output = CGImageDestinationCreateWithURL(destination as CFURL, "public.png" as CFString, 1, nil) else { return false }
        CGImageDestinationAddImage(output, gray, nil)
        return CGImageDestinationFinalize(output)
    }

    /// Bundled Typst packages (Resources/Typst/packages). Physica's physics notation is always
    /// available in math; CeTZ (drawing, 3-D), CeTZ-Plot (graphs) and Fletcher (diagrams) load
    /// only for cards with ```typst blocks, since they add ~40 ms to a render.
    static let graphicsImports = """
    #import "@preview/cetz:0.5.2"
    #import "@preview/cetz-plot:0.1.4": plot, chart
    #import "@preview/fletcher:0.6.0" as fletcher: diagram, node, edge
    """
    /// Black only: plots default to black and grays with dashes (kplot.typ wraps cetz-plot's plot).
    static let blackGraphicsImports = """
    #import "@preview/cetz:0.5.2"
    #import "kplot.typ" as plot
    #import "@preview/cetz-plot:0.1.4": chart
    #import "@preview/fletcher:0.6.0" as fletcher: diagram, node, edge
    """
    /// cetz-plot's plot module, re-exported with a gray, dashed default style for Black only.
    static let blackPlotModule = """
    #import "@preview/cetz-plot:0.1.4": plot as base
    #import base: *
    #let kgrays = (luma(0%), luma(38%), luma(58%), luma(72%))
    #let kdashes = ("solid", "dashed", "dotted", "dash-dotted")
    #let kstyle(i) = (stroke: (paint: kgrays.at(calc.rem(i, 4)), dash: kdashes.at(calc.rem(i, 4)), thickness: 0.8pt), fill: kgrays.at(calc.rem(i, 4)).lighten(70%))
    #let plot(..args) = base.plot(plot-style: kstyle, mark-style: kstyle, ..args)
    """
    /// The printed scan code's width and height: 7 mm.
    static let scanCodeSize = 19.8
    static func typstSource(cardCount: Int, layout: TypesetLayout, color: PrintColor = .black, flow: TextFlow = .stored, graphics: Bool = false) -> String {
        let page: String
        let size: Double
        var background = "none"
        // The scan code sits in the bottom-right margin, its outer edge at least 12 pt from the
        // paper's edge (where printers can print), overlapping the text area only on narrow margins.
        var scanOffset = 0.0
        switch layout {
        case .card(let portrait, let fontSize, let dotGrid):
            let margin = CardMargin.stored.points
            scanOffset = max(0, min(margin - 12, scanCodeSize))
            page = (portrait ? "width: 3in, height: 5in" : "width: 5in, height: 3in") + ", margin: \(margin)pt"
            size = fontSize
            if dotGrid {
                background = "place(top + left, dx: \(margin)pt, dy: \(margin)pt, rect(width: 100% - \(2 * margin)pt, height: 100% - \(2 * margin)pt, stroke: none, fill: tiling(size: (12pt, 12pt), place(dx: 2.55pt, dy: 2.55pt, circle(radius: 0.45pt, fill: cmyk(0%, 0%, 0%, 28%))))))"
            }
        case .document(let fontSize, let paper):
            let dimensions = paper.map { "width: \($0.width)pt, height: \($0.height)pt" } ?? "width: 5.5in, height: auto"
            page = dimensions + ", margin: (x: 0.45in, y: 0.4in)"
            size = fontSize
        }
        var source = """
        #import "\(cmarker)"
        #import "\(mitex)": mitex
        #import "@preview/physica:0.9.8"
        \(graphics ? (color == .black ? blackGraphicsImports : graphicsImports) : "")
        // Physica's notation in math, except names that would change standard Typst math (div is ÷).
        #let kphysics = { let d = dictionary(physica); for name in ("div", "Re", "Im", "TT") { let _ = d.remove(name) }; d }
        #let kscope = kphysics + (image: (source, ..args) => image(source, ..args))\(graphics ? " + (cetz: cetz, plot: plot, chart: chart, fletcher: fletcher, diagram: diagram, node: node, edge: edge)" : "")
        #let ids = json("ids.json")
        // Pure black ink (K only) so printers never mix black, gray or tables from color inks.
        #let ink = cmyk(0%, 0%, 0%, 100%)
        #let kpurple = \(color == .black ? "ink" : "rgb(\"\(UserDefaults.standard.string(forKey: "kasterAccentHex").flatMap { $0.range(of: "^#?[0-9A-Fa-f]{6}$", options: .regularExpression) != nil ? ($0.hasPrefix("#") ? $0 : "#" + $0) : nil } ?? "#6b40c2")\")")
        #let marker = \(color == .black ? "cmyk(0%, 0%, 0%, 18%)" : "rgb(\"#fff3a0\")")
        #set document(title: none)
        #set page(\(page), background: \(background))
        #set text(font: ("Libertinus Serif", "New Computer Modern"), size: \(size)pt, lang: "en", hyphenate: \(flow.hyphenate), fill: ink)
        #set line(stroke: 0.5pt + ink)
        #show highlight: set highlight(fill: marker)
        #set par(leading: 0.55em, spacing: 0.8em, \(flow.typstParagraph))
        #show heading: set text(weight: "bold")
        #show heading.where(level: 1): set text(size: 1.3em)
        #show heading.where(level: 2): set text(size: 1.12em)
        #show heading: set block(above: 0.9em, below: 0.55em)
        #show link: it => text(fill: kpurple, underline(offset: 1.5pt, it))
        #set table(stroke: 0.5pt + ink, inset: (x: 4pt, y: 3pt))
        #show table.cell.where(y: 0): set text(weight: "bold")
        #show raw: set text(font: "DejaVu Sans Mono", size: 0.88em)
        #show quote: set text(style: "italic")
        #set list(indent: 0.4em)
        #set enum(indent: 0.4em)
        // Under Typst, $…$ holds Typst math; math written with LaTeX commands (\\frac…) still works.
        #let kmath(block: false, src) = if src.contains("\\\\") { mitex(block: block, src) } else { math.equation(block: block, eval(src, mode: "math", scope: kphysics)) }
        // A drawn checkbox, crossed when done: the same on every card, in any font.
        #let kcheck(done) = box(baseline: 0.1em, width: 0.72em, height: 0.72em, stroke: 0.5pt + ink, if done {
          place(line(start: (18%, 18%), end: (82%, 82%), stroke: 0.65pt + ink))
          place(line(start: (18%, 82%), end: (82%, 18%), stroke: 0.65pt + ink))
        })
        #let kcard(index) = {
          let meta = ids.at(index)
          let id = meta.at("id", default: none)
          let theme = meta.at("theme", default: none)
          let theme-right = meta.at("themeRight", default: false)
          if theme != none and theme-right {
            // "STRATEGY · 21/1": the theme shares the top-right corner with the card number.
            place(top + right, dy: -14.5pt, {
              text(size: 7pt, weight: "bold", tracking: 0.06em, fill: ink, upper(theme))
              if id != none { text(size: 6.5pt, fill: cmyk(0%, 0%, 0%, 85%), [ · #id]) }
            })
          } else {
            if id != none { place(top + right, dy: -14pt, text(size: 6.5pt, fill: cmyk(0%, 0%, 0%, 85%), id)) }
            if theme != none { place(top + left, dy: -14.5pt, text(size: 7pt, weight: "bold", tracking: 0.06em, fill: ink, upper(theme))) }
          }
          let scan = meta.at("scan", default: none)
          if scan != none {
            let unit = \(scanCodeSize)pt / scan.len()
            place(bottom + right, dx: \(scanOffset)pt, dy: \(scanOffset)pt, box(width: \(scanCodeSize)pt, height: \(scanCodeSize)pt, {
              for (y, row) in scan.enumerate() {
                for (x, cell) in row.clusters().enumerate() {
                  if cell == "1" { place(dx: x * unit, dy: y * unit, rect(width: unit + 0.05pt, height: unit + 0.05pt, fill: cmyk(0%, 0%, 0%, 62%), stroke: none)) }
                }
              }
            }))
          }
          if meta.at("typst", default: false) {
            eval(read("card-" + str(index) + ".typ"), mode: "markup", scope: (ink: ink, kcheck: kcheck))
          } else { cmarker.render(
            read("card-" + str(index) + ".md"),
            math: kmath,
            smart-punctuation: true,
            set-document-title: false,
            label-prefix: "c" + str(index) + "-",
            task-list-marker: checked => kcheck(checked),
            html: (u: (attrs, body) => underline(body), mark: (attrs, body) => highlight(fill: marker, body), sc: (attrs, body) => smallcaps(body), kn: (attrs, body) => text(fill: cmyk(0%, 0%, 0%, 55%), body)),
            scope: kscope,
          ) }
        }

        """
        for index in 0..<cardCount {
            if index > 0 { source += "#pagebreak()\n" }
            source += "#kcard(\(index))\n"
        }
        return source
    }

    private static func renderTypst(_ cards: [TypesetCard], layout: TypesetLayout, job: URL, color: PrintColor) -> Result<Data, TypesetError> {
        guard TypstEngine.isAvailable else { return .failure(.engineMissing("Typst isn't available. Reinstall Notebauer or install Typst.")) }
        guard let packages = packageDirectory() else { return .failure(.engineMissing("Notebauer's Typst packages are missing. Reinstall Notebauer.")) }
        do {
            for (index, card) in cards.enumerated() {
                try card.markdown.write(to: job.appendingPathComponent("card-\(index).md"), atomically: true, encoding: .utf8)
                if let typst = card.typst { try typst.write(to: job.appendingPathComponent("card-\(index).typ"), atomically: true, encoding: .utf8) }
            }
            let ids = try JSONSerialization.data(withJSONObject: cards.map { card -> [String: Any] in
                ["id": card.id.map { $0 as Any } ?? NSNull(), "theme": card.theme.map { $0 as Any } ?? NSNull(), "themeRight": card.themeRight, "typst": card.typst != nil,
                 "scan": card.scanCode.map { $0 as Any } ?? NSNull()]
            })
            try ids.write(to: job.appendingPathComponent("ids.json"))
            let graphics = cards.contains { $0.graphics }
            if graphics && color == .black { try blackPlotModule.write(to: job.appendingPathComponent("kplot.typ"), atomically: true, encoding: .utf8) }
            try typstSource(cardCount: cards.count, layout: layout, color: color, graphics: graphics).write(to: job.appendingPathComponent("main.typ"), atomically: true, encoding: .utf8)
        } catch {
            return .failure(.failed("Could not prepare the card: \(error.localizedDescription)"))
        }
        let output = job.appendingPathComponent("out.pdf")
        let result = TypstEngine.compile(job: job, output: output, packages: packages)
        if let data = try? Data(contentsOf: output), result.status == 0 {
            // Black only never uses color ink: drawings may still name colors, so turn them gray.
            if color == .black && cards.contains(where: { $0.graphics }), let gray = grayscalePDF(data) { return .success(gray) }
            return .success(data)
        }
        return .failure(.failed(cleanTypstMessage(result.output, cardCount: cards.count)))
    }

    /// Redraws a PDF through macOS's Gray Tone filter (vector, not rasterized), then copies the
    /// link annotations back so preview links stay clickable. Nil if the filter isn't available.
    /// Quartz filters aren't safe to use from two threads at once (CoreGraphics asserts and the app
    /// aborts), and previews and board cards render in parallel; filter one PDF at a time.
    private static let grayToneLock = NSLock()

    static func grayscalePDF(_ data: Data) -> Data? {
        #if canImport(Quartz)
        grayToneLock.lock(); defer { grayToneLock.unlock() }
        guard let filter = QuartzFilter(url: URL(fileURLWithPath: "/System/Library/Filters/Gray Tone.qfilter")),
              let provider = CGDataProvider(data: data as CFData), let source = CGPDFDocument(provider), source.numberOfPages > 0 else { return nil }
        let output = NSMutableData()
        guard let consumer = CGDataConsumer(data: output as CFMutableData) else { return nil }
        var box = source.page(at: 1)?.getBoxRect(.mediaBox) ?? .zero
        guard let context = CGContext(consumer: consumer, mediaBox: &box, nil) else { return nil }
        filter.apply(to: context)
        for number in 1...source.numberOfPages {
            guard let page = source.page(at: number) else { continue }
            var media = page.getBoxRect(.mediaBox)
            let info = [kCGPDFContextMediaBox as String: Data(bytes: &media, count: MemoryLayout<CGRect>.size)] as CFDictionary
            context.beginPDFPage(info)
            context.drawPDFPage(page)
            context.endPDFPage()
        }
        filter.remove(from: context)
        context.closePDF()
        guard let original = PDFDocument(data: data), let gray = PDFDocument(data: output as Data), gray.pageCount == original.pageCount else { return nil }
        for index in 0..<original.pageCount {
            guard let from = original.page(at: index), let to = gray.page(at: index) else { continue }
            for annotation in from.annotations {
                guard let action = annotation.action as? PDFActionURL, let url = action.url else { continue }
                let link = PDFAnnotation(bounds: annotation.bounds, forType: .link, withProperties: nil)
                link.action = PDFActionURL(url: url)
                to.addAnnotation(link)
            }
        }
        return gray.dataRepresentation()
        #else
        // iPad has no Quartz filters; drawings already default to gray (see NotebauerTypesetter's
        // black-only defaults). A vector gray pass for iPad is part of the printing phase.
        return nil
        #endif
    }

    static func cleanTypstMessage(_ raw: String, cardCount: Int) -> String {
        let lines = raw.split(separator: "\n").map(String.init).filter { $0.contains("error") }
        guard let first = lines.first else { return raw.isEmpty ? "Typst could not typeset this card." : raw }
        // "card-0.md:3:5: error: unknown variable" → "Line 3: unknown variable"
        if let range = first.range(of: "error: ") {
            let message = String(first[range.upperBound...])
            let location = first.components(separatedBy: ":")
            if location.count > 2, location[0].hasPrefix("card-"), let line = Int(location[1]) {
                return cardCount > 1 ? "\(location[0]) line \(line): \(message)" : "Line \(line): \(message)"
            }
            return message
        }
        return first
    }

    private static func renderLaTeX(_ cards: [TypesetCard], layout: TypesetLayout, job: URL, color: PrintColor) -> Result<Data, TypesetError> {
        guard let tools = latexTools() else {
            return .failure(.engineMissing("LaTeX needs Pandoc and a TeX distribution (MacTeX). Install them or switch to Typst in Settings."))
        }
        var geometry: [String]
        var fontSize: Double
        switch layout {
        case .card(let portrait, let size, _):
            geometry = portrait ? ["paperwidth=3in", "paperheight=5in"] : ["paperwidth=5in", "paperheight=3in"]
            geometry.append("margin=\(CardMargin.stored.points)bp")
            fontSize = size
        case .document(let size, let paper):
            geometry = paper.map { ["paperwidth=\($0.width)bp", "paperheight=\($0.height)bp"] } ?? ["paperwidth=5.5in", "paperheight=8.5in"]
            geometry.append("margin=0.45in")
            fontSize = size
        }
        func latexEscape(_ value: String) -> String {
            var out = ""
            for char in value {
                switch char {
                case "\\": out += "\\textbackslash{}"
                case "{", "}", "$", "&", "#", "_", "%": out += "\\\(char)"
                case "~": out += "\\textasciitilde{}"
                case "^": out += "\\textasciicircum{}"
                default: out.append(char)
                }
            }
            return out
        }
        var markdown = ""
        for (index, card) in cards.enumerated() {
            if index > 0 { markdown += "\n\n\\newpage\n\n" }
            if let theme = card.theme {
                markdown += "```{=latex}\n\\noindent\\textbf{\\scriptsize\\MakeUppercase{\(latexEscape(theme))}}\\par\\vspace{-1.6em}\n```\n\n"
            }
            if let id = card.id {
                markdown += "```{=latex}\n\\hfill\\textcolor{black!85}{\\scriptsize \(latexEscape(id))}\\par\\vspace{-0.8em}\n```\n\n"
            }
            markdown += card.markdown
        }
        let flow = TextFlow.stored
        let header = """
        \\usepackage{anyfontsize}
        \\usepackage{xcolor}
        \\AtBeginDocument{\\fontsize{\(fontSize)}{\(fontSize * 1.25)}\\selectfont}
        \\setlength{\\parskip}{0.45em}
        \\setlength{\\parindent}{0pt}
        \(flow.latexPreamble)
        """
        do {
            try markdown.write(to: job.appendingPathComponent("cards.md"), atomically: true, encoding: .utf8)
            try header.write(to: job.appendingPathComponent("header.tex"), atomically: true, encoding: .utf8)
        } catch {
            return .failure(.failed("Could not prepare the card: \(error.localizedDescription)"))
        }
        let output = job.appendingPathComponent("out.pdf")
        var args = ["cards.md", "-f", "markdown+tex_math_dollars+pipe_tables+task_lists+raw_html-implicit_figures",
                    "-o", output.path, "--pdf-engine=xelatex", "-H", "header.tex",
                    "-V", "pagestyle=empty", "-V", "colorlinks=true",
                    "-V", "linkcolor=\(color == .black ? "black" : "violet")", "-V", "urlcolor=\(color == .black ? "black" : "violet")",
                    "-V", "documentclass=article"]
        for item in geometry { args += ["-V", "geometry:\(item)"] }
        let path = [tools.texbin.path, tools.pandoc.deletingLastPathComponent().path, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].joined(separator: ":")
        #if os(macOS)
        let result = run(tools.pandoc, args, in: job, environment: ["PATH": path], timeout: 60)
        #else
        let result: (status: Int32, output: String) = (-1, "LaTeX needs Pandoc and MacTeX, which run only on the Mac.")
        #endif
        if let data = try? Data(contentsOf: output), result.status == 0 { return .success(data) }
        let message = result.output.split(separator: "\n").first { $0.hasPrefix("!") || $0.lowercased().contains("error") }.map(String.init)
        return .failure(.failed(message ?? "LaTeX could not typeset this card."))
    }

    #if os(macOS)
    /// Launches the engine with posix_spawn. Foundation's Process closes every possible file
    /// descriptor before exec, which costs ~70 ms per launch; POSIX_SPAWN_CLOEXEC_DEFAULT does
    /// the same job in microseconds — this is most of a live preview's latency.
    static func runTool(_ executable: URL, _ arguments: [String], in directory: URL) -> (status: Int32, output: String) {
        run(executable, arguments, in: directory, environment: [:])
    }
    private static func run(_ executable: URL, _ arguments: [String], in directory: URL, environment: [String: String], timeout: TimeInterval = 20) -> (status: Int32, output: String) {
        var env = ProcessInfo.processInfo.environment
        for (key, value) in environment { env[key] = value }
        env["TYPST_FONT_PATHS"] = nil

        var pipeFDs: [Int32] = [0, 0]
        guard pipe(&pipeFDs) == 0 else { return (-1, "Could not start the typesetter.") }
        var actions: posix_spawn_file_actions_t?
        posix_spawn_file_actions_init(&actions)
        defer { posix_spawn_file_actions_destroy(&actions) }
        posix_spawn_file_actions_adddup2(&actions, pipeFDs[1], STDOUT_FILENO)
        posix_spawn_file_actions_adddup2(&actions, pipeFDs[1], STDERR_FILENO)
        posix_spawn_file_actions_addopen(&actions, STDIN_FILENO, "/dev/null", O_RDONLY, 0)
        posix_spawn_file_actions_addchdir_np(&actions, directory.path)
        var attributes: posix_spawnattr_t?
        posix_spawnattr_init(&attributes)
        defer { posix_spawnattr_destroy(&attributes) }
        posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT))

        let argv: [UnsafeMutablePointer<CChar>?] = ([executable.path] + arguments).map { strdup($0) } + [nil]
        let envp: [UnsafeMutablePointer<CChar>?] = env.map { strdup("\($0.key)=\($0.value)") } + [nil]
        defer { argv.forEach { free($0) }; envp.forEach { free($0) } }

        var pid: pid_t = 0
        let spawned = posix_spawn(&pid, executable.path, &actions, &attributes, argv, envp)
        close(pipeFDs[1])
        guard spawned == 0 else { close(pipeFDs[0]); return (-1, String(cString: strerror(spawned))) }

        let reader = FileHandle(fileDescriptor: pipeFDs[0], closeOnDealloc: true)
        var collected = Data()
        let group = DispatchGroup(); group.enter()
        DispatchQueue.global(qos: .userInteractive).async {
            collected = reader.readDataToEndOfFile()
            group.leave()
        }
        if group.wait(timeout: .now() + timeout) == .timedOut {
            kill(pid, SIGKILL)
            var ignored: Int32 = 0
            waitpid(pid, &ignored, 0)
            return (-1, "Typesetting took too long and was stopped.")
        }
        var status: Int32 = 0
        while waitpid(pid, &status, 0) == -1 && errno == EINTR {}
        let exitCode: Int32 = (status & 0x7f) == 0 ? (status >> 8) & 0xff : -1
        return (exitCode, String(data: collected, encoding: .utf8) ?? "")
    }
    #endif
}

/// Where Typst runs. On the Mac, the bundled typst program (as always). On iPad, which can't
/// launch programs, Typst is built into Notebauer as a library (EmbeddedTypst) and given the same job:
/// main.typ in `job`, the bundled packages, Typst's own fonts, a PDF out.
enum TypstEngine {
    static var isAvailable: Bool {
        #if os(macOS)
        return NotebauerTypesetter.typstExecutable() != nil
        #else
        return EmbeddedTypst.isAvailable
        #endif
    }

    static func compile(job: URL, output: URL, packages: URL) -> (status: Int32, output: String) {
        #if os(macOS)
        guard let typst = NotebauerTypesetter.typstExecutable() else { return (-1, "Typst isn't available.") }
        return NotebauerTypesetter.runTool(typst, ["compile", "main.typ", output.path, "--root", job.path,
                                                "--package-path", packages.path, "--package-cache-path", packages.path,
                                                // Notebauer's fonts are built into Typst; skipping the system font scan is ~3× faster.
                                                "--ignore-system-fonts", "--diagnostic-format", "short"], in: job)
        #else
        return EmbeddedTypst.compile(job: job, output: output, packages: packages)
        #endif
    }
}

// MARK: Live preview model

@MainActor
final class TypesetPreview: ObservableObject {
    struct Request: Equatable {
        var text: String
        let cardURL: URL?
        let portrait: Bool
        let fontSize: Double
        let dotGrid: Bool
        let engine: TypesetEngine
        let wantsDocument: Bool
        var color: PrintColor = .black
        var themes: Bool = false
        /// Justification and hyphenation (Settings): the preview re-typesets when they change.
        var flow: TextFlow = .stored
        /// Linked cards' numbers; compared by library generation, so typing never compares the table.
        var linkNumbers: LinkNumberTable = .none
        var showLinkNumbers: Bool = true
        var themeRight: Bool = false
        /// The printed card's margin: the preview re-typesets when it changes.
        var margin: Double = CardMargin.stored.points

        /// Everything but the text is the same: the change is an edit, which waits for a pause.
        func sameSettings(as other: Request) -> Bool {
            guard !FastText.same(other.text, text) else { return false }
            return settingsMatch(other)
        }

        /// The text compares by its exact characters (FastText): this runs on every keystroke.
        static func == (a: Request, b: Request) -> Bool { a.settingsMatch(b) && FastText.same(a.text, b.text) }

        private func settingsMatch(_ o: Request) -> Bool {
            cardURL == o.cardURL && portrait == o.portrait && fontSize == o.fontSize && dotGrid == o.dotGrid && engine == o.engine
                && wantsDocument == o.wantsDocument && color == o.color && themes == o.themes && flow == o.flow
                && linkNumbers == o.linkNumbers && showLinkNumbers == o.showLinkNumbers && themeRight == o.themeRight && margin == o.margin
        }
    }

    /// The library's link-number table, tagged with the library generation it came from.
    struct LinkNumberTable: Equatable {
        let generation: Int
        let table: [String: String]
        var titles: [String: String] = [:]
        static let none = LinkNumberTable(generation: -1, table: [:])
        static func == (a: Self, b: Self) -> Bool { a.generation == b.generation }
    }

    @Published private(set) var cardPDF: Data? {
        didSet { pageCount = cardPDF.flatMap { PDFDocument(data: $0)?.pageCount } ?? 0 }
    }
    @Published private(set) var documentPDF: Data?
    @Published private(set) var error: String?
    @Published private(set) var busy = false
    @Published private(set) var generation = 0
    private var lastRequest: Request?
    private var queued: Request?
    private var inFlight = false
    /// Editor previews rendering right now (any window). Board cards wait while this is above zero.
    /// Only changed on the main thread.
    nonisolated(unsafe) private(set) static var activeRenders = 0
    private var latexDelay: DispatchWorkItem?

    /// Pages in the current preview, counted once per render rather than on every view update.
    private(set) var pageCount = 0


    /// Typst renders on every change, at once: while a render runs, only the newest request
    /// waits, and it starts the moment the current one finishes, so the preview never falls more
    /// than one render behind. LaTeX (seconds per render) waits for a short pause in typing.
    /// Timings for the typing benchmark (NOTEBAUER_TYPING_BENCH); nil in normal use.
    struct Benchmark { var keystroke: Date?; var requested: [Double] = []; var rendered: [Double] = []
        /// When the render just published started: every edit made before then is now showing.
        var publishedStart: Date?
        /// When each preview was published (shown).
        var publishedAt: [Date] = []
        var events: [(Date, String)] = [] }
    static var benchmark: Benchmark?
    func update(_ request: Request?) {
        if let request { self.request(request); return }
        guard lastRequest != nil else { return }
        latexDelay?.cancel()
        queued = nil
        lastRequest = nil
        busy = false
    }

    func request(_ request: Request) {
        Self.benchmark?.events.append((Date(), request == lastRequest ? "same" : (lastRequest.map { request.sameSettings(as: $0) } ?? false) ? "edit" : "new"))
        guard request != lastRequest else { return }
        let engineChanged = lastRequest?.engine != request.engine
        let textOnly = lastRequest.map { request.sameSettings(as: $0) } ?? false
        lastRequest = request
        if engineChanged { cardPDF = nil; documentPDF = nil; error = nil }
        latexDelay?.cancel()
        if request.engine == .latex {
            let work = DispatchWorkItem { [weak self] in self?.enqueue(request) }
            latexDelay = work
            busy = true
            DispatchQueue.main.asyncAfter(deadline: .now() + (textOnly ? 0.6 : 0.1), execute: work)
        } else {
            enqueue(request)
        }
    }

    private func enqueue(_ request: Request) {
        if let start = Self.benchmark?.keystroke { Self.benchmark?.requested.append(Date().timeIntervalSince(start) * 1000); Self.benchmark?.keystroke = nil }
        queued = request
        startIfIdle()
    }

    private func startIfIdle() {
        if queued != nil { Self.benchmark?.events.append((Date(), inFlight ? "wait" : "start")) }
        guard !inFlight, let request = queued else { return }
        queued = nil
        inFlight = true
        Self.activeRenders += 1
        busy = true
        let renderStart = Date()
        DispatchQueue.global(qos: .userInteractive).async { [weak self] in
            let card = NotebauerTypesetter.prepare(request.text, cardURL: request.cardURL, links: true, themes: request.themes,
                                                linkNumbers: request.showLinkNumbers ? request.linkNumbers.table : nil, linkTitles: request.linkNumbers.titles)
            // Card and document typeset in parallel.
            var cardResult: Result<Data, TypesetError> = .failure(.failed(""))
            var documentResult: Result<Data, TypesetError>?
            let group = DispatchGroup()
            DispatchQueue.global(qos: .userInteractive).async(group: group) {
                // Drawings are reused as SVG while typing (Typst only); printing typesets them in full.
                let layout = TypesetLayout.card(portrait: request.portrait, fontSize: request.fontSize, dotGrid: request.dotGrid)
                let live = request.engine == .typst ? NotebauerTypesetter.reusingDrawings(card, layout: layout, color: request.color) : card
                cardResult = NotebauerTypesetter.render([live], layout: layout, engine: request.engine, color: request.color)
            }
            if request.wantsDocument {
                DispatchQueue.global(qos: .userInteractive).async(group: group) {
                    let layout = TypesetLayout.document(fontSize: 11)
                    let live = request.engine == .typst ? NotebauerTypesetter.reusingDrawings(card, layout: layout, color: request.color) : card
                    documentResult = NotebauerTypesetter.render([live], layout: layout, engine: request.engine, color: request.color)
                }
            }
            group.wait()
            let rendered = Date().timeIntervalSince(renderStart) * 1000
            DispatchQueue.main.async {
                Self.benchmark?.rendered.append(rendered)
                Self.activeRenders -= 1
                guard let self else { return }
                self.inFlight = false
                // Results are applied in order, so the preview never steps backwards.
                if request.engine == self.lastRequest?.engine {
                    switch cardResult {
                    case .success(let data): self.cardPDF = data; self.error = nil
                    case .failure(let failure): self.error = failure.localizedDescription
                    }
                    if case .success(let data)? = documentResult { self.documentPDF = data }
                    Self.benchmark?.publishedStart = renderStart
                    Self.benchmark?.publishedAt.append(Date())
                    self.generation += 1
                }
                self.busy = self.queued != nil
                self.startIfIdle()
            }
        }
    }

    func reset() { lastRequest = nil; cardPDF = nil; documentPDF = nil; error = nil }
}
