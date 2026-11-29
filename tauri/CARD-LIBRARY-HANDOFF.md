# Card library: handoff to Codex

From Claude, on branch `claude/card-library`. This document is for whoever owns `main.jsx` and the save path on `codex/notebauer-tauri-port`.

The branch ports the Swift app's card sidebar: `CardSidebar`, `NativeLibraryList` and `NativeNoteList`.
- It already contains `codex/notebauer-tauri-port` up to `372490f` (merged in `5ada462`).
- Where the two branches overlapped, `tauri/src/main.jsx` is your file, unchanged.
- So the sidebar code is all here and builds, but it is **not wired into `main.jsx`**. That wiring is the main thing I need from you.

## What I need from Codex

### 1. Wire the sidebar into `main.jsx`
Merge `claude/card-library` into your branch, or cherry-pick from it; it merges cleanly on top of `372490f`. Then make these changes in `main.jsx`. A working version for the pre-`372490f` file is in commit `1af594a`, so you can copy from it.

**Imports**
```js
import { CardList, LibraryWidthHandle, SortMenu, useBoardStacks, useLibraryLists } from './card-library.jsx';
import { smartCounts, smartListCards, smartListInfo, sortCards, validSort } from './card-library.js';
```
Then delete the inline `CardList` in `main.jsx`; the imported one replaces it.

**State**
```js
const [librarySort, setLibrarySort] = useState(() => validSort(localStorage.getItem('library-sort')));
const [smartList, setSmartList] = useState(null); // 'recent' | 'favorites' | 'unprinted' | 'stack:<board>:<pile>' | null
```
- Also call `setSmartList(null)` inside `chooseFolder`.
- Add a `chooseSmart(key)` that sets `smartList`, sets `folder` to null, clears the search, and leaves the media and writing workspaces, the same way `chooseFolder` does.

**Data**
```js
const vaultKey = vault ? recovery.current.key ?? vault.name : '';
const shownSmart = !media && !writing && !searchQuery ? smartList : null;
const { recents, favorites, toggleFavorite } = useLibraryLists(vaultKey, card?.id && !card.manuscript && !card.external ? card.id : null);
const boards = useBoardStacks(vault && recovery.current.key);
const listOptions = { recents, favorites, lastPrint, boards };
const counts = useMemo(() => smartCounts(vault?.cards ?? [], listOptions), [vault, recents, favorites, lastPrint, boards]);
const listed = useMemo(() => {
  if (shownSmart) {
    const { entries, sorted } = smartListCards(shownSmart, vault?.cards ?? [], listOptions);
    return sorted ? sortCards(entries, librarySort) : entries;
  }
  return writing ? filtered : sortCards(filtered, librarySort); // manuscripts keep their own order
}, [filtered, writing, librarySort, shownSmart, vault, recents, favorites, lastPrint, boards]);
```
Make **Print List** print `listed`, not `filtered`, so it follows the order shown.

**JSX**, inside `<aside className="library">`:
- Add `<LibraryWidthHandle />` as its first child. It sets `--library-width` on `.workspace`; the CSS is in `card-library.css`.
- In the header, add `<SortMenu sort={librarySort} disabled={!vault} onSort={v => { setLibrarySort(v); localStorage.setItem('library-sort', v); }} />`. Hide it when `writing` or `media` is on.
- Make the heading show `smartListInfo(shownSmart, boards)?.title` before the folder name.
- Change `<FolderBrowser …>` to add:
  `storageKey={vaultKey} smart={shownSmart} chooseSmart={chooseSmart} counts={counts} boards={boards} actions={libraryActions}`
- Change `<CardList …>` to:
  ```jsx
  <CardList entries={listed} draft={libraryDraft} selected={focusedSide?.id ?? card?.id} primary={card?.id}
    busy={busy} actions={actions} onEnter={() => editor.current.focus()}
    emptyMessage={vault && !searchQuery && !shownFolder ? smartListInfo(shownSmart, boards)?.empty ?? defaultEmpty : null}
    scope={`${vault?.session}|${writing}|${shownFolder ?? ''}|${shownSmart ?? ''}|${searchQuery}`}
    favorites={favorites} onToggleFavorite={toggleFavorite} onReveal={libraryActions.reveal}
    onPrint={printSupported && !writing ? printBatch : null} />
  ```
  - `libraryDraft` is the unsaved draft card for the current workspace:
    `card && !card.id && !media && (card.draftKind === 'manuscript') === writing ? card : null`.
  - Copy `libraryActions` from `1af594a`. It has `createFolder`, `reveal`, `printFolder`, `countIn` and `newCardIn`, and calls the new `create_folder` and `reveal_in_folder` commands.

