---
card_id: "2"
---
# Eco's card file

#eco

Eco's method is built for one project with a deadline: the thesis. Cards are made from sources, then arranged by a plan.

```typst
#diagram(spacing: (1.1em, 1em), node-stroke: 0.5pt, node-corner-radius: 3pt,
  node((0,0), [Bibliography\ cards]), edge("->"),
  node((1,0), [Reading\ cards]), edge("->"),
  node((2,0), [Thematic +\ quotation cards]), edge("->"),
  node((3,0), [Work plan]), edge("->"),
  node((4,0), [Chapter]),
  edge((3,0), (2,0), "->", bend: -40deg, [revise]))
```

## Related cards

- [[2-1-Six kinds of card|Six kinds of card]]
- [[2-2-The work plan|The work plan]]
- [[Eco on reading cards]]
