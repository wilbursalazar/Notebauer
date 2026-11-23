# Maxwell's equations

#physics

```typst
#grid(columns: (1.05fr, 1fr), column-gutter: 10pt, align: horizon,
  [
    $ nabla dot bold(E) = rho / epsilon_0 $
    $ nabla dot bold(B) = 0 $
    $ curl bold(E) = - pdv(bold(B), t) $
    $ curl bold(B) = mu_0 bold(J) + mu_0 epsilon_0 pdv(bold(E), t) $
  ],
  box(width: 4.2cm, height: 3.3cm, clip: true, place(center + horizon, cetz.canvas(length: 0.62cm, {
    import cetz.draw: *
    // Field lines of two opposite line charges are circles through both charges.
    for c in (0.35, 0.9, 1.7, 3) {
      for s in (1, -1) {
        let r = calc.sqrt(1 + c * c)
        circle((0, s * c), radius: r, stroke: 0.45pt + luma(35%))
      }
    }
    line((-3.2, 0), (3.2, 0), stroke: 0.45pt + luma(35%))
    circle((-1, 0), radius: 0.28, fill: rgb("#d64545"), stroke: none)
    circle((1, 0), radius: 0.28, fill: rgb("#3a6fd6"), stroke: none)
    content((-1, 0), text(fill: white, size: 8pt, weight: "bold", $+$))
    content((1, 0), text(fill: white, size: 8pt, weight: "bold", $-$))
  }))))
```
