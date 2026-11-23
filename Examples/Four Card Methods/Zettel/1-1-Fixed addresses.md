---
card_id: "1/1"
---
# Fixed addresses

#luhmann

Every card has an address that never changes, so any card can point to any other, even on paper.

```typst
#diagram(spacing: (1.6em, 0.5em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,1), [21]),
  node((1,0), [21/1]), node((1,2), [21/2]),
  node((2,0), [21/1a]), node((2,1), [21/1b]),
  node((3,0), [21/1a1]),
  edge((0,1), (1,0), "->"), edge((0,1), (1,2), "->"),
  edge((1,0), (2,0), "->"), edge((1,0), (2,1), "->"),
  edge((2,0), (3,0), "->"))
```

## Related cards

- [[1-Luhmann's slip box|Luhmann's slip box]]
- [[1-1a-Branching inside the sequence|Branching inside the sequence]]
- [[A fixed place for every card]]
