# Kaster

**A slip box for your Mac that prints. Write ideas as Markdown cards, link them into a web of thought, and print each one as a typeset 3 × 5-inch index card.**

[**Download Kaster for Mac**](https://github.com/wilbursalazar/Cardify/releases/latest/download/Kaster-Mac.zip) · free and open source · macOS 13 or later

![Kaster showing the example slip box: the library with themes for Luhmann, Eco, Holiday–Greene and Nabokov, the card list, Zettel 1 "Luhmann's slip box" in the editor, and its typeset index card with a diagram of the slip box](docs/images/app-hero.jpg)

## What Kaster is

Kaster is a note app built for one method: the slip box (*Zettelkasten*). You keep one idea per card, give every card a permanent address, and link cards so that lines of thought can branch and meet. Niklas Luhmann wrote seventy books from a box of 90,000 cards this way, and Umberto Eco taught a generation of students to write a thesis with reading cards.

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
    D -. "review the box" .-> B
```

1. **Capture.** Press **⌘N** and type a title. The card saves itself into the folder for its type and keeps autosaving. A half-formed idea goes on a **Quick** card to develop later.
2. **Connect.** Type `[[` to link another card. A new thought gets filed right behind the card it develops: card `1/1` grows a `1/1a`, and a separate train of thought starts at `2`. Backlinks show what points here.
3. **Typeset.** The preview pane shows the card as it will print, with headings, math, tables, plots and diagrams set by [Typst](https://typst.app), which is bundled in the app.
4. **Print.** Print one card, a whole branch in order, a folder, or every card that changed since your last print. Then file them in the box.

## The example slip box: four card methods

The repository includes a complete slip box to explore, [**Examples/Four Card Methods**](Examples/Four%20Card%20Methods). Its 51 cards explain four ways of working with cards, and they are kept *with* those methods: numbered Zettels, Eco-style reading cards with quotations, themes in the corner, a keyword register and an index card. Open it with **File → Choose Notes Folder…**. Every image in this README is a card from it, as Kaster prints it.

### Niklas Luhmann: the slip box

Luhmann wrote around seventy books with about 90,000 numbered cards. Every card has a fixed address; a new thought is filed right behind the card it continues; links join distant branches; and a short keyword register gives a few ways in.

<img src="docs/images/card-luhmann-system.png" alt="Card 1, Luhmann's slip box: a diagram of the bibliography box and keyword register feeding the main box of numbered cards, which link to each other" width="49%"> <img src="docs/images/card-luhmann-addresses.png" alt="Card 1/1, Fixed addresses: a tree from 21 to 21/1 and 21/2, then 21/1a, 21/1b and 21/1a1" width="49%">
<img src="docs/images/card-luhmann-branching.png" alt="Card 1/1a, Branching inside the sequence: 21/1a filed between 21/1 and 21/2" width="49%"> <img src="docs/images/card-luhmann-register.png" alt="Card 1/3, The keyword register: a register entry leading to card 2/4, its branch 2/4a, and a link to 11/2" width="49%">

### Umberto Eco: cards for a thesis

Eco's method in *How to Write a Thesis* runs from bibliography cards to reading cards to thematic and quotation cards, all arranged by a work plan that keeps being revised. Kaster's Research card is his reading card: the quotation, its source, then your response.

<img src="docs/images/card-eco.png" alt="Card 2, Eco's card file: bibliography cards, reading cards, thematic and quotation cards, work plan, chapter, with the plan revised by the cards" width="49%"> <img src="docs/images/card-eco-reading.png" alt="A Research card, Eco on reading cards: a quotation, its source in How to Write a Thesis, and a response" width="49%">

### Robert Greene and Ryan Holiday: the commonplace notecard

Greene marks a book, waits a week or two, then copies what still matters onto cards, each with a theme in the corner, and keeps a box per project. Turn on **Themes** in Kaster and a card's first tag prints in that corner.

<img src="docs/images/card-commonplace-themes.png" alt="Card 3/1, Themes sort the box: three cards with STRATEGY, POWER and HISTORY written in the corner" width="49%"> <img src="docs/images/card-compared.png" alt="Card 5, Four methods compared: a table of each method's unit, how it is ordered, and what it is made for" width="49%">

### Vladimir Nabokov: a novel on index cards

Nabokov wrote his novels on index cards, scene by scene in whatever order the pattern allowed, and decided the order last. The vault's `Novel in cards` folder holds a short story kept that way, one scene per card: sort the folder **Manually** to read it in order.

<img src="docs/images/card-nabokov.png" alt="Card 4, Nabokov's novel on cards: a grid of cards with some scenes filled in, in no particular order" width="49%"> <img src="docs/images/card-nabokov-quote.png" alt="A Research card quoting Nabokov's 1967 Paris Review interview: the pattern of the thing precedes the thing" width="49%">

## Card types

Kaster has four kinds of card. Each lives in its own folder, and you switch a card's type from the editor toolbar.

| Type | What it's for | Saved as |
| --- | --- | --- |
| **Research** | What a source says, as a quotation or paraphrase, and your response, with `Source: [[Bibliography card]], p. 42`. Eco-style reading cards. | `Research/Title.md` |
| **Zettel** | One permanent idea, with a Luhmann address such as `21/1a`. | `Zettel/21-1a-Title.md` |
| **Quick** | Just a title: capture now, develop later, then promote it to a Zettel or Research card. | `Quick/Title.md` |
| **Bibliography** | One card per source: title, author, year. It shows which Research cards cite it. | `Bibliography/Title.md` |

**Luhmann addresses** never change, so a new card can always be filed next to the one it continues:

- New top-level cards are numbered 1, 2, 3…
- **Continue** adds the next card at the same level: 21 → 22, 21/1 → 21/2, 21/1a → 21/1b.
- **Branch** goes one level deeper: 21 → 21/1, 21/1 → 21/1a, 21/1a → 21/1a1.

## Features

### Write

- **Live mode** styles headings, emphasis, links and tags as you type, and hides Markdown symbols except on the line you're editing. **Source mode** shows plain Markdown.
- **Lists that continue themselves.** Press Enter in a bullet, checkbox or numbered list and the next item is started for you (`1.` → `2.`).
- **Selection toolbar** for bold, italic, highlight, headings, lists, code, `[[links]]`, math and Zotero citations.
- **Editor zoom:** ⌘= and ⌘− make the editor text larger or smaller without changing the printed size.

### Math, plots and diagrams on a card

Write math in `$…$` and `$$…$$`, using Typst syntax (`frac(a, b)`) or LaTeX commands (`\frac{a}{b}`). Physics notation from [Physica](https://typst.app/universe/package/physica) works everywhere: `pdv(f, t)`, `braket(psi, phi)`, `laplacian`, `dd(x)` and more.

A fenced `typst` code block is drawn straight onto the card as vector graphics. You can use [CeTZ](https://typst.app/universe/package/cetz) for drawings and 3-D, [CeTZ-Plot](https://typst.app/universe/package/cetz-plot) for graphs and charts, and [Fletcher](https://typst.app/universe/package/fletcher) for diagrams. All of them are bundled and work offline.

Every diagram in the example slip box is one of these blocks. This one draws card 1/1a above:

````markdown
```typst
#diagram(spacing: (1.8em, 1em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [21/1]), node((2,0), [21/2]),
  node((1,1), [21/1a], stroke: 1pt, fill: luma(235)),
  edge((0,0), (2,0), "-", stroke: (dash: "dashed")),
  edge((0,0), (1,1), "->", [continue]),
  edge((1,1), (2,0), "->"))
```
````

### Connect

- Type `[[` to link a card, and ⌘-click a link to open it. ⌘-click a link to a card that doesn't exist yet and Kaster creates it as a Quick card.
- **Changing a title renames the file** and updates every link to it across your notes.
- **Backlinks and Info** in the inspector show what links here, what this card links to, and the card's details.
- **Open Beside** puts a second card next to the first, with both editable.
- **Graph** shows how your cards connect, in a separate window.
- **Index cards** are entry points into a subject and can point to cards anywhere in the box.
- **Zotero:** add a source from your local Zotero library, from the toolbar or the selection bar.

![A Research card in Kaster quoting Nabokov's 1967 Paris Review interview, with the quotation and its linked source in the editor and the typeset card in the preview](docs/images/app-research.jpg)

### Organize and find

- **Library:** All Cards, Recent, Favorites, Unprinted, Search (⌘F), Keyword Register, Bibliography, Tags and your folders.
- **Themes** (optional, in Settings): a card's first `#tag` becomes its theme. It prints as a small header in the card's top corner, like a divider in a card box, and the Themes list gathers, orders and prints a theme's cards as a stack.
- **Note list:** each card shows its type, address and last change. Sort by date, address or title, or drag cards into your own order.
- **Folders:** right-click anywhere in the folder pane to make a folder, or right-click a folder for New Card Here, New Folder Inside, Rename, Show in Finder and Print All. Drag cards and folders between folders, and links stay intact.
- **Organize Vault into Kaster Folders** (File menu) sorts an existing folder of notes into the card-type folders. It shows every move first, makes a zip backup, and repairs links.

### Print

- **3 × 5-inch cards**, landscape or portrait, with ⅜-inch margins, at the text size you pick. Print at 100% scale.
- **Black only** (the default) prints text, tables, rules and addresses in pure black ink, and images in grayscale. **Color** adds purple links and color images.
- **Batch printing:** selected cards (⌘-click), the current list, a whole folder, a Zettel and its entire branch in order, or every card changed since your last print (the **Unprinted** list).
- **Save PDF** saves `Card.pdf` next to `Card.md`. Long cards continue onto more cards automatically.

## Who it's for

- **Students writing a thesis or dissertation.** Keep a Bibliography card per source and a Research card per passage, then lay the printed cards out on a table to find the shape of a chapter.
- **Researchers and academics** building a long-term body of ideas that outlives any single paper, linked by permanent addresses.
- **Writers and essayists** collecting themed cards until a book or essay outline appears, as Greene and Holiday do. Themes and theme stacks are made for this.
- **Novelists** drafting scene by scene, as Nabokov did, and deciding the order last with a folder sorted by hand.
- **STEM learners and teachers.** Typeset equations, plots and diagrams on cards you can carry, shuffle and review away from a screen.
- **Obsidian users** who want their vault on paper. Point Kaster at an existing vault and print from it; your Markdown stays compatible.

## Download and install

1. [Download Kaster-Mac.zip](https://github.com/wilbursalazar/Cardify/releases/latest/download/Kaster-Mac.zip) (always the latest release; earlier versions are on the [Releases page](https://github.com/wilbursalazar/Cardify/releases)) and unzip it.
2. Move **Kaster.app** to Applications and open it. The first time, Kaster creates your slip box at `~/Documents/Kaster`. To use another folder, such as an Obsidian vault, choose **File → Choose Notes Folder…**.
3. If macOS says Kaster can't be checked for malicious software, Control-click **Kaster.app** and choose **Open**, or open **System Settings → Privacy & Security** and click **Open Anyway**. You only need to do this once.

Kaster needs **macOS 13 or later**. The app is ad-hoc signed and **not notarized by Apple**, which is why macOS asks for confirmation. The bundled Typst engine runs on Apple silicon; on Intel Macs, Kaster uses an installed `typst` if there is one, or a basic built-in renderer.

## Appearance

Six appearances: System, Light, Dark, Charcoal, Slate and **Midnight**, a high-contrast dark theme (shown above). Settings also has a dot grid for printed cards, the typesetting engine (Typst, or LaTeX through your own Pandoc and TeX installation), Themes, and the folders for artifacts such as habit trackers, to-do lists and debate maps.

## Clip research from the web

The optional browser clipper sends the selected text on a webpage, with its title and URL, to Kaster for review. Open Kaster once before you use it, so macOS can register the app's link handler.

- **Chrome:** at `chrome://extensions`, turn on Developer mode, then load [Extensions/Chrome](Extensions/Chrome) with **Load unpacked**.
- **LibreWolf:** [download the clipper XPI](Downloads/Cardify-Clipper-LibreWolf.xpi), then in `about:addons` use the gear menu → **Install Add-on From File…**. The package is unsigned, so LibreWolf must allow unsigned extensions.
- **Firefox:** for testing, load [Extensions/LibreWolf](Extensions/LibreWolf) from `about:debugging` → **This Firefox** → **Load Temporary Add-on**.

## Privacy and your files

Your cards are Markdown files in the folder you choose. Drafts and settings stay on your Mac. Typesetting runs locally, and nothing is sent to a Kaster server. The clipper passes the selected text, title and URL through a local URL scheme.

## Build from source

Install the Apple Command Line Tools and [Typst](https://typst.app) 0.15 or later (`brew install typst`), then run:

```sh
./scripts/build.sh
open build/Kaster.app
```

The script builds a universal app for macOS 13 and later, bundles Typst and its packages (licenses in [`Resources/Typst/NOTICE.md`](Resources/Typst/NOTICE.md)), and signs the app ad hoc. It stops if your `typst` is older than the bundled packages need; set `KASTER_TYPST` to use a different binary.

The code is in two parts. `Sources/Core` is everything that isn't screen code: cards and the vault, saving, IDs, links, the library index, typesetting, the keyword register and Zotero. It never imports SwiftUI. `Sources/App` holds the windows and views, and `Sources/Main.swift` is the entry point.

Run `./scripts/test.sh` for the test suite, or `./scripts/test.sh Vault Zotero` for just those. It compiles Core, and Core plus App, once as testable libraries, then builds and runs each folder in `Tests/` against the one it imports. GitHub runs the build and the suite on every push.

## Further reading

- Johannes F. K. Schmidt, ["Niklas Luhmann's Card Index: The Fabrication of Serendipity"](https://www.uni-bielefeld.de/fakultaeten/soziologie/forschung/luhmann-archiv/pdf/jschmidt_niklas-luhmanns-card-index_-sociologica_2018_12-1.pdf), and the [Niklas Luhmann Archive](https://niklas-luhmann-archiv.de/nachlass/zettelkasten).
- Umberto Eco, [*How to Write a Thesis*](https://mitpress.mit.edu/9780262527132/how-to-write-a-thesis/), especially the chapters on index cards and the work plan.
- Sönke Ahrens, *How to Take Smart Notes*.

## License

Kaster is open source under the [MIT License](LICENSE). The bundled Typst packages keep their own licenses, listed in [`Resources/Typst/NOTICE.md`](Resources/Typst/NOTICE.md).
