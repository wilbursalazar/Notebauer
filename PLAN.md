# Notebauer universal: plan (Claude, Dec 5 2026)

Claude owns this workspace from `c4e3d0f` at Wilbur's request, on branch `claude/universal`. Wilbur's brief:

- The app looks and feels like the Swift version.
- The mobile versions feel native.
- Desktop looks and works like the current desktop app (Notebauer 2.0 beta, built from `tauri/src` on `claude/card-library`).

Architecture follows Wilbur's Dec 5 directive. Electron runs on macOS, Windows and Linux; Capacitor runs on iOS, iPadOS and Android. They share one TypeScript and React codebase. Platform code stays behind common interfaces. Shared logic and addons never use Node or Electron APIs. Native code and WASM are used only where integration or measured performance justifies them. Notebauer Swift stays until this app meets or exceeds it.

## What is kept

- **From Codex's workspace:**
  - The Electron and Capacitor shells.
  - The Typst WASM worker (matches desktop output pixel for pixel).
  - Mobile printing and sharing.
  - The smoke tests.
  - The tested Exposition logic in `exposition.ts` and `manuscript-insertion.ts`.
- **From `tauri/src`:** the desktop interface, about 14k lines of React already tuned to match Swift. It becomes the desktop UI as is.
- **From Rust (`tauri/vault-core`, `tauri/src-tauri`):** the behavior and its tests. These are ported to TypeScript, module by module, into `packages/core`.

## Shape

An npm workspace. Run `npm install` at the root.

```
packages/core     Vault logic in TypeScript over platform interfaces (FileSystem, RecoveryStore,
                  Typesetter), with the Typst layouts. No DOM, Node or Electron; src/node/node-fs.ts is
                  the Node FileSystem, used only by the Electron main process and tests.
packages/ui       React, HTML and CSS. src/desktop is the desktop interface from tauri/src, whose invoke
                  calls go through backend.js to core. src/mobile is Codex's mobile workspace, to be
                  replaced by the native iPhone and iPad interface. src/shared holds the live editor,
                  card formatting and PDF preview. src/platform has the renderer-side adapters.
apps/desktop      Electron: main.cjs, preload.cjs, bridge.cjs (vault access, recovery, watching,
                  dialogs) and smoke.cjs.
apps/mobile       Capacitor: ios/ and android/, with Swift and Kotlin plugins.
```

`extensions/` (built-in themes and addons) and `packages/addon-api` come with step 4.

As in Obsidian, the vault logic runs in the app itself. Electron's preload exposes only file and native-service primitives. Capacitor gets a Swift and Kotlin plugin for real vault folders: security-scoped bookmarks and iCloud file coordination, from `vault_access_ios.m` and Swift's `VaultAccess.swift`. That way the same vault opens on Mac and iPad.

## Area 5: new features beyond Swift (Wilbur, 6 Dec 2026)

Asked for on 6 December. They follow Areas 1–4 unless Wilbur moves one up. Each keeps the vault plain Markdown and stays readable by Notebauer Swift while Swift is kept: new data goes in frontmatter or in extra JSON fields Swift ignores, never in a format Swift would rewrite or reject. Same definition of done as the other areas (core tests, smoke or device check, PLAN updated).

