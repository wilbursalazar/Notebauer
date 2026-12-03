# Notebauer Universal

This branch contains Universal alongside the native Swift app. Universal uses the `tauri` and `electron` directories. The native Mac source is in `Sources` and its stable download is [Notebauer for Mac](https://github.com/wilbursalazar/Notebauer/releases/latest/download/Notebauer-Mac.zip).

Apple silicon preview builds appear as **Notebauer Universal preview** prereleases in [GitHub Releases](https://github.com/wilbursalazar/Notebauer/releases). Download `Notebauer-Universal-macOS-arm64.zip` and move the extracted app to Applications. Preview builds are ad-hoc signed. Windows and Linux currently require a source checkout.

On another device, sign in to GitHub with access to this private repository and clone the branch.

```sh
git clone --branch universal https://github.com/wilbursalazar/Notebauer.git
cd Notebauer/tauri
npm ci
npm run tauri dev
```

Install Node.js, the Rust toolchain, and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/) first. Linux printing also requires the Poppler GLib development headers. For offline typesetting, set `NOTEBAUER_TYPST` to a Typst 0.15.1 executable and `NOTEBAUER_TYPST_PACKAGES` to the absolute path to `Resources/Typst/packages`. The packaged Mac preview includes these resources.

Use the same Markdown vault on either edition. Clone or transfer the vault separately from the app source, including its hidden `.kaster-*` files if you want to keep boards, research stacks, and settings stored in the vault. See [PARITY.md](PARITY.md) for the features and platforms tested so far.

The Universal interface embeds UXWing icons adapted to follow the app’s theme colors. [UXWing license](https://uxwing.com/license/).
