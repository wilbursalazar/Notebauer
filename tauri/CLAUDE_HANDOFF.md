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
