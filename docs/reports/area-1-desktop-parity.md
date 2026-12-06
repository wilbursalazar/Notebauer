# Area 1 report: desktop feature parity

Branch `claude/universal`, commits f7f52a6 to 5c5af7f (5 December 2026). This replaces the first
version of the report (da0ab13), which listed several items as unverified or not ported.

## What now works on the shared core (Electron desktop)

| Feature | Core module (ported tests) | Proof end to end (smoke check) |
|---|---|---|
| Images in the preview and in print; black-only raster images turn gray | `assets.ts` | `imageShown`; WASM compile test with a PNG |
| Black-only drawings that name colors turn gray, as vectors (Swift: Gray Tone) | `gray-pdf.ts` (new tests) | WASM compile of a colored drawing; result opened in CoreGraphics, PDFium (printed) and pdf.js |
| Finder drops: notes, PDFs, images, folders move in and get linked; folders from another disk are copied (Swift) | `import.ts` (`import.rs`) | `dropped`, `dropLinked` (real drag events); cross-disk copy by hand |
| Attachment rename with link rewrite and Reader record | `attachments.ts` (`attachment_rename.rs`) | `attachmentRenamed` |
| External cards: open, edit, Save As outside, draft recovery after restart | `save-as.ts` (`save_as.rs`) | `externalCard`, `externalRecovered` |
| Card windows: open, edit, Move to Main Window, file hand-off during a rename | window relay, `windows.cjs` | `cardWindow`, `fileHandoff` |
| Boards window: show, Open Card, Use in Manuscript (send a stack) | `board_window.rs` behavior | `boardsShown`, `boardOpened`, `boardSent` |
| Reader: Add PDFs, citations, highlights, Quick and numbered Zettel cards, Figure Tool, Reader windows | `reader.ts` (`reader.rs`), `swift-json.ts` | `reader`, `highlightZettel`, `figure`, `readerWindow` |
| Zotero: libraries, search, citation; bibliography, Print Bibliography Cards, Index sheet | `zotero.ts`, `bibliography.ts` (Swift's Zotero tests) | `zotero` (stand-in server), `bibliography`, `indexSheet` |
| Web capture from the paired browser clipper, with a PDF snapshot | `capture.ts` (`capture.rs`) | `capture`; snapshot compile test |
| Vector printing at the card's size; documents on the printer's paper; Export PDF | `bridge.cjs` print path | `printed`, `paper`, `exportPdf` |
| Quick capture from any app (shortcut, menu-bar item, panel) | `quick-capture.ts` (Swift's QuickCapture tests) | `quickCapture` |
| Daily vault snapshots, Restore | `node/snapshots.ts` (new tests) | `snapshots` (take, restore, vault reopens and is watched) |
| Go to Card ranking as Swift's QuickOpen | `search.ts` (Swift's ranking tests) | `goToCard` |
| Close prompt keeps unsaved writing | — | `closePrompt` |

Tests: `npm test` passes (core 104, ui 99, typeset 4). The desktop smoke run (about 32 s) passed every
run after the occlusion fix below.

## Fixed along the way

- Go to Card needed the words as one phrase; it now matches every word anywhere, as Swift does.
- New files were briefly empty on disk while being written; they are now staged and hard-linked into place.
- Smoke flakiness was the test window being covered by other apps (Chromium stops painting covered
  windows). The smoke run now turns that off: 6 failures in a row before, every run since.
- Saves and hand-offs now make the editor read typed input it was holding for the next frame. This
  is a safeguard: the one run that lost typed characters in a card window was not reproduced.

## Failures and things to know

- New-card focus bug: it was only ever seen in the smoke test's window, and fits the covered-window
  cause above. The focus check has passed in every run since (more than 25). Not seen by hand; if you
  have seen it in the app yourself, tell me how and I'll chase it.
- Printing waits for Electron's bundled PDF viewer by reading one of its internal states. Recheck it on
  every Electron upgrade (it fails with a message rather than printing a blank page).

## Where Swift and Tauri differ (the port follows Swift)

- A PDF with no citation: Tauri refused to make a card; Swift cites the PDF's title. Port: Swift.
- A folder dropped from another disk: Tauri refused; Swift copies it in. You chose Swift.
- Bibliography: Tauri skipped fenced code and manuscripts, keyed Zotero items by link and sorted by raw
  text. Port: Swift's rules.

## Not verified (needs you)

- Anything against a real running Zotero (installed here but not running; starting it opens your library).
- A document printed on A4 paper on a real printer.

## Not verified (other)

- The printer's default paper on Windows and Linux (falls back to Letter); Windows and Linux at all (Area 2).
- Gradients (shadings) in black-only drawings keep their colors.
- The snapshot timer over a real day; vaults too big for plain zip are refused.
- Mobile printing doesn't use the gray pass yet (Swift on iPad doesn't either).

## Next step

Area 2, desktop quality: compare against Swift screen by screen, measure keystroke and preview
timings, run on Windows and Linux, and produce signed builds. Signing needs your Apple Developer ID and
a Windows certificate, which I'll ask about when I get there.
