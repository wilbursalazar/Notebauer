# Wordbauer

**A writing desk and a paper slip box, built from the same Markdown cards.**

Save a passage with its source. Turn your response into a numbered idea. Lay the cards out on a board, keep them beside the chapter they support, or print them at **3 × 5 inches** and file them by address. Wordbauer is a native Mac app for the work between reading something and writing something of your own.

[**Download Wordbauer for Mac**](https://github.com/wilbursalazar/Kaster/releases/latest/download/Kaster-Mac.zip) · [Try a sample vault](#try-it-with-a-sample-vault) · [User guide](docs/USER_GUIDE.md) · macOS 13 or later

![Wordbauer showing a numbered card, its Markdown and diagram source, and the typeset index card in the print preview](docs/images/app-hero.jpg)

## Follow one idea from source to chapter

Try this with the included [Four Card Methods vault](Examples/Four%20Card%20Methods). It documents four ways to work with index cards, using the cards themselves to show how each method works.

1. **Keep the source and your response together.** Open [A fixed place for every card](Examples/Four%20Card%20Methods/Research/A%20fixed%20place%20for%20every%20card.md). The Research card records a paraphrase, links its source, and explains why the idea matters. For your own research, make a card from a PDF or EPUB highlight, or clip a selected passage from the web and optionally save a PDF copy of the page. You can attach a page-specific Zotero citation.
2. **Give your own idea an address.** Follow the Research card to [Fixed addresses](Examples/Four%20Card%20Methods/Zettel/1-1-Fixed%20addresses.md), Zettel `1/1`. Its branch, `1/1a`, is [Branching inside the sequence](Examples/Four%20Card%20Methods/Zettel/1-1a-Branching%20inside%20the%20sequence.md), and `1/2` is the next idea at the same level. Use **Branch** or **Continue** to extend your own sequences, and wiki links and backlinks to connect ideas across branches.
3. **Lay out an argument.** Put your claim, its source and a counterexample in a named board pile. Try another order or switch to Tree view to see how the numbered ideas branch. The board arranges references to the cards in your vault, so the same card can support more than one project.
4. **Write with the evidence in reach.** In **Workspaces → Exposition**, draft a chapter and drop a card, folder or stack onto the heading it supports. Open a card in a reference pane beside the draft. When the chapter is ready, print it or save it as a document PDF.
5. **File the same ideas on paper.** Print the Zettels as index cards, singly or as a branch. Links to numbered cards can print with their addresses, so you can follow a connection without the Mac. The **Unprinted** list helps you find new and changed cards the next time you print.

<img src="docs/images/card-luhmann-addresses.png" alt="Fixed addresses, printed as index card 1/1, with a tree of example addresses" width="49%"> <img src="docs/images/card-luhmann-branching.png" alt="Branching inside the sequence, printed as index card 1/1a, showing where a new card fits between two existing cards" width="49%">

![Exposition showing the manuscript Building a chapter from cards beside an open reference card](docs/images/app-exposition.jpg)

## What makes the workflow distinctive

- **Give a card three kinds of order.** Its address tells you where to file it. Its position on a board lets you test a sequence. Its place in a manuscript stack tells you which section it supports. Rearranging a chapter leaves the addresses in your slip box intact.
- **Make paper navigable.** Print a subject index, file a branch in order, and use the addresses printed beside links to move between cards. The preview shows the card’s chosen size and orientation, including its equations and figures.
- **Keep the files usable outside Wordbauer.** Cards and manuscripts are ordinary `.md` files in a folder you choose. Editing, linking, preview and typesetting run on your Mac.

## Equations, plots and diagrams belong on the card

Keep a derivation and its diagram together. Add inline or display math in Typst syntax or LaTeX commands. Put a drawing in a fenced `typst` block and Wordbauer renders it in the live print preview. Bundled packages support plots, contours, field lines, 3-D drawings and labeled diagrams. **Card → Insert or Edit Diagram** also gives you forms for flowcharts, timelines, Cartesian planes and Venn diagrams.

<img src="docs/images/math-surface.png" alt="A surface and its gradient, with a shaded three-dimensional mesh and partial derivatives" width="49%"> <img src="docs/images/math-hydrogen.png" alt="The hydrogen 2p orbital, with a density map and the Schrödinger equation" width="49%">
<img src="docs/images/math-feynman.png" alt="Electron–positron annihilation, with a Feynman diagram and the QED Lagrangian" width="49%"> <img src="docs/images/math-maxwell.png" alt="Maxwell’s equations beside electric field lines between two charges" width="49%">

Explore the [Math and Physics vault](Examples/Math%20and%20Physics) for the editable source of each card and [more rendered examples](docs/USER_GUIDE.md#math-and-diagrams).

## Use it for the work you do

- **Thesis or literature review.** Keep a card for each passage, link your synthesis to the sources it draws on, and gather the evidence for each section beside the draft. The Bibliography view gathers cited sources across the vault.
- **Essay, lecture or commonplace book.** Give useful passages a theme, spread the cards out on a board and turn a promising sequence into an outline. Themes can print in the corner of each card so the stack stays sortable on paper.
- **Fiction.** Write scenes in separate cards and sort the folder manually as the story takes shape. The [sample story](Examples/Four%20Card%20Methods/Novel%20in%20cards) shows five scenes with a reading order independent of their drafting order.
- **STEM study or teaching.** Put a definition, derivation and diagram on cards you can shuffle. Print a stack for review, or open the source and vary an equation or figure live.
- **Debate preparation.** Start with a resolution, build affirmative and negative cases, and connect evidence, objections and replies. The Debate workspace keeps the argument structure visible as it grows.

## Try it with a sample vault

1. [Download and unzip Wordbauer](https://github.com/wilbursalazar/Kaster/releases/latest/download/Kaster-Mac.zip). Move the app to Applications. Older releases still use the name **Kaster.app**. If macOS blocks the first launch, use **Open Anyway** in **System Settings → Privacy & Security**. The app is ad-hoc signed.
2. Get a local copy of this repository using **Code → Download ZIP** or Git. Open Wordbauer, choose **File → Choose Notes Folder…**, and select **Examples/Four Card Methods** or **Examples/Math and Physics**.
3. Open a numbered card, follow a link, and switch the preview to **Index Card**. Use **Save PDF** to try the card output before printing. To start with your own files, choose another folder of Markdown notes.

[All releases](https://github.com/wilbursalazar/Kaster/releases) · [Printing, boards, and browser clipper setup](docs/USER_GUIDE.md) · [CeTZ corresponding source](https://github.com/wilbursalazar/Kaster/releases/latest/download/Kaster-CeTZ-source.tar.gz)

## Build and license

Install the Apple Command Line Tools and [Typst](https://typst.app) 0.15.1, then run:

```sh
./scripts/build.sh
open build/Wordbauer.app
./scripts/test.sh
```

The build targets Apple silicon and Intel Macs. Set `KASTER_TYPST` to choose the Typst 0.15.1 executable to bundle.

Wordbauer’s code is distributed under the [MIT License](LICENSE). See the [bundled component notices](Resources/Typst/NOTICE.md), the [release component record](docs/RELEASE_COMPONENTS.md), and the [visual asset provenance](docs/ASSET_PROVENANCE.md).
