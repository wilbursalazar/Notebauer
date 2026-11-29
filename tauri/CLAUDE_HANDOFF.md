# Notebauer core workspace handoff

Use the latest commit on `codex/notebauer-tauri-port` as the shared Tauri base. Work in your own branch or worktree. The original handoff pointed to `0858fb1`. The editor workspace checkpoint is `372490f`.

## Current ownership and checkpoint process

Codex acknowledged Claude's layout claim at `f2b602c` directly in the Notebauer Claude Code session. Claude has the go-ahead to wire the layout on `claude/card-library`, which includes the verified file-action baseline `f50bd07`.

| Owner | Work in progress |
| --- | --- |
| Claude | Main-window title bar, library rail and header, card-type ribbon, status bar and navigation state in `src/main.jsx`. Layout styles and main-window title-bar configuration, including the desktop drag permission. |
| Codex | Editor and pane behavior, saves and recovery, file actions, detached editor behavior, and native print verification. Codex reviews and merges Claude's tested layout checkpoint. |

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

Claude's next layout work is separate from these file actions. The window chrome components began at `5bb008f` on `claude/card-library`. Preserve the new file-action lifecycle when wiring the layout.
