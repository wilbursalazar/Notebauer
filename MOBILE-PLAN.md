# iPhone and iPad: fast, stable, on par with the Mac

Wilbur, 23 Dec 2026: "ensure the app feels super fast and stable and fully on par with the desktop version."
Work runs top to bottom. A box is ticked only when its check has passed; "device" means seen on a real iPhone or iPad.
Mobile keeps its own build and version number. PLAN.md holds the history; this file holds what is next.

## What "done" means

| | Target | Today (iPad simulator, debug build, 23 Dec) |
|---|---|---|
| Reopen: tap to a list you can use | under 1 s | was 4.5 s and 7.6 s (2,000 cards); now about 3.7 s and 4.2 s, 3.5 s of it iOS starting the app in the simulator |
| iCloud slow, or a card not downloaded | list shows anyway; says how many are on their way | does so (tried with a pretend iCloud) |
| Return from another app | nothing to wait for; only changed cards are read | only changed cards are read |
| File requests to open 235 cards | under 20 | 12 (was 491) |
| Typing | under 16 ms a key, 2,000 cards | 8 ms |
| Scrolling 2,000 cards | no dropped frames | 17 ms a frame |
| Crashes and lost text | none, killed at any moment | none in six kills while typing |

A debug build in the simulator is slower than the real app; the numbers are for comparing before and after.

## 1. Opening never gets stuck
Cause found in the code: the app reads every card one after another, and each read waits for iCloud with no time limit.
All file work shares one queue, so one card that will not download stops everything behind it.
- [x] Read the whole vault in one request; skip cards iCloud has not downloaded, and ask for them.
- [x] Show the list at once, with "12 cards still downloading from iCloud", and fill them in as they arrive.
- [ ] A card, picture or PDF that is not here yet says so after a while instead of freezing the app.
- [x] Moving or renaming waits until every card is here, so no link is missed.
- [ ] Device: opens on the real iPad with iCloud on, and in Airplane Mode.

Measured 23 Dec, iPad simulator: reading 235 cards 0.9 s → 0.07 s, 2,000 cards 3.7 s → 0.45 s; requests 491 → 12. Twelve
cards held back as if in iCloud: the list opened at once, said so, and filled in when they came. The simulator has no
iCloud, so real iCloud is still to be seen on a device. The 20-second limit on opening one card is written, not tried.
Build 21 is installed on the iPhone (23 Dec); the iPad was out of reach and still has 18; how it does with the real vault is for Wilbur to say.

## 2. Speed
- [ ] Show the last list at once from the app's own storage, then bring it up to date (only if a device still feels slow).
- [x] Coming back to the app reads only what changed.
- [x] Start-up looked at: Notebauer's own code takes about 0.2 s to a drawn list (0.75 s with 2,000 cards); the rest is iOS
  starting the app and its web view. Loading code later would save almost nothing, so it is not done. Time it on a device.
