# Bundled typesetting components

Kaster ships these open-source components so cards typeset offline:

- **Typst** compiler (`typst`), Apache License 2.0 — https://github.com/typst/typst
  Includes embedded fonts with separate licenses. The complete compiler and
  assets notices are in `../Licenses/Typst-0.15.1-*` and
  `../Licenses/Typst-assets-0.15.1-*` in a built app.
- **cmarker** 0.1.10 (Markdown → Typst), MIT License — `packages/preview/cmarker/0.1.10/LICENSE`
- **mitex** 0.2.7 (LaTeX math → Typst), Apache License 2.0 — `packages/preview/mitex/0.2.7/LICENSE`
- **CeTZ** 0.5.2 and 0.5.3 (drawing, including 3-D), GNU LGPL 3.0 or later — `packages/preview/cetz/*/LICENSE`. Shipped unmodified; you may replace these files with any compatible version.
- **CeTZ-Plot** 0.1.4 (graphs and charts), GNU LGPL 3.0 or later — `packages/preview/cetz-plot/0.1.4/LICENSE`. Shipped unmodified.
- **Fletcher** 0.6.0 (diagrams and arrows), MIT License — `packages/preview/fletcher/0.6.0/LICENSE`
- **Physica** 0.9.8 (physics notation in math), MIT License — `packages/preview/physica/0.9.8/LICENSE`
- **oxifmt** 1.0.0 (number formatting, used by CeTZ), MIT/Apache 2.0 — `packages/preview/oxifmt/1.0.0/`

The optional LaTeX engine uses your own Pandoc and TeX installation; it is not bundled.

Kaster's MIT license and additional license texts are included in the app's
resources. CeTZ and CeTZ-Plot retain LGPL-3.0-or-later, including its incorporated
GPL-3.0 terms (`../Licenses/`). The interpreted package source remains beside its
licenses. The compiled `cetz_core.wasm` modules also need exact corresponding
source and build materials; the source-only `.typ` files do not satisfy that
requirement for those modules. See `docs/COPYRIGHT_AUDIT.md` in the repository
for outstanding source-delivery and dependency-notice work before release.