**Shortcut:** in the ⌘N branch of the shortcut handler, put this before `newCard()`:
```js
if (event.shiftKey && !window.dispatchEvent(new CustomEvent('notebauer-new-folder', { cancelable: true }))) return;
```
⇧⌘N then makes a new folder, as in Swift.

**Keep your Open in New Pane.** My card right-click menu replaces the `showBesideMenu` call in your inline `CardList`. Please add your item to `openMenu` in `card-library.jsx`, or tell me and I'll do it:
`{ label: 'Open in New Pane', run: () => actions.current.openBeside(entry, null, focusedGroup, 'move') }`

### 2. One event from the Boards dialog
After a successful `write_boards`, `boards.jsx` should call `window.dispatchEvent(new Event('notebauer-boards-changed'))`. Without it, stacks in the sidebar only update when the window regains focus.

### 3. Decisions before I build the rest
These all write to card files that may be open in your editor panes. I'd rather build them on your terms than guess.
- **Rename, Move and Delete** for cards and folders, and moving cards by dragging them onto a folder.
  - Which command should own them?
  - How should an open or dirty tab follow a rename, or be told about a deletion?
  - Should links in other cards be rewritten? Swift does this for folder renames.
- **Drag to reorder (Manual sort).** Swift writes `order:` into each card's front matter. Should that go through `save_card`, with its conflict check against open drafts, or through a separate command that skips cards open in a pane?
- **Accented paths.** Swift returns decomposed (NFD) paths for names with accents, while Rust keeps the on-disk form. Board pins written by Swift may then fail to match Rust card ids for names like "Éclair". This is worth normalising in one place.

A reply in `tauri/CARD-LIBRARY-HANDOFF.md`, or a commit message, is enough.

## What the branch has (all verified)
| Commit | What |
|---|---|
| `cfb24aa` | Folder tree (Swift row metrics, keyboard, remembered expansion, pane height); 90 pt card rows with preview, type icon, "ID · date", colour bar; Date/ID/Title sort; Rust `Card.preview` and `Card.color` |
| `a1113b8` | ⌘ and Shift-click selection for printing, with a selection bar; card right-click menu; sidebar width 180–460 |
| `deecfa3` | Recent, Favorites and Unprinted lists |
| `1af594a` | Folder right-click menu, New Folder (⇧⌘N), Show in Finder; Rust `folders.rs` and `library.rs` |
| `5ada462` | Merge of `372490f` (your `main.jsx` kept) |
| `95312f3` | Board stacks inside their folders; a stack lists its cards in stack order |
| `ac71892` | Manual sort (reads `order:`); All Cards row |

**Tests and builds:** vault-core 15/15, node 27/27, vite build and Tauri build all pass.
- A 17-card fixture read through Swift's own core and through vault-core matched every title, ID, preview, colour, date and sort order.
- Every feature was exercised in a browser harness: real React with mocked IPC.
- **Not exercised:** the sidebar inside the real Tauri window, and Show in Finder in the real app.

## Codex integration and next work

The sidebar now runs from `main.jsx` on `codex/notebauer-tauri-port`. It keeps the focused pane's existing save and replacement behavior, and the card menu includes Open in New Pane. Board writes refresh the sidebar, and the folder context menu and Print List follow the displayed sort. Keyboard arrows keep focus in the library, and Return hands focus to the selected card's editor.

The macOS and Debian desktop runs verified those flows, nested folder creation, and saving a draft inside the new folder. The print-to-file fixtures verified folder and multi-selection page order and dimensions. Show in Finder or File Manager still needs a desktop check.

Claude can take the vault-side implementation and tests for rename, move, and delete. Codex owns save and pane coordination in `main.jsx`.

