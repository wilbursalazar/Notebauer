# Notebauer user guide

[Back to Notebauer](../README.md)

## Start with a vault

A vault is a folder of Markdown notes. Notebauer creates one at `~/Documents/Notebauer` on first launch. To open an existing folder, including an Obsidian vault, choose **File → Choose Notes Folder…**. To experiment, open either of the [included sample vaults](../Examples).

Cards use ordinary Markdown filenames. An automatically named card follows its title, and Notebauer updates incoming links when it renames the file. A filename you choose with **Save As** or **Rename File** stays fixed when the title changes. If you want Notebauer to sort an existing vault into its card-type folders, **File → Organize Vault into Notebauer Folders** previews the moves, creates a ZIP backup, and updates links.

## Capture and cite

| Card | When to use it |
| --- | --- |
| **Quick** | Catch an idea before it disappears. Promote the card to Research or Zettel when you develop it. |
| **Research** | Record a passage or paraphrase, its source, and your response. A source can be a linked bibliography card, a manual citation, or a Zotero citation. |
| **Zettel** | Develop one idea at a time. The card has a numbered address and can link to ideas anywhere in the vault. |
| **Bibliography** | Keep source details in a card. The **Bibliography** view also collects citations already used across the vault. |

- **⌘N** starts a card using the default type in **Settings → Cards**. **Quick Capture** opens from other apps with **⌃⌥Space** while Notebauer is running. You can change the shortcut in Settings.
- **Live** styles the Markdown as you type. **Source** shows the text as stored. The selection toolbar handles common formatting, links, math, and citations.
- In the PDF or EPUB reader, select a passage and choose **Make Card**. For Zotero sources, **Cite Zotero Source…** lets you add a source with a page number. Use the source chip to edit its page or open the citation in Zotero when the linked item is available.

<img src="images/card-eco-reading.png" alt="A research card about reading cards, with a paraphrase, source and response" width="49%"> <img src="images/card-commonplace-themes.png" alt="Themes sort the box, a card with three illustrated theme labels" width="49%">

### Browser clipper

Open Notebauer once so macOS registers its URL handler. Select text in a web page and use **Notebauer Research Clipper**. Notebauer opens the clip for review and can save a PDF copy in the vault’s Attachments folder.

- In **Chrome**, open `chrome://extensions`, turn on **Developer mode**, and load [Extensions/Chrome](../Extensions/Chrome) with **Load unpacked**.
- In **LibreWolf**, download the [XPI](../Downloads/Notebauer-Clipper-LibreWolf.xpi), then open `about:addons` and choose **Install Add-on From File…** from the gear menu. Your LibreWolf setup must allow unsigned extensions.
- To test in **Firefox**, open `about:debugging`, choose **This Firefox → Load Temporary Add-on**, and select the [LibreWolf extension’s manifest](../Extensions/LibreWolf/manifest.json).

## Link, branch, and find

- Type `[[` to link a card. **⌘-click** opens the target. A link to a title that does not exist can create a Quick card. Find incoming links under **Backlinks**.
- **Continue** files the next card beside the current one in the same sequence, such as `21/1 → 21/2`. **Branch** goes one level deeper, such as `21/1 → 21/1a`. Use **Card → Numbered Tree** to browse the order.
- **Quick Open** (**⌘K**) finds cards by title, address or text. **Open Beside** in a saved tab’s context menu keeps two cards visible and editable.
- Right-click a card and choose **Add to Index…** to add it to a subject. The Index can also print subject cards. Enable **Themes** in Settings to use each card’s first tag as its theme, including as a small printed label.

## Arrange and draft

- Open **Library → Boards** to arrange cards. **Freeform** lets you move cards and group them into piles. **Tree** follows numbered Zettel branches. Right-click a folder and choose **Open Folder as Board** to follow the cards in that folder and its subfolders. Deleting a named board removes its arrangement and keeps its cards in the vault.
- Choose **Workspaces → Exposition** to start a manuscript. Its first line names the initial file. Exposition saves drafts in `Workspaces/Exposition`, where each manuscript stays a separate Markdown file.
- Drop a card, folder or stack onto an outline heading to add supporting cards to that section. Use **References** to open files beside the draft, and use the **Cards** and **Board** tabs to switch between views. For document output, choose **Print or Save PDF…** from the manuscript actions.
- To turn an existing card into a manuscript, use **Convert to Exposition**. This moves the Markdown file into Exposition. To keep a card in the slip box and use it as evidence, add it to the section’s stack.
- The **Debate** workspace connects cases, evidence, objections and replies. **Habit Tracker** and **To-Do List** provide print-ready working cards.

## Print cards or export PDFs

1. Switch the preview to **Index Card** and choose landscape or portrait. Set the type size and choose **Black only** or **Color**. To print on index stock, use a 3 × 5-inch paper size at **100%** in the print dialog.
2. **Print** or **Save PDF** outputs the current card. Long cards can continue onto multiple cards. Choose **Document** for letter-size or other full-page output using the printer’s paper settings.
3. To print a batch, select multiple cards, print a folder, right-click a Zettel for **Print Card and Its Branch**, or open **Unprinted** for cards new or changed since the last print. Batch printing uses index-card layout.

With link numbers enabled, an index card prints the address of a linked numbered card next to the link. **Black only** renders images in grayscale and renders plots using black and gray styling. **Color** keeps colored figures. Themes and the Index help you sort the physical cards.

## Math and diagrams

Use `$…$` or `$$…$$` for inline or display math, using Typst syntax such as `frac(a, b)` or LaTeX commands such as `\frac{a}{b}`. The bundled Physica package supplies notation including `pdv(f, t)` and `braket(psi, phi)`. Fenced `typst` blocks can render CeTZ drawings, CeTZ-Plot charts, and Fletcher diagrams offline. The [3-D surface card](../Examples/Math%20and%20Physics/A%20surface%20and%20its%20gradient.md) shows the full drawing code.

For form-based diagrams, choose **Card → Insert or Edit Diagram** and select a flowchart, timeline, Cartesian plane, or Venn diagram. Place the cursor in an existing diagram block to edit it through the same form.

<img src="images/math-bloch.png" alt="The Bloch sphere with a qubit state vector, state kets and Pauli matrices" width="49%"> <img src="images/math-box.png" alt="A particle in a box, with three wavefunctions drawn at their energy levels" width="49%">
<img src="images/math-saddle.png" alt="Level sets of a saddle, with contour lines and gradient arrows" width="49%">

## Appearance and local files

The appearance settings offer System, Pencil, Paper, Fog, Slate, Midnight and Harbor. Interface zoom (**⌘+**, **⌘−**, **⌘0**) changes the size of the on-screen controls. The PDF preview and printed card layout have their own settings.

Your vault contains the Markdown files, manuscripts and attachments. Notebauer keeps edits and typesetting local, and vault snapshots can be restored from Settings. Browser clipping and integrations such as Zotero communicate with their respective sources.

## Further reading

- [Niklas Luhmann’s Card Index at Bielefeld University](https://www.uni-bielefeld.de/fakultaeten/soziologie/forschung/luhmann-archiv/pdf/jschmidt_niklas-luhmanns-card-index_-sociologica_2018_12-1.pdf), by Johannes F. K. Schmidt.
- [Umberto Eco’s *How to Write a Thesis*](https://mitpress.mit.edu/9780262527132/how-to-write-a-thesis/), especially the chapters on index cards and the work plan.
- Sönke Ahrens, *How to Take Smart Notes*.
