# Level sets of a saddle

#math

```typst
#grid(columns: (1fr, 1.1fr), column-gutter: 10pt, align: horizon,
  cetz.canvas(length: 1cm, {
    plot.plot(size: (3.6, 3.6), axis-style: "school-book", x-tick-step: 1, y-tick-step: 1,
      x-min: -2, x-max: 2, y-min: -2, y-max: 2, {
      plot.add-contour(x-domain: (-2, 2), y-domain: (-2, 2), (x, y) => x * x - y * y,
        z: (-3, -2, -1, 0, 1, 2, 3), x-samples: 40, y-samples: 40, style: (stroke: 0.5pt + blue))
      plot.annotate({
        import cetz.draw: *
        for x in (-1.5, -0.5, 0.5, 1.5) { for y in (-1.5, -0.5, 0.5, 1.5) {
          let (gx, gy) = (2 * x, -2 * y)
          let s = 0.17
          line((x, y), (x + s * gx, y + s * gy), mark: (end: "stealth", fill: red, scale: 0.7), stroke: 0.7pt + red)
        } }
      })
    })
  }),
  [
    $ f(x, y) = x^2 - y^2 $
    $ grad f = (2x, -2y) $
    #text(size: 0.85em)[Blue: the level curves $f = c$. Red: the gradient, always crossing them at right angles. At the origin $grad f = 0$: a saddle point, a maximum along $y$ and a minimum along $x$.]
  ])
```