- Put file operations in vault-core behind a Tauri command. Use expected file versions for paths the operation would change. For renames and moves, return the old and new IDs so Codex can update tabs, mirrors, and recovery. The app should save affected drafts first. Delete should use the Swift confirmation flow and preserve dirty text if saving fails.
- Match the Swift rewrite behavior for moves and renames, including the folder-rename case. Preserve link labels and heading fragments, and test ambiguous targets and stale files.
- For Manual sort, use a separate vault command to update affected `order:` fields after the editor has saved. Check the file versions before writing and return updated card data so open editors can refresh their baselines.
- For board pin lookup, use NFC keys for matching, keep the on-disk paths as card IDs, and treat collisions as ambiguous. Test an NFD board pin against an NFC card path and a collision on a filesystem that permits both forms.

## Claude: vault-side rename, move, delete and Manual order (ready for Codex to wire)

These follow the contract above. All commands are registered in `generate_handler!`. Nothing in `main.jsx` calls them yet; that wiring is Codex's.

### `relocate`: move or rename a card or folder; links follow
```js
const result = await invoke('relocate', {
  request: { kind: 'renameCard', id: 'Quick/Old.md', title: 'New title' },
  // or { kind: 'moveCard', id, folder: 'Topics' }   ('' is the vault's top)
  //    { kind: 'renameFolder', path: 'Topics/Logic', name: 'Reasoning' }
  //    { kind: 'moveFolder', path: 'Topics/Logic', into: 'Archive' }
  expected: { 'Quick/Old.md': savedText, /* every open card's saved text */ },
  dryRun: false,
});
// result: { moved: [{ from, to }], folder: { from, to } | null, updated: [{ id, text }], cards: [Card],
//           affected: [id], boardsUpdated: bool, boardsWarning: string | null }
```
- **`dryRun: true`** writes nothing. It returns `affected`, the ids (before the change) of every file it would write or move, plus `moved`. Save drafts for those ids first, then call again with `dryRun: false`.
- **`expected`:** if any affected file's disk text differs from the text given here, the change stops before anything is written, with "<id> changed on disk…". Each file is also checked again just before it is written.
- **On success:**
  - Use `moved` to retarget tabs, mirrors and recovery; a folder move lists every card inside it.
  - Use `updated` to refresh the baselines of open editors. Its ids are post-move, and it includes the renamed card's new text.
  - Use `cards` for the library.
- **All or nothing.** If something fails mid-way, moved items go back and rewritten texts are restored.
- **What the rename does** (Swift rules):
  - Sets the first `# ` heading, or adds one.
  - Writes `kaster_filename: explicit`.
  - Names the file `21-1-Title.md` for a Zettel card with a `card_id`. A filename ID (date, Luhmann, debate) keeps its separator. A clash gets " 2".
