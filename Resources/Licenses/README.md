# License notices

Kaster's own license is `../Kaster-LICENSE.txt` in a built app (the repository's
root `LICENSE`). It does not replace the licenses of bundled third-party work.

The compiler and assets notices in this directory are copied verbatim from
Typst 0.15.1 and typst-assets 0.15.1. The assets notice includes the separate
font licenses and notices; embedded fonts are not all under one license.

`Native-Typst-dependencies.md` preserves available notices from the Rust crate
cache for the graph resolved by `Native/KasterTypst/Cargo.lock`.
`Native-Typst-inventory.json` records the graph and lockfile hash. Packages
without notice files are explicitly recorded; collection is not clearance.
These notices do not exhaust the separate CLI executable's dependency graph.

The Typst packages' own notices remain beside their source under
`typst/packages/preview` in the app. `GPL-3.0.txt` accompanies `LGPL-3.0.txt`
because LGPL version 3 incorporates GPL version 3. Neither license applies
to Kaster's independent MIT source merely by being included here.

Source repositories:

- Typst: https://github.com/typst/typst/tree/v0.15.1
- Fonts/assets: https://github.com/typst/typst-assets/tree/v0.15.1
- CeTZ: https://github.com/cetz-package/cetz (tags v0.5.2 and v0.5.3)
- CeTZ-Plot: https://github.com/cetz-package/cetz-plot (version 0.1.4)

These links identify upstream sources; they are not a substitute for supplying
the exact corresponding source and build materials required for LGPL binaries.
See `docs/COPYRIGHT_AUDIT.md` in the Kaster repository for unresolved items.
