# Electron port parity

The user switched the active port to Tauri. The Electron implementation and measurements serve as reference evidence for the [Tauri port](../tauri/PARITY.md).

The baseline is the Mac and iPad implementation at `wilbursalazar/Notebauer` commit `615bb79b1735ef0192d59dbdf0573a9957cb4f40`. The Electron app uses the native vault. Full parity requires equivalent workflows on macOS, Windows, and Linux and round-trip tests with real vault fixtures.

| Workflow | Available in Electron | Remaining parity work |
| --- | --- | --- |
| Vault and library | Choose and reopen a vault, switch among eight recent vaults with save-before-switch, reveal the vault folder, browse folders, search, ranked Go to Card, automatic refresh for external file changes, drop notes and folders into the library | Journaled batch rollback and restart recovery, cross-volume folder moves, moves inside the vault with link rewrites, Trash, snapshots and restore |
| Cards and editing | Quick and Research templates, Zettel creation and branching, live Markdown and source modes over one document, selection formatting and undo, wiki completion, live links with heading navigation, standard footnotes and backlinks | Timestamp and title-only ID settings, type changes and promotion, edits to card IDs, tree navigation, full native editing commands, draft recovery, card history and multiple editor panes |
| Index and bibliography | Existing index cards open as Markdown | Subject index, register conversion, bibliography and source editing |
| Boards | Named boards, pinning, freeform positioning, basic stacks, native board file | Ordered reordering, groups and connections, folder-backed boards and stacks, manuscript-bound stacks, board editing and undo parity |
| Exposition | Browse, create and edit Markdown manuscripts in the native folder | Manuscript ordering and folders, outlines, section stacks, card insertion and citation, alongside reading, writing controls |
| Media and sources | Copy selected PDFs into Attachments, move dropped attachments and insert links, read vault PDFs, save text highlights and notes, turn highlights into cited Research cards, reopen a PDF from its citation, open supported image and EPUB links in the system app | Built-in EPUB reading and Media import, area highlights, editing and deleting annotations, manual citations, attachment navigation, Zotero search and citation formatting, Chrome and LibreWolf clipping |
| Typesetting and printing | Typst preview with viewport-only rasterization, scroll position retention, pointer-centered zoom, clickable card links, and optional printed link numbers. PDF export includes saving beside the Markdown file. Card orientation is saved in frontmatter. The Print panel handles current, changed, and folder scopes with black or color output and a persisted last-print timestamp. Batches separate landscape and portrait cards. | Bundle Typst resources for each platform, verify physical output, complete embedded media and graphics parity, LaTeX, full print settings, and sidebar selection and branch print commands |
| Structured cards | Native-format to-do and weekly habit editors with add, edit, reorder and check-off | Outline, diagram and debate editors and their print layouts |
| Appearance and desktop integration | Six native color presets, system appearance and editor text size | Full appearance and workflow settings, native window layouts, global capture, export of legacy configuration where appropriate |
| Platform verification | Unit and Electron smoke tests pass on macOS ARM64 and on Debian 12 ARM64 with Xvfb and the native Typst package set | Windows verification, installers, real printer coverage and broader macOS/Linux workflow and visual fixtures |

Run the file-format and behavior tests with `npm test`. The desktop smoke test, `npm run test:desktop`, uses a generated PDF and a temporary vault.

The macOS and Debian ARM64 desktop smoke tests for recent vaults verified saving a draft before switching, staying in the current vault when a draft conflicts with a disk edit, reopening the most recent vault, and keeping vaults in most-recent-first order. Windows verification is pending.

The macOS and Debian desktop tests also verified discovery of an external Markdown file, a folder move, a case-only rename, a deletion that removes a backlink, reloading a clean card after atomic replacement, preserving a dirty draft, and ignoring the previous vault after switching. Ordinary file changes are read individually after a 250 ms batching window. Folder changes and ambiguous events trigger a full scan.

The file-drop smoke fixtures exercise the Chromium drop event with disk-backed files. They verify `.txt` conversion to `.md`, nested folder moves, skipped unsupported files, duplicate suffixes, and inserted card and attachment links. The Media picker copies multiple PDFs, and a PDF already in the vault opens from its existing location.