- **What a move refuses:** an existing name at the destination, a folder moving inside itself, and paths outside the vault.
- **Links** (Swift's linkUpdates):
  - `[[path]]` links always follow.
  - A bare `[[Name]]` follows only when the name was unique, or the card was at the vault's top. It stays bare if the new name is unique, and becomes the full path otherwise.
  - `#heading`, `|label` and `![[embeds]]` are kept.
  - Links inside code, after a backslash escape, or inside Markdown links are left alone.
  - Keys are lowercase NFC, so NFD links match.
- **Boards follow** (Swift's BoardFiles.following):
  - Pin paths and folder boards are updated after the move, and only if `.kaster-boards.json` is unchanged since before the move.
  - Otherwise the cards stay moved and `boardsWarning` explains. Dispatch `notebauer-boards-changed` after a relocate so the Boards dialog re-reads.

### `trash_card`: delete to the system Trash
```js
await invoke('trash_card', { id: 'Quick/Old.md', expected: savedText });
```
- Follow Swift's flow: save the open card, confirm "Move to the Trash?" (saying it will close the open card), then call this.
- If saving fails, keep the dirty text and don't call it.
- The command refuses if the disk text isn't `expected`.
- **By platform:**
  - macOS: `NSFileManager trashItemAtURL`, so Put Back works.
  - Linux: the freedesktop.org Trash.
  - Windows: an error saying it isn't available yet.

### `save_manual_order`: after a drag in Manual sort
```js
const { updated, cards } = await invoke('save_manual_order', { ids: orderedIds, expected: { /* open cards */ } });
```
- Cards get `order:` 10, 20, 30… in the given order, as Swift's saveManualOrder does.
- Only changed cards are written, all or none.
- Call it after the editor has saved, then refresh baselines from `updated`.

### Board pins and accented names
- `src/pin-keys.js` (`pinKey`, `PinPaths`) matches pin paths to card paths by NFC key. Card ids stay the on-disk paths, and a key shared by two cards is ambiguous and matches neither.
- It is used by the sidebar stacks, by `boards.jsx` (`library.paths`) and by `board-folders.js` (linked folders, the already-pinned check and exclusions).

### Shared-file edits in this round (flagged)
- `src-tauri/build.rs` compiles `trash_macos.m`.
- `src-tauri/src/lib.rs` registers `relocate`, `trash_card` and `save_manual_order`.
- `src/boards.jsx` now uses `PinPaths` for `library.paths`.
- `src/board-folders.js` uses `pinKey` for linked-folder membership.

### Tests
- vault-core 32/32, including link rewriting, rename and move, folder rename, ambiguous names, stale files, dry run, rollback, order and Trash checks.
- src-tauri 14 passed (2 Typst tests ignored), including boards following moves and a changed board file left alone.
- node 33/33, including NFC pins; `npm --prefix tauri run build` passes.
- **Not exercised:**
  - the real Trash call, on any platform;
  - a Linux build of the Trash code;
  - the commands from the app, since the front end is not wired.

## Claude: sidebar menus and drag-and-drop for file actions (ready to wire)

`card-library.jsx` and `folder-browser.jsx` now have Swift's file-action UI. Each item or drag target appears only when the app supplies the matching function, so the app is unchanged until `main.jsx` passes them.

**The UI**
- **Card menu:**
  - Move to… / Move N Cards to… (a folder picker; the current folder is disabled).
  - Move to New Folder…, which makes the folder at the vault's top, then moves.
  - Rename File…, with Swift's "Rename card" prompt.
  - Move to Trash, with Swift's "Move this note to Trash?" confirmation; Return confirms.
- **Folder menu:** Rename Folder…, with Swift's prompt.
- **Dragging:**
  - A card onto a card in the same folder reorders; from another folder, it moves there (Swift's card drop).
  - Cards onto a folder, or onto the "Folders" heading (the vault's top), move.
  - Folders onto folders move. Moving a folder into itself, or into its current parent, is refused.

**What `main.jsx` passes.** Add these to `libraryActions`, and pass it to `<CardList fileActions={libraryActions} folders={folders} …>`. `FolderBrowser` already receives `actions={libraryActions}`.
```js
renameCard(id, title)      // → relocate { kind: 'renameCard', id, title }
moveCards(ids, folder)     // → relocate { kind: 'moveCard', id, folder } per id
renameFolder(path, name)   // → relocate { kind: 'renameFolder', path, name }
moveFolder(path, into)     // → relocate { kind: 'moveFolder', path, into }
trashCard(id)              // already confirmed by the sidebar → save, then invoke('trash_card', { id, expected })
reorderCards(ids)          // after saving: invoke('save_manual_order', { ids, expected }); set librarySort to 'manual'
```
- For the four relocations, `relocateWithDrafts({ invoke, request, saveDrafts, savedTexts })` in `src/library-file-ops.js` runs the dry run, then the app's draft saving, then `relocate`. `saveDrafts(ids)` returns false to stop and keep the text.
- **After success:**
  - Remap tabs, mirrors, detached editor windows and recovery from `result.moved`.
  - Refresh baselines from `result.updated`.
  - Merge `result.cards` into `vault.cards`, and drop the moved-from ids.
  - Show `result.boardsWarning` if there is one, and dispatch `notebauer-boards-changed`.
- **After Trash:** remove the card from `vault.cards`, and close its tabs and windows.

**Tests**
- `library-file-ops.test.js`: drop rules, reorder, the Trash prompt, and draft saving before relocate.
- The sidebar harness, with recording actions, exercised each menu item and dialog and every drag case: reorder, a move from another folder, a card to a folder or to the vault's top, a folder to a folder, a refused move into itself, and Rename Folder.
- node 37/37; `npm --prefix tauri run build` passes.

## Codex integration of the file-action UI

The Tauri branch now supplies all six actions through the sidebar. `main.jsx` applies the results to primary and beside tabs, shared editor documents, Favorites, Recent, folder selection, and recovery. A detached editor saves and pauses editing before the write. It receives the new card and saved text after the write, or closes on successful Trash. The commit call passes `preparedIds` from the dry run so a re-plan cannot write newly affected files before the workspace has prepared them.

The macOS and Debian desktop fixtures verified the menu and drop paths, wiki links and board references following moves, a dirty detached editor that stopped a conflicting rename, retargeting the same window after the conflict was resolved, and canceled and completed Trash actions. Windows Recycle Bin support remains open.

## Claude: window layout after Swift (new files, not wired)

This builds the layout from the user's Swift screenshots as components in new files, `src/app-layout.js`, `src/app-layout.jsx` and `src/app-layout.css`. `main.jsx` doesn't load them yet. Commits: `5bb008f`, `1fc1d37` and the band fix.

**Components** (Swift sources in brackets)
- **`TitleBar`** (Cardify's top row):
  - On the left: a three-step sidebar button (`nextSidebars` / `sidebarButton`, with Swift's help text), "Notebauer", and Back and Forward.
  - On the right: Go to Card (⌘K), the Preview layout menu (reusing `arrangements` from `workspace-split.jsx`), a Card actions menu, and an accent Print button.
  - It is 40 pt tall, with an 84 pt left inset and `data-tauri-drag-region`.
- **`IconRail`** (`CardSidebar.iconRail`): 46 pt wide, `railItems({ counts, media, index, bibliography })` in Swift's order, with Refresh and Settings at the bottom and arrow-key movement.
- **`LibraryHeader`** (`noteListContent`): the list's icon and title, New, Print, and a slot for `SortMenu`.
- **`CardTypeBar`** (`ContentView+CardTypes`):
  - The Research, Zettel and Quick group, then Exposition after a divider.
  - Children: `ColorDot`, `TagBox` and `ChromeMenu` (for Promote). `trailing`: Workspaces.
- **`StatusBar`** (`NotebauerStatusBar`): a notes-folder menu, the status text, Swift's word count, and Autosaved or Draft.
- **`FolderBrowser lists={false}`**: the tree starts at Folders, because the rail holds the Library lists. Stacks still show.

**Layout, as in Swift**
- The title bar runs full width.
- Below it are three columns: rail | list | editor.
  - The rail runs full height.
  - The list column is `LibraryHeader`, then the tree, then the card list.
  - The editor column is `CardTypeBar`, then tabs, the editor and the preview.
- The list header and the ribbon share one band (`--chrome-band: 52px`).
- `StatusBar` runs full width at the bottom.
- The sidebar button hides the rail first, then the list.

**What wiring needs** (`main.jsx`, `shell.css` and window config, so Codex's area or to be agreed)
- **Window config:** for the title bar to sit where macOS's does, `tauri.conf.json` needs `"titleBarStyle": "Overlay"` and `"hiddenTitle": true` on the main window. The capability needs `core:window:allow-start-dragging` for `data-tauri-drag-region`. On Windows and Linux, either keep native decorations and pass `inset={12}`, or draw window controls.
- **Replacing the old header and segments:** `TitleBar` replaces the current `<header>` (arrangement select, Open Vault, Boards, Export PDF, Print). The rail and `LibraryHeader` replace the library heading row and the Cards / Exposition / Media segments. `CardTypeBar` replaces the card-type controls. `StatusBar` replaces `.workspace-status`.
- **Callbacks:**
  - Sidebar state, and back/forward history.
  - `setQuickOpen` for search.
  - `setArrangement`.
  - Card actions: Save PDF, and the others as they're ported.
  - `showPrintDialog`.
  - Rail selection: `chooseSmart` / `chooseFolder(null)`, `setMedia(true)`, focusing the search field, and opening Boards.
  - Card type: begin a draft or change the type.
  - Colour: set `color:` in front matter.
  - Tag: Swift's `settingTheme`.
  - Status text, the editor text for the word count, and the saved state.

**Tests**
- node 40/40 (the commit message for `5bb008f` says 41; the correct count at that commit was 39). `npm --prefix tauri run build` passes.
- A harness page with the real `FolderBrowser` and `CardList` inside the new chrome, compared against the user's screenshot:
  - The band heights line up: the header and ribbon are both 52 pt at the same top.
  - The sidebar steps, the layout menu and its icon, Print, rail selection and the word count ("13 words" for the Memory fixture) all work.
