---
card_id: "4"
---
# Nabokov's novel on cards

#nabokov

Nabokov composed novels on ruled index cards, in pencil, writing whichever scene the pattern allowed and filling the gaps later, like a crossword.

```typst
#cetz.canvas({
  import cetz.draw: *
  let filled = ((0,2), (3,2), (1,1), (4,1), (2,0), (0,0))
  for x in range(5) { for y in range(3) {
    let f = filled.contains((x, y))
    rect((x * 0.95, y * 0.55), (x * 0.95 + 0.82, y * 0.55 + 0.45), stroke: 0.5pt, fill: if f { luma(225) } else { none })
  } }
  content((5.2, 0.8), anchor: "west", text(size: 6pt)[scenes written so far,\ in no particular order])
})
```

## Related cards

- [[4-1-Pencil and eraser|Pencil and eraser]]
- [[The pattern precedes the thing]]
