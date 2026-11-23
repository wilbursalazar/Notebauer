---
card_id: "1/3"
---
# The keyword register

#luhmann

The register lists a keyword and **one to three** entry cards, not every card on the topic. From an entry card, links and branches lead on.

Kaster keeps it in `Register.md`; open it from **Keyword Register** in the library.

```typst
#diagram(spacing: (4.2em, 1.5em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [Register: "memory"]),
  node((1,0), [2/4]), node((2,0), [2/4a]), node((2,1), [11/2]),
  edge((0,0), (1,0), "->"), edge((1,0), (2,0), "->", label: [branch]), edge((2,0), (2,1), "->", label: [link], label-side: left))
```

## Related cards

- [[1-Luhmann's slip box|Luhmann's slip box]]
- [[Register]]
- [[Two boxes, ninety thousand cards]]
