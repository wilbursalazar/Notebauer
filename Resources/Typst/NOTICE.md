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
- **verseatile** 0.2.2 (poetry), MIT. License in `packages/preview/verseatile/0.2.2/LICENSE`.
- **typed-scores** 0.7.0 (music notation), MIT. License in
  `packages/preview/typed-scores/0.7.0/LICENSE`. Its music symbols are drawn
  from the Bravura font, SIL Open Font License 1.1, in
  `packages/preview/typed-scores/0.7.0/src/assets/glyphs/BRAVURA-OFL.txt`.
  It uses CeTZ 0.5.3. Its WebAssembly module (`src/plugin.wasm`) is built
  from the [typed-scores source](https://github.com/GeronimoCastano/typed-scores/tree/main/plugin)
  with these Rust crates: adler2 2.0.1 (0BSD, MIT or Apache-2.0), itoa
  1.0.18 (MIT or Apache-2.0), memchr 2.8.1 (Unlicense or MIT), miniz_oxide
  0.8.9 (MIT, Zlib or Apache-2.0), serde and serde_core 1.0.228 (MIT or
  Apache-2.0), serde_json 1.0.150 (MIT or Apache-2.0), wasm-minimal-protocol
  0.2.0 (Unlicense) and zmij 1.0.21 (MIT).

The LGPL and GPL texts and Rust dependency notices are under
`../Licenses/`. The CeTZ modules are separate files loaded at runtime.
On Mac, the source archive explains how to run Notebauer with a writable copy
of the packages containing compatible modified libraries.

The optional LaTeX engine uses your own Pandoc and TeX installation.
