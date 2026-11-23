# A surface and its gradient

#math

```typst
#grid(columns: (1.15fr, 1fr), column-gutter: 10pt, align: horizon,
  cetz.canvas(length: 0.42cm, {
    import cetz.draw: *
    let f(x, y) = 1.6 * calc.sin(x) * calc.cos(y)
    let n = 16
    let (a, b) = (-calc.pi, calc.pi)
    let step = (b - a) / n
    let shade = gradient.linear(..color.map.viridis)
    ortho(x: 58deg, y: 0deg, z: 35deg, sorted: true, cull-face: none, {
      for i in range(n) { for j in range(n) {
        let (x0, y0) = (a + i * step, a + j * step)
        let (x1, y1) = (x0 + step, y0 + step)
        let zc = f(x0 + step / 2, y0 + step / 2)
        line((x0, y0, f(x0, y0)), (x1, y0, f(x1, y0)), (x1, y1, f(x1, y1)), (x0, y1, f(x0, y1)), close: true,
          fill: shade.sample(calc.clamp((zc + 1.6) / 3.2, 0, 1) * 100%), stroke: 0.15pt + luma(40%))
      } }
    })
  }),
  [
    $ f(x, y) = sin x cos y $
    $ grad f = (pdv(f, x), pdv(f, y)) $
    $ = (cos x cos y, -sin x sin y) $
    #text(size: 0.85em)[The gradient points uphill, at right angles to the level curves; its length is the slope.]
  ])
```
