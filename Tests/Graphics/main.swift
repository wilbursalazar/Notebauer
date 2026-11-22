@testable import KasterCore
import Foundation
import PDFKit

// ```typst blocks become raw Typst; other code blocks stay code.
let card = "# Plot\n\n```typst\n#cetz.canvas({ cetz.draw.line((0,0), (1,1)) })\n```\n\n```swift\nlet x = 1\n```\n"
let converted = KasterTypesetter.typstBlocks(card)
precondition(converted.contains("<!--raw-typst\n#cetz.canvas({ cetz.draw.line((0,0), (1,1)) })\n-->"), converted)
precondition(converted.contains("```swift\nlet x = 1\n```"), "other languages stay code blocks")
precondition(KasterTypesetter.typstBlocks("no blocks") == "no blocks")
precondition(KasterTypesetter.typstBlocks("```typst\n#let a = 1 --> 2\n```").contains("--\u{2060}>"), "--> can't end the block early")
precondition(KasterTypesetter.prepare(card, links: false).graphics)
precondition(!KasterTypesetter.prepare("# Plain card\n\nText.", links: false).graphics)
// Graphics packages load only when a card needs them; Physica is always there for math.
let plain = KasterTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false))
let drawn = KasterTypesetter.typstSource(cardCount: 1, layout: .card(portrait: false, fontSize: 9, dotGrid: false), graphics: true)
precondition(plain.contains("@preview/physica:0.9.8") && !plain.contains("@preview/cetz"))
precondition(drawn.contains("@preview/cetz:0.5.2") && drawn.contains("@preview/cetz-plot:0.1.4") && drawn.contains("@preview/fletcher:0.6.0"))
// Every bundled package is present, so cards typeset offline.
if let packages = KasterTypesetter.packageDirectory() {
    for path in ["cetz/0.5.2", "cetz/0.5.3", "cetz-plot/0.1.4", "fletcher/0.6.0", "physica/0.9.8", "oxifmt/1.0.0"] {
        precondition(FileManager.default.fileExists(atPath: packages.appendingPathComponent("preview/\(path)/typst.toml").path), "missing package \(path)")
    }
}

if KasterTypesetter.isAvailable(.typst) {
    func render(_ markdown: String) -> PDFDocument {
        switch KasterTypesetter.render([KasterTypesetter.prepare(markdown, links: false)], layout: .card(portrait: false, fontSize: 9, dotGrid: false), engine: .typst) {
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
}
print("Typst blocks, bundled packages, physics notation, plots, diagrams and 3-D drawings passed")