- [x] Rows: scrolling 2,000 cards is already smooth (17 ms a frame) with every row drawn, so that stays; a row is now drawn again only when its own card changes.
- [x] Measured and fixed. Opening a card looked through every folder of the vault (the preview's "Used in", on the Mac too); it no longer does.
- [x] `apps/mobile/speed.py <simulator>` makes the vaults, runs the app and prints the numbers.

Measured 23 Dec, iPad simulator, debug build, medians of two runs:

| | 235 cards | 2,000 cards |
|---|---|---|
| Scrolling, per frame | 17 ms | 17 ms |
| Open a card | 28 ms | 51 ms (was about 125) |
| A typed letter on screen | 8 ms | 8 ms |
| Search, after the 120 ms typing pause | 17 ms | 45 ms |
| Longest pause on coming back to the app | 13–20 ms | about 40 ms |

Preview typesetting is not measured.

The pause at the first letter (125–230 ms) is iOS opening the keyboard: a bare text box in the simulator pauses as long. Once it is up, the first
letter draws in under 40 ms, the rest in about 9 ms (23 Dec, simulator).

## 3. Stability
- [x] Unsaved words are kept in the app's own storage 0.3 s after they are typed and put back at the next start. Before this
  the mobile app kept nothing (this plan said drafts recover; they did not), and expositions did not save on leaving the app.
  Tried by killing the app in the iPad simulator 0.4 to 1 s after typing, six times: the words came back each time.
- [ ] The same while moving and importing, and in an exposition (written, not tried).
- [x] The same card edited in two places: both are kept, yours as "Title (copy)", and writing goes on there. An open card with
  nothing unsaved shows the change from elsewhere when the app is come back to.
- [ ] Versions iCloud itself sets aside when both devices were offline: not shown yet; needs two real devices.
- [x] Come back to the same list, card or chapter, and place in the text, after iOS drops the page or the app is closed. Tried by killing the app in
  the iPhone simulator (a chapter) and by the mobile test (a card, a chapter); if it goes down while coming back, it starts at the list.
  Not kept: an open PDF, the caret, a second card beside. Not tried on a device.
- [x] An error screen with Try Again instead of a blank page (written; not seen, nothing makes it fail).
- [ ] mobile-check three times in a row before each install.

## 4. On par with the Mac
Already there: cards and all card types, Exposition with Research, preview, flashcards and study, New Source lookup,
PDF reader, search and Open Quickly, print and PDF, links, colours, move, trash, deep links, themes, snippets, add-ons.

Missing, most used first:
- [x] Reading → card → writing (24 Dec; Wilbur: "just keep working on the ipad/ios parity"). **Quote a Card**: a button over the
  keyboard in an exposition, `/card` or ⇧⌘K; before anything is typed it offers cards for the sentence being written, a tap puts the
  passage in with its footnote, Cite the footnote alone. **Research** marks what is already in the writing, can hide it, shows where
  it is, and opens on iPhone as a sheet (⋯ ▸ Research). **Update Bibliography** works without Zotero and keeps itself current; Zotero
  entries the Mac wrote are kept as they are, and a Zotero source the Mac hasn't formatted yet goes in as its footnote names it.
  **New Idea** in the ⋯ menu of Research and Bibliography cards. A card made in the Reader opens where its thought goes, and the
  thought names it. Checked by mobile-check; Quote a Card, Research and the bibliography by hand on iPhone and iPad simulators.
  - Not tested: ⇧⌘K and `/card` on a device, a card with several sources, real Zotero entries going back and forth with the Mac.
- [x] Pictures: a button in the bar above the keyboard (Photo Library, Take Photo, Files), paste, and drag onto the text. iPhone
  photos (HEIC) become JPEG at full size. Tried in the iPad simulator with a sample photo; Take Photo and dragging from
  another app by hand are not tried.
- [x] Undo after Trash and Move, in the message at the foot of the screen (9 s). A card put back is a new file with its old text;
  the trashed one stays in Recently Deleted. Not for several cards whose names had to change in the move.
- [x] Same Book, card templates, and changing a card's type or orientation (build 11). New ▸ From a Template… (built in, card
      packs, community add-ons; the wording edited in Settings is used), New ▸ Quote from a Source…, and in the card's ⋯ menu
      Same Book…, Card Type… (asks first, names the new place; Zettel can branch from a card) and Turn to Portrait/Landscape.
      A template looked at and left without writing makes no card. Checked by mobile-check and by hand in the iPad simulator.
      - iOS fault found on the way (27.2 simulator, plain Safari too): words typed over a selection are taken for one word and
        autocorrect deletes the later ones. The editor now refuses corrections that drop words. Not covered: ordinary text boxes
        (Same Book, New Source, search). Not tried on a real device.
      - Not tested: Zettel Branching From… chosen by hand, a Zotero source on mobile (it is cited by its link; Zotero itself is
        on the Mac), template packs and add-on templates on the device, changing a new card's type before it is saved.
- [x] Maps: iPad with touch; iPhone too, with everything the iPad has. The Mac's own map view with fingers added: one finger
  moves, two zoom, a held finger opens the menu, two taps make an idea or open a card (beside the map on iPad), Select
  chooses several and moves them together, dots join. Half-typed ideas are kept when the app is left, and a map changed on
  the Mac is shown on coming back. Checked with real touches in mobile-check and in the iPad simulator (iPhone: look only).
  - Not tested: Pencil; a trackpad's two-finger scroll and pinch; Zettelkasten Map; groups; Export PDF; Delete Map past its question; a large map's speed.
  - Not there: Send to Exposition, chapters from a group, dragging cards in from the list (+ adds them).
- [x] Index (build 12): Library ▸ Index lists the subjects A–Z with their cards, searches them and makes new ones; Add to Index… is in a
      card's ⋯ menu and its long-press menu. Same subject cards as the Mac. Old Register.md keywords can be turned into index cards.
      Checked by mobile-check (iPhone) and by hand in the iPad simulator. Found on the way: a card changed elsewhere while open was
      shown, but its preview stayed as it was; fixed.
      - Not there: Print Index (each index card prints by itself), the Source Library list. Not tested: a very long Index.
