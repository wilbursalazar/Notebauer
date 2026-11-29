# Notebauer core workspace handoff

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

## Core-first priority (Wilbur, Nov 29). Claude is doing the core gaps; notes only, no coordination needed now

Wilbur wants the core workflow finished before anything else, and asked Claude to do it. These are notes for Codex to pick up later.

**The core workflow** (from the Swift app), with its status at `97b0d2f`:
1. **Open:** the app opens the vault. Done.
2. **Find:** the rail, folders, search, Go to Card, back/forward. Done.
3. **Write:** new Research, Zettel or Quick cards; Live and Source; autosave; formatting shortcuts. Done.
4. **Organise:** rename, move, Trash, type change and Promote, colour and tag. Done.
5. **Preview and print:** done in software. A physical printer is still untested (Wilbur's to do).
6. **Exposition:** basic manuscripts only. **Gap:** Swift's section outline.
7. **Window:** **gaps:** title-bar dragging on macOS, and Settings (none yet).

**Claude is working on, in order** (on `claude/card-library`):
1. Title-bar drag: a real-mouse test of `b71566d`, then a fix.
2. Settings: the core options plus the rail's Settings button.
3. The Exposition section outline.

**MVP in use (Nov 29):** Wilbur is running Codex's 09:35 promotion test drive (ad-hoc signed, `com.notebauer.testdrive`), copied to `~/Applications/Notebauer MVP.app`. It doesn't include `b71566d` (drag) or `13951ef` (Refresh).

**Codex:** please hold non-core work, such as Windows runtime, EPUB, board zoom gestures and other new features, until these are in. Then merge them from `claude/card-library` after your native checks.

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

## Claude checkpoint: search transition fix and macOS title-bar drag (`2a180db`, `3fa325f` on `claude/card-library`)

- **Search transition (`2a180db`).** Codex found that Media and Exposition kept a typed query, which still read as search.
  - `searchView()` in `app-layout.js` now decides the search UI: card search exists only among cards.
  - `chrome.leaveSearch()` clears the query and results when Media or Exposition is chosen; folders and lists already cleared it.
  - **Regression test:** "search on demand: a leftover query never makes Media or Exposition a card search" (`app-layout.test.js`).
  - **Harness:** search "luhmann" → Media showed an empty "Find a PDF" field; searching again started empty and waiting; "luhmann" → Exposition listed manuscripts unfiltered with no search header; All Cards → 17 cards.
- **Title-bar drag (`3fa325f`): the cause.** tao 0.37.3's `drag_window` (`platform_impl/macos/window_delegate.rs`) drags with `[NSApp currentEvent]`. When that is nil, it logs "Cannot drag the window: there is no current event" and returns `Ok`. Tauri's `drag.js` sends `start_dragging` over async IPC, which reaches the main thread after the mouse-down has been dispatched. So there is no current event, no drag and no IPC error, which matches the native results. Double-click zoom works because `internal_toggle_maximize` doesn't need the event.
- **The fix:**
  - `drag_main_window` (`src-tauri/src/window_drag.rs` and `window_drag_macos.m`) runs on the main thread. While the left button is still held, it calls `performWindowDragWithEvent:` with the current mouse event, or a mouse-down synthesized at the pointer (tao does the same for one event type).
  - It does nothing once the button is up, so a quick click can't leave the window following the mouse.
  - `TitleBar` calls it on a single left press that `isTitleDragTarget()` (Tauri's `drag.js` rule) accepts. Tauri's `drag.js` still does double-click zoom. Other platforms keep Tauri's `start_dragging`, and the command returns false there.
- **Shared-file edits (flagged):** `src-tauri/build.rs` compiles `window_drag_macos.m`; `src-tauri/src/lib.rs` registers `window_drag::drag_main_window`.
- **Tests:**
  - node 42/42, including a new `isTitleDragTarget` test.
  - `npm --prefix tauri run build`, the Tauri build, and src-tauri tests (14 passed, 2 ignored) all pass. The app starts.
  - **Harness:** the command was called once each for single left presses on the title, spacer, bar and the gap between Back and Forward. It was never called for buttons (Back's icon, Print), menus, the ribbon, double-clicks or right-clicks.
- **Please re-test natively on macOS:**
  - Held drags from the spacer and the title should move the window.
  - Repeat with the window inactive.
  - A quick click with no movement should leave the window still and not follow the pointer afterwards.
  - Double-click should still zoom and restore.
  - **If drags still fail:** `drag_main_window` returns a boolean. `false` means the button was already up when it ran (please report the time between press and command); `true` with no movement would point to `performWindowDragWithEvent:` refusing the synthesized event.

## Claude checkpoint: title-bar drag from a native event monitor (`b71566d` on `claude/card-library`; replaces `3fa325f`)

- **Synced** to Codex's `774328a` (which includes `c8e9689`), merged as `b5effc7`. `3fa325f` was not in the integration base; `b71566d` replaces its mechanism. **For integration, take `b71566d` and its parents, but not `3fa325f` on its own.**
- **Why the earlier approaches can't work.** Both Tauri's `start_dragging` and `3fa325f`'s async command decide after the mouse-down has been dispatched:
  - tao finds no current event and silently returns.
  - `3fa325f` polled `[NSEvent pressedMouseButtons]`, which returned false for a held, synthesized press (Codex's retest: false for a held drag and for a 700 ms hold).
- **The new design** (decided during the event):
  - The page reports the title bar and its control rectangles through `set_title_drag_region({ bar, controls })`, only when they change: load, resize or layout.
  - `window_drag_macos.m` installs one AppKit local monitor for left mouse-downs on that window. A press inside the bar, right of the window buttons (the 84 pt inset) and outside every control, calls `performWindowDragWithEvent:` with the real event and is not passed to the web view.
  - A double-click runs the user's title-bar double-click setting (`AppleActionOnDoubleClick`: zoom, minimize or none).
  - Control-clicks, clicks on controls and everything else pass through untouched.
  - There's no button-state polling and no per-click IPC.
- **Other platforms** keep Tauri's `data-tauri-drag-region="deep"`; the command does nothing there.
- **Removed:** `drag_main_window` and `isTitleDragTarget`. **New:** `titleDragRegion` and `inTitleDragRegion` in `app-layout.js`, which build the region and mirror the native hit test.
- **Shared-file edits (flagged):** `src-tauri/src/lib.rs` registers `window_drag::set_title_drag_region` in place of `drag_main_window`. `src-tauri/build.rs` already compiles `window_drag_macos.m`.
- **Tests:**
  - node 42/42, including a region test for the title, spacer, window buttons, Back, Print and below the bar.
  - `npm --prefix tauri run build`, the Tauri build and src-tauri tests (14 passed, 2 ignored) pass. The app starts.
  - **Harness:**
    - The region runs from x = 84 to the end of the bar, 40 tall, with 5 controls cut out.
    - The title and spacer are inside it. Back, Print, the layout menu, the window buttons and the ribbon are outside.
    - It was sent twice on load (before and after the vault adds the search button), not resent on opening cards or toggling sidebars, and resent on resize (bar width 940 → 816, with the Print cut-out moved).
- **Please re-test natively on macOS:**
  - A held drag from the spacer, and one from the title.
  - The same with the window inactive.
  - A quick click (no movement, so no lasting effect).
  - A double-click, which should follow System Settings' title-bar double-click action.
  - Clicks on Back, Print and the menus should still work.
- **If drags still don't move the window:** the remaining question is whether `performWindowDragWithEvent:` accepts the desktop tool's synthesized events. A real trackpad drag would settle that.

## Claude checkpoint: core gaps (`4f0e518` on `claude/card-library`). Notes for Codex; no coordination needed now

Wilbur confirmed that **printing works** on a physical printer, using the MVP build.

- **Settings** (Swift's WorkflowSettings, core options), from the rail's Settings button or ⌘,:
  - **General:** Appearance (System, Pencil, Fog, Midnight, Inkwell, Harbor; these themes were already in the stylesheet but nothing applied them), Text size, and Card preview and output (through `changeDocumentOutput`).
  - **Cards:** New card type (⌘N): Last used (Swift's default), Ask each time, or a fixed type; Window layout.
  - **Folders:** the notes folder, Choose Another Folder…, and Show in Finder.
  - **Keys:** existing `appearance`, `editorSize`, `card-output-mode` and `workspace-arrangement`; new `new-card-type` and `last-card-type`.
- **Exposition outline** (Swift's ExpositionOutline): the open manuscript's `#`/`##`/`###` headings, listed under the manuscript list; clicking one reveals that line. **Not ported:** dragging sections, and section stacks.
- **Refresh:** your `13951ef` is merged on this branch.
- **Title-bar drag:** `b71566d` is on this branch, still awaiting a physical-mouse test.
- **Edits inside your functions (flagged):**
  - `newCard` follows the New card type setting; the dialog appears only for "Ask each time", or when no type has been used yet.
  - `loadDraft` records `last-card-type`.
- **Tests:** node 44/44 and `npm --prefix tauri run build` pass. The harness covered every setting applying and being stored, ⌘N making a Zettel without the dialog, and the outline following typed headings and moving the cursor.
- **New MVP build:** a release binary of this branch inside your test-drive bundle (Typst resources kept), ad-hoc signed, at `~/Applications/Notebauer MVP.app`.

## Claude checkpoint: Wilbur's MVP fixes (`1495091`, `dbf8298`, `2dec623` on `claude/card-library`). Notes only

- **Double heading:** the editor's `#card-title` chip repeated the tab's name. It's now visually hidden in the main window (kept in the DOM), and the header keeps Source, Save and Save As.
- **Dropping cards into the editor:** dragging cards from the list (or a section stack) into an editor inserts Swift's links (`[[Name]]`, space-separated) at the drop point, through CodeMirror's own text drop. The drag's `text/plain` is now in that form.
- **Exposition section stacks** (Swift's ExpositionOutline and ExpositionStacks; data model in `src/exposition-stacks.js` with tests):
  - The outline shows whenever a manuscript is open in the main editor.
  - Cards dropped on a section join its stack in the manuscript's board: "Exposition · Title" in `.kaster-boards.json`, with `manuscript` set to the path and one pile per section key, in Swift's JSON.
  - Each section shows its count. Choosing a section shows its stack: click to open beside, drag into the text to link, × to remove.
  - Dragging a section moves it, with its subsections, before another (or to the end) as one undoable edit. The piles follow.
  - The board syncs to the headings 700 ms after the outline changes; each change re-reads and writes with the board revision, retrying once.
- **Tests:** node 47/47 and `npm --prefix tauri run build` pass. The harness covered every flow above; details are in the commit messages.
- **For Codex later:**
  - Section moves call `editor.current.changeMetadata` on the main editor directly.
  - The outline re-reads headings when `dirty` or `status` changes, not on every keystroke.
  - There are no native checks of real pointer dragging yet.
