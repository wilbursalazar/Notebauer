#let snapshot = json("snapshot.json")
#set document(title: snapshot.title)
#set page("us-letter", margin: (x: 0.7in, y: 0.68in), numbering: "1")
#set text(size: 11pt)
#set par(leading: 0.58em)
#show link: set text(fill: rgb("#31517c"))

#heading(level: 1, snapshot.title)

#if snapshot.credit != "" {
  text(size: 9pt, fill: luma(95), snapshot.credit)
  parbreak()
}
#text(size: 9pt, link(snapshot.url)[Original web page])
#v(0.3em)

#for paragraph in snapshot.paragraphs {
  if paragraph.heading > 0 {
    heading(level: calc.min(paragraph.heading + 1, 4), paragraph.text)
  } else {
    // Render captured strings as text so page content cannot invoke Typst functions.
    text(paragraph.text)
    parbreak()
  }
}
