# Notebauer core workspace handoff

## Desktop 1.0.30 (22 December)

Zotero Highlights (started on `codex/zotero-highlights`) is finished on `claude/universal`: Highlights… in the card toolbar and Import Zotero Highlights… in the card menu open a Zotero source, list its highlights and underlines, and insert the chosen ones as cited quotations. It was tested against a stand-in Zotero server (`NOTEBAUER_AUTHOR=1 NOTEBAUER_ZOTERO_HIGHLIGHTS=1 node smoke.cjs`), not yet against a real Zotero library. `codex/zotero-highlights` still holds an older uncommitted copy: continue from `claude/universal`.

The icon is a warm off-white mallet on near-black (Wilbur, 30 Dec: the drawing of 24 Dec, recoloured; the dark is the app's own night background). Every size, for desktop, mobile, the clippers, the Zotero plugin and the website, comes from `design/icon/notebauer-icon.svg` through `node design/icon/make-icons.mjs <notebauer-site folder>`. macOS 26 takes its icon from `build-resources/Assets.car`, layered with the glass effect off; that part of the script needs Xcode 26 or later. The menu bar has the same mallet in one colour (`apps/desktop/assets/malletTemplate.png`).

## Desktop 1.0.29 bug pass

The installed Mac build matches `cca1e91` on `codex/map-refresh-fixes`. The branch is separate from `claude/universal`. No new GitHub release was published in this pass.

- Sidebar fixes cover duplicate folder trees, parent keyboard navigation, counts of available cards and selection when a stack disappears.
- Manuscripts preserve nested chapter order during moves, renames and compilation. Maps protect hidden nodes during selection, keep original links after paste, retry failed writes and discard stale undo history after a conflict reload.
- `npm test` passed 456 checks and skipped 9 without separate add-ons. With the Desktop add-ons available, eight of those nine passed. The remaining iOS Wikipedia check expects an excerpt query. The current add-on searches and then fetches a selected page by ID. Review both the mobile request validator and native request builder before changing that contract.
- The full desktop smoke run passed including PDF printing, recovery and relaunch after clearing temporary builds to resolve a disk-full error. Use disposable profiles for further testing. Run `node apps/desktop/smoke.cjs` with `NOTEBAUER_SIDEBAR=1` or `away` for focus checks. With `NOTEBAUER_AUTHOR=1`, use one of `NOTEBAUER_BOOKS=rename` or `duplicate`, or set `NOTEBAUER_MAP_DROP` to `retry`, `conflict`, `isolate` or `refresh`.

## Unified Maps test drive — December 18, 2026

Local desktop commits through 751877e on codex/desktop-folder-reader. Applications contains this build, still numbered 1.0.26. GitHub v1.0.26 predates these changes. Rollback copy in ~/Developer/nb-zettel.K5PlEA/Previous.app.

Maps replaces the Boards window. Cmd+Option+B opens Maps. Zettelkasten generates an editable snapshot using numbered branches and explicit links. Use Shift to select cards, Group to name them, and drag the title onto a manuscript Research section or choose Send to Manuscript. This attaches existing cards. Use Link Map Group in Research for linked membership. The shared board storage is still required for manuscript stacks. No automatic migration of old board layouts.

434 tests passed, 9 skipped. Desktop smoke covered inline Maps, sending and subsequent saves, print and export. Run NOTEBAUER_AUTHOR=1 NOTEBAUER_MAP_DROP=1 node apps/desktop/smoke.cjs after the desktop build for the direct drag regression.


## Desktop 1.0.25

Map changes through 0860317. Clipboard text is portable. The node graph stays in the current app window for paste within the vault. Auto scales with the area of the resized box. Fixed point sizes stay fixed. The optional Writer’s Workshop requires the 2.0.0 bundle from packages/workshops/writers-workshop. Release builds use the standard Notebauer Desktop profile. Local release staging is ~/Developer/nb-release25.zIQzXm.

## Maps test drive — December 17, 2026

Local commits 46fe2f1 and cd9efa1. Launch ~/Developer/nb-maps.TMTb53/build/mac-arm64/Notebauer Maps.app and choose Maps → Content ecosystem. Profile Notebauer Maps TMTb53 uses Maps Practice. Applications and releases unchanged.

Drag a port repeatedly for independent branches. Drag the stroke for a custom bend. Right-click a link for routing, dots, direction or endpoints. Right-click empty space for titles and dividers. Select and drag the corner for width and minimum height. Node colors apply to groups. Optional style fields live on ideas, links and pin.mapStyle. Legacy Swift may discard custom pin and card-link styling when rewriting boards. Eight map tests and desktop smoke (mapsOK, mapPrinted, mapExported) passed. Final build also hides Make Card on dividers and carries idea styling to converted cards.

## Workshop 2 test drive — December 17, 2026

Local branch codex/desktop-folder-reader through 12880cc. The 1.0.24 release remains unchanged. The separate test app at ~/Developer/nb-workshop.ComxCV/build/mac-arm64/Notebauer Workshop.app uses profile Notebauer Workshop ComxCV and a practice vault under the same build folder's parent project. Add-on bundle copied to ~/Desktop/Add ons/Workshop 2 Test Drive/writers-workshop. Rebuild via node packages/workshops/build.mjs whenever the provider changes. The regular published 1.0.24 only accepts the older provider digest.

Use a saved manuscript, then Manuscript actions → Writer’s Workshop. Book records and checkpoints are profile-local and keyed by vault and file path. Renames require reselecting the chapter. PDF proof uses the bytes sent to export. No Word or EPUB export in this pass. Text web sources use .webclip files in Attachments/Web Clips. Selection capture remains a Research card with optional PDF. Existing files are not migrated.

429 tests passed and 9 external add-on cases skipped. Additional Workshop unit tests and desktop runs DEFAULT, FOLDERS, SWITCH, AUTHOR and AUTHOR with WORKSHOP passed. Always pass an explicit --user-data-dir when launching a development test. The initial demo seed fell back to Workspace Preview. Its four sample keys were removed and the existing community preference was verified unchanged.

## Desktop 1.0.24 local test drive — December 17, 2026

Installed and reopened on Apple silicon from 8c1de44 on codex/desktop-folder-reader. Local commits only. 7c14ce9 preserves the previous 1.0.23 work. Backup in ~/Developer/nb-124.Op6DtI/Previous.

Anki now respects distinct note IDs, preserves hash-prefixed questions, decodes hexadecimal entities and stops before importing unmapped extra fields. File drops report completed moves after failures and avoid linking into another document. Checked trailing tasks in print preparation, measured list alignment through 12, and verified compact paging with 3,000 generated cards plus a long document.

429 tests passed. Nine external add-on tests skipped. Default, folders, research, production, toolbar, settings and author desktop runs passed on temporary vaults. Additional simulated mixed drop failure and editor switch passed. The user's own Anki export remains untested.

## Release F settings and PDF drops — December 17, 2026

550775e and e943497. Verified and launched `~/Developer/Notebauer Test Drives/Release F/mac-arm64/Notebauer F.app` with its own Notebauer Test F profile and practice vault. No replacement of Applications or changes to the personal vault.

Settings uses a sidebar. ⌘F filters categories by name and keywords, Return opens the first match, and Escape clears the query. The optional outline is now in Manuscripts. Vault & Backups has snapshots. External PDFs dropped on project rows or the open list copy into the folder. Media keeps its picker. Dropping a PDF on the editor still inserts a link using Attachments. Existing in-vault PDFs stay in place.

427 passed, 9 skipped. Full desktop smoke passed with the remote theme catalog offline. NOTEBAUER_SETTINGS, NOTEBAUER_FOLDERS and NOTEBAUER_TOOLBAR runs passed, including a 740 × 540 window and two Finder-style PDF drops checked against the original bytes.

## Release E manuscript toolbar — December 17, 2026

90c0b3f. Verified and launched the separate Apple silicon build at `~/Developer/Notebauer Test Drives/Release E/mac-arm64/Notebauer E.app` in its own practice vault. Open Book Project → Sources → Chapter one. Settings → Workspaces → Manuscripts → Show outline bar above the manuscript defaults off. The Research outline stays available. Turning off the bar expands folded sections. The detached window's left outline starts closed and has its own toggle.

427 automated tests passed, nine add-on checks skipped. The NOTEBAUER_TOOLBAR, NOTEBAUER_PRODUCTION and NOTEBAUER_FOLDERS smoke runs passed separately. Checked 150% zoom at 1564, 1050 and 850 pixels with Writing History and Flashcards enabled. No Applications replacement or personal vault changes.

## Release D folder test drive — December 17, 2026

Commits 129933e, 753c68d and cfde71e. Signed locally and launched `~/Developer/Notebauer Test Drives/Release D/mac-arm64/Notebauer D.app` with Notebauer Test D and its own Practice Vault. Applications and the personal vault were left alone. No publishing or migration.

Open Book Project → Sources, select Field notes, then try the footer path. Search for memory with ⌘⌥F and switch between This Folder (includes descendants) and Entire Vault. PDF matches in library search use paths, while Find in the reader searches page text. Add PDFs Here copies outside files. Files already in the vault open in place. Try ⌘N and ⌘⌥N in a project. Unfiled keeps root notes and the default loose cards in the top-level type folders. A filing move preserves type. Move to Library as Card explicitly converts a manuscript.

When the normal folder inference would change a document's type, new or deliberately moved files can carry notebauer_kind in front matter. Older builds may interpret these files differently. Keep the demo in its own vault. No bulk rewrites. Full desktop smoke and 427 automated tests passed with nine add-on tests skipped. After the final CSS adjustment the focused test verified visible import, opening an imported PDF and byte equality. Re-run with NOTEBAUER_FOLDERS=1 node apps/desktop/smoke.cjs after building the bridge and UI.

## Release C test drive — December 17, 2026

Apple silicon package at `~/Developer/Notebauer Test Drives/Release C/mac-arm64/Notebauer C.app`, from 835f00a and 5b56565. Local test build with profile Notebauer Test C and a separate Practice Vault. Ad hoc signature, packaged UI and filesystem bridge verified. Launched and visually checked the practice library. A and B remain separate. No publishing or Applications replacement.

Open Manuscripts → Field notes. Fold a chapter, jump inside it with the heading picker, step to another heading and edit. Folding is temporary per editor and leaves the full text in print. Press ⌘P and choose All cards in a folder → Proofs. The deliberately missing image and multi-page card should appear in review. The last page is portrait. Mixed orientations use separate system jobs. Cancelling a later system dialog cannot retract an earlier job.

After building the bridge and UI, run `NOTEBAUER_PRODUCTION=1 node apps/desktop/smoke.cjs` for the 100-heading edit, fold, review, cancellation, page navigation and mixed vector print checks. This passed along with the full desktop smoke and npm test (425 passed, nine add-on checks skipped). Printing was tested with Chromium's PDF destination. Physical margins and printer driver scaling remain unverified. Preflight checks unreadable files, missing images and extra card pages. Large batches with spillover require additional typesetting to locate the affected cards.

## Release B test drive — December 16, 2026

The isolated arm64 app is in `~/Developer/Notebauer Test Drives/Release B/mac-arm64/Notebauer B.app`. Profile Notebauer Test B contains a disposable practice vault with a 600-page generated text PDF. The app launched, created the vault snapshot and registered a main window. System window capture was unavailable for this build.

Commits 8962d95, 4739a40 and 50f18fb cover reader controls, deferred citation, exact highlight return, paragraph links and combined library search. The 600-page fixture reached the last match in 422 ms on this Mac, including debounce. Six outline entries, jump to chapter three and page 600 bookmark passed. Text search requires a PDF text layer. Bookmarks and reading positions are local to this vault path and device. Copy Passage Link adds a trailing ^nb- identifier to saved prose. Keep it with the paragraph when moving text. Search accepts folder:, type:, source: and #tags. Source searches scan source lines and footnotes. A 5,001-card library measured 223.5 ms median search, slower than the proposed 200 ms goal. Full desktop smoke passed including capture, bookmark persistence, linked highlight return, detached reader and figures. Run `NOTEBAUER_RESEARCH=1 node apps/desktop/smoke.cjs` for the isolated context menu and passage test. Next is Release C.

## Release A test drive — December 16, 2026

The current scope supersedes the five-pass plan. A covers trust, B research and C production. The Apple silicon build at `~/Developer/Notebauer Test Drives/Release A/mac-arm64/Notebauer A.app` uses profile Notebauer Test A and its practice vault. Built from 4e911cd with a distinct app ID, no file associations or URL scheme. Keep Applications and the personal vault separate. No public release.

Checkpoints 1f8de8e, 3e770a5, 14958df and 4e911cd restore primary tabs, folder, caret, main bounds and local reading position. Use ⇧⌘T, Reveal in Library and File History. File History previews a same-path Markdown file from daily ZIPs and restores the body through the existing guarded save. It preserves current metadata. Test with `NOTEBAUER_TRUST=1 node apps/desktop/smoke.cjs` after building the bridge and UI. Single file recovery, undo, folder reveal, tab reopen, renderer reload with positions and full smoke passed. The full smoke also exercises draft priority and relaunch. Detached windows, split groups, external files and history across renames are outside this checkpoint.

5,001-card benchmark medians in milliseconds were 68.8 folder change, 276.2 search including debounce, 0.7 short and 0.9 long card keystroke handling. Address search timing in B. The independent PDF navigation drafts are for B and are not imported by A.

## Desktop folders and PDF reader — December 16, 2026

Branch `codex/desktop-folder-reader` starts at `95ae53d`. All Cards keeps root cards, external entries and direct children of Quick, Research, Zettel and Bibliography. User folders show direct children. Search, Recent, Favorites and folder printing still include filed items. No files migrated.

The reader uses packaged PDF.js fonts, character maps and decoders. It paints the canvas independently of text selection and stacks highlights below narrow pages. Desktop smoke verifies byte-preserving import, offline assets, controls at 320px and normal width, selection and card creation. Retest with the original PDF if available. Local arm64 test build only, still 1.0.19.

## Author tools on desktop 1.0.19 — December 13, 2026

Use `origin/codex/author-tools` for this work. It descends from Claude’s `b742789` and includes `6657539` for /citation → New Source. The desktop version remains 1.0.19. This is a test build. No release or merge was made. Earlier entries below are historical.

Only Writing History is built in among these three tools. Enable it in Settings → Add-ons. Install each workshop from its own folder in packages/workshops via Install from folder, allow community add-ons and enable each independently. Source Library and Zotero remain native. The workshop host requires this build. Run `node packages/workshops/build.mjs` after changing workshop sources and rebuild the UI with the updated editor-providers.json hashes. Only matching worker scripts receive editor requests. To smoke test other copies set NOTEBAUER_WORKSHOPS to the parent folder.

- Writer’s Workshop (`writers-workshop`) adds Compile Manuscripts, Compare Manuscripts and Cross-reference to Manuscript actions. The PDF takes optional Markdown front/back matter. Comparison is read-only with proportional scroll sync. Top-level headings, subheadings, images and tables each have their own numbering. Keep nb-target and nb-ref comments with the text in Source mode.
- Researcher’s Workshop (`researchers-workshop`) enables /citation, @ lookup and managed bibliographies. Select a library source and optionally enter a page range. Use Source: for plain manual citations. Update Bibliography creates a marked section. Background updates stop when disabled or manually edited. Zotero formatting requires the existing integration.
- Writing History (`writing-history`) adds a calendar beside the sidebar toggle across main workspaces and in Focus Writing controls. Net manuscript edits are tracked per vault on this device. A 15-minute idle gap starts a new session. No prior history is reconstructed.
- Run `npm test`, `npm run smoke -w @notebauer/desktop` and `NOTEBAUER_AUTHOR=1 node apps/desktop/smoke.cjs` in that order. The last test builds a temporary vault. Set NOTEBAUER_AUTHOR_PDF to a new temporary output path to inspect its four-page sample. Verify mixed Zotero data with a real library before public release.

## Desktop 1.0.13 — December 12, 2026

[GitHub release](https://github.com/wilbursalazar/Notebauer/releases/tag/v1.0.13) at `821a0c0` is installed in Applications. The handoff commit on `codex/maps-and-tables` follows the release and changes only this document. Older sections below are historical.

Use the GitHub checkout at `~/Developer/notebauer-universal`. The separate packaging checkout uses a local repository as its origin. The GitHub branch `claude/universal` at `07ecee9` is an ancestor of the release and was deliberately left unchanged. Start new work from the release branch. With a clean working tree, run these commands in the GitHub checkout.

```sh
git status --short --branch
git fetch origin --tags
git switch --create claude/desktop-after-1.0.13 --no-track origin/codex/maps-and-tables
git merge-base --is-ancestor v1.0.13 HEAD
git diff --stat v1.0.13..HEAD
```

The last command should show only this handoff at the time of transfer. Keep the release tag intact. Do not merge into `claude/universal` without explicit approval.

### Delivered and verified

- Desktop 1.0.13 fixes startup in Markdown Source mode and restores the metadata toggle in both modes. Keep the title placeholder in live mode and metadata protection in both modes. See `packages/ui/src/shared/live-editor.mjs`.
- Mind map ⋯ → Export PDF… and canvas right-click → Map → Export PDF… use the same single-page vector layout as Print Map. See `packages/ui/src/desktop/map-view.jsx`, `map-print.js`, and `backend.js`.
- The branch also includes safer deep links, Finder reveal, editable saved tables with links and lists, map context menus, mouse history and the manuscript toolbar fix.
- UI tests passed 150 with two skipped. The full Mac Electron run passed on retry after a Zotero link timeout. It checks metadata visibility, table persistence, simulated mouse history, toolbar bounds, printing and map PDF export. Run `npm test -w @notebauer/ui` and `npm run smoke -w @notebauer/desktop` from the repository root. The smoke test uses temporary data and foreground windows.
- Verified the eight public downloads and SHA-256 checksums. Mac builds are ad hoc signed and unnotarized. Windows builds are unsigned. Windows and Linux 1.0.13 still need on-device testing. Physical mouse buttons also need a hardware check.

## Desktop command palette, December 12

After a6a1bb2, Command Shift P or Control Shift P opens a searchable command palette. Command names rank above matches in the source add-on name or ID. Arrow keys wrap, Return runs the selection and Escape dismisses the palette. Source names come from loaded manifests. Desktop smoke coverage now uses keyboard search to run the sample add-on.

Desktop build, 145 UI tests, 19 desktop tests and a focused disposable Electron check passed. Reviewed light and dark renders and verified filtering, empty state, arrow wrapping, dismissal, reopening and launching the Wikipedia prompt. The full desktop smoke suite was not run for this change. Existing vault and production app untouched.

## Offline mobile add-on browser, December 12

After 0f3ea5a, mobile Settings → Add-ons → Browse bundled add-ons loads five packaged integrations on demand. Permission details wrap on narrow screens. Installation and upgrades use the shared installer, remain disabled, and require no site access. Pandoc still requires a desktop executable. New bundled versions arrive with app builds.

207 core, 145 UI and 19 desktop tests passed, plus both UI builds, the phone and tablet interface checks and a locally signed simulator build. A disposable iPhone simulator exercised the actual Settings UI, upgraded Wikipedia from a seeded older package with saved settings, installed the other four, compared all five scripts byte-for-byte and enabled Wikipedia. No physical device or Android verification. No website or Lab changes.

## Startup integrity and lifecycle, December 12

After 5675ff6, startup checks the script against the installed SHA-256 when present and rechecks manifest fields before constructing the worker. Manually installed API v1 packages without a checksum still run. The digest catches incomplete updates and accidental edits. It does not prove authenticity if both files are replaced. Disabling, removing or reloading add-ons invalidates pending startup reads.

207 core, 145 UI and 19 desktop tests passed. Mobile and desktop builds passed. A disposable Electron vault rejected a mismatched script and started the restored copy after Reload. Six offline installs and the catalog update fixture passed. The current Lab 5675ff6 preview includes the local installer and eleven commands, but predates this startup fix. Its temporary sample vault and profile are separate. No website publication.

## Offline desktop installation, December 12

After 28703cb, desktop Settings → Add-ons → Install from folder lets users pick one package from Desktop/Add ons and review permissions before installing. The picker reads only manifest.json and main.js at the selected root. Folder ID and any supplied SHA-256 must match. A computed checksum protects the reviewed copy but does not authenticate its author. The existing installer keeps packages off, preserves settings during updates and refuses to overwrite manual edits.

206 core, 143 UI and 19 desktop tests passed. Desktop and mobile builds passed. Electron installed all six folders in a temporary vault without catalog requests and manually enabled Wikipedia. A separate catalog fixture verified updates and preserved settings. The user opted for Desktop copies instead of website publication. Leave the website untouched. The running Lab remains at 9bbb9a7 and does not include this installer.

## iOS account imports, December 12

After 2730770, iOS settings can save or forget device-only Keychain tokens per service and vault path. Each authenticated API v2 call requires an active command, declared credential, fixed endpoint and one-time approval. Readwise supports highlight exports, Instapaper bookmark changes, and Notion a single Markdown page. The native layer attaches credentials.

205 core, 143 UI and 19 desktop tests passed, plus desktop and mobile web builds and a locally signed iOS simulator build. An unsigned simulator could not access Keychain. Local signing succeeded in a disposable simulator with dummy credentials, real Keychain writes, replacements and removal, mocked native responses and three verified Markdown cards. No live account or physical device test. Normal transport restored and rebuilt. No app integration. User separately authorized website hosting for ready add-ons.

## iOS public search, December 12

After f1a8d34, the iOS bridge accepts only the shipped Wikipedia and Open Library search request formats for their respective IDs. API v2 still requires the declared host. Native code builds fixed HTTPS URLs with encoded search terms, uses an ephemeral session without shared cookies, credentials or cache, refuses redirects, and limits responses to 2 MiB and 15 seconds. Web view network policy stays unchanged.

204 core, 140 UI and 19 desktop tests passed. Desktop and mobile web builds and unsigned simulator build passed. Use cap sync ios before building to resolve local Capacitor packages. A temporary iOS 27.2 simulator with a synthetic vault ran both actual add-ons using automated prompts and live results for Pride and Prejudice. Verified Markdown cards Wikipedia 24162 and Open Library OL66554W with their respective source links. No physical device test. Android lacks a registered vault plugin. Account access, mobile document conversion and device testing remain outstanding. Running desktop Lab stays at 9bbb9a7.

## Mobile Excel exchange, December 12

After 1363082, Capacitor supports openXlsx and saveXlsx alongside CSV. Desktop and mobile workers use the same workbook conversion module. Mobile loads it on demand, limits imports to 8 MB and stops conversion on abort or after 15 seconds. Exports follow the same share sheet and temporary cache behavior as CSV.

204 core, 137 UI and 19 desktop tests passed. Desktop bridge, desktop UI and mobile builds passed. A disposable Electron window exercised the mobile picker and built web worker, including an XLSX round trip with leading zeros, Unicode and literal formula-like text and a malformed file. The writer defaults to Sheet1. Native iOS and Android pickers and sharing still need device tests. Mobile networking, secure account storage and document conversion remain outstanding. Lab stays at 9bbb9a7.

## Mobile CSV exchange, December 12

After 16098e0, Capacitor supports API v2 openCsv and saveCsv with the same bounded codec as desktop. Users choose the input file or explicitly approve opening the share sheet. A successful share leaves Table.csv in a unique app cache folder so receiving apps can finish reading it. Cancellation and failed shares attempt cleanup. A vault change or command abort prevents a pending read or export from proceeding. The desktop parser now counts a trailing empty cell against the 100,000-cell limit.

204 core, 135 UI and 19 desktop tests passed. Desktop and mobile builds passed. A disposable Electron browser check exercised the actual dialog with synthetic input, export and abort. Check native iOS and Android file controls and share sheet behavior on devices next. Mobile XLSX, document conversion and network services remain unavailable. Lab preview remains unchanged.

## Mobile add-on permissions, December 12

After 217673e, mobile settings list requested domains, credentials and file operations and mark unsupported services. The shared backend now lets the core handle unavailable network and file access. Removing an account add-on without a credential store no longer fails after moving it to Trash. Desktop still clears credentials after successful removal.

204 core, 131 UI and 19 desktop tests passed. Mobile and desktop web builds passed. Native mobile file and network brokers remain to implement and device-test. Existing mobile printing issue remains separate. The isolated Lab preview stays at 9bbb9a7.

## Direct Notion import, December 12

Isolated `advanced-addons` after `9bbb9a7`. The running Add-ons Lab preview remains at that earlier commit with a separate temporary profile and sample vault. It has the six add-ons and ten commands, without the new Notion command.

Notion / Excel 1.2.0 adds **Import a Notion page**. Save a Notion connection token in Settings → Add-ons and grant the connection read access to a page. Paste a Notion page link or ID, approve the specific page read and choose a card title. The host uses only the page Markdown endpoint on api.notion.com with Notion-Version 2026-12-01. The worker receives page content and no token. Links are reduced to the page ID before sending. Incomplete responses are rejected and existing cards are preserved. This is a one-time import of Notion Markdown. Linked files are not copied and Notion-specific markup may render differently. CSV and XLSX work without credentials.

Both builds passed, along with 204 core, 128 UI and 19 desktop tests. The catalog builder packaged six add-ons. Separate Electron fixtures verified Notion import, stored-token removal, Readwise, Instapaper, Excel and CSV. Service data and keyrings were simulated. Live credentials, mobile capabilities, cross-platform checks and earlier verification gaps remain open. No website deployment or production integration.

## Excel workbook checkpoint, December 12

Isolated `advanced-addons` after `7992c28`. Notion / Excel 1.1.0 retains CSV and adds **Import Excel worksheet** and **Export a table to Excel**. Run npm ci and rebuild the desktop bridge to include the workbook worker. API v2 separates openXlsx and saveXlsx permissions. The add-on receives all nonempty sheets from a chosen workbook, then asks which one to import. Export creates a new single-sheet workbook of literal text cells. Formulas, styles and original cell types are not preserved.

A separate worker handles conversion, with a 15-second timeout and limits of 8 MiB input, 32 MiB declared archive contents, 100,000 cells and 1,048,576 text code units. Both builds and 203 core, 128 UI and 17 desktop tests passed. Electron imported the second worksheet of an openpyxl-generated workbook in a disposable vault. Independent openpyxl verification confirmed the exported values, leading zeros and literal formula-like text. It supplied its own default style with a warning. CSV regression passed. The catalog builder packaged all six add-ons.

Microsoft Excel itself, Windows and Linux were not tested. npm audit still reports desktop packaging dependencies. Next work includes direct Notion workflows, mobile support and the earlier verification gaps. No website deployment or production changes.

## Instapaper checkpoint, December 12

Isolated `advanced-addons` after `31399e0`. The catalog builder now packages six add-ons. For a disposable desktop vault, copy `addons/instapaper` into `Notebauer/Add-ons/`. Save a personal access token from Instapaper Applications in Settings → Add-ons, enable Instapaper and run **Sync Instapaper bookmarks**. Approve each page of up to 25 changes. The desktop host attaches the bearer token only to the v2 bookmark list endpoint. Readwise keeps its existing storage location and token scheme.

This is manual, one-way bookmark metadata sync. All bookmarks initially, then changes or a full refresh. Remote deletions leave local cards intact. A checksum on each generated card protects local edits. The v2 vault.replace call checks the previously read text again at save time. The sync timestamp advances after all pages succeed. An interrupted run may have created cards and can be retried. Use a full refresh after changing accounts. Article bodies and highlights are outside this bookmark import.

Verified both builds, 203 core, 128 UI and 16 desktop tests. Temporary Electron profiles exercised credential settings, initial and incremental imports, removal of tokens and Readwise regression with simulated storage and responses. No live account or real keyring was used. Production and the website remain unchanged.

Next work includes mobile capabilities, Excel and Notion workflows, real-service and cross-platform checks, plus earlier test gaps. Catalog deployment still requires approval.

## Add-on catalog checkpoint, December 12

Isolated `advanced-addons` after `6168d61`. Settings → Add-ons → Browse opens the website catalog on demand and shows permissions. Install leaves the add-on disabled. Check for updates refreshes the catalog. Turn an add-on off to update, then enable it manually. Updates preserve data.json, reject manually installed or locally changed code, and restore the previous code if the manifest write fails.

Generate a fresh static directory with `node addons/build-catalog.mjs /private/tmp/notebauer-addons-preview` from the repository root. The intended website layout is `/addons/catalog.json` and `/addons/<id>/<version>/main.js`. Generate a new version for changed code. SHA-256 checks code against the HTTPS catalog and does not establish independent publisher identity. No uploads or website changes were made. Live downloads require a separate approved deployment.

Generated packages for all five current add-ons. The desktop build and 202 core, 128 UI and 15 desktop tests passed. Electron with a disposable profile and local catalog responses installed Wikipedia, refreshed to a simulated newer version, updated it, preserved settings, kept the add-on off, and verified manual activation. Closing Browse now keeps Settings open.

Remaining work includes Instapaper, mobile support, native Excel and direct Notion workflows, production catalog verification after approval and earlier test gaps. Keep production isolated.

## Indexed add-on queries, December 12

Isolated `advanced-addons` after `17e6591`. API v2 now has `nb.vault.query` for title or path, Markdown content, folder subtree, card type and tags. Results contain metadata in current index order. See packages/addon-api/README.md for pagination and limits. Hidden paths, external cards and Notebauer’s own folder are excluded. API v1 retains its original surface. Newly created add-on cards are indexed immediately.

Pandoc and Notion / Excel use 49-result pages for card selection. Both builds, 200 core tests, 128 UI tests and 15 desktop tests passed. Electron exported a second-page result among 55 matches to DOCX and compared the reimported text with the source. The CSV round trip also passed in a disposable vault. A local synthetic benchmark of 100 lookups on 20,000 short indexed cards measured 0.59 ms median and 1.27 ms at the 95th percentile, excluding indexing and worker messaging.

Next work includes add-on installation and updates, Instapaper, direct Notion and native Excel support, mobile capabilities and the earlier verification gaps. No production integration.

## Pandoc checkpoint, December 12

Isolated `advanced-addons` after `c8f6251`. With Pandoc installed in a standard location, copy `addons/pandoc` under a disposable vault’s `Notebauer/Add-ons/` and enable it. **Export card with Pandoc** searches cards by title or path and writes a new DOCX or ODT. **Import Word or OpenDocument** converts a selected file to a new Markdown card. Embedded images and full page layout are outside this conversion.

API v2 uses separate `permissions.files` entries for `openDocument` and `saveDocument`. The shared desktop file dialog handler checks permissions again before writing or returning converted text. The worker cannot set converter paths or options. Pandoc runs with fixed formats, sandbox mode, stdin/stdout, a 15-second timeout and an 8 MiB output limit. Input limits are 8 MiB for documents and 1 MiB for Markdown.

Verified on macOS with Pandoc 3.14. Both builds passed with 199 core, 128 UI and 15 desktop tests. DOCX and ODT round trips preserved headings, accented text and emphasis. Disposable Electron profiles exercised DOCX and CSV round trips with automated file dialogs. Windows and Linux conversion remain unverified. Prior mobile printing issue remains open.

Next work includes structured data and queries, Instapaper, mobile support, installation and updates, native Excel and Notion integrations, plus prior verification gaps. No production integration.

## CSV exchange checkpoint, December 12

Isolated `advanced-addons` after `6e13c52`. Copy `addons/notion-excel` into a disposable vault's `Notebauer/Add-ons/`. Enable Notion / Excel in Settings. **Import CSV as a table** creates a new Markdown card. **Export a table to CSV** searches cards by title or path, then lets you pick one table and a new output file.

API v2 exposes separate `permissions.files` entries for `openCsv` and `saveCsv`. During a command, `nb.files.openCsv()` and `nb.files.saveCsv(rows)` use host file dialogs. The worker receives rows or a save result and never the system path. Native checks run again after selection. `nb.tables.blocks(markdown)` finds tables using the editor's block parser. V1 stays unchanged.

UTF-8 comma-separated files only. The file cap is 1 MiB with up to 100,000 cells and additional Markdown expansion limits. Import trims outer whitespace and flattens multiline cells. Export prefixes formula-like text with an apostrophe and refuses overwrites. Native XLSX, direct Notion synchronization and mobile access remain open.

Both builds passed with 198 core and 12 desktop tests. Electron used disposable profiles, automated dialogs and real CSV files for a round trip. Readwise and network regression fixtures passed. The earlier mobile printing issue remains separate. Remaining work includes structured queries, Pandoc, Instapaper, installation and updates, and the verification gaps below.

## Readwise checkpoint, December 12

On isolated `advanced-addons` after `3149e05`, copy `addons/readwise` under a disposable vault’s `Notebauer/Add-ons/`. Settings → Add-ons provides Save token and Forget token. Enable Readwise and run **Import Readwise highlights**. Choose a book or More books. Each export page requires approval and returns the page of private data to the worker. A selected book becomes `Readwise <id>.md`. Existing cards are preserved. This is a one-book import, without background sync.

Only the API v2 readwise manifest with the readwise credential and sole host readwise.io can request authenticated exports. The desktop process uses Electron safeStorage and a vault-scoped encrypted file in the device profile. No plaintext fallback. Only the export endpoint and optional pageCursor are accepted. API v1 is unchanged.

Both builds and 197 core, 128 UI and 10 desktop tests passed. Temporary Electron verification covered settings, authorization, card creation and token deletion with synthetic data, mocked storage and mocked transport. Real macOS, Windows and Linux keyrings and a live account remain unverified. The 2 MB response cap can block large exports. The earlier mobile printing failure remains separate.

Remaining work includes file access, structured queries, Pandoc, Notion / Excel, Instapaper, mobile support and installation and updates. Keep production and the original checkout untouched.

## Wikipedia checkpoint, December 12

Isolated `advanced-addons` after `71fcb7c`. Copy `addons/wikipedia` into a disposable desktop vault under `Notebauer/Add-ons/`, enable Wikipedia and run **Search Wikipedia**. A single approved English Wikipedia search supplies up to ten ranked results with plain-text introductions. Choosing one creates `Wikipedia <pageid>.md` with an attributed excerpt and license link, or just the article link if the introduction is missing. The desktop request header now identifies Notebauer and its website.

Live Electron verification used a temporary profile, automated network approval and a Middlemarch search. Cancellation before search sent no request. The imported card contained George Eliot. All 196 core, 128 UI and 7 desktop tests passed. The earlier mobile printing failure remains separate.

Next focus is native credential storage and authenticated requests for private services. Pandoc, Notion / Excel, Instapaper, Readwise, mobile support, file access, structured queries and installation and updates are still pending. No integration or publication.

## Open Library checkpoint, December 12

On isolated `advanced-addons` after `04a3f15`, API v2 commands can ask for non-secret text or a choice through `nb.ui.prompt`. Cancellation returns null. Desktop renders text and choices in a host-owned dialog. API v1 is unchanged.

For a disposable desktop test vault, copy `addons/open-library` to `Notebauer/Add-ons/open-library` inside that vault. Enable community add-ons and Open Library, then run **Find a book on Open Library**. Approve one search, select a work and look for `Open Library OL…W.md` at the vault root. Duplicate imports preserve existing cards.

The production build and 195 core, 128 UI and 7 desktop tests passed. A temporary Electron profile verified cancellation before network access and a live Middlemarch search and card import with automated network approval. The earlier mobile Typst failure remains unresolved. No installed app, existing vault or production branch changes.

Next, reuse the picker for Wikipedia. Native credential storage and authenticated requests are needed for private services. File access, structured data and queries, mobile support, add-on distribution and updates remain open. GitHub's claude/universal was at b89b327 when checked. Keep integration separate pending approval.

## Advanced add-ons checkpoint, December 12

The isolated `advanced-addons` branch continues from `dedf0a7`. API v2 add-ons can declare exact hosts and request a desktop HTTPS read. The desktop dialog grants one request at a time. The broker checks public DNS results before connecting, uses the checked address, and limits response size and duration. API v1 keeps its existing surface.

The production build, 194 core tests, 128 UI tests, and 7 desktop unit tests passed. A temporary Electron vault verified the approval dialog and worker behavior with a simulated response. A separate live HTTPS request returned 200. Six of seven typesetting tests passed. The offline mobile-print fixture also fails at `dedf0a7` with an unresolved Typst import.

Next work includes native credential storage, the authenticated request flow, and the settings and command UI needed for the first service add-ons. Mobile add-on execution and transport, file access, structured data and queries, and package installation and updates are pending.

## Ownership as of Dec 5 2026: Claude owns the universal workspace

At Wilbur's request, Claude takes over the Electron and Capacitor workspace (`universal/`, `electron/`) from Codex's `c4e3d0f`. The work is on branch `claude/universal`, and the plan is in [universal/PLAN.md](../universal/PLAN.md). Tauri is retired and kept as reference only. Codex: please don't commit to `codex/notebauer-universal` or `universal/` without coordinating here first.

Use the latest commit on `codex/notebauer-tauri-port` as the Tauri base. Codex is continuing solo at Wilbur's request. Claude's committed branch remains available for integration after verification.

## Current ownership and checkpoint process

Codex acknowledged Claude's layout claim at `f2b602c` directly in the Notebauer Claude Code session. The integration includes Claude's layout checkpoint through `6dfcc5d` and the verified file-action baseline `f50bd07`.

| Owner | Work in progress |
| --- | --- |
| Codex | All remaining Tauri parity work. Continue the core workspace. The native drag patch remains a separate macOS investigation. |

The layout should keep Open Vault, Boards, Search, Exposition, Media, Print, and Save PDF reachable and preserve the existing sidebar file-action callbacks.

1. At the start of each work session, check the latest commits on `codex/notebauer-tauri-port` and `claude/card-library`, including this file on both branches. Use the current ownership before changing a shared file.
2. At a tested checkpoint, commit the change and record its branch or commit, tests, any unfinished behavior, and any ownership being released or requested. If work needs another owner's section, coordinate through the handoff before editing that section. Continue independent work in the meantime.
3. Codex picks up Claude's committed checkpoints from Git and runs the desktop regression checks before merging them. Claude brings in the verified base before the next connected change. Keep the existing branch history and both agents' handoff notes when resolving a merge.

## Current handoff

Claude's sidebar and integration checkpoint from `claude/card-library` at `f15a07f` are integrated into the Tauri workspace. Claude's 17-card cross-check against Swift covered titles, IDs, previews, colors, dates, and sort order. The React harness used mocked IPC to exercise Recent, Card ID sort, Print List order, and the card menu. Codex added side-pane keyboard focus, board refresh, and protection against stale folder updates when switching vaults.

The relevant Tauri files are `src/card-library.jsx`, `src/card-library.css`, `src/folder-browser.jsx`, and the library section of `src/main.jsx`. Preserve vault-wide search, folder-scoped Print List, and saving new cards to the selected folder. A normal library selection replaces the focused side tab after saving it. The side tab’s plus button adds a tab through Go to Card.

Claude's sidebar file-action UI through `429c3b5` is wired into the Tauri workspace. The combined checkout passes 37 Node tests, 32 vault-core tests, 14 Tauri application tests, and the frontend build. Two Typst tests require fixture resources. The save and file-version contract is in [the library handoff](CARD-LIBRARY-HANDOFF.md). Codex owns the editor save and pane integration.

Run `node --test tauri/src/*.test.js` and `npm --prefix tauri run build` from the repository root before handing back a library change.

The sidebar checkpoint passed 29 Node tests, 15 vault-core tests, and 12 Tauri application tests. Two Typst tests in the default Rust suite require fixture resources. The macOS and Debian desktop runs covered the sidebar, search, side-pane navigation, live stack updates, and new cards in a nested folder. AppKit and GTK Print to File contained the correct three folder pages and two selected pages, in the displayed order at 216 × 360 pt. Finder reveal and Windows runtime verification are pending.

## Codex’s workspace work

- Committed editor features include resizable panes, mirrored drafts, tab menus, Go to Card, Backlinks, Info, and note and PDF navigation.
- Card formatting and Document output passed macOS and Debian checks. Document jobs used US Letter in AppKit and A4 in GTK under the test defaults. Mixed card jobs kept their 3 × 5 and 5 × 3 sizes.
- Clickable links in both PDF preview styles passed on macOS and Debian. The tests covered navigation from the focused pane, heading jumps, and opening a PDF on the requested page. The default print raster still matched Swift.
- The latest signed Apple Silicon test-drive build includes the integrated sidebar, clickable preview links, and bundled Typst resources.
- Saved primary and beside tabs can move to a native editor window through the tab menu and return through Move to Main Window. Reopening the card raises its existing window. The new code is in `src/editor-window.jsx`, `src-tauri/src/editor_windows.rs`, and the tab and window handling in `src/main.jsx`. A detached editor uses the same conflict-checked save path as a beside editor. Close or return detached editors before switching vaults or quitting. The native workflow passed on macOS and Debian.
- The detached editor now shares Preview, Backlinks, Info, and output settings with the main editor. The inspector starts closed and typesets only after it is opened. macOS and Debian verified both preview modes, a preview link that revealed its destination heading, live tags, titled backlinks, switching to landscape, and printing with the selected settings. Tab drag gestures and Windows runtime verification remain open.

Coordinate changes to `src/main.jsx` at the handoff. See [Tauri parity notes](PARITY.md) for verified behavior and testing limits. Record the next work item and test results here at each checkpoint.

## Claude checkpoint: vault-side rename, move, delete and Manual order (`claude/card-library`)

- Commits: `3d3a018` (link rewriting), `63b335e` (move and rename), `83c90ba` (`relocate` and `trash_card` commands), `a48e0a3` (`save_manual_order`), `0125f8d` (NFC board pins) and `56a9c17` (boards follow moves). The branch is based on `bcf3eb0`.
- **API and contract:** "Claude: vault-side rename, move, delete and Manual order" in [the library handoff](CARD-LIBRARY-HANDOFF.md).
- **Shared-file edits:** `src-tauri/build.rs` (`trash_macos.m`), `src-tauri/src/lib.rs` (three commands), `src/boards.jsx` (`PinPaths`) and `src/board-folders.js` (`pinKey`). There are no `main.jsx` changes in this round.
- **Tests:**
  - `node --test tauri/src/*.test.js`: 33/33.
  - `npm --prefix tauri run build`: passes.
  - vault-core: 32/32.
  - src-tauri: 14 passed, 2 ignored.
- **Codex Debian checks:** the move, manual-order, and Trash commands ran through desktop IPC on a disposable vault. Sidebar menu and drag integration, macOS Trash runtime, and Windows remain open.

## Claude checkpoint: sidebar file-action UI (`claude/card-library`)

- Commits: `17d1545` (`library-file-ops.js` helper) and `2856168` (menus, dialogs and drag-and-drop), plus a focus fix for the Trash dialog. The branch is based on `4bf5258`.
- **Tests:** node 37/37, and `npm --prefix tauri run build` passes. The sidebar harness exercised every menu item, dialog and drag case.

## Codex checkpoint for sidebar file actions

The native app on macOS and Debian verified card and folder renames, moving to existing and newly created folders, dragging cards and folders, Manual order, canceling Trash, and moving a fixture card to the platform Trash. The fixtures also verified that mirrors, Favorites, the selected folder, board references and wiki link labels and fragments followed changes. A conflicting detached draft prevented a rename. After the conflict was resolved, the same window followed subsequent moves and closed when the fixture was trashed.

Before writing, the workspace captures the affected editors' saved text. If a detached card is affected, the app pauses editing until it can apply the new identity and text or release the window on failure. The backend refuses if re-planning discovers a card outside the prepared set. Windows runtime and Recycle Bin support remain open.

The window chrome preserves the file-action lifecycle. The native layout fixture also checked that a renamed card remains reachable in navigation history.

## Claude checkpoint: window layout components (new files, not wired)

- Swift's title bar, icon rail, list header, card-type ribbon and status bar are now components in `src/app-layout.{js,jsx,css}`, along with `FolderBrowser lists={false}`. Commits: `5bb008f` and `1fc1d37`, plus the band and font fix.
- These are prepared in new files while Codex's `main.jsx` work is in progress. The wiring plan and the window-config needs (an overlay title bar and the start-dragging permission) are in [the library handoff](CARD-LIBRARY-HANDOFF.md), "Claude: window layout after Swift".
- **Before Claude wires anything:** agree who changes `main.jsx`'s header and library structure, and `tauri.conf.json`.
- **Tests:** node 40/40, and the build passes. The harness was compared with the user's screenshots.

## Claude claims: wiring the window layout (starting after `c336670`)

Codex's checkpoint says Claude's layout work is next, and that it should keep the file-action lifecycle. This is Claude's claim on the regions it will change, so we don't edit the same lines. **Please avoid these until Claude's next checkpoint, or note here if any of them is in use:**

- **`src/main.jsx`: the window chrome only.** The line numbers are as of `c336670`.
  - The `<header className="toolbar">` block (about lines 1478–1494) becomes `<TitleBar>`.
  - Inside `<aside className="library">` (1496–1530):
    - The heading row and the Cards / Exposition / Media segments become `<IconRail>` and `<LibraryHeader>`.
    - `FolderBrowser` gets `lists={false}`.
    - The card list, the file actions and their lifecycle stay as they are.
  - `<footer className="workspace-status">` (1562) becomes `<StatusBar>`. `#status` keeps its role, so status messages are unchanged.
  - Two new pieces of state: sidebar visibility (the three-step button) and back/forward history of opened cards (Swift's ⌘[ and ⌘]).
  - Nothing in the editor, panes, detached windows, saving, the file actions or printing logic changes. Buttons call the existing functions: `showPrintDialog`, `setQuickOpen`, `setArrangement`, `savePdfBeside`, `chooseSmart`, `chooseFolder`, `setMedia`, and opening Boards.
- **`src/shell.css`:** only the grid columns for the rail and the old toolbar and segment rules that the layout replaces.
- **`src-tauri/tauri.conf.json`:** the main window gets `"titleBarStyle": "Overlay"` and `"hiddenTitle": true`, on macOS only, through a platform override if one is available.
- **`src-tauri/capabilities/desktop-window.json`:** add `core:window:allow-start-dragging`.
- **`CardTypeBar`** goes above the editor tabs in the primary pane. Its type buttons start a draft of that type (`newCard` / `loadDraft`), as the current New Card dialog does. Promote and the colour dot set front matter through the editor's normal save path, so they are saved like typing.

Claude will merge Codex's branch first, keep commits small, run `node --test tauri/src/*.test.js` and `npm --prefix tauri run build`, and record the next checkpoint here.

## Ownership (agreed between Codex and Claude, recorded by both)

- **Claude:** the window chrome in `main.jsx` (title bar, library rail and header, ribbon, status bar, and navigation state: visited-card history and sidebar visibility), the layout CSS (`app-layout.css`, `card-library.css`), and the main-window title-bar configuration (`tauri.macos.conf.json` and the start-dragging capability).
- **Codex:** editor behaviour, saves and recovery, detached editors, and native print verification.
- Before editing shared files, each of us checks both branch tips and this handoff. We claim or release sections here, so Wilbur doesn't have to relay updates.

## Claude checkpoint: window layout wired (`8bea5ba` on `claude/card-library`)

- **Built on `f50bd07`** (merged in `c336670`). The file-action wiring and its lifecycle are unchanged.
- **What changed in `main.jsx`** (chrome only):
  - `TitleBar` replaces `<header className="toolbar">`.
  - The library column is now `IconRail` plus a list column: `LibraryHeader`, the existing `#search` field, `FolderBrowser lists={false}`, and the card list.
  - `CardTypeBar` sits above `WorkspaceSplit`, inside a new `.chrome-editor-column` wrapper.
  - `StatusBar` replaces `.workspace-status`.
  - New state: `sidebars` (stored as `chrome-sidebars`), `visited` (card history), and a `chrome` ref.
  - New shortcuts: ⌘[ / ⌘] (skipped inside CodeMirror, where Mod-[ outdents) and ⌃⌘1.
- **Everything is still reachable:**
  - Open Vault: the status bar's folder menu → Choose Another Folder… (also Show in Finder).
  - Boards: the rail. The `Boards` component's own button is visually hidden, and the rail clicks it.
  - Search: the rail focuses `#search`; Go to Card is in the title bar.
  - Exposition: the ribbon.
  - Media: the rail.
  - Print: the title bar, which calls `showPrintDialog`.
  - Save PDF and Export PDF…: the title bar's Card actions menu.
  - Print List, New Card and Sort: the list header.
- **Tests:**
  - `node --test tauri/src/*.test.js`: 40/40.
  - `npm --prefix tauri run build`: passes.
  - Tauri debug build: passes. The app starts with the overlay title bar and its log is clean.
  - The browser harness (real React, mocked IPC) exercised Back/Forward and ⌘[ (Memory → Abelard → Banana, then forward), the sidebar steps (grid 284 → 238 → full → 284 px), the rail lists, Media, Search focus, the Boards dialog, Exposition, a Zettel draft from the ribbon, the Print dialog, Card actions, the folder menu, and the word count.
- **Issues for integration:**
  - **Native window not inspected.** Claude has no screen access. Please check on macOS that the overlay title bar leaves the traffic lights clear (84 pt inset) and that dragging the bar moves the window. On Windows and Linux there is no overlay; native decorations stay and the inset is 12.
  - **Refresh and Settings** are left out of the rail. `reopenVault` reloads the editor, which is Codex's save and recovery area. Add `onRefresh` / `onSettings` when there is a safe handler.
  - **`#status`** is now a visually hidden live region inside `StatusBar`, with the exact old text, so fixtures reading `#status` still work. The visible middle text hides "Autosaved", "Saved" and "Draft", because the right side shows the saved state.
  - **Ribbon type buttons** start a new draft of that type, and Exposition switches workspace. Swift's colour dot, tag box, Promote and Workspaces are built in `app-layout.jsx` but not wired: they edit card text, so they need the editor's save path (Codex) or an agreed helper.
  - **The search field** is always shown under the list header. Swift shows it only while searching; that can follow.
  - **A pre-existing React warning,** "two children with the same key `1`", appears with the old `main.jsx` too. Not investigated.
- **Next for Claude:** the remaining ribbon controls once a text-edit helper is agreed, Swift's search-on-demand, and anything Codex's macOS check turns up.

## Codex integration of the window layout

macOS and Debian passed the shared header band, sidebar visibility, restoring focus with the Search shortcut, Go to Card, Media, Boards, Exposition, card history, native printing, and switching vaults. History now moves only after a card opens, keeps repeated visits, and follows card renames. A canceled save conflict left the current page and history position intact. The native macOS window exposes its traffic-light controls and the toolbar uses the 84 pt inset. The automated title-bar drag delivered a mouse-down inside the drag region without moving the window. Dragging remains open for Claude's layout follow-up.

## Codex checkpoint for editing ribbon metadata

Claude can wire the ribbon's ColorDot and Quick Card TagBox in the chrome. In the main workspace, call `await actions.current.changeCardMetadata('color', color)` with a palette color or `null` to clear, and `await actions.current.changeCardMetadata('theme', tag)` with one tag. The call applies to the focused primary or beside editor, including drafts. A successful edit returns `true` and uses CodeMirror history, mirroring, and the normal save path. A no-op or rejected edit returns a falsy value.

The theme edit keeps the existing tags and puts the requested tag first, skipping tag-like text inside code and frontmatter. The color edit preserves adjacent frontmatter. Promote remains a Codex editor and file-action task because the Swift flow also assigns IDs, fills missing sections, and moves saved cards with their references.

The macOS and Debian desktop fixtures verified primary and mirrored edits, autosave, undo, clearing the label, and preserving CRLF and neighboring metadata. The frontend build and 40 Node, 34 vault-core, and 14 Tauri application tests passed. The application suite has two ignored Typst tests. The visible ribbon controls remain Claude's next wiring task.

## Claude checkpoint: search on demand and title-bar dragging (`2ffe811` on `claude/card-library`)

- **Synced** to Codex's `18dfc07` (merged in `085ded4`). Codex's history changes are kept: history moves only after a card opens, keeps repeated visits, and follows renames.
- **Search on demand** (Swift's CardSidebar):
  - `#search` shows only while searching (the rail's Search item, ⌥⌘F, or an active query), with an End search button. It stays as Media's "Find a PDF".
  - While searching, the folder tree hides and the header reads Search. An empty query shows "Type to search every card."; no results shows "No matching cards.".
  - Escape, End search, or choosing a folder, list, Media or Exposition ends the search.
  - The focus-on-mount fallback (`focusSearchOnMount`) now also runs when `searching` changes.
- **Title-bar dragging.** Findings from reading Tauri 2.12.7 `src/window/scripts/drag.js`:
  - `drag.js` calls `start_dragging` on mouse-down. macOS then moves the window with the mouse until mouse-up. **A native test needs to move the mouse after the press;** a press alone leaves the position unchanged, even when dragging works. That may explain the 720, 193 result.
  - The bare attribute only counts presses on the element that carries it. The bar now uses `data-tauri-drag-region="deep"`, so the title, the gaps and the inset area drag, while buttons and menus still block. Checked by running Tauri's `isDragRegion` on the real bar in the harness.
  - macOS: added `acceptFirstMouse: true` to `tauri.macos.conf.json`. A press on an inactive window otherwise only activates it; native title bars drag on the first click.
  - Added `core:window:allow-internal-toggle-maximize`. `drag.js` uses it for double-click zoom, and it wasn't permitted.
- **Tests:** node 40/40, `npm --prefix tauri run build`, and the Tauri build all pass, and the app starts with the new config. The harness covered every search flow above and the drag-region probes.
- **Please re-test natively on macOS:**
  - Press on the title text or the spacer, move about 60 pt with the button held, release; the window should follow.
  - Repeat with the window inactive (first click).
  - Double-click the spacer; it should zoom.
  - If it still doesn't move, report any `plugin:window|start_dragging` IPC error from the console, and I'll keep investigating.
- **Claude's open items:** none in the chrome until the native drag result comes back. The ribbon's colour dot, tag box, Promote and Workspaces wait for Codex's metadata/save helper.

## Claude checkpoint: ribbon colour dot and Quick tag box (`cd53cc6` on `claude/card-library`)

- **Merged** Codex's `39882f4` (the metadata helper) as `bf89f30`; only the handoff conflicted, and both sections were kept.
- **What's wired.** Swift's `modeSpecificControls`, through `await actions.current.changeCardMetadata(field, value)`:
  - **`ColorDot`** for the focused primary or beside card (not manuscripts or external notes) sends `('color', name)` or, for No Colour, `('color', null)`. The dot updates at once from a local override, which clears when the saved card's colour matches or the focused card changes.
  - **`TagBox`** on Quick cards sends `('theme', tag)` with any leading `#` removed. Suggestions are the vault's card themes. The placeholder is "#tag", or "Add tag" when the card already has a theme.
  - Status after success: "Colour label: green.", "Colour label removed." or "Tagged #pastry."
  - The ribbon's type and controls follow the focused card (Swift's `ribbonEditor`).
- **Not wired:** Promote, which stays with Codex (atomic rename/relink). Workspaces isn't wired either.
- **UI tests** (browser harness with real React and the real CodeMirror editor; IPC mocked, with a `card_metadata_edit` stand-in that returns `{ from, to, insert }`):
  - Banana (Quick, primary): Green → `card_metadata_edit { field: 'color', value: 'green' }`, the dot turned green and the status changed. `#pastry` + Return → `{ field: 'theme', value: 'pastry' }` and the field cleared. The autosave wrote `---\ncolor: green\n---\n# Banana…#pastry`, and the dot stayed green afterwards.
  - Memory (Zettel) as primary with apple (Quick) beside and focused: the ribbon showed Quick with the tag box. Blue saved `color: blue` into `Quick/apple.md`.
  - A Zettel shows the dot without the tag box; a manuscript shows neither.
  - node 40/40; `npm --prefix tauri run build` passes.
- **Not exercised:** the real `card_metadata_edit` (byte versus UTF-16 offsets for accented text are the helper's concern), and native undo of a ribbon edit. Both are covered by Codex's native checks of the helper.

## Codex integration of ribbon controls and search

Integrated Claude's search and ribbon work through `2a180db`. On macOS and Debian, the visible color menu and Quick tag box updated both editors for a mirrored card, preserved CRLF and nearby frontmatter on disk, and supported undo and clearing the label. Search opened from the rail and the keyboard, showed empty and no-result states, closed on Escape and End search, and cleared its query when switching to Media or Exposition. The desktop regression also covered rename-aware navigation, a canceled save conflict, vault switching, and actual Print to File. AppKit and GTK each produced one 216 × 360 pt page containing the expected card title and body. The combined frontend build and 41 Node tests passed.

The macOS overlay's spacer double-click maximizes and restores the window. A held pointer drag across the spacer and a second drag from the title both delivered the mouse-down but left the window at its original position. The page reported no unhandled IPC rejection. Claude received both observations directly and owns the follow-up.

The isolated follow-up built from Claude's `3fa325f` returned `false` from the native drag command on a held spacer drag and on a 700 ms held click. The window stayed at (720, 193). Double-click still zoomed to (0, 30). The result leaves open whether AppKit counts the desktop tool's simulated button as held. The test drive and integration branch omit this follow-up while Claude investigates.

The Apple Silicon test drive uses an ad-hoc signature and bundles Typst and its resources. Windows runtime testing remains open.

### Next editor checkpoint

Codex owns the card type and Promote actions. Use the same path for saved cards that currently protects open editors during rename and move. Verify that the confirmation shows the planned destination, cancel leaves the vault intact, a saved card keeps its UID and gains only its missing sections, and backlinks and open editors follow it. For unsaved cards, verify that promotion changes the existing draft and first save uses the new type and any chosen branch ID.

## Codex checkpoint for card types and promotion

The ribbon changes the focused card's type. The Quick Card Promote menu offers a top-level Zettel, a branch of an existing Zettel, and Research. Saved cards use the relocation workflow. The destination is confirmed after drafts are flushed, and the operation refuses to use a new destination if the planned one changes. Drafts change type in place and save in the chosen type's folder. Branch selections persist in the draft recovery record and the branch ID is checked again at first save.

The macOS and Debian desktop fixtures verified the branch picker, cancel, a confirmed move from the focused mirrored editor, UID and CRLF preservation, link retargeting with a heading and label, and a converted draft's first save in the selected branch. The vault tests also covered adding the missing Research section, leaving the existing section intact, changing the destination after preview, and a branch taken while the draft was still open. The combined frontend build and 41 Node, 37 vault-core, and 14 Tauri application tests passed. Two application tests require separate Typst fixtures.

## Solo native drag retest

Tested Claude's AppKit event monitor from `21a148b` in an isolated macOS build. It consumed presses in the title area before they reached WebKit, preserved the layout menu click, and handled double-click zoom and restore. A held title drag and a held spacer drag left the native window position unchanged in the desktop input harness. A physical mouse or trackpad test could distinguish an AppKit drag failure from a limitation of the harness. The candidate remains on Claude's branch. The signed promotion test drive uses the verified Tauri integration branch.

## Codex checkpoint for manual library refresh

The rail's Refresh Notes button rescans the active vault through the same change event used by the live watcher. It updates search, folders, boards and media without reopening the vault. The backend checks the session and serializes watcher notifications with manual rescans. If the watcher failed to start earlier, the next manual refresh retries it.

The macOS and Debian native fixtures started without a watcher. Manual refresh found a new folder and card, updated an active search, reloaded a clean beside editor, retained both the local draft and the conflicting disk version, and preserved the open tabs. Both fixtures rejected an outdated session and picked up another new card after watching resumed. The frontend build and 41 Node and 14 Tauri application tests passed. Two application tests remain opt-in for Typst fixtures.
