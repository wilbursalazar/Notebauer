# Notebauer universal

One TypeScript and React app: Electron on macOS, Windows and Linux, Capacitor on iOS, iPadOS and Android. See [PLAN.md](PLAN.md) for the layout, progress and next steps.

## Setup

Run `npm install` at the repository root. Use a copy of a vault for testing, since edits save to whichever folder you open.

## Desktop

- `npm start` builds the interface and opens it in Electron.
- `npm test` runs the core and interface tests.
- `npm run smoke` opens a real Electron window on a temporary vault and checks recovery, listing, editing, preview, new cards, backlinks, renaming, boards, Save As, outside changes and closing.

## Mobile

`npm run sync:mobile` builds the interface and copies it into both native projects. The first build downloads checksum-pinned Typst fonts and packages for the offline renderer. Open `apps/mobile/ios/App/App.xcodeproj` in Xcode or `apps/mobile/android` in Android Studio. Both use `com.notebauer.universal.preview`, so preview storage stays separate from other Notebauer apps.

The mobile app currently runs Codex's mobile workspace on a private sample vault in app storage. It lists cards and Exposition manuscripts, edits and saves them, and previews, prints and shares PDFs through the shared Typst renderer. `npm run test:typeset -w @notebauer/ui` checks offline rendering and page sizes.

## Mobile workspace status

The workspace lists vault cards and Exposition manuscripts, opens them in the existing Markdown editor, and saves edits with revision checks. The outline follows the writing cursor. The research pane reads the vault's existing section stacks and lets you preview cards alongside the manuscript. Drop a library card onto an outline heading or add it with the research pane's card picker. The compact layout presents each pane separately. The mobile adapter starts with a private sample manuscript.

Wide Exposition windows use Swift's 210-point Outline and 300-point Research defaults. Drag the dividers or use the arrow keys to resize, and double-click or press Enter to reset. The workspace remembers preferred widths and shrinks the side panes as needed to keep 320 points available for writing. A scrollable chapter strip appears when the manuscript has multiple top-level headings. Selecting a chapter jumps to it, refocuses the editor, and updates Research. The compact layout keeps the chapter strip above the editor and uses the existing pane switches.

Electron verified pointer drag, keyboard resize, reset, persistence after reload, and the writing width at an 820-point window. A WebKit fixture verified compact pane switching at 390 points and split-pane sizing and keyboard resize at 1024 points. The unsigned iPhone and iPad preview compiled and the Android shell synced. Resizing with touch on a physical iPad still needs verification.

Drag attached cards within a stack to reorder them, or onto an outline heading to move them to another section. The card’s arrange menu provides Move Earlier, Move Later, and Move to Section for touch and keyboard use. A card dropped from the Library can be attached to several sections. Moving into a stack that already contains the card keeps one placement there.

Open a research card to use Insert Passage, Insert Link, or Cite. Passage insertion keeps Markdown formatting and copies referenced footnotes under fresh numbers. Pick from multiple saved citations when present. Saved Zotero page and annotation links and web snapshot references are carried into the manuscript. Citation lookup and bibliography generation are pending.

With a manuscript open, use a card’s actions in Library or Research to make a chapter, section, or subsection. The heading is placed after the relevant outline branch. The new section contains the card passage, renumbered footnotes, and a source link, and its research stack holds the original card. Existing research stacks keep their identities when headings repeat. The compact WebKit fixture checked the touch controls, subsection placement, and saved research pin with a test vault.

Drag an outline heading before another heading or to the end, or use the outline's move controls. The section's text, child headings, and research stacks move with it. Coordinating editor undo and redo with changes to research stacks remains pending for section moves and creation.

The installed references on December 5, 2026 were Notebauer Swift 1.14.2 (build 21) and the Tauri beta 2.0.0 (build 2.0.5). The `claude/card-library` branch includes later Card Library changes and an unverified iOS print checkpoint (`d8e147c`). The `claude/exposition-wip` branch contains the research pane draft (`5675668`). Read these as behavior references while porting, with Swift as the primary baseline.

The next core work is bringing over Swift's multi-section Research view with folding, the pinned or edge-reveal Outline, and the remaining linked folder and board group workflows. Folder and changed-card print batches and vault import remain to be ported on mobile. Library management and touch editing need device testing. Broader print comparison against Swift, physical printers, packaged desktop Typst resources, and Windows and Linux verification are pending. Launch and editing responsiveness need measurement on each target. CSS themes, snippets, and the platform-independent add-on API are still pending.

## License

Notebauer is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE). Bundled fonts keep their own licenses (SIL Open Font License, GUST Font License, Bitstream Vera).
