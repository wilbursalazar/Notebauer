---
card_id: "3/1"
---
# Themes sort the box

#commonplace

A theme in the corner lets a whole box be re-sorted by hand in minutes. Unlike Luhmann's addresses, themes are broad and a card has one.

```typst
#cetz.canvas({
  import cetz.draw: *
  for (i, t) in ("STRATEGY", "POWER", "HISTORY").enumerate() {
    let x = i * 3.2
    rect((x, 0), (x + 2.8, 1.7), stroke: 0.5pt)
    content((x + 0.1, 1.55), anchor: "north-west", text(size: 6pt, weight: "bold", t))
    line((x + 0.2, 0.9), (x + 2.6, 0.9), stroke: 0.3pt + luma(160))
    line((x + 0.2, 0.6), (x + 2.6, 0.6), stroke: 0.3pt + luma(160))
    line((x + 0.2, 0.3), (x + 2.0, 0.3), stroke: 0.3pt + luma(160))
  }
})
```

In Wordbauer, turn on Themes: a card's first tag prints there.

## Related cards

- [[3-The commonplace notecard|The commonplace notecard]]
- [[A theme in the corner]]