- [x] Debate (build 14): switched on in Settings ▸ Add-ons, then in the Library. Tap a card for Open, Respond and More…; two taps open it
      (beside the debate on iPad); a held finger opens the menu; a chosen card is carried onto another, and an unchosen one only moves the
      map; two fingers zoom. What is being typed is kept by Return, a tap elsewhere or leaving the app. iPhone reads it down one column
      (`debateStack`); iPad and Mac keep the points side by side. mobile-check covers it with real touches.
      - By hand in the simulators: typing with the keyboard up, changing the kind, the held-finger menu, linking an existing card (iPhone);
        a new debate, a point, and a card beside (iPad). Not tested: a real device, Pencil, a long debate, dark mode by hand, several resolutions.
- [x] Share to Notebauer from Safari and other apps (build 13; tried in the simulators only). The share sheet shows what will be saved, ready to
      change: the page's article, or the selection. It reads the page with the browser clipper's own scripts. Pages and passages
      become Research cards with their source, words alone Quick cards. iOS lets only the app itself open the vault, so what was
      shared waits in a folder the two share, and becomes a card when Notebauer is next in front; it is removed only once saved.
      Tried in Safari by hand: whole page and selection (iPad), a Wikipedia article with Notebauer closed, and plain text (iPhone).
      - On both devices since 23 Dec: the share extension's app ID and the app group are registered in Wilbur's Apple account. Nobody has
        shared anything on a real device yet. The group is only made if the project has its team set and is open in Xcode's Signing
        page; a command-line build alone gets profiles with an empty group list. A new profile covers only the devices it was built for:
        build once with `-destination id=<device>` and `-allowProvisioningDeviceRegistration` for each. The install runs out 30 Dec 2026, 12:50. Once the group exists, plain command-line builds work.
      - Not tested: apps other than Safari, an address shared without its page, very long pages, dark mode, a failed save (unit test only).
      - Not there: the highlighter, flashcards from the sheet, a PDF of the page; pictures are kept as links, as the Mac's clipper does.
- [x] File History (build 15): ⋯ ▸ File History… in a card and in an exposition. The Mac reads its daily copies of the whole vault, which
      these devices don't have and which would fetch every picture from iCloud; here the text a card had before it is changed on this
      device is kept instead (`mobile/history.js`): at most once in ten minutes, 40 versions, in the app's own storage. What another
      device overwrites is kept too, if the card was open here. Restoring changes the text only, keeps the present text as a version,
      and can be undone. mobile-check covers a card and an exposition; restore and Undo tried by hand on the iPhone simulator.
      - Not there: versions from the Mac, or of cards never changed on the device. A card without a uid loses its history when renamed.
      - Not tested: a real device, a long history, a version kept because the Mac overwrote an open card.
- [x] Reader: highlights into cards (build 16). One slim bar and the page; the passage's colours, Card, Flashcard, Cloze, Note and Copy
      sit at the foot, clear of iOS's own menu, and follow the selection as its handles are moved. Pinch to zoom (Fit Width to 400%).
      Pages (go to, bookmarks, contents) and Highlights are sheets, and so is the citation. Fixed: holding a word took the line up to
      the finger; the note closed as the keyboard opened. mobile-check covers the passage bar, the highlights sheet and pinching; by hand in the
      simulators: hold, stretch, note, card with and without a citation, a figure.
      - Not tested: a real device, Pencil, a long or scanned PDF, dark mode by hand, Flashcard and Cloze from the new bar, a Zotero PDF.
      - Known: a figure card shows its picture in the preview but as link text in the card, because a footnote mark follows it (shared with the Mac).
- [x] Books (24 Dec, not installed yet): EPUBs open on iPhone and iPad, with Contents, text size and font, and Highlights; a held passage
      gets the same bar as in a PDF. Chapters are served from the file by `BookServer.swift` as the Mac's `serveBook` does. Library ▸
      Books and PDFs lists both and has Add from Files…, which copies into Attachments. On iPad a book or PDF now opens beside the
      document being written (before, nothing appeared while an exposition was open), and a card made from it leaves the writing in place.
      mobile-check: `phoneBook`, `padReadAndWrite`. By hand in the simulators: a small compressed sample book added through the Files
      picker (iPhone), a word held and made into a card (both), Contents, beside the writing and closed again (iPad).
      - Not tested: a real device, a published or large book, a book still in iCloud, a PDF through the real Files picker, stretching a passage
        with the handles in a book, Flashcard, Cloze and Note in a book by hand, a copy-protected book.
      - Not there: Pages mode (books scroll here).
