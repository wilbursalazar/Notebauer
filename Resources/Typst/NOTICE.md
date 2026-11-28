# Bundled typesetting components

- **Typst** compiler 0.15.1, Apache-2.0. See the original compiler and font
  notices under `../Licenses/` and the [upstream source](https://github.com/typst/typst/tree/9dfd3a08500b7896045f907433cf7b4b02434fad).
- **cmarker** 0.1.10 (Markdown), MIT. License in `packages/preview/cmarker/0.1.10/LICENSE`.
- **MiTeX** 0.2.7 (LaTeX math), Apache-2.0. License in `packages/preview/mitex/0.2.7/LICENSE`.
- **CeTZ** 0.5.2 and 0.5.3 (drawing, including 3-D), LGPL-3.0-or-later.
  The source distribution `Notebauer-CeTZ-source.tar.gz` next to this notice
  contains the matching source, lockfiles, build scripts, dependency
  sources, rebuild instructions and WASM checksums.
- **CeTZ-Plot** 0.1.4 (graphs and charts), LGPL-3.0-or-later. The source
  ships in `packages/preview/cetz-plot/0.1.4/` and in the source archive.
  It uses CeTZ 0.5.2.
- **Fletcher** 0.6.0 (diagrams and arrows), MIT. License in `packages/preview/fletcher/0.6.0/LICENSE`.
- **Physica** 0.9.8 (physics notation), MIT. License in `packages/preview/physica/0.9.8/LICENSE.txt`.
- **oxifmt** 1.0.0 (number formatting), MIT or Apache-2.0. Licenses in `packages/preview/oxifmt/1.0.0/`.

The LGPL and GPL texts and Rust dependency notices are under
`../Licenses/`. The CeTZ modules are separate files loaded at runtime.
On Mac, the source archive explains how to run Notebauer with a writable copy
of the packages containing compatible modified libraries.

The optional LaTeX engine uses your own Pandoc and TeX installation.
