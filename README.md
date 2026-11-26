# Kaster

**Kaster is a digital and paper slip box for Mac. Capture a passage, give an idea a permanent address, arrange cards on a board, and write the manuscript they support. Print the same cards at 3 × 5 inches.**

[**Download Kaster for Mac**](https://github.com/wilbursalazar/Kaster/releases/latest/download/Kaster-Mac.zip) · free and open source · macOS 13 or later

![Kaster showing the example slip box: the library and its themes, the card list, Zettel 1 in the editor, and its typeset index card with a diagram](docs/images/app-hero.jpg)

## What Kaster is

Kaster brings three index-card practices into one writing workflow. Keep a quotation and its source together as a research card, file a numbered Zettel behind the idea it develops, or collect commonplace entries under a theme. The same card can sit in a digital stack, open beside a manuscript, and print with an address you can find in a physical box.

Most slip-box apps stop at the screen. Kaster goes on to paper. Every card is typeset like a printed page and prints exactly to size on 3 × 5-inch index cards, so the digital box on your Mac and the physical box on your desk stay in step.

- **Your files, in plain Markdown.** Cards are ordinary `.md` files in a folder you choose, and they work in Obsidian or any text editor. Nothing sits in a database.
- **Offline.** Editing, linking and typesetting all run on your Mac. Nothing is uploaded.
- **Print is a core feature.** The preview is exactly what prints, in pure black ink unless you choose color.

## How it works

```mermaid
flowchart LR
    A["<b>Capture</b><br/>⌘N, type a title.<br/>It saves itself."] --> B["<b>Connect</b><br/>Link with [[ ]].<br/>Branch 1 → 1/1 → 1/1a."]
    B --> C["<b>Typeset</b><br/>Live preview of the<br/>printed card."]
    C --> D["<b>Print</b><br/>One card, a branch,<br/>or everything new."]
    B --> E["<b>Arrange</b><br/>Sequence cards on a board<br/>or gather them in stacks."]
    E --> F["<b>Write</b><br/>Draft a manuscript<br/>in Exposition."]
    D -. "review the box" .-> B
```

1. **Capture.** Choose a new card type in **Settings → Cards**, then press **⌘N** and start writing. The first line of text supplies the filename, including when it is plain Markdown prose. Changing that line updates the title and automatically named file, including links to it. A filename chosen with Save As stays fixed. The card autosaves in its type’s folder. A half-formed idea goes on a **Quick** card to develop later.
2. **Connect.** Type `[[` to link another card. A new thought gets filed right behind the card it develops: card `1/1` grows a `1/1a`, and a separate train of thought starts at `2`. Backlinks show what points here.
3. **Typeset.** The preview pane updates as you type and shows the card as it will print, with headings, math, tables, plots and diagrams set by [Typst](https://typst.app), which is bundled in the app.
4. **Print.** Print one card, a whole branch in order, a folder, or every card that changed since your last print. Then file them in the box.

## From a reading note to a finished chapter

1. While reading, make a **Research** card for a passage. Add the page and a Zotero citation, then write your response underneath.
2. Turn the response into a claim on a numbered **Zettel**. Link it to the research card. Use **Branch** to develop the claim or **Continue** for the next thought at the same level.
3. Open **Library → Boards**. Move the cards into reading order or make a named stack for each section. To follow an entire folder as it changes, right-click it and choose **Open Folder as Board**.
4. Choose **Workspaces → Exposition** and start drafting. The Outline lists Markdown headings; right-click a section and choose **Attach Folder…** to show its research as a vertical stack beside your prose. Choose another section to switch its research automatically. A folder can support many sections without copying cards. Attachments use existing folder-backed boards and travel with the section when moved through the Outline. The Stacks toolbar button returns to contextual research after opening a card. The first line names the initial Markdown file. **Board** opens a named or folder board to the right of your draft. Drag the divider to resize it. Open a card from the board and use the **Cards** and **Board** tabs to switch references. **References** also opens files from disk. Hide the reference panes to return to the centered writing column.
5. Return to another manuscript from the title menu. Each manuscript autosaves in `Workspaces/Exposition` inside its vault. **Manuscript actions (…) → Save PDF** exports at document paper size. You can still print the supporting Zettels separately on index cards.

![A chapter in Exposition with its source card open beside the manuscript](docs/images/app-exposition.jpg)

## Math and physics on a card

Kaster typesets with [Typst](https://typst.app), so a card can hold real mathematics: equations, matrices, 3-D surfaces, plots, field lines and Feynman diagrams, all as crisp vectors that print exactly as they look. These are cards from [**Examples/Math and Physics**](Examples/Math%20and%20Physics), as Kaster prints them.

<img src="docs/images/math-surface.png" alt="Card: A surface and its gradient. A 3-D mesh of sin x cos y shaded by height, beside the gradient as partial derivatives" width="49%"> <img src="docs/images/math-hydrogen.png" alt="Card: The hydrogen 2p orbital. A density map of two glowing lobes along z, beside the Schrödinger equation, the 2p wavefunction and the energy levels" width="49%">
<img src="docs/images/math-bloch.png" alt="Card: The Bloch sphere. A shaded sphere with a qubit state vector at angle theta, beside the state in kets and the Pauli matrices" width="49%"> <img src="docs/images/math-box.png" alt="Card: A particle in a box. The first three wavefunctions drawn on their energy levels in an infinite well, beside the Schrödinger equation and the energies" width="49%">
<img src="docs/images/math-feynman.png" alt="Card: Electron–positron annihilation. A Feynman diagram with a wavy photon line, beside the QED Lagrangian and the cross-section" width="49%"> <img src="docs/images/math-saddle.png" alt="Card: Level sets of a saddle. Contour lines of x squared minus y squared with red gradient arrows crossing them at right angles" width="49%">
<img src="docs/images/math-maxwell.png" alt="Card: Maxwell's equations in differential form, beside the field lines between a positive and a negative charge" width="49%">

**How it's written.** Math goes in `$…$` and `$$…$$`, in Typst syntax (`frac(a, b)`) or LaTeX commands (`\frac{a}{b}`). Physics notation from [Physica](https://typst.app/universe/package/physica) works everywhere: `pdv(f, t)`, `braket(psi, phi)`, `expval(A)`, `laplacian`, `dd(x)` and more. A fenced `typst` code block is drawn straight onto the card, with [CeTZ](https://typst.app/universe/package/cetz) for drawings and 3-D, [CeTZ-Plot](https://typst.app/universe/package/cetz-plot) for graphs and contours, and [Fletcher](https://typst.app/universe/package/fletcher) for diagrams. All of them are bundled and work offline. The 3-D surface above is this block:

````markdown
```typst
#cetz.canvas(length: 0.42cm, {
  import cetz.draw: *
  let f(x, y) = 1.6 * calc.sin(x) * calc.cos(y)
  let (n, a, b) = (16, -calc.pi, calc.pi)
  let step = (b - a) / n
  let shade = gradient.linear(..color.map.viridis)
  ortho(x: 58deg, z: 35deg, sorted: true, cull-face: none, {
    for i in range(n) { for j in range(n) {
      let (x0, y0) = (a + i * step, a + j * step)
      let (x1, y1) = (x0 + step, y0 + step)
      let t = calc.clamp((f(x0 + step / 2, y0 + step / 2) + 1.6) / 3.2, 0, 1)
      line((x0, y0, f(x0, y0)), (x1, y0, f(x1, y0)), (x1, y1, f(x1, y1)), (x0, y1, f(x0, y1)),
        close: true, fill: shade.sample(t * 100%), stroke: 0.15pt + luma(40%))
    } }
  })
})
```
````

## An example slip box

[**Examples/Four Card Methods**](Examples/Four%20Card%20Methods) is a complete slip box to explore: 51 cards about working with index cards, built with Kaster's own tools. It has numbered Zettels that branch, reading cards with quotations and sources, themes printed in the corner, an Index of subjects whose printed entries show card numbers, an index card to start from, and a folder of scene cards kept in a hand-sorted order. Open it with **File → Choose Notes Folder…**.

<img src="docs/images/card-luhmann-addresses.png" alt="Card 1/1, Fixed addresses: a tree from 21 to 21/1 and 21/2, then 21/1a, 21/1b and 21/1a1" width="49%"> <img src="docs/images/card-luhmann-branching.png" alt="Card 1/1a, Branching inside the sequence: 21/1a filed between 21/1 and 21/2" width="49%">
<img src="docs/images/card-eco-reading.png" alt="A Research card: a quotation, its source, and a response" width="49%"> <img src="docs/images/card-commonplace-themes.png" alt="Card 3/1, Themes sort the box: three cards with STRATEGY, POWER and HISTORY written in the corner" width="49%">

## Card types

The editor offers Research, Zettel and Quick cards. Existing Bibliography cards also appear in the Library.

| Type | What it's for | Saved as |
| --- | --- | --- |
| **Research** | What a source says, as a quotation or paraphrase, and your response, with `Source: [[Bibliography card]], p. 42`. | `Research/Title.md` |
| **Zettel** | One permanent idea, with a permanent address such as `21/1a`. | `Zettel/21-1-Title.md` |
| **Quick** | Just a title: capture now, develop later, then promote it to a Zettel or Research card. | `Quick/Title.md` |
| **Bibliography** | One card per source: title, author, year. It shows which Research cards cite it. | `Bibliography/Title.md` |

**Addresses** never change, so a new card can always be filed next to the one it continues:

- New top-level cards are numbered 1, 2, 3…
- **Continue** adds the next card at the same level: 21 → 22, 21/1 → 21/2, 21/1a → 21/1b.
- **Branch** goes one level deeper: 21 → 21/1, 21/1 → 21/1a, 21/1a → 21/1a1.

## Features

### Capture and write

- **Quick Capture** opens from any app with ⌃⌥Space while Kaster is running. Choose another shortcut in Settings if that combination already has a job on your Mac.
- **Quick Open** (⌘K) searches cards by title, address or words. In Exposition it opens a reference beside the manuscript.
- **Live mode** styles headings, emphasis, links and tags as you type, and hides Markdown symbols except on the line you're editing. **Source mode** shows plain Markdown.
- **Lists that continue themselves.** Press Enter in a bullet, checkbox or numbered list and the next item is started for you (`1.` → `2.`).
- **Selection toolbar** for bold, italic, highlight, headings, lists, code, `[[links]]`, math and Zotero citations.
- **Interface zoom.** Use ⌘+ (or ⌘=), ⌘− and ⌘0 to resize the Library, file rows, tabs, controls and writing surface together. ⌘0 restores the original 100% size. Text and controls draw at native display resolution. The PDF preview keeps its own scale, and printed type and paper dimensions stay fixed.

### Math, plots and diagrams

Choose **Card → Insert or Edit Diagram** for a flowchart, timeline, Cartesian plane, or Venn diagram. Fill in the fields and preview the printed result. Place the cursor in an existing diagram block to reopen its fields.

See [Math and physics on a card](#math-and-physics-on-a-card) above: Typst or LaTeX math, Physica's physics notation, and `typst` code blocks drawn with CeTZ, CeTZ-Plot and Fletcher.

### Connect

- Type `[[` to link a card, and ⌘-click a link to open it. ⌘-click a link to a card that doesn't exist yet and Kaster creates it as a Quick card.
- **Edit the first line** to change the card title and its automatically chosen filename. Incoming links follow the rename. A filename you chose with Save As or Rename File stays fixed, and explicit link aliases keep their wording.
- **Backlinks and Info** in the inspector show what links here, what this card links to, and the card's details.
- **Open Beside** is on every saved tab’s right-click menu and on the split button in each tab bar. Repeat it from any pane to open another pane on its right. Scroll horizontally when the panes fill the window. Click a pane, then choose a Library card to replace its current tab. The accent line shows the active pane. **+** in a side pane opens a card in an additional tab. The ribbon above the tabs formats the focused card, including its sources and card type. Multiple views of the same Markdown card share edits. Use the inspector button in the main tab bar to show Preview or Board alongside the editors.
- **Card → Numbered Tree** shows the branches of your slip box. Expand branches or filter by theme. On a numbered card, Control + Up opens its parent, Down its first child, and Left or Right the adjacent sibling. The Card menu lists the same actions if macOS uses those shortcuts.
- **Library → Boards** or the **Board** tab beside Preview opens your board next to the editor. Use the expand button or **Card → Named Boards** for a separate, resizable Mac window. Right-click a folder in the Library and choose **Open Folder as Board**. Its cards and subfolders stay in sync, and reopening it restores your order, positions, and stacks. On a manually curated board, **Add / Remove…** changes which cards are pinned. Choose **Freeform** to drag cards and bring the last one touched to the front, or **Tree** to see branches among the board’s numbered Zettels. Each card is drawn once and kept, so boards open instantly and never slow writing down. A card you edit shows **Changed**; press **Refresh** (⌘R) to redraw changed cards, or choose an automatic redraw after a pause in **Settings → Cards → Boards**. Zoom with ⌘−, ⌘+ (or ⌘=), and ⌘0. In the board’s **…** menu, choose **New Stack…**, give it a title, and drop cards onto it. Use its arrows to browse the stack. **Delete Board…** removes the arrangement and keeps its cards in the library.
- **Index cards** are entry points into a subject and can point to cards anywhere in the box.
- **Zotero** inserts a footnote or a linked Source line using the format in Settings → General. Edit a page number from a source chip, open the cited item or its attached PDF, and find other cards citing the same source. **Library → Bibliography** gathers the citations.
- **Preview, Board, Backlinks and Info** share the inspector beside the editor. Follow a backlink to see a claim in context, or switch to Board to see its neighbors in your chosen reading order.

![A Research card in Kaster: a quotation and its linked source in the editor, the themes in the library, and the typeset card in the preview](docs/images/app-research.jpg)

### Workspaces

| Workspace | Use it for |
| --- | --- |
| **Habit Tracker** | Track a recurring practice and print the tracker on a card. |
| **To-Do List** | Keep tasks and completion marks together, then print a working list. |
| **Debate** | Start with a resolution, build affirmative and negative cases, and trace evidence, objections and replies. |
| **Exposition** | Draft essays, chapters, lectures or talks as separate Markdown manuscripts. Keep multiple reference panes open and follow a citation or wiki link while writing. |

### Organize and find

- **Library:** All Cards, Recent, Favorites, Unprinted, Search (⌘F), Index, Bibliography, Tags and your folders.
- **Themes** (optional, in Settings): a card's first `#tag` becomes its theme. It prints as a small header in the card's top-left corner (or top-right, beside the card number), like a divider in a card box, and the Themes list gathers, orders and prints a theme's cards as a stack.
- **Index:** each subject you want to find again is an index card listing the cards about it. The Index lists the subjects A–Z and prints them as one stack. Right-click a card → **Add to Index…**. An older `Register.md` converts into index cards in one step.
- **Note list.** Hover over a file or folder to highlight it. Clicking selects it. Each card shows its type, address and last change. Sort by date, address or title, or drag cards into your own order.
- **Folders:** right-click anywhere in the folder pane to make a folder, or right-click a folder for New Card Here, New Folder Inside, Rename, Show in Finder and Print All. Drag cards and folders between folders, and links stay intact.
- **Organize Vault into Kaster Folders** (File menu) sorts an existing folder of notes into the card-type folders. It shows every move first, makes a zip backup, and repairs links.

### Print

- **3 × 5-inch cards**, landscape or portrait, with ⅜-inch margins, at the text size you pick. Each card keeps its own orientation, and a new card starts in the last one you used. Print at 100% scale.
- **Card numbers after links:** a link to a numbered card prints its number after the link text, as in "Fixed addresses (1/1)", in a lighter black. The number is read from the linked card, so renumbering updates every printed link.
- **Black only** (the default) prints text, tables, rules and addresses in pure black ink, plots in black and grays with dashed lines, and images in grayscale; no color ink is ever used. **Color** adds purple links, colored plots and color images.
- **Batch printing:** selected cards (⌘-click), the current list, a whole folder, a Zettel and its entire branch in order, or every card changed since your last print (the **Unprinted** list).
- **Card preview and output** in Settings → General selects an index card or document. In Document mode, Print and Save PDF use your default printer’s paper size for the open Markdown card. Batch printing uses index cards.
- **Save PDF** saves `Card.pdf` next to `Card.md`. Long cards continue onto more cards automatically.

## Who it's for

- **Students writing a thesis or dissertation.** Keep a Bibliography card per source and a Research card per passage, then lay the printed cards out on a table to find the shape of a chapter.
- **Researchers and academics** building a long-term body of ideas that outlives any single paper, linked by permanent addresses.
- **Writers and essayists.** Collect themed cards, arrange the strongest ones on a board, then keep those sources beside the draft in Exposition.
- **Novelists** drafting scene by scene and deciding the order last, with a folder sorted by hand.
- **STEM learners and teachers.** Typeset equations, plots and diagrams on cards you can carry, shuffle and review away from a screen.
- **Obsidian users** who want their vault on paper. Point Kaster at an existing vault and print from it; your Markdown stays compatible.

## Download and install

1. [Download Kaster-Mac.zip](https://github.com/wilbursalazar/Kaster/releases/latest/download/Kaster-Mac.zip) (always the latest release; earlier versions are on the [Releases page](https://github.com/wilbursalazar/Kaster/releases)) and unzip it.
2. Move **Kaster.app** to Applications and open it. The first time, Kaster creates your slip box at `~/Documents/Kaster`. To use another folder, such as an Obsidian vault, choose **File → Choose Notes Folder…**.
3. If macOS says Kaster can't be checked for malicious software, Control-click **Kaster.app** and choose **Open**, or open **System Settings → Privacy & Security** and click **Open Anyway**. You only need to do this once.

Kaster needs **macOS 13 or later**. The app is ad-hoc signed and **not notarized by Apple**, which is why macOS asks for confirmation. The bundled Typst engine runs on Apple silicon; on Intel Macs, Kaster uses an installed `typst` if there is one, or a basic built-in renderer.

## Appearance

Choose System, Porcelain, Sage, Dawn, Dark Mint, Slate or Midnight. Pick the main accent in Settings → General and individual Habit, To Do and Debate accents in Settings → Workspaces. Settings also has a dot grid for printed cards, the typesetting engine (Typst, or LaTeX through your own Pandoc and TeX installation), Themes, and the folders for artifacts such as habit trackers, to-do lists and debate maps.

## Clip research from the web

The optional browser clipper sends the selected text on a webpage, with its title and URL, to Kaster for review. Open Kaster once before you use it, so macOS can register the app's link handler.

- **Chrome:** at `chrome://extensions`, turn on Developer mode, then load [Extensions/Chrome](Extensions/Chrome) with **Load unpacked**.
- **LibreWolf:** [download the clipper XPI](Downloads/Cardify-Clipper-LibreWolf.xpi), then in `about:addons` use the gear menu → **Install Add-on From File…**. The package is unsigned, so LibreWolf must allow unsigned extensions.
- **Firefox:** for testing, load [Extensions/LibreWolf](Extensions/LibreWolf) from `about:debugging` → **This Firefox** → **Load Temporary Add-on**.

## Privacy and your files

Cards and manuscripts are Markdown files in the folder you choose. Settings also offers vault snapshots and restoration. Drafts and settings stay on your Mac. Typesetting runs locally, and nothing is sent to a Kaster server. The clipper passes the selected text, title and URL through a local URL scheme.

## Build from source

Install the Apple Command Line Tools and [Typst](https://typst.app) 0.15 or later (`brew install typst`), then run:

```sh
./scripts/build.sh
open build/Kaster.app
```

The script builds a universal app for macOS 13 and later, bundles Typst and its packages (licenses in [`Resources/Typst/NOTICE.md`](Resources/Typst/NOTICE.md)), and signs the app ad hoc. It stops if your `typst` is older than the bundled packages need; set `KASTER_TYPST` to use a different binary.

The code is in two parts. `Sources/Core` is everything that isn't screen code: cards and the vault, saving, IDs, links, the library index, typesetting, the Index and Zotero. It never imports SwiftUI. `Sources/App` holds the windows and views, and `Sources/Main.swift` is the entry point.

Run `./scripts/test.sh` for the test suite, or `./scripts/test.sh Vault Zotero` for just those. It compiles Core, and Core plus App, once as testable libraries, then builds and runs each folder in `Tests/` against the one it imports. GitHub runs the build and the suite on every push.

## Further reading

- Johannes F. K. Schmidt, ["Niklas Luhmann's Card Index: The Fabrication of Serendipity"](https://www.uni-bielefeld.de/fakultaeten/soziologie/forschung/luhmann-archiv/pdf/jschmidt_niklas-luhmanns-card-index_-sociologica_2018_12-1.pdf), and the [Niklas Luhmann Archive](https://niklas-luhmann-archiv.de/nachlass/zettelkasten).
- Umberto Eco, [*How to Write a Thesis*](https://mitpress.mit.edu/9780262527132/how-to-write-a-thesis/), especially the chapters on index cards and the work plan.
- Sönke Ahrens, *How to Take Smart Notes*.

## License

Kaster is open source under the [MIT License](LICENSE). The bundled Typst packages keep their own licenses, listed in [`Resources/Typst/NOTICE.md`](Resources/Typst/NOTICE.md).
