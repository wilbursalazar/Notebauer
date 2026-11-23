# A particle in a box

#physics

```typst
#grid(columns: (1fr, 1.05fr), column-gutter: 10pt, align: horizon,
  cetz.canvas(length: 1cm, {
    import cetz.draw: *
    let (w, ht) = (3.2, 3.4)
    // Walls of the infinite well.
    line((0, ht), (0, 0), (w, 0), (w, ht), stroke: 1pt)
    for n in (1, 2, 3) {
      let e = 0.33 * n * n   // E_n ∝ n²
      line((0, e), (w, e), stroke: (thickness: 0.4pt, dash: "dashed", paint: luma(45%)))
      content((w + 0.15, e), anchor: "west", text(size: 6.5pt, $E_#n$))
      let pts = range(0, 61).map(k => {
        let x = k / 60
        (x * w, e + 0.32 * calc.sin(n * calc.pi * x))
      })
      line(..pts, stroke: 0.9pt + (blue, red, rgb("#2a8a4a")).at(n - 1))
    }
    for (x, l) in ((0, $0$), (w / 2, $x$), (w, $L$)) { content((x, -0.28), text(size: 6.5pt, l)) }
  }),
  [
    $ -hbar^2/(2m) dv(psi, x, 2) = E psi $
    $ psi_n (x) = sqrt(2/L) sin((n pi x)/L) $
    $ E_n = (n^2 pi^2 hbar^2)/(2 m L^2) $
    #text(size: 0.85em)[Energy grows as $n^2$; the $n$th state has $n - 1$ nodes.]
  ])
```
