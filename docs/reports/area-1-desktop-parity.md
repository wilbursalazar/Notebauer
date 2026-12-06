# Area 1 report: desktop feature parity

Branch `claude/universal`, commits f7f52a6 to 514e360 (5 December 2026).

## What now works on the shared core (Electron desktop)

| Feature | Core module (ported Rust test) | Proof end to end |
|---|---|---|
| Images in the preview and in print; black-only raster images turn gray | `assets.ts` | smoke `imageShown`; WASM compile test with a PNG |
| Finder drops: notes, PDFs, images, folders move in and get linked | `import.ts` (`import.rs`) | smoke `dropped`, `dropLinked` (real drag events) |
| Attachment rename with link rewrite and Reader record | `attachments.ts` (`attachment_rename.rs`) | core tests only |
| External cards: Open Markdown File, Save As outside the vault | `save-as.ts` (`save_as.rs`) | smoke `externalCard` |
| Separate card and Boards windows | window relay, `windows.cjs` | smoke `cardWindow`, `boardsShown` |
| Reader: Add PDFs, citations, highlights, cards from passages; `.kaster-reader.json` written byte for byte as Swift | `reader.ts` (`reader.rs`), `swift-json.ts` | smoke `reader`; JSON checked against Swift's own output |
| Zotero: libraries, search, citation, bibliography | `zotero.ts` (`zotero.rs`) | smoke `zotero` against a stand-in server |
| Web capture from the paired browser clipper, with a PDF snapshot | `capture.ts` (`capture.rs`) | smoke `capture`; snapshot compile test |
| Vector printing at the card's size; documents on the printer's default paper | `bridge.cjs` print path | smoke `printed` (embedded fonts, no images, 5×3 in), `paper` |

Tests: `npm test` passes (core 87, ui 99, typeset 3). The desktop smoke test passes 13 of 13 runs after the last change. No "Not ported yet" errors remain in the smoke run.

## Failures and things to know

- Commit a467d15 went in although one of its two smoke runs had timed out waiting for the Reader's text. 12 reruns all passed; the wait was lengthened in 357a114, and that commit message says so.
- New-card focus bug: not reproduced. The smoke test now checks that a new draft opens with the cursor in its title before anything clicks there; it passed 13 of 13 runs. No cause found, no fix made; it stays open.
- Printing waits for Electron's bundled PDF viewer by reading one of its internal states. Recheck it on every Electron upgrade (it fails with a message rather than printing a blank page).

## Where Swift and Tauri differ (the port follows Swift unless noted)

- Making a card from a PDF with no citation: Tauri refused; Swift cites the PDF's title in italics. The port follows Swift.
- Dropping a folder from another disk: Swift copies it in and removes the original; Tauri refused. You chose Swift, and the port now does the same (commit after da0ab13).

## Not verified yet

- Attachment rename through the interface (the Reader and media lists that offer it are tested in core only).
- Reader windows, figure highlights, Zettel cards from highlights: core tests only.
- Returning a card from its window to the main editor, file hand-offs during a rename, the Boards window's open and send actions.
- Print Bibliography and Read from Zotero; anything against a real running Zotero.
- Recovery of an external card's draft after a restart.
- A document printed on A4 paper; the printer's paper on Windows (falls back to Letter).
- The close prompt that keeps a window open with unsaved writing.

## Not ported

- Tauri's macOS menu-bar capture item (capture text from any app).
- Black-only printing of Typst drawings that name colors explicitly: Swift on the Mac runs them through macOS's Gray Tone filter; the port prints those colors.

## Next step

Area 2, desktop quality: compare against Swift screen by screen, measure keystroke and preview timings, run on Windows and Linux, and produce signed builds. Signing needs your Apple Developer ID and a Windows certificate, which I'll ask about when I get there.