- [x] Compile and export a manuscript; word goals (build 17). Hold a manuscript, or ⋯ in a chapter ▸ Compile Manuscript…: its chapters in
      order, any of them left out, with opening and closing pages (kept on the device), as one PDF to save, share or print. It uses the
      Writer's Workshop's own assembly, without the add-on. A document or chapter alone has Save PDF… and Print… in ⋯.
      Word goals: tap the word count, or ⋯ ▸ Word Goals…; the document's and its sections' goals are kept in the file as on the Mac, the daily
      one on the device. mobile-check covers both (it reads the PDF's pages); by hand: compile on iPhone and iPad with a picture and
      footnotes, print one chapter (as far as iOS's print sheet), goals on both.
      - Found on the way: what the device remembers about a vault kept inside the app itself (goals, File History, unsaved words) was lost
        at every app update, because iOS moves the app's folder. Fixed (`steadyPath`) and tried by reinstalling. iCloud vaults were not affected.
      - Not tested: a real device, a book-length manuscript, printing on paper, dark mode by hand, a goal set on one device and read on another.
      - Not there: page numbers and a contents page (nor on the Mac), section counts beside the headings (they are in the goals sheet).
- [x] Writer's and Researcher's Workshop, as far as they fit a touch screen (build 18). In a document or chapter: @ and a title, or
      ⋯ ▸ Cite Source…, asks for the page and writes the footnote; Cross-reference… names a chapter, section, figure or table and keeps
      its number right; Research Desk shows chapters (words, research cards not used yet), themes, and sources (cited where, at which
      pages); a card on it can be put in the text, a source cited. Compile Manuscript lists loose ends (TODO, TK, footnotes that lead
      nowhere). No add-on is needed. The lists the text offers ([[, @, /) have rows a finger can hit.
      Tried in the simulators on iPhone and iPad. Not tried: a real device, a book-length project, VoiceOver.
      Not there: Update Bibliography (Zotero is on the Mac), references into another chapter, comparing drafts (File History does part of it).
- [x] Add-ons and themes from the Library (build 19): Settings ▸ Get Add-ons… and Get Themes…, with Update and Remove. The
  same checksum check as the Mac. Add-ons that cannot run here (Pandoc, the Zotero ones) are named as "Only on the Mac"; the
  Workshops are left out, being part of the app. Tried with the real Library in both simulators: installed, run, removed.
  Fixed on the way: a removal that failed (a folder with no Trash) switched the add-on off anyway; and rows stayed tinted
  after a tap. Not tested: a real device, no connection, an update from the real Library (only with stand-in files).

Not possible the same way: Zotero's live link needs the Zotero app on the same Mac. Cards and citations made from it open
and print on iPhone and iPad.

## 5. Feel
- [x] Find and Replace in the open card or chapter (it was missing here): ⋯ ▸ Find and Replace…, or ⌘F and ⌥⇧⌘F. Every match is
  marked and counted, Replace changes the current one, Undo takes it back. Tried in the iPhone simulator; not on a device, nor in a book-length chapter.
- [x] The Mac's shortcuts, listed while ⌘ is held on an iPad: ⌘O Go to Card, ⌘K Web Link, ⌘F and ⌥⌘F, ⇧⌘D, ⇧⌘B, ⌥⌘B, ⇧⌘E, ⌘, and ⌃ with the
  arrows. The mobile test presses some of them (⌘F, ⌘K, ⌘O, ⌃⌘S, ⌥⌘R); none tried with a real keyboard.
- [x] Text Size: the writing, lists, menus and settings follow the iPhone's setting (menus up to 1.5×). Reduce Motion: screens and sheets
  no longer slide. Every control the mobile test meets has a spoken name (VoiceOver itself not tried).
- [x] Every screen on iPhone, and iPad upright, sideways and in a smaller window: nothing cut off, nothing behind the keyboard. Looked at in the
  simulators: iPhone sideways (cards, find, New, new flashcard, studying, Maps, reader, Exposition), iPad upright (cards, Exposition, find) and
  in small and medium windows, where the window's own buttons used to cover Back. Resizing right after typing keeps the words (mobile test).
  Debate, Exposition, Research Desk and Compile also with large text (iPhone) and in a small iPad window; Index with large text only.
  Fixed on the way: Back on Maps and Debate was about 7 points wide on iPhone (fixed from build 21).
  Not looked at: two apps side by side; any of it on a device.
- [ ] Trackpad and hardware keyboard on a real iPad: hover, right-click and the shortcuts above.
- [ ] VoiceOver itself, read through once on a device.
- [x] Same words and icons as the Mac. The icons are the Mac's own set; every menu name was compared with the Mac's. One differed: Word Goals is
  now Writing Goals (from build 21).

## How each step ships
Test first (it must fail without the change), then unit tests, mobile-check, the simulators, commit and push. Shared code
also runs the Mac's smoke test. Install on Wilbur's devices at the end of each numbered part. The current install runs out on 30 Dec 2026.
