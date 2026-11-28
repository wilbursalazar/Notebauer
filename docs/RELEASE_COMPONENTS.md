# Notebauer release components

| Component | Exact source | Distribution |
| --- | --- | --- |
| Native KasterTypst library | [Wrapper manifest and lock](../Native/KasterTypst), with Typst 0.15.1 at [9dfd3a0](https://github.com/typst/typst/tree/9dfd3a08500b7896045f907433cf7b4b02434fad). The native inventory records registry checksums and the associated upstream revisions. | Statically linked on iPad. The native dependency notices and compiler/font notices are included by the iPad project. |
| Typst CLI 0.15.1 | [9dfd3a0](https://github.com/typst/typst/tree/9dfd3a08500b7896045f907433cf7b4b02434fad). [Official Mac archives](https://github.com/typst/typst/releases/tag/v0.15.1), Cargo.lock and the upstream release workflow's `self-update` build. | The official arm64 and x86_64 slices are joined with `lipo` for the Mac candidate. The archive hashes are listed below. The executable is shipped with the original Typst and typst-assets notices and the CLI dependency notices. |
| Typst font assets 0.15.1 | [typst-assets v0.15.1](https://github.com/typst/typst-assets/tree/v0.15.1), with its original [license](../Resources/Licenses/Typst-assets-0.15.1-LICENSE.txt) and [font notices](../Resources/Licenses/Typst-assets-0.15.1-NOTICE.txt). | Embedded in the CLI and native library. |
| cmarker 0.1.10 | [9a977a5](https://github.com/SabrinaJewson/cmarker.typ/tree/9a977a59aa02f142deaa85bf71afc51009e9287c), with Typst package files from [4c140e7](https://github.com/typst/packages/commit/4c140e781422cf4e9eb60c0f4f4aec49026a546f). | Rebuilt with Rust 1.99.1 using `cargo build --locked -p plugin --release --no-default-features --target wasm32v1-none`. The upstream configuration supplies the compiler flags. |
| MiTeX 0.2.7 | [51f7210](https://github.com/mitex-rs/mitex/tree/51f7210e026ab05d037125247e92d4d023d8a80d), with Typst package files from [395460b](https://github.com/typst/packages/commit/395460b68e16035030a643ed7f83c0dee1458515). | Rebuilt with Rust 1.99.1 using `cargo build --locked --release --target wasm32-unknown-unknown -p mitex-wasm --features typst-plugin`. The build generated the default command specification from the checked-in Typst sources using Typst 0.15.1. |
| CeTZ 0.5.2 | [40714e2](https://github.com/cetz-package/cetz/tree/40714e2f939be64206eaf86d7f5e45e054b05333), with package files from [c3bb889](https://github.com/typst/packages/commit/c3bb88982d43990f26b6b57582ba787205ba1928). | Rebuilt from the locked source in the [corresponding source archive](../Downloads/Notebauer-CeTZ-source.tar.gz). |
| CeTZ 0.5.3 | [d2bbfa8](https://github.com/cetz-package/cetz/tree/d2bbfa8b3483835a07d38b8cfadda02bbe999de8), with package files from [6af1b45](https://github.com/typst/packages/commit/6af1b45b49a1e5f9f044c99469bde84c99066bd8). | Rebuilt from the locked source in the same archive. |
| CeTZ-Plot 0.1.4 | [792ac64](https://github.com/cetz-package/cetz-plot/tree/792ac64fda2ada717c83d98f0e648b7edc9fc3af), with package files from [f2bf9a3](https://github.com/typst/packages/commit/f2bf9a3e2e9daad2f005b6931df93f8f75f85fbd). | Interpreted Typst source under LGPL-3.0-or-later. Its CeTZ 0.5.2 dependency is covered above. The source ships beside its license and in the same archive. |

The dependency inventory and notice texts are in [Resources/Licenses](../Resources/Licenses).
For [glidesort 0.1.2](https://github.com/orlp/glidesort/tree/c4df9518ec23a424a867b3d50967f0aaafe3c0fd),
Notebauer uses the Apache-2.0 option expressly offered in the upstream README.
For [roman-numerals-rs 3.1.0](https://github.com/AA-Turner/roman-numerals/tree/ec81337f99d8b557a6fce10f674c054050551444),
the upstream root includes both offered texts in `LICENCE.rst`.
The SeaHash 4.1.0 manifest declares MIT at
[`94b632a`](https://gitlab.redox-os.org/redox-os/seahash/-/tree/94b632aeac099031c373599313d5b5f0acbbaec0).
The project supplied its missing MIT text in
[`3088c5c`](https://gitlab.redox-os.org/redox-os/seahash/-/commit/3088c5c912b70b586d27bf553fbe964e025a2c89).
The `mutate_once` BSD notice comes from its original source header.

| File | SHA-256 |
| --- | --- |
| Official Typst macOS arm64 archive | `48f62ed034aa3a7978309579ac6ca00045e2ef0da73114e8af27cfd8e74dc05a` |
| Official Typst macOS x86_64 archive | `7f9fdd9584866245de9a79e0add8f9236fae6f40a8a45e2c4771ccc14db4e0fa` |
| cmarker WASM | `174725d3a715115b799e7777aead682f5998408ba8551449d0509689f8420e75` |
| MiTeX WASM | `8f8d23c1b27d3c949064243dcd74b2a4f4749abda9bd5334722a0a36a7d18f04` |
| CeTZ 0.5.2 WASM | `f384214c804c84c8e326d2d6fd9299ac25cf9076a6306cfead743fef0b9db0cc` |
| CeTZ 0.5.3 WASM | `a26c404334c37c13707f6a9b1c82e7e69a0c162188656859785dcbb06af47276` |
| CeTZ corresponding source archive | `ac2a615c4a6fd30efc7193b13d422f379a1ffc940911121f4df6aa79cf3e1878` |

## CeTZ source and replacement

The Mac app carries the archive at `Contents/Resources/typst/Notebauer-CeTZ-source.tar.gz`.
Distribute the same archive as a separate asset on the release page with the
Mac ZIP. The archive includes the two Rust source trees and lockfiles,
locked dependency source, upstream and Notebauer build scripts, the package
source, the LGPL and GPL texts, and verification instructions. The Rust
source is unchanged. Notebauer’s build script pins the toolchain and remaps
build paths so the extracted source rebuilds both shipped binaries.

The Mac app loads CeTZ as replaceable WASM files rather than linking the
code into its executable. Users can set `NOTEBAUER_TYPST_PACKAGE_PATH` to a
writable copy of the package directory and use compatible rebuilt modules
without changing the app bundle. The source archive describes the procedure.
This addresses corresponding source access and the shared-library
replacement considerations in [GPLv3 §6(d)](https://www.gnu.org/licenses/gpl-3.0.html#section6)
and [LGPLv3 §4](https://www.gnu.org/licenses/lgpl-3.0.html#section4).
Before distributing the iPad build, repeat the package inventory checks
against the actual archive and review replacement and installation under
its signing and distribution terms.

The initial findings are preserved in the [copyright audit](COPYRIGHT_AUDIT.md).
