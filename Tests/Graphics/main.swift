@testable import NotebauerCore
import Foundation
import PDFKit
import AppKit

// ```typst blocks become raw Typst; other code blocks stay code.
let card = "# Plot\n\n```typst\n#cetz.canvas({ cetz.draw.line((0,0), (1,1)) })\n```\n\n```swift\nlet x = 1\n```\n"
let converted = NotebauerTypesetter.typstBlocks(card)
precondition(converted.contains("<!--raw-typst\n#cetz.canvas({ cetz.draw.line((0,0), (1,1)) })\n-->"), converted)
precondition(converted.contains("```swift\nlet x = 1\n```"), "other languages stay code blocks")
precondition(NotebauerTypesetter.typstBlocks("no blocks") == "no blocks")
precondition(NotebauerTypesetter.typstBlocks("```typst\n#let a = 1 --> 2\n```").contains("--\u{2060}>"), "--> can't end the block early")
precondition(NotebauerTypesetter.prepare(card, links: false).graphics)
precondition(!NotebauerTypesetter.prepare("# Plain card\n\nText.", links: false).graphics)
// A drawing reused in the live preview is an image: the drawing packages aren't loaded for it.
var reused = NotebauerTypesetter.prepare(card, links: false)
reused.markdown = reused.markdown.replacingOccurrences(of: "#cetz.canvas({ cetz.draw.line((0,0), (1,1)) })",
    with: "#block(width: 100%, move(dx: -24pt, image(\"\(NotebauerTypesetter.drawingPrefix)abc.pdf\", width: 100% + 48pt)))")
precondition(!reused.graphics, "reused drawings need no drawing packages")
precondition(NotebauerTypesetter.textWidth(.card(portrait: false, fontSize: 9, dotGrid: false)).width == 306, "landscape card text width")
precondition(NotebauerTypesetter.textWidth(.card(portrait: true, fontSize: 9, dotGrid: false)).width == 162, "portrait card text width")
// Graphics packages load only when a card needs them; Physica is always there for math.
let plain = NotebauerTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false))
let drawn = NotebauerTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false), graphics: true)
precondition(plain.contains("@preview/physica:0.9.8") && !plain.contains("@preview/cetz"))
precondition(drawn.contains("@preview/cetz:0.5.2") && drawn.contains("@preview/cetz-plot:0.1.4") && drawn.contains("@preview/fletcher:0.6.0"))
// Every bundled package is present, so cards typeset offline.
if let packages = NotebauerTypesetter.packageDirectory() {
    for path in ["cetz/0.5.2", "cetz/0.5.3", "cetz-plot/0.1.4", "fletcher/0.6.0", "physica/0.9.8", "oxifmt/1.0.0", "verseatile/0.2.2", "typed-scores/0.7.0"] {
        precondition(FileManager.default.fileExists(atPath: packages.appendingPathComponent("preview/\(path)/typst.toml").path), "missing package \(path)")
    }
}

if NotebauerTypesetter.isAvailable(.typst) {
    func render(_ markdown: String) -> PDFDocument {
        switch NotebauerTypesetter.render([NotebauerTypesetter.prepare(markdown, links: false)], layout: .card(portrait: false, fontSize: 9, dotGrid: false), engine: .typst) {
        case .success(let data): return PDFDocument(data: data)!
        case .failure(let error): fatalError("typeset failed: \(error.localizedDescription)\n\(markdown)")
        }
    }
    // Physics notation in math, with standard Typst meanings kept (div is still ÷).
    let physics = render("# Physics\n\n$dv(f, x) = braket(psi, phi)$ and $a div b$.")
    precondition((physics.string ?? "").contains("÷"), "div keeps its standard meaning")
    // A plot, a diagram and a 3-D drawing typeset.
    let plot = "```typst\n#cetz.canvas({ plot.plot(size: (5, 2.5), { plot.add(domain: (0, 6), x => calc.sin(x)) }) })\n```"
    let diagram = "```typst\n#diagram(node-stroke: 0.5pt, node((0,0), [Claim]), edge(\"->\"), node((1,0), [Reason]))\n```"
    let solid = "```typst\n#cetz.canvas({ import cetz.draw: *; ortho({ line((0,0,0), (1,0,0)); line((0,0,0), (0,1,0)); line((0,0,0), (0,0,1)) }) })\n```"
    for source in [plot, diagram, solid] { precondition(render("# Drawing\n\n" + source).pageCount >= 1) }
    precondition((render("# D\n\n" + diagram).string ?? "").contains("Reason"))
    // Poetry and sheet music typeset offline from the bundled packages.
    let poem = "```typst\n#import \"@preview/verseatile:0.2.2\": *\n#poem[Ode][Musis amicus \\\n tristitiam et metus]\n```"
    precondition((render("# Poem\n\n" + poem).string ?? "").contains("Musis"), "verseatile poem")
    let music = "```typst\n#import \"@preview/typed-scores:0.7.0\": *\n#bar(\"c4:q d4:q e4:q f4:q\", clef: \"treble\", time: \"4/4\")\n```"
    precondition(render("# Tune\n\n" + music).pageCount >= 1, "typed-scores bar")
}
print("Typst blocks, bundled packages, physics notation, plots, diagrams and 3-D drawings passed")

// Black only: plots default to grays with dashes, and a final Gray Tone pass leaves no color at
// all, even where a card names red and blue. Links stay clickable after the pass.
if NotebauerTypesetter.isAvailable(.typst) {
    precondition(NotebauerTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false), color: .black, graphics: true).contains("#import \"kplot.typ\" as plot"))
    precondition(!NotebauerTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false), color: .color, graphics: true).contains("kplot.typ"))
    let colorful = "# Colors\n\nSee [[Somewhere]].\n\n```typst\n#cetz.canvas({ plot.plot(size: (5, 2.5), { plot.add(domain: (0, 6), x => calc.sin(x)); plot.add(domain: (0, 6), x => calc.cos(x), style: (stroke: red + 2pt)) }); cetz.draw.rect((0, -1), (2, -2), fill: blue) })\n```"
    func saturation(_ color: PrintColor) -> (max: Int, links: Int) {
        guard case .success(let data) = NotebauerTypesetter.render([NotebauerTypesetter.prepare(colorful, links: true)], layout: .card(portrait: false, fontSize: 9, dotGrid: false), engine: .typst, color: color),
              let document = PDFDocument(data: data), let page = document.page(at: 0) else { fatalError("colorful render failed (\(color))") }
        let image = page.thumbnail(of: NSSize(width: 720, height: 432), for: .mediaBox)
        guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff) else { fatalError("no bitmap") }
        var most = 0
        for y in stride(from: 0, to: bitmap.pixelsHigh, by: 2) {
            for x in stride(from: 0, to: bitmap.pixelsWide, by: 2) {
                guard let c = bitmap.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { continue }
                let r = Int(c.redComponent * 255), g = Int(c.greenComponent * 255), b = Int(c.blueComponent * 255)
                most = max(most, max(abs(r - g), abs(g - b), abs(r - b)))
            }
        }
        return (most, page.annotations.filter { ($0.action as? PDFActionURL)?.url != nil }.count)
    }
    let color = saturation(.color), black = saturation(.black)
    precondition(color.max > 80, "Color mode keeps the card's colors (max channel spread \(color.max))")
    precondition(black.max <= 12, "Black only prints no color at all (max channel spread \(black.max))")
    precondition(black.links >= 1, "Preview links survive the gray pass")
    print("Black only: gray plots, no color anywhere, links kept passed")
}

