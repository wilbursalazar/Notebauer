# Kaster copyright and license audit

Reviewed November 27, 2026 (America/Los_Angeles).

This is the original audit. See the [release component record](RELEASE_COMPONENTS.md)
and [visual asset provenance](ASSET_PROVENANCE.md) for the follow-up work.

**Result: copyright clearance remains incomplete.** This review found concrete
distribution-notice omissions and a theme explicitly described as copied from
a commercial application's theme file. A remediation patch addresses the
notice packaging and palette. It does not certify that every component is
noninfringing or that every redistribution obligation has been satisfied.

## Scope and evidence

- Repository: https://github.com/wilbursalazar/Kaster
- Reviewed main commit: `59528326e0da3ecbdff7cddaeb8121a4156bf1ff`.
- The local main checkout matched the GitHub main branch at review time.
- Inventoried tracked source, resources, examples, extension archive, build
  scripts and licenses; searched approximately 30,400 lines of Swift for
  attribution, copied-code indicators, upstream URLs and competitor references.
- Examined representative editor/reader/ZIP/clipper implementation, the shared
  theme catalog, app icon and main screenshot, sample-card generator, package
  manifests, Typst notices, and the installed app's notice packaging.
- Resolved the native Rust graph offline using the committed Cargo.lock:
  320 packages including Kaster's own native wrapper; 319 external packages.
  This includes build dependencies and other targets, not only linked code.
- This is a targeted technical audit, not a comparison of every source line
  against all third-party code, an image reverse search, or a legal opinion.
- The separate `ipad` development branch, historical release archives, user
  vaults, all contributor agreements, and App Store distribution terms were
  not cleared. Main contains iPad sources/build configuration, which were
  inspected, but this does not clear the distinct iPad branch or its binary.

## Findings

| Finding | Evidence in the reviewed commit | Remediation/status |
|---|---|---|
| Compiler license and upstream notices omitted from app packaging | `scripts/build.sh` copied the Typst binary and a short Kaster-written summary, but not Typst's own LICENSE/NOTICE. Installed `/Applications/Kaster.app` had the summary only. | Patch includes the original Typst 0.15.1 LICENSE and NOTICE in app resources. Their Git blob hashes match the upstream release tree: LICENSE `1b5ec8b78e237b5c3b3d812a7c0a6589d0f7161d`; NOTICE `6d7e238afbef1e4f72f075a1367bb0cbb372a6ac`. |
| Embedded-font licensing oversimplified | `Resources/Typst/NOTICE.md` named fonts with a generic free-license description; it did not include the full assets notice. | Patch includes typst-assets 0.15.1 LICENSE and complete NOTICE, including the fonts' separate terms. Font programs and their notices cannot simply be relicensed under Kaster's MIT license. |
| Kaster's own license omitted from binary distributions | Mac build and iPad resource script omitted root LICENSE. The tracked LibreWolf XPI had only three implementation files. | Patch bundles Kaster's MIT notice on both platforms and includes it in extension directories and the existing XPI, preserving that archive's implementation files. |
| LGPL source delivery remains incomplete | CeTZ 0.5.2/0.5.3 and CeTZ-Plot 0.1.4 declare LGPL-3.0-or-later. Their LGPL text incorporates GPLv3; GPL text was absent. CeTZ includes compiled `cetz_core.wasm` without its Rust source/build materials in Kaster. | Patch adds the incorporated GPL text and explicit component notices. **Open:** verify each WASM's exact source revision, preserve the corresponding source, lockfiles and build instructions, and provide required source access alongside downloads. The `.typ` source and a generic upstream link alone do not establish compliance for the compiled module. |
| Native dependency notices not distributed | `Native/KasterTypst/Cargo.lock` resolves hundreds of external crates, while the original notice listed only top-level components. | Patch collects available upstream notice files, a version/license inventory and a lock hash. The bundler rejects a changed lock until notices are regenerated. See remaining coverage below. This is not a complete CLI/WASM dependency clearance. |
| A proprietary theme file was an explicit source | `Sources/Core/ThemeCatalog.swift` described Slate as Bear's Dark Graphite taken from its theme file; `Tests/Appearance/main.swift` asserted those values; Settings described it as Bear's theme. | Patch replaces Pencil and Slate with independently selected palettes and neutral descriptions, retaining saved identifiers. This removes the identified copied palette from future builds. It does not assert that individual colors are copyrightable, that the original use infringed, or that this erases historical distribution. |
| Sample quotation needs a documented basis for distribution | `Examples/Four Card Methods/Research/The pattern precedes the thing.md` and its generator reproduce a Nabokov interview passage with a citation. Other research cards identify paraphrases/summaries. | **Open:** retain only after documenting permission or an appropriate fair-use assessment, or replace with an independently written summary. No automatic word-count threshold establishes fair use. Attribution alone is not permission. The patch leaves the scholarly example intact pending that decision. |
| Asset provenance not independently verified | Wizard icon and documentation screenshots/illustrations are tracked, without a rights manifest. Prior project context describes a generated icon, and the inspected screenshot depicts Kaster, but this is not chain-of-title proof. | **Open:** record the icon's source/generation history, any input images, permissions for human artwork, and sources for documentation assets. No finding of a specific stolen image is made. |

