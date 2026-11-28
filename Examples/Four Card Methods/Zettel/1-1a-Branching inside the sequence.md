---
card_id: "1/1a"
---
# Branching inside the sequence

#luhmann

A new thought goes right behind the card it continues. Between **21/1** and **21/2** there is always room: **21/1a**.

```typst
#diagram(spacing: (1.8em, 1em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [21/1]), node((2,0), [21/2]),
  node((1,1), [21/1a], stroke: 1pt, fill: luma(235)),
  edge((0,0), (2,0), "-", stroke: (dash: "dashed")),
  edge((0,0), (1,1), "->", [continue]),
  edge((1,1), (2,0), "->"))
```

Wordbauer: **Branch** gives 21/1 → 21/1a, **Continue** gives 21/1 → 21/2.

## Related cards

- [[1-1-Fixed addresses|Fixed addresses]]
- [[1-2-Links across the box|Links across the box]]
- [[Branching without limit]]
