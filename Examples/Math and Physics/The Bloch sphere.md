# The Bloch sphere

#physics

```typst
#grid(columns: (1fr, 1.25fr), column-gutter: 12pt, align: horizon,
  cetz.canvas(length: 1.25cm, {
    import cetz.draw: *
    circle((0, 0), radius: 1, stroke: 0.6pt, fill: gradient.radial(white, luma(88%), center: (35%, 30%)))
    // Equator: front half solid, back half dashed.
    arc((1, 0), start: 0deg, stop: -180deg, radius: (1, 0.32), stroke: 0.5pt)
    arc((-1, 0), start: 180deg, stop: 0deg, radius: (1, 0.32), stroke: (thickness: 0.4pt, dash: "dashed"))
    line((0, -1.25), (0, 1.25), stroke: 0.4pt, mark: (end: "stealth", scale: 0.4))
    line((-0.55, -0.45), (0.55, 0.45), stroke: (thickness: 0.4pt, dash: "dotted"))
    content((0, 1.42), $ket(0)$)
    content((0, -1.42), $ket(1)$)
    // The state vector at θ ≈ 50°, φ ≈ 30°.
    let p = (0.62, 0.55)
    line((0, 0), p, stroke: 1.1pt + rgb("#6b40c2"), mark: (end: "stealth", fill: rgb("#6b40c2"), scale: 0.6))
    line(p, (0.62, -0.18), stroke: (thickness: 0.4pt, dash: "dashed"))
    arc((0, 0.42), start: 90deg, stop: 49deg, radius: 0.42, stroke: 0.4pt)
    content((0.16, 0.55), text(size: 7pt, $theta$))
    content((0.95, 0.72), text(size: 8pt, $ket(psi)$))
  }),
  [
    $ ket(psi) = cos(theta/2) ket(0) + e^(i phi) sin(theta/2) ket(1) $
    $ expval(sigma_z) = cos theta, quad braket(psi, psi) = 1 $
    $ sigma_x = mat(0, 1; 1, 0), quad sigma_y = mat(0, -i; i, 0), quad sigma_z = mat(1, 0; 0, -1) $
  ])
```
