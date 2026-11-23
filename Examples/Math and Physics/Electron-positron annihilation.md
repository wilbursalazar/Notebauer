# Electron–positron annihilation

#physics

```typst
#grid(columns: (1fr, 1.15fr), column-gutter: 12pt, align: horizon,
  diagram(spacing: (2.6em, 1.4em),
    node((0, 0), $e^-$), node((0, 2), $e^+$),
    node((1, 1), none, name: <a>), node((2.4, 1), none, name: <b>),
    node((3.4, 0), $mu^-$), node((3.4, 2), $mu^+$),
    edge((0, 0), <a>, "-|>-"),
    edge(<a>, (0, 2), "-|>-"),
    edge(<a>, <b>, "~", label: $gamma$, label-side: left),
    edge(<b>, (3.4, 0), "-|>-"),
    edge((3.4, 2), <b>, "-|>-")),
  [
    $ cal(L)_"QED" = overline(psi)(i gamma^mu D_mu - m) psi - 1/4 F_(mu nu) F^(mu nu) $
    $ D_mu = partial_mu + i e A_mu $
    $ sigma(e^+ e^- -> mu^+ mu^-) = (4 pi alpha^2)/(3 s) $
  ])
```
