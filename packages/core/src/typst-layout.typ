#import "@preview/cmarker:0.1.10"
#import "@preview/mitex:0.2.7": mitex
#import "@preview/physica:0.9.8"
#import "layout-options.typ": card-page, card-background, card-size, card-flow, card-hyphenate, card-snippet, graphics, accent, marker
#let kphysics = {
  let d = dictionary(physica)
  for name in ("div", "Re", "Im", "TT") { let _ = d.remove(name) }
  d
}
#let ink = cmyk(0%, 0%, 0%, 100%)
#let kcheck(done) = box(baseline: 0.1em, width: 0.72em, height: 0.72em, stroke: 0.5pt + ink, if done {
  place(line(start: (18%, 18%), end: (82%, 82%), stroke: 0.65pt + ink))
  place(line(start: (18%, 82%), end: (82%, 18%), stroke: 0.65pt + ink))
})
#let kscope = kphysics + (image: (source, ..args) => image(source, ..args), kcheck: kcheck) + graphics
#let ids = json("ids.json")
#set document(title: none)
#set page(..card-page, background: card-background)
#set text(font: ("Libertinus Serif", "New Computer Modern"), size: card-size, lang: "en", hyphenate: card-hyphenate, fill: ink)
// A math snippet (the editor's and Flashcards' equations) is as tall as its ink, so fractions and roots below the line aren't cut off.
#set text(top-edge: "bounds", bottom-edge: "bounds") if card-snippet
#set line(stroke: 0.5pt + ink)
#show highlight: set highlight(fill: marker)
#set par(leading: 0.55em, spacing: 0.8em, ..card-flow)
#show heading: set text(weight: "bold")
#show heading.where(level: 1): set text(size: 1.3em)
#show heading.where(level: 2): set text(size: 1.12em)
#show heading: set block(above: 0.9em, below: 0.55em)
#show link: it => text(fill: accent, underline(offset: 1.5pt, it))
#set table(stroke: 0.5pt + ink, inset: (x: 4pt, y: 3pt))
#show table.cell.where(y: 0): set text(weight: "bold")
// Narrow cells can't justify well: a short line would be stretched across the cell.
#show table.cell: set par(justify: false)
#show raw: set text(font: "DejaVu Sans Mono", size: 0.88em)
#show quote: set text(style: "italic")
#set list(indent: 0.4em)
#set enum(indent: 0.4em)
#let kmath(block: false, src) = if src.contains("\\") { mitex(block: block, src) } else {
  math.equation(block: block, eval(src, mode: "math", scope: kphysics))
}
#let kcard(index, meta) = {
  let id = meta.at("id", default: none)
  let theme = meta.at("theme", default: none)
  let theme-right = meta.at("themeRight", default: false)
  let theme-label = if theme != none { text(size: 7pt, weight: "bold", tracking: 0.06em, fill: ink, upper(theme)) }
  let number-label(content) = text(size: 6.5pt, fill: cmyk(0%, 0%, 0%, 85%), content)
  if theme != none and theme-right {
    place(top + right, dy: -14.5pt, {
      theme-label
      if id != none { number-label([ · #id]) }
    })
  } else {
    if id != none { place(top + right, dy: -14pt, number-label(id)) }
    if theme != none { place(top + left, dy: -14.5pt, theme-label) }
  }
  cmarker.render(
    read("card-" + str(index) + ".md"),
    math: kmath,
    smart-punctuation: true,
    set-document-title: false,
    label-prefix: "c" + str(index) + "-",
    task-list-marker: checked => kcheck(checked),
    html: (
      u: (attrs, body) => underline(body),
      mark: (attrs, body) => highlight(fill: marker, body),
      sc: (attrs, body) => smallcaps(body),
      sup: (attrs, body) => super(body),
      sub: (attrs, body) => sub(body),
      kn: (attrs, body) => text(fill: cmyk(0%, 0%, 0%, 55%), body),
    ),
    scope: kscope,
  )
}
#for (index, meta) in ids.enumerate() {
  if index > 0 { pagebreak() }
  kcard(index, meta)
}