What exists today and what each feature adds:
1. **An excellent mind-map and whiteboard space.** Today Boards (Swift parity) has cards on a canvas, groups, labelled connections, zoom, undo, and Boards and Tree views. To add: free text and sticky notes that aren't cards, keyboard mind-mapping (Tab for a child, Return for a sibling, arrows to move, automatic tidy layout), shapes, arrows with routing, a minimap, smooth pan and zoom on trackpad and touch, and export to PDF or PNG. Measured target: 60 fps panning with 500 items.
2. **Notion-style blocks.** Every paragraph, heading, list, quotation, diagram or image gets a handle to drag, duplicate or turn into another kind, plus a "/" menu to insert one. The file stays ordinary Markdown: blocks are a way of editing, not a new format.
3. **Cards reused across boards.** Boards already pin cards by file, so one card can sit on several boards. To add: show where else a card is used (on the card and on the board), place an existing card from search, and one place to change a card that updates every board.
4. **PDF highlights as cards of their own.** Today a highlight becomes a card when you ask. To add: a setting that makes every highlight its own card at once, highlights dragged from the Reader straight onto a board, and cards that stay in step when the highlight's note or colour changes. EPUB highlights too, once the book reader is ported.
5. **Visual sections and grouping.** Today boards have groups. To add: coloured, titled sections (frames) that carry their cards when moved, can be folded and nested, and print as a sheet; the same sections in the card list and the Tree view.
6. **Lasting links to original sources.** Today highlight cards link back to their PDF page and highlight, and web clips keep a snapshot plus the address. To add: links that survive renames and moves everywhere (vault-wide link repair already exists for attachments), stable source ids for PDFs, EPUBs, web clips and Zotero items, and a Sources panel on each card listing every original it quotes.
7. **Database properties.** Typed frontmatter properties (text, number, date, checkbox, choice, card link, source), edited in the card's Info pane. A table view of any folder, search or board with sorting, filters and grouping, and saved views. Stored as YAML frontmatter that Obsidian and Swift can read.

Order proposed once Areas 1–4 are done: 7 (properties, which the rest build on), then 5 and 3, then 1, then 4 and 6, then 2.

## Steps

1. **Desktop UI on the shared platform.**
   - Move `tauri/src` in and replace `@tauri-apps` with the backend shim.
   - Port the vault commands the library and editor need first: open, list, read, save, create, search, relocate, trash, order, drafts.
   - Done when Electron opens a vault and behaves like the installed Notebauer.
2. **The rest of the commands, in core-parity order:**
   1. Exposition.
   2. Library and cards.
   3. Printing and preview (Typst WASM, CLI fallback if measurements require it).
   4. Reader and capture.
   5. Zotero.
   6. Boards.
   7. Debate.

   Each module comes with its ported Rust tests.
3. **Native mobile interface.** Compact (iPhone) and regular (iPad) layouts, real vault folders, AirPrint, share sheet, and hardware keyboard shortcuts. Test on Wilbur's iPhone 15 Pro and iPad Pro.
4. **Themes, CSS snippets and the addon API.** The six built-in themes become CSS themes, and the Library catalog carries over.
5. **Packaging and gates:**
   - Keystroke under 2 ms median and preview under 60 ms, on Mac, iPhone and iPad.
   - Print matches Swift at 144 dpi.
   - Parity rows closed.
   - Wilbur's sign-off.

The Tauri code in `tauri/` is reference only, with no new work.

## Progress