## Remaining dependency coverage

The collected native inventory records 22 crates without conventionally named
license/notice files in their cached crate contents. That number is **not 22
established violations**: most belong to upstream workspaces with shared root
licenses. Typst's root license and notices are supplied separately. The comemo
and krilla root licenses are present in the collected dependency notices.
Wasmi and wasm-tools workspace licenses were retrieved at the exact revisions
recorded in the cached crates' `.cargo_vcs_info.json` and supplied separately:

- wasmi: `8273dfb09d493971b7bb12fe614d740cdc857175`.
- wasm-tools/wasmparser: `35f8671bce74190ef0b00ce36c399b053b490374`.

The release review must verify notice coverage for those shared-workspace
crates and the packages without their own license files, including glidesort
0.1.2 and roman-numerals-rs 3.1.0. Those two upstream roots also lacked a
conventionally named license file at their recorded source revisions. Their
declared SPDX expressions are permissions metadata, not a reason to invent
copyright-holder notices or assume all nested source notices were collected.

The Mac Typst CLI is a separately built executable with a graph different
from Kaster's native Rust library. Its complete dependency notices must be
checked against the actual binary/build source. The cmarker, MiTeX and CeTZ
WASM plugins also need their transitive license/provenance review; their
top-level licenses alone are not exhaustive inventories of embedded code.
System frameworks, external Zotero API use and an optional user-installed
Pandoc/TeX toolchain are distinct from redistributing those projects' code.

## Features versus copied expression

Cards, backlinks, folders, an infinite canvas, split panes, print layouts and
research-to-manuscript workflows do not by themselves prove copyright
infringement. U.S. copyright protects qualifying expression, including code
and artwork, rather than the underlying research method, algorithm or system.
References to Obsidian compatibility or a Bear-like behavior do not establish
that their code was copied. The targeted searches found no additional direct
evidence of copied competitor implementation, but did not prove independent
creation of every file. Specific artwork and expressive screen elements can
still require review. Trademark, trade-dress and patent clearance are separate
and were not performed here.

## Patch and validation

The remediation is prepared on `copyright-audit` in a separate review checkout.
It has not been merged, pushed, installed over the user's application, or
published as a replacement for existing releases.

Changes include full notices, extension MIT notices, compiler-version and
native-lock guards against stale notice bundles, Mac/iPad license packaging,
the native wrapper's MIT metadata, and replacement palettes. Native notice
collection is reproducible with `scripts/license-notices.py`; see its usage.
The Mac bundler currently permits Typst 0.15.1, the reviewed notice version;
upgrading requires a fresh notice review and updating that version check.

Validated:

- Cargo metadata resolved successfully with `--offline --locked`.
- License-resource copying compared byte-for-byte with the collected files.
- A deliberately changed Cargo.lock in an isolated fixture correctly caused
  the notice bundler to fail, preventing silent use of stale notices.
- Extension archive integrity and preserved implementation files verified.
- Modified shell scripts passed syntax checks; `git diff --check` passed.
- New Pencil/Slate palettes satisfy body text contrast of at least 7:1 and
  accent/button contrast of at least 4.5:1. Body ratios: 11.10:1 and 12.28:1.
- Full Appearance test **could not run**: the managed environment denied
  Swift's macro plugin sandbox (`sandbox_apply: Operation not permitted`),
  causing SwiftUI macro expansion to fail. No passing app-build/test claim
  is made. iPad resource packaging was inspected, not built on a device.

Before treating a release as cleared, finish the exact LGPL source delivery,
CLI/WASM dependency coverage, quotation decision and asset provenance above,
then rebuild and verify the actual distributed artifact. Copyright claims
can depend on facts outside a repository; this audit cannot guarantee that
none exist. A short specialist review of these specific open items would
be more useful than a blanket assurance.

## Primary references

- [U.S. Copyright Office: Computer Programs](https://www.copyright.gov/register/tx-programs.html)
- [U.S. Copyright Office: Fair Use Index](https://www.copyright.gov/fair-use/)
- [Apache License 2.0, redistribution requirements in section 4](https://www.apache.org/licenses/LICENSE-2.0)
- [GNU LGPL v3](https://www.gnu.org/licenses/lgpl-3.0.html)
- [GNU GPL v3, including corresponding-source provisions](https://www.gnu.org/licenses/gpl-3.0.html)
- [Typst 0.15.1 source and notices](https://github.com/typst/typst/tree/v0.15.1)
- [Typst assets 0.15.1](https://github.com/typst/typst-assets/tree/v0.15.1)
- [CeTZ 0.5.3, including Rust plugin sources](https://github.com/cetz-package/cetz/tree/v0.5.3)
- [CeTZ 0.5.2](https://github.com/cetz-package/cetz/tree/v0.5.2)
- [CeTZ-Plot](https://github.com/cetz-package/cetz-plot)
