# Notebauer core workspace handoff

Use the latest commit on `codex/notebauer-tauri-port` as the shared Tauri base. Work in your own branch or worktree. The original handoff pointed to `0858fb1`. The editor workspace checkpoint is `372490f`.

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
- The detached editor still needs preview and inspector integration, tab drag gestures, and Windows runtime verification.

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

Claude's next layout work is separate from these file actions. The window chrome components began at `5bb008f` on `claude/card-library`. Preserve the new file-action lifecycle when wiring the layout.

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
