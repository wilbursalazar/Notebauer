# Bundled typesetting components

Notebauer ships these open-source components so cards typeset offline:

- **Typst** compiler (`typst`), Apache License 2.0 — https://github.com/typst/typst
  Includes the Libertinus Serif, New Computer Modern and DejaVu Sans Mono fonts (SIL Open Font License / free licenses).
- **cmarker** 0.1.10 (Markdown → Typst), MIT License — `packages/preview/cmarker/0.1.10/LICENSE`
- **mitex** 0.2.7 (LaTeX math → Typst), Apache License 2.0 — `packages/preview/mitex/0.2.7/LICENSE`
- **CeTZ** 0.5.2 and 0.5.3 (drawing, including 3-D), GNU LGPL 3.0 or later — `packages/preview/cetz/*/LICENSE`. Shipped unmodified; you may replace these files with any compatible version.
- **CeTZ-Plot** 0.1.4 (graphs and charts), GNU LGPL 3.0 or later — `packages/preview/cetz-plot/0.1.4/LICENSE`. Shipped unmodified.
- **Fletcher** 0.6.0 (diagrams and arrows), MIT License — `packages/preview/fletcher/0.6.0/LICENSE`
- **Physica** 0.9.8 (physics notation in math), MIT License — `packages/preview/physica/0.9.8/LICENSE`
- **oxifmt** 1.0.0 (number formatting, used by CeTZ), MIT/Apache 2.0 — `packages/preview/oxifmt/1.0.0/`

The optional LaTeX engine uses your own Pandoc and TeX installation; it is not bundled.