The macOS native reference for the workspace and paper output is Notebauer 1.14.2. The first print comparison rasterized its “Eco on reading cards” reference and the matching Electron Typst output at 144 dpi. The two 5×3 pages at 8 pt matched pixel for pixel. This fixture measures print layout rather than the app interface.

The batch-print smoke test verifies that folder scope includes nested cards, cards are ordered by ID within each job, the landscape job precedes the portrait job, and canceling a changed-cards job leaves the timestamp unchanged. It also verifies that saving a PDF beside a card leaves the print queue untouched. A separate fixture rendered two Swift and two Electron pages per orientation. All four 8 pt pages matched at 144 dpi. The Debian CUPS-PDF queue produced both two-page jobs at the requested sizes with named 3×5 media available. The printed ink bounds differed from the native reference by at most two pixels at 144 dpi across the four pages.

The portrait fixture with numbered wiki links also matched Swift pixel for pixel at 144 dpi. The macOS and Debian desktop tests verified the print numbers setting and that orientation changes persist on clean cards and stay in the draft on dirty cards. The final 501-card run measured median editor response of 0.8 ms on macOS and 1.5 ms in Debian. Median print preview response was 43.5 ms and 66.6 ms respectively.

The live editor comparison uses the native “Example Title” capture and the same Markdown in Electron. It verifies the hidden heading marker, visible inline tag styling, proportional text, and the adjacent typeset card. Tab and workflow controls and full pixel-level workspace comparisons remain open.

Run `npm run bench:library` for a reproducible 10,000-card backlink benchmark. The fixture exercises a full parse, initial index construction and an index refresh after editing one card. Run `npm run bench:editor` to open a generated 501-card vault and type 85 characters at a 120 ms interval in Electron. The benchmark reports time to the interactive library, time from a dispatched keystroke to its editor DOM change, and time from the last editor update to a new print preview canvas.

The isolated native app ran its `NOTEBAUER_TYPING_BENCH` against a copy of the same 501-card vault. It reported 1 ms median keystroke handling and 35 ms median to a preview during typing. Its AppKit timing hooks differ from the Electron benchmark’s DOM observations. The Electron preview now publishes compatible pages during typing and retains at most one render in flight.

On macOS, a 501-card run opened the interactive list in 102 ms. The editor DOM changed in a 0.8 ms median and 1.0 ms p90. Matching preview frames appeared in a 40.3 ms median over 85 measured updates. The last edit appeared after 53 ms.

Run `npm run bench:preview` to open a 60-page generated Typst manuscript, jump to its final page, edit while scrolled, and return to page one. On macOS, the first visible raster fell from 8.49 seconds and 60 canvases to 0.78 seconds and two canvases. The retained RGBA backing stores fell from 35.7 MiB to 1.2 MiB. A jump to the last page took 52 ms and the edit kept the preview's scroll position.

On Debian 12 ARM64 the 13 unit tests and Electron desktop smoke passed under Xvfb with Typst 0.15.1. Poppler rasterized the Linux 5×3 “Eco on reading cards” export and the native reference identically at 144 dpi. This comparison covers that fixture and its 360×216 pt media box.

With file watching enabled, a single external file edit appeared in the 501-card library after 311 ms on macOS and 308 ms in Debian, including the 250 ms batching window and up to 50 ms of benchmark polling. Median editor updates were 0.9 ms and 1.2 ms, with corresponding median print preview updates of 41.4 ms and 56.4 ms.

On the Debian ARM64 guest, the 60-page fixture showed its first page in 721 ms, jumped to the last page in 51 ms, and refreshed after an edit at the end in 626 ms while keeping its scroll position. Two canvases used 1.1 MiB of RGBA backing stores. The 501-card vault opened its interactive list in 79 ms, with a 1.2 ms median to the editor DOM change and 59.3 ms median to the corresponding preview over 85 edits.

The Debian CUPS-PDF queue received correct page sizes from the Electron print path. Its output measured 5×3 inches in landscape, 3×5 inches in portrait when the queue advertised 3×5 media, and 8.5×11 inches for documents. A queue with custom sizes but no named 3×5 option fell back to A4 for portrait after GTK submitted the named `3x5` size. Explicit custom media reproduced the correct dimensions using the same spool PDF. Print-dialog behavior, unlisted portrait media, and physical printer output remain open.
