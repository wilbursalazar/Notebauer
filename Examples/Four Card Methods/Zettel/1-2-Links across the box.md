---
card_id: "1/2"
---
# Links across the box

#luhmann

Branching keeps related cards *near*; links connect cards that are *far* apart. A card on law at 7/3 can point to a card on systems at 21/1a.

```typst
#diagram(spacing: (2.2em, 1em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [7/3 law]), node((0,1), [7/3a]),
  node((2,0), [21/1 systems]), node((2,1), [21/1a]),
  edge((0,0), (0,1), "->"), edge((2,0), (2,1), "->"),
  edge((0,1), (2,1), "<->", stroke: (dash: "dashed"), [link]))
```

## Related cards

- [[1-1a-Branching inside the sequence|Branching inside the sequence]]
- [[1-3-The keyword register|The keyword register]]
