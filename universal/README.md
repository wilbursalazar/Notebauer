# Notebauer universal workspace

The shared TypeScript and React workspace runs inside Electron on desktop and Capacitor on mobile. It calls a common vault interface. Electron connects that interface to the existing desktop vault through its preload bridge. Capacitor connects it to Markdown files in private app storage. The shared editor has no Node.js dependency.

## Desktop preview

Install dependencies with `npm ci` in `electron` and `universal`, then run `npm --prefix electron run start:shared` from the repository root. The shared preview has its own recent vault list. Use a copy of a vault for testing since edits save to whichever folder you open.

Run `npm --prefix electron run test:shared` to check the real Electron window with a temporary vault. The test covers chapter navigation, pane dragging, keyboard resizing, width restoration, research reordering and transfers, passage and citation insertion, section creation from both Library and Research, compact controls, saves that preserve BOM and CRLF, and rollback when an outside edit changes the research file during a section move or creation.

Use Print to preview, export, save a PDF beside a note, or send the document to the system print dialog. Folder batches and changed-card batches print landscape and portrait jobs separately. The preview uses the existing Typst renderer when available and loads its PDF viewer on demand. Run `npm --prefix electron run test:shared-print` for preview links, Letter and card PDF dimensions, mixed-orientation batches, and the save-beside action. The test captures print jobs as PDFs.

## Mobile preview

Install dependencies with `npm ci` in `electron` and `universal`, then run `npm --prefix universal run sync:mobile` to build and copy the shared UI into both native projects. The first build downloads checksum-pinned Typst fonts and packages for the offline renderer. Open `universal/ios/App/App.xcodeproj` in Xcode or `universal/android` in Android Studio. Both projects use `com.notebauer.universal.preview` to keep preview storage separate from other Notebauer apps.

Open a note and use Print to preview Letter or 3 × 5 cards, share a PDF through the system share sheet, save it beside the note in the on-device vault, or open the system print dialog. The mobile compiler runs in a worker and shares the desktop Typst template, packages, and fonts. Run `npm --prefix universal run test:mobile-print` to check offline rendering and page sizes. A fixture with math, footnotes, wiki links, and a table matched the desktop renderer pixel for pixel at 144 dpi in all three sizes. A macOS WebKit check using the Capacitor asset scheme verified the in-app canvas and clickable preview link.

The unsigned iPhone and iPad build compiled. The Android shell synced the web assets and Capacitor plugins. Android compilation, device checks for both mobile shells, and physical printer checks remain pending.

## Parity status

The workspace lists vault cards and Exposition manuscripts, opens them in the existing Markdown editor, and saves edits with revision checks. The outline follows the writing cursor. The research pane reads the vault's existing section stacks and lets you preview cards alongside the manuscript. Drop a library card onto an outline heading or add it with the research pane's card picker. The compact layout presents each pane separately. The mobile adapter starts with a private sample manuscript.

Wide Exposition windows use Swift's 210-point Outline and 300-point Research defaults. Drag the dividers or use the arrow keys to resize, and double-click or press Enter to reset. The workspace remembers preferred widths and shrinks the side panes as needed to keep 320 points available for writing. A scrollable chapter strip appears when the manuscript has multiple top-level headings. Selecting a chapter jumps to it, refocuses the editor, and updates Research. The compact layout keeps the chapter strip above the editor and uses the existing pane switches.

Electron verified pointer drag, keyboard resize, reset, persistence after reload, and the writing width at an 820-point window. A WebKit fixture verified compact pane switching at 390 points and split-pane sizing and keyboard resize at 1024 points. The unsigned iPhone and iPad preview compiled and the Android shell synced. Resizing with touch on a physical iPad still needs verification.

Drag attached cards within a stack to reorder them, or onto an outline heading to move them to another section. The card’s arrange menu provides Move Earlier, Move Later, and Move to Section for touch and keyboard use. A card dropped from the Library can be attached to several sections. Moving into a stack that already contains the card keeps one placement there.

Open a research card to use Insert Passage, Insert Link, or Cite. Passage insertion keeps Markdown formatting and copies referenced footnotes under fresh numbers. Pick from multiple saved citations when present. Saved Zotero page and annotation links and web snapshot references are carried into the manuscript. Citation lookup and bibliography generation are pending.

With a manuscript open, use a card’s actions in Library or Research to make a chapter, section, or subsection. The heading is placed after the relevant outline branch. The new section contains the card passage, renumbered footnotes, and a source link, and its research stack holds the original card. Existing research stacks keep their identities when headings repeat. The compact WebKit fixture checked the touch controls, subsection placement, and saved research pin with a test vault.

Drag an outline heading before another heading or to the end, or use the outline's move controls. The section's text, child headings, and research stacks move with it. Coordinating editor undo and redo with changes to research stacks remains pending for section moves and creation.

The installed references on December 5, 2026 were Notebauer Swift 1.14.2 (build 21) and the Tauri beta 2.0.0 (build 2.0.5). The `claude/card-library` branch includes later Card Library changes and an unverified iOS print checkpoint (`d8e147c`). The `claude/exposition-wip` branch contains the research pane draft (`5675668`). Read these as behavior references while porting, with Swift as the primary baseline.

The next core work is bringing over Swift's multi-section Research view with folding, the pinned or edge-reveal Outline, and the remaining linked folder and board group workflows. Folder and changed-card print batches and vault import remain to be ported on mobile. Library management and touch editing need device testing. Broader print comparison against Swift, physical printers, packaged desktop Typst resources, and Windows and Linux verification are pending. Launch and editing responsiveness need measurement on each target. CSS themes, snippets, and the platform-independent add-on API are still pending.
