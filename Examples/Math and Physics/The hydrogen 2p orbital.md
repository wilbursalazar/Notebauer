# The hydrogen 2p orbital

#physics

```typst
#grid(columns: (1fr, 1.2fr), column-gutter: 12pt, align: horizon,
  cetz.canvas(length: 1cm, {
    import cetz.draw: *
    // Probability density |ψ₂₁₀|² ∝ z² e^(−r) in the x–z plane (units of a₀).
    let n = 34
    let size = 3.4
    let lim = 9.0
    let shade = gradient.linear(..color.map.magma)
    let peak = 4 * calc.exp(-2)
    for i in range(n) { for j in range(n) {
      let x = -lim + (i + 0.5) * 2 * lim / n
      let z = -lim + (j + 0.5) * 2 * lim / n
      let r = calc.sqrt(x * x + z * z)
      let rho = z * z * calc.exp(-r) / peak
      let c = size / n
      // Each cell overlaps its neighbours slightly so no seams show between them.
      rect((i * c, j * c), ((i + 1) * c + 0.015, (j + 1) * c + 0.015), stroke: none,
        fill: shade.sample(calc.clamp(calc.pow(rho, 0.6), 0, 1) * 100%))
    } }
    line((size / 2, -0.15), (size / 2, size + 0.25), stroke: 0.4pt, mark: (end: "stealth", scale: 0.4))
    content((size / 2 + 0.2, size + 0.2), text(size: 6.5pt, $z$))
  }),
  [
    $ hat(H) psi = E psi, quad hat(H) = -hbar^2/(2 m_e) laplacian - e^2/(4 pi epsilon_0 r) $
    $ psi_(2 1 0) = 1/(4 sqrt(2 pi) a_0^(3/2)) r/a_0 e^(-r\/2a_0) cos theta $
    $ E_n = -(13.6 "eV")/n^2 $
    #text(size: 0.85em)[Two lobes along $z$, a node in the $x y$ plane: the electron is never found there.]
  ])
```
