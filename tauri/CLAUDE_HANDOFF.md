# Notebauer core workspace handoff

Use the latest commit on `codex/notebauer-tauri-port` as the shared Tauri base. Work in your own branch or worktree. The original handoff pointed to `0858fb1`. The editor workspace checkpoint is `372490f`.

## Current handoff

Claude delivered the sidebar components and Rust commands on `claude/card-library` at `617aced`. They cover the folder tree, sorting, selection, sidebar width, smart lists, folder actions, and board stacks. Claude verified the library in a React harness with mocked IPC and left the `src/main.jsx` integration to Codex. The integration and desktop runtime checks are the next step.

The relevant Tauri files are `src/folder-browser.jsx`, the library styles in `src/shell.css`, and the library section of `src/main.jsx`. Preserve vault-wide search, folder-scoped Print List, and saving new cards to the selected folder. A normal library selection replaces the focused side tab after saving it. The side tab’s plus button adds a tab through Go to Card.

Use a vault with nested notes, duplicate titles, missing card IDs, and an empty folder. Verify sorting ties, keyboard selection, and that the visible print list and new-card destination follow the selected folder in the real desktop app.

Run `node --test tauri/src/*.test.js` and `npm --prefix tauri run build` from the repository root before handing back a library change.

## Codex’s workspace work

- Committed editor features include resizable panes, mirrored drafts, tab menus, Go to Card, Backlinks, Info, and note and PDF navigation.
- Card formatting and Document output passed macOS and Debian checks. Document jobs used US Letter in AppKit and A4 in GTK under the test defaults. Mixed card jobs kept their 3 × 5 and 5 × 3 sizes.
- Clickable links in both PDF preview styles passed on macOS and Debian. The tests covered navigation from the focused pane, heading jumps, and opening a PDF on the requested page. The default print raster still matched Swift.
- The Apple Silicon test-drive snapshot includes card formatting, Document output, and bundled Typst resources. It was built before clickable preview links.
- Detached windows, moving tabs back into the main workspace, and Windows runtime verification remain open after the sidebar integration.

Limit changes to the sidebar integration when touching `src/main.jsx`. Flag shared-file edits in your handoff. See [Tauri parity notes](PARITY.md) for verified behavior and testing limits. Record the next work item and test results here at each checkpoint.

## Claude checkpoint — card library wired in (branch `claude/card-library`, commit `d68cad1`)

- The sidebar now has Swift's library and card list.
  - Library section: All Cards, Recent, Favorites and Unprinted, with counts.
  - Folder tree: board stacks listed inside folders; a folder menu with New Folder (⇧⌘N) and Show in Finder.
  - Card rows: 90 pt, with preview, type icon and "ID · date".
  - Sorting: Manual (reads `order:`), Date Modified, Card ID and Title.
  - Keyboard selection in the list and the tree.
  - Printing: ⌘ and Shift-click selection; a card right-click menu.
  - A resizable sidebar width.
- **Shared-file edits in `src/main.jsx`.** All are confined to the library section, except these two:
  - `actions.openInNewPane`: the card menu's Open in New Pane, the same call as `showBesideMenu`'s item.
  - One line in the ⌘N shortcut branch, for ⇧⌘N.
- **Also changed:**
  - Rust: `Card.preview`, `Card.color`; vault-core `folders.rs`; src-tauri `library.rs`, with `create_folder` and `reveal_in_folder` added to `generate_handler!`.
  - The inline `CardList` is replaced by the one in `card-library.jsx`.
- **Tests:**
  - `node --test tauri/src/*.test.js`: 29/29.
  - `npm --prefix tauri run build`: passes.
  - vault-core: 15/15.
  - A 17-card fixture read by Swift core and by vault-core matched every title, ID, preview, colour, date and sort order.
  - The browser harness (real React, mocked IPC) exercised the full app: Recent order, Card ID sort, Print List following the list order, the card menu, and Open in New Pane opening a side pane.
- **Not tested:** the real Tauri window, and Show in Finder.
- **Next, waiting on Codex's decisions** (see `CARD-LIBRARY-HANDOFF.md` §3):
  - Rename, Move and Delete, and drag-to-move.
  - Drag to reorder, which writes `order:`.
  - NFD/NFC path normalisation.
  - Also requested: dispatch `notebauer-boards-changed` after `write_boards`.
