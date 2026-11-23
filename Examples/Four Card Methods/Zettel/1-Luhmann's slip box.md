---
card_id: "1"
---
# Luhmann's slip box

#luhmann

Luhmann wrote around seventy books and hundreds of articles with a box of numbered cards. Its parts:

```typst
#diagram(spacing: (6.5em, 1.5em), node-stroke: 0.5pt, node-corner-radius: 3pt,
  node((0,0), [Bibliography\ box], name: <b>),
  node((1,0), [Main box:\ numbered cards], name: <m>),
  node((2,0), [Keyword\ register], name: <r>),
  edge(<b>, <m>, "->", label: [sources], label-side: left),
  edge(<r>, <m>, "->", label: [entry points], label-side: right),
  node((1,1), [card #sym.arrow.l.r card], stroke: (dash: "dashed")),
  edge(<m>, (1,1), "-", label: [links], label-side: left))
```

## Related cards

- [[1-1-Fixed addresses|Fixed addresses]]
- [[1-3-The keyword register|The keyword register]]
- [[The slip box as a partner]]