- **Done:**
  - The desktop UI runs in Electron on the shared core: open or restore the vault, list, read and save.
  - Search index, wiki links, backlinks and index subjects: `core/search.ts` (port of `search.rs` and `links.rs`, with its tests).
  - Live preview through `core/typeset.ts`, compiled by the Typst WASM worker. The Rust typesetter tests are ported.
  - Draft recovery: `core/recovery.ts`, stored in app data by the platform, using the same SHA-256 vault key.
  - New cards: `core/drafts.ts` (port of `drafts.rs` and `folders.rs`, with its tests) covers templates, Zettel ID proposals, create, metadata edits, linked quick cards, manuscript copies and folders.
  - Move, rename, change type, folder moves, Trash, manual and manuscript order, with links and boards following and rollback: `core/relocate.ts` and `core/relink.ts` (ports of `relocate.rs`, `relink.rs`, `order.rs` and `manuscript_order.rs`, with their tests).
  - Boards: `core/boards.ts` (port of `boards.rs`, with its test) reads and writes `.kaster-boards.json` with the same SHA-256 revision check, so a stale edit is refused.
  - Save Card As: `core/save-as.ts` (port of `save_as.rs`, with both tests) with the native save dialog in the main process; saving outside the vault checks card IDs in the vault and in that folder.
  - External cards: Open Markdown File (Shift-Cmd-O) and Save As outside the vault open the file's folder as its own platform token, one per window, as Tauri does. Reading, saving, preview images, Save PDF beside and recovery of an external draft follow the file; only a file chosen in a dialog can reopen after a restart.
  - Printing: the current card, folders and changed cards go to the system print dialog as the typeset PDF itself, opened in Chromium's PDF viewer in a hidden window, so text and rules stay vector (the smoke test checks the printed job has embedded fonts, no images, and the 5×3 in card size). Document printing uses the default printer's paper (CUPS default PageSize on macOS and Linux, as AppKit's shared print info gives Swift), else Letter. Save PDF beside the card.
  - Opening web and Zotero links (`core/external-links.ts`), filing cards in Index subjects (`core/subjects.ts`), and giving copied cards their own uid (`core/uid-repair.ts`, ported from `claude/card-library`), each with tests.
  - iPhone and iPad run the Notebauer interface on the shared core. The `NotebauerVault` plugin (`apps/mobile/ios/App/App/VaultPlugin.swift`) opens a folder chosen in Files, keeps access with a security-scoped bookmark, asks iCloud to download placeholders, and coordinates every file operation. `npm run ios:device` builds, signs and installs on a connected device.
  - Images in the preview and in print: `core/assets.ts` stages each image a card shows (relative, root or `file:` paths inside the vault) into the Typst job, and black-only raster images are turned gray first, as Swift does (`platform/gray-image.ts`). Tested in core and by compiling a card with a PNG through the WASM compiler (`scripts/core-typeset.test.mjs`).
  - Files dropped in from Finder: `core/import.ts` (port of `import.rs`, with its test) plans the move like Swift (notes into the folder, `.txt` becomes `.md`, PDFs, EPUBs and images into Attachments, folders whole, other files left in place) and `moveIntoVault` carries it out in the main process, refusing to overwrite or leave the vault. From another disk, files and folders are copied in and the originals removed, as Swift's FileManager.moveItem does (Wilbur chose Swift over Tauri's refusal, 5 Dec); tested in core and once by hand from an external SSD. Only paths the preload saw in the window's last drop can move. Dropping on the open card links what moved in.
  - Renaming a PDF, EPUB or image: `core/attachments.ts` (port of `attachment_rename.rs`, with its tests) moves the file, rewrites links in their own style and moves its Reader record, undoing everything on failure.
  - Separate windows: the main window's page hosts the shared core (one vault session, as Tauri kept one Rust state), and card and board windows run the same interface, relaying their commands to it through the main process (`apps/desktop/windows.cjs`). Move to New Window, the file hand-offs while a detached card is renamed or moved, returning a card to the main editor, links and prints reported back, and the Boards window with its open and send actions follow `editor_windows.rs` and `board_window.rs`. Vault changes reach every window.
  - The Reader: `core/reader.ts` (port of `reader.rs`, with its tests) lists PDFs, keeps citations and highlights in `.kaster-reader.json` written byte for byte as Swift's JSONEncoder writes it (`core/swift-json.ts`, checked against Swift's own output), makes cards from highlights and figures, and finds a highlight's card after it moves. Add PDFs copies into Attachments in the main process. Reader windows follow `reader_windows.rs` on the window relay.
  - Zotero: `core/zotero.ts` (port of `zotero.rs`, with its test and request-shape tests) lists libraries and collections, searches, resolves a source with its citation and PDF, and formats bibliographies; Print Bibliography lays entries five to a card. The main process makes only the GET to Zotero's local API on 127.0.0.1, with zotero.rs's limits.
  - Web capture: `core/capture.ts` (port of `capture.rs`, with its tests) checks clips, typesets a searchable PDF snapshot of the page with `web-snapshot.typ` in the WASM typesetter (compiled in `scripts/core-typeset.test.mjs`), and saves a Research card linking to it, cited in the Reader, rolling back on failure. The paired browser clipper posts to the main process on 127.0.0.1:23120 (`apps/desktop/clipper.cjs`), which queues clips for the main window.
  - Bibliography and Index sheets: `core/bibliography.ts` follows Swift's FootnoteSources and FootnoteBibliography (tests ported from Swift's Tests/Zotero): one entry per Zotero item or typed citation, pages dropped, sorted ignoring emphasis and quotation marks, Print Bibliography Cards headed by their letters. Tauri's bibliography.rs differed (it skipped fenced code and manuscripts, keyed Zotero items by link and sorted by raw text); the port follows Swift. The Index sheet lists Index subjects from the search index. Export PDF saves the typeset card where the person chooses.
  - Quick capture from any app (Swift's QuickCapture and capture panel): `core/quick-capture.ts` (tests follow QuickCapture.swift) writes Quick/<Title>.md with a uid; the title falls back to the thought's first line, then the time. The main process registers the shortcut chosen in Settings ▸ General ▸ Quick capture (⌃⌥Space by default, Swift's four choices or Off) and a menu-bar bolt item (New Quick Card, Open Notebauer, Quit), and opens a floating panel that saves into the last vault even when the main window is closed.
  - Close check: the main process asks the page before closing, so unsaved writing can keep the window open. Vault watching: outside changes reach the library through `Session.changes()` as `vault-changed`.
  - `npm run smoke` covers recovery, listing, opening, saving, preview, creating a Zettel, backlinks, renaming from the library menu, a card written by another app, boards following a rename and opening, Save As, printing, a card in its own window, the Boards window, the Reader (Add PDFs, citation, a passage made into a card), a Zotero citation (against a stand-in for Zotero's local API), a web clip from the paired clipper saved with its snapshot, an external card (open, edit, image preview, Save As outside), a Reader window and its return, a Quick card saved from the capture panel, taking and restoring a vault snapshot from Settings, Go to Card matching words out of order, a file hand-off while a card window is open, a board stack sent to a manuscript section, a numbered Zettel made from a Reader highlight, a figure card from the Figure Tool (real mouse drag), renaming the PDF from the Media list (links and Reader record follow), recovery of an outside card's unsaved writing after a restart, Print Bibliography Cards, the Index sheet, Export PDF, Move to Main Window, Open Card from the Boards window, the prompt that keeps the window open when a card can't be saved, a Finder drop (real drag events) that moves a note and an image in and links them, the dropped image in the preview, duplicate uid repair, and closing.
- **Interim gaps:**
  - Drops onto the folder list aren't covered by the smoke test (the list is hidden in the default layout).
  - Black-only printing: a card with a drawing goes through a vector gray pass (`core/gray-pdf.ts`, for Swift's Gray Tone filter on the Mac): every RGB or CMYK color the page content sets becomes DeviceGray of the same luminance, appended as an incremental update so fonts, links and tags are untouched. Tested in core (operators, graphics state, the update's xref), by typesetting a real drawing through the WASM compiler, and by opening the result in macOS (CoreGraphics), Electron's PDF viewer (PDFium, printed) and pdf.js. Not handled: gradients (shadings) keep their colors, and PDFs with cross-reference streams or inline images are left unchanged (Typst writes neither today). Mobile printing (`capacitor-printing.ts`) doesn't use it yet; Swift on iPad doesn't gray either.
  - Window tests cover opening a card in its own window, editing and saving there, its title, and closing it, plus the Boards window showing the vault's board. Returning a card to the main editor and opening a card from the Boards window are covered too. The smoke run also renames a card in the main library while its window is open (the window moves to the new file, saves there, and follows a rename back) and sends a board stack to a manuscript section from the Boards window (Use in Manuscript…).
  - Zettel cards from highlights: the smoke run sets the Reader's card type to Numbered Zettel, answers the parent prompt (Swift's wording) with 21, and checks `Zettel/21-1-<title>.md` with `card_id: "21/1"` (Swift's LuhmannIDs.branch for a top-level parent) and `zettelParent` saved for the PDF.
  - Open suspect (possible data loss): in 1 of about 15 smoke runs, after renaming a card while its own window was open, the window's text was missing the last characters typed before the rename ("…its own w" instead of "…its own window."), and Move to Main Window then showed the older text. Not reproduced in 7 later runs; the smoke run now records the file and editor text before and after the rename and prints them if the check fails. Likely the same occlusion stall: CodeMirror can hold typed DOM changes until the next animation frame (`flushSoon`), and the window was covered. Every save, hand-off and close now makes the editors read pending input first (`flushInput`, which calls CodeMirror's internal `observer.forceFlush`). The smoke run also types into a hidden card window and renames at once, before any autosave, and checks nothing is lost. That check passes with and without the flush, so the flush is a safeguard that hasn't been proven against a reproduction; the original loss has not recurred.
  - Quick capture: the menu-bar item and the global shortcut are checked only by launching the app (no errors); the smoke test opens the panel directly, without the system-wide shortcut. Swift keeps running after its last window closes on the Mac, and so does this app; on Windows and Linux closing the last window still quits, so the shortcut stops there (to decide in Area 2).
  - Go to Card (⌘K/⌘O) and the research picker rank in the core with Swift's QuickOpen rules (`SearchIndex.quickOpen`, Swift's Tests/QuickCapture ranking cases ported): every word may appear anywhere in title, ID, path or text. Before, it used the library search, which needs the words as one phrase. The library search field still uses the phrase search (Tauri's search.rs).
  - New files (new cards, captures) are written beside the target and hard-linked into place, so the watcher, iCloud and other apps never see a half-written card and an existing file is never replaced; disks without hard links fall back to writing in place (Swift's `.withoutOverwriting` has the same brief empty file). Tested in `import.test.ts`.
  - Smoke flakiness was the test window being covered by other apps: Chromium stops painting an occluded window, so previews, menus and editor input that wait for animation frames stalled (6 failures in a row with the window covered, 4 passes in a row with the fix). The smoke run now starts Electron with occluded-window backgrounding off.
  - Daily vault snapshots (Swift's VaultSnapshots): `core/node/snapshots.ts` zips the last vault into `userData/Snapshots/<vault>-<hash>/Vault yyyy-MM-dd.zip` 20 s after launch and then hourly if due, keeps 30, and restores after moving the current vault aside to "<name> (before restore …)" (rolled back on failure). Settings ▸ Folders lists them with Restore… and Show, plus Take Snapshot Now. Tested: core tests (including unzip/ditto interop) and the smoke run (take, restore, the vault reopens and is watched again). Not verified: the hourly timer over a real day, vaults over 4 GB or 65,535 files (refused, as zip64 isn't written), Windows and Linux paths.
  - Zotero is tested against a stand-in server, not a running Zotero.
  - Swift and Tauri differ on a card from a PDF with no citation: Tauri refused, Swift cites the PDF's title. The port follows Swift.
  - The printer's paper on Windows is not read yet (falls back to Letter). Document printing on A4 has not been printed on paper; only the size lookup is tested. The print-readiness check reads an internal state of Electron's bundled PDF viewer and must be rechecked on Electron upgrades (it fails with a clear message rather than printing blank).
  - New-card focus: only ever seen in the smoke test's window (about 1 in 5 runs at the time), which fits the covered-window cause found later (Chromium stops painting and focusing covered windows). The focus check has passed in every run since the smoke run turned occlusion off (more than 25). Not seen by hand; closed unless it reappears.
  - Mobile: verified so far by compiling, signing and launching on the iPhone. Opening a vault and editing on a device are untested. The desktop layout is used on both iPhone and iPad until the native mobile interface exists; long-press context menus, the compact iPhone layout, Save As and Android's vault plugin are missing. Outside changes are picked up when the app returns to the front.
- **Area 2 progress (desktop quality):**
  - Speed, measured with `apps/desktop/bench.cjs` on a generated 501-card vault (Electron 45.5, Apple silicon), following the Tauri beta's method: keystroke = one synthetic insert until CodeMirror has read it; preview = edit until the new canvas is on screen, edits 300 ms apart. Keystroke median 0.7 ms (p90 0.8–1.2 ms) on a short card and a 5,000-word card: meets 2 ms. Preview was 100 ms (short) and 112 ms (long); pdf.js spent about 70 ms loading each new PDF's fonts as web fonts. Drawing glyphs directly (`disableFontFace`) brought it to 40 ms median, 43 ms p90 (short) and 53 ms median, 59 ms p90 (long): meets 60 ms. Of that, typesetting is 7 ms (short) and 22 ms (long), canvas drawing about 10 ms, the edit debounce 12 ms. Glyphs drawn this way are slightly lighter than macOS web-font smoothing (same shapes and positions). Not measured: layout and paint of the editor itself, Windows and Linux, slower machines, cards with drawings.
  - Linux: Debian 12 arm64 in a Lima VM (disk on the external SSD), Node 24, under Xvfb. `npm test` passes (core 103 + 1 skipped: the snapshot test that unzips with macOS `ditto`; it could use `unzip` on Linux), and the full desktop smoke run passes (every check true except printer paper, which is null because the VM has no printer). Not checked on Linux: a real desktop session (Wayland/GNOME), packaging, a printer, x86-64.
  - Windows: not run yet (no Windows machine or VM here).
  - macOS menu bar (`apps/desktop/menu.cjs`): Swift's NotebauerCommands layout (File, Edit, Format, Card, View, Window, Help). Items with a shortcut replay it in the focused window, so menu and keystroke share one handler. Quit (menu, ⌘Q, menu-bar bolt) asks the main window to close first, so unsaved writing is offered for saving, then quits. Smoke: Go to Card is opened through the menu, the top-level menus are checked, and quitting is checked. Windows and Linux get no menu bar (Swift has no counterpart); whether they should get one is open.
  - Swift features found missing during the menu port: the Diagram editor and EPUB reading.
  - Diagram editor (Swift's CardDiagram and DiagramEditor), done: `core/diagram.ts` writes and reads the `~~~typst` block with `// kaster-diagram <base64 JSON>` for Flowchart, Timeline, Cartesian plane and Venn diagram. Card ▸ Insert or Edit Diagram… (menu bar and the card actions menu) opens the sheet: kind, fields (Add / Remove Last for steps and milestones), the printed card previewed 180 ms after each change, Apply. With the cursor in a block it edits that block in place; otherwise it inserts the block set off by blank lines; if the card changed meanwhile it refuses with Swift's message. Tested: Swift's round-trip test ported; the Typst drawing compared line by line with the output of Swift's own CardDiagram.swift (fixture), Swift-written blocks read back; every kind typeset to one card containing its words (WASM, as Swift's test); smoke `diagram` (menu, Venn filled in, preview, Apply, save, reopen inside the block with its values, edit, one block replaced). Difference from Swift: Swift's JSON key order changes from launch to launch (its encoder uses a hash-seeded dictionary), so the base64 line can't match byte for byte; this writes `kind` first and escapes `/` as Swift does, and reads either order. Return applies; Shift- or Option-Return adds a line in a field.
  - EPUB reading (Swift's EPUBBook, BookReaderView, BookReaderScript), working on the desktop:
    - Core: `core/epub.ts` reads chapters, contents (EPUB 3 nav, EPUB 2 NCX), printed pages, the suggested citation and the location label; `core/zip.ts` and `core/xml.ts` back it (no Node or DOM).
    - `core/reader.ts`: EPUBs are listed in Media; highlights are placed by EPUB CFI with no rectangles; card footnotes link with `#chapter=N`, as Swift does. Add PDFs… also takes EPUBs.
    - Desktop: the main process serves the book from memory at `notebauer://book/<token>/`, its own origin, offline only (CSP), with Swift's book script injected into each chapter (`ui/src/shared/book-frame.js`, talking to the app through postMessage). The Reader shows contents, the chapter, a chapter bar, Scroll/Pages, an Aa menu (font, width, size) and the shared highlight menu and list.
    - Difference from Swift: Swift unpacks to Caches; this reads the zip directly. No files differ.
    - Tested: Swift's Tests/Book cases ported (both books, citation, labels, card text); a reader test for CFI highlights and `#chapter` cards; smoke `books` (Add, suggested citation, a passage selected in the chapter becomes a Quick card citing printed page 2 with `#chapter=1`, its CFI saved and finding the same words again, contents to chapter 2).
    - Not verified: real-world EPUBs (none on this Mac outside the vault); Pages mode; book Reader windows; clicking a `#chapter` link in a card (only the parser is tested); shortcuts pressed inside the book; 
  - Zotero reader and annotation sync (Swift's openZoteroReader, ZoteroAnnotations, ZoteroAnnotationService), working on the desktop:
    - Read from Zotero (⌘⌥R, File menu) opens the attachment in Notebauer's Reader, read from Zotero's storage folder (data folder from Zotero's prefs.js, else ~/Zotero, as Swift). Without the file there it opens the item in Zotero, as Swift does.
    - Highlights are Zotero annotations: listed from Zotero; adding, recolouring, noting and removing write to Zotero's local API. The first write asks Zotero for permission (`local/authorize`); the key is kept (userData `zotero-local-key.json`, private) only when Zotero says "always", and a refused key is dropped and asked for once more, as Swift.
    - Cards from a Zotero highlight cite it as Swift does: `[Lim, *Title*](zotero://select/…), [42](zotero://open-pdf/…?annotation=KEY&page=42).` They are remembered in `.kaster-reader.json` under `zotero:<attachment>`, and found again by their link if renamed.
    - A `zotero://open-pdf` link in a card opens the Reader at that annotation (the printed page is matched to the PDF's page labels, as Swift); if Zotero can't say which item it belongs to, the link opens in Zotero.
    - The main process allows only annotation item paths and `local/authorize`, and only these headers: content type, API key, server ID, If-Unmodified-Since-Version.
    - Tested: `zotero-annotations.test.ts` (Swift's Tests/Reader footnote cases, annotation JSON both ways for PDFs and EPUBs, the service: list, permission, create, update with version, delete, 401 handling, refusals); a reader test for Zotero cards; the link parser; smoke `zoteroReader` (Read from Zotero on a stand-in Zotero, a passage made into a card, permission asked once, the annotation posted with Swift's sort index, the card's footnote, the reader record, the saved key, the card's link opening the Reader again, the highlight's note and colour changed in Zotero against its version, Delete removing it, and an EPUB from Zotero highlighted with its CFI, printed page and sort index).
    - Not verified: a real Zotero (needs Wilbur's permission to run against his library); figure (image) annotations to Zotero; cards from Zotero EPUB highlights (the highlight itself is tested); group libraries in the interface.
  - Screen-by-screen comparison with Swift: blocked. Capturing Swift's windows needs Screen Recording permission for the terminal, which isn't granted.
  - Signed builds: need Wilbur's Apple Developer ID and a Windows code-signing certificate.
- **Next:**
  - Test-drive build: `npm run package:mac` makes `apps/desktop/out/Notebauer Preview.app` (unsigned, ad-hoc signed, separate bundle id and settings from Swift). Checked it launches and lists a vault.
  - Zotero annotation sync, found missing 6 Dec, is now ported (see Area 2 progress).
  - Next: Windows, the Swift screen comparison and signing (each needs Wilbur).
  - Native mobile interface: compact iPhone layout, iPad layout like Swift's, touch menus, then Android's vault plugin.
