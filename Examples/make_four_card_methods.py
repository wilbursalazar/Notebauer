# Builds "Four Card Methods", a Notebauer vault about Luhmann, Eco, Holiday–Greene and Nabokov.
# Quotations marked (paraphrase) restate the source; check page numbers against your edition.
# Usage: python3 Examples/make_four_card_methods.py "<new folder>"  (refuses to overwrite an existing folder)
import os, sys

root = sys.argv[1]
os.makedirs(root, exist_ok=False)

def zid(card_id, title):
    return card_id.replace("/", "-") + "-" + title

def z(card_id, title):          # an aliased link to a Zettel
    return f"[[{zid(card_id, title)}|{title}]]"

def zettel(card_id, title, tag, body, related=()):
    rel = "\n## Related cards\n\n" + "\n".join(f"- {r}" for r in related) + "\n" if related else ""
    return (f"Zettel/{zid(card_id, title)}.md",
            f'---\ncard_id: "{card_id}"\n---\n# {title}\n\n#{tag}\n\n{body.strip()}\n{rel}')

def research(title, tag, quote, source, response, *, heading="Quotation"):
    return (f"Research/{title}.md",
            f"# {title}\n\n#{tag}\n\n## {heading}\n\n{quote.strip()}\n\nSource: {source}\n\n## Response\n\n{response.strip()}\n")

def bib(title, author, year, extra, tag):
    return (f"Bibliography/{title}.md", f"# {title}\n\nAuthor: {author}\nYear: {year}\n{extra}\n#{tag}\n")

cards = []
LUH, ECO, NAB = "Luhmann's slip box", "Eco's card file", "Nabokov's novel on cards"
add = cards.append

# ── Bibliography ────────────────────────────────────────────────────────────
add(bib("Communicating with Slip Boxes", "Niklas Luhmann", "1981", "Original: \"Kommunikation mit Zettelkästen. Ein Erfahrungsbericht\"\nIn: Öffentliche Meinung und sozialer Wandel, ed. H. Baier et al.\n", "luhmann"))
add(bib("Niklas Luhmann's Card Index", "Johannes F. K. Schmidt", "2018", "Subtitle: The Fabrication of Serendipity\nIn: Sociologica 12 (1)\n", "luhmann"))
add(bib("How to Write a Thesis", "Umberto Eco", "1977 (English 2015)", "Translators: Caterina Mongiat Farina and Geoff Farina\nPublisher: MIT Press\n", "eco"))
add(bib("The Notecard System", "Ryan Holiday", "2013", "Full title: The Notecard System: The Key for Remembering, Organizing and Using Everything You Read\nPublished: ryanholiday.net (essay)\n", "commonplace"))
add(bib("Strong Opinions", "Vladimir Nabokov", "1973", "Collects interviews, including the Paris Review interview with Herbert Gold (1967)\n", "nabokov"))
add(bib("The Original of Laura", "Vladimir Nabokov", "2009", "Unfinished novel, published with facsimiles of its 138 index cards\nEditor: Dmitri Nabokov\n", "nabokov"))
add(bib("How to Take Smart Notes", "Sönke Ahrens", "2017", "", "luhmann"))

# ── Research (Eco-style reading cards: quotation + response) ────────────────
add(research("The slip box as a partner", "luhmann",
    "> A slip box that is worked with for years becomes a partner in communication: it answers back with connections its owner had forgotten. (paraphrase)",
    "[[Communicating with Slip Boxes]], sec. II",
    f"The box is not storage but a second mind with its own memory. See {z('1', LUH)}."))
add(research("A fixed place for every card", "luhmann",
    "> Each card gets a fixed address, *feste Stellordnung*, so it never has to move and can always be referred to. (paraphrase)",
    "[[Communicating with Slip Boxes]], sec. III",
    f"The address is what makes links possible on paper. See {z('1/1', 'Fixed addresses')}."))
add(research("Branching without limit", "luhmann",
    "> Any card can be continued *inside* the sequence by adding a letter or number, so a line of thought can branch as far as it needs. (paraphrase)",
    "[[Communicating with Slip Boxes]], sec. III",
    f"Internal branching is how the box grows without a plan. See {z('1/1a', 'Branching inside the sequence')}."))
add(research("Two boxes, ninety thousand cards", "luhmann",
    "> Luhmann kept two collections, roughly 1951–1962 and 1963–1996, about 90,000 cards in all, plus a bibliography and a keyword register. (summary)",
    "[[Niklas Luhmann's Card Index]], pp. 4–7",
    f"The register stayed small: a few entry points per keyword, not an index of everything. See {z('1/3', 'The keyword register')}."))
add(research("Cards are a thinking tool", "luhmann",
    "> Without writing one cannot think, at least not in a way that is connected and can be built on. (paraphrase)",
    "[[Communicating with Slip Boxes]], sec. I",
    f"Writing the card is the thinking; the box keeps the result. See {z('1/4', 'Writing as thinking')}."))
add(research("Eco on reading cards", "eco",
    "> Make a reading card for every book you read: its full reference, a summary, the passages you may quote in quotation marks, and your own comments clearly marked as yours. (paraphrase)",
    "[[How to Write a Thesis]], ch. 4.2",
    f"Notebauer's Research template is this card: Quotation, then Response. See {z('2', ECO)}."))
add(research("Eco on kinds of cards", "eco",
    "> Besides bibliographic and reading cards, a thesis may need thematic cards, author cards, quotation cards and connection cards. (paraphrase)",
    "[[How to Write a Thesis]], ch. 4.2",
    f"Each kind answers a different question; see {z('2/1', 'Six kinds of card')}."))
add(research("Eco on the work plan", "eco",
    "> Write a provisional table of contents at the start and keep rewriting it; the plan organizes the cards, and the cards change the plan. (paraphrase)",
    "[[How to Write a Thesis]], ch. 3",
    f"The work plan is a living outline. See {z('2/2', 'The work plan')} and [[Thesis work plan]]."))
add(research("Greene reads, waits, then copies", "commonplace",
    "> Robert Greene marks a book as he reads, waits a week or two, then copies the marked passages onto cards, each tagged with a theme. (paraphrase)",
    "[[The Notecard System]]",
    f"The delay filters out what only seemed important. See {z('3', 'The commonplace notecard')}."))
add(research("A theme in the corner", "commonplace",
    "> Each card carries its theme or category written in the top corner, so a box of cards can be sorted by theme at a glance. (paraphrase)",
    "[[The Notecard System]]",
    f"Notebauer's Themes print a card's first tag in the corner for exactly this. See {z('3/1', 'Themes sort the box')}."))
add(research("One box per project", "commonplace",
    "> Cards are kept in boxes by project; when it is time to write, the cards for a chapter are pulled and laid out. (paraphrase)",
    "[[The Notecard System]]",
    f"The writing is assembly. See {z('3/2', 'Writing from the stack')}."))
add(research("The pattern precedes the thing", "nabokov",
    "Nabokov used index cards to draft a novel in pieces. Once he had a sense of its overall shape, he could work on a later scene while earlier passages were still unwritten.",
    "[[Strong Opinions]]; [interview with Herbert Gold, *The Paris Review*, issue 41 (Summer–Fall 1967)](https://www.theparisreview.org/interviews/4310/the-art-of-fiction-no-40-vladimir-nabokov)",
    f"A separate card makes a scene easy to draft before its neighbors. See {z('4', NAB)}.", heading="Summary"))
add(research("A novel left as cards", "nabokov",
    "> *The Original of Laura* was published as Nabokov left it: 138 index cards, reproduced so the reader can see the order was never final. (summary)",
    "[[The Original of Laura]], editor's introduction",
    f"Cards keep a work rearrangeable to the end. See {z('4/2', 'Order is decided last')}."))

# ── Zettel 1: Luhmann (the center of the vault) ─────────────────────────────
add(zettel("1", "Luhmann's slip box", "luhmann", """
Luhmann wrote around seventy books and hundreds of articles with a box of numbered cards. Its parts:

```typst
#diagram(spacing: (6.5em, 1.5em), node-stroke: 0.5pt, node-corner-radius: 3pt,
  node((0,0), [Bibliography\\ box], name: <b>),
  node((1,0), [Main box:\\ numbered cards], name: <m>),
  node((2,0), [Keyword\\ register], name: <r>),
  edge(<b>, <m>, "->", label: [sources], label-side: left),
  edge(<r>, <m>, "->", label: [entry points], label-side: right),
  node((1,1), [card #sym.arrow.l.r card], stroke: (dash: "dashed")),
  edge(<m>, (1,1), "-", label: [links], label-side: left))
```
""", [z("1/1", "Fixed addresses"), z("1/3", "The keyword register"), "[[The slip box as a partner]]"]))

add(zettel("1/1", "Fixed addresses", "luhmann", """
Every card has an address that never changes, so any card can point to any other, even on paper.

```typst
#diagram(spacing: (1.6em, 0.5em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,1), [21]),
  node((1,0), [21/1]), node((1,2), [21/2]),
  node((2,0), [21/1a]), node((2,1), [21/1b]),
  node((3,0), [21/1a1]),
  edge((0,1), (1,0), "->"), edge((0,1), (1,2), "->"),
  edge((1,0), (2,0), "->"), edge((1,0), (2,1), "->"),
  edge((2,0), (3,0), "->"))
```
""", [z("1", LUH), z("1/1a", "Branching inside the sequence"), "[[A fixed place for every card]]"]))

add(zettel("1/1a", "Branching inside the sequence", "luhmann", """
A new thought goes right behind the card it continues. Between **21/1** and **21/2** there is always room: **21/1a**.

```typst
#diagram(spacing: (1.8em, 1em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [21/1]), node((2,0), [21/2]),
  node((1,1), [21/1a], stroke: 1pt, fill: luma(235)),
  edge((0,0), (2,0), "-", stroke: (dash: "dashed")),
  edge((0,0), (1,1), "->", [continue]),
  edge((1,1), (2,0), "->"))
```

Notebauer: **Branch** gives 21/1 → 21/1a, **Continue** gives 21/1 → 21/2.
""", [z("1/1", "Fixed addresses"), z("1/2", "Links across the box"), "[[Branching without limit]]"]))

add(zettel("1/2", "Links across the box", "luhmann", """
Branching keeps related cards *near*; links connect cards that are *far* apart. A card on law at 7/3 can point to a card on systems at 21/1a.

```typst
#diagram(spacing: (2.2em, 1em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [7/3 law]), node((0,1), [7/3a]),
  node((2,0), [21/1 systems]), node((2,1), [21/1a]),
  edge((0,0), (0,1), "->"), edge((2,0), (2,1), "->"),
  edge((0,1), (2,1), "<->", stroke: (dash: "dashed"), [link]))
```
""", [z("1/1a", "Branching inside the sequence"), z("1/3", "The keyword register")]))

add(zettel("1/3", "The keyword register", "luhmann", """
The register lists a keyword and **one to three** entry cards, not every card on the topic. From an entry card, links and branches lead on.

In Notebauer each keyword is an index card in the **Index** (open it from the library); printed, every entry shows its card number, so the paper Index finds cards in the box.

```typst
#diagram(spacing: (4.2em, 1.5em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [Register: "memory"]),
  node((1,0), [2/4]), node((2,0), [2/4a]), node((2,1), [11/2]),
  edge((0,0), (1,0), "->"), edge((1,0), (2,0), "->", label: [branch]), edge((2,0), (2,1), "->", label: [link], label-side: left))
```
""", [z("1", LUH), "[[Keyword register]]", "[[Two boxes, ninety thousand cards]]"]))

add(zettel("1/4", "Writing as thinking", "luhmann", """
A card is written in your own words, as a full sentence that stands alone. Then it is filed and linked. The workflow:

```typst
#diagram(spacing: (1.2em, 1em), node-stroke: 0.5pt, node-corner-radius: 3pt,
  node((0,0), [Read]), edge("->"),
  node((1,0), [Note on\\ the source]), edge("->"),
  node((2,0), [Card in\\ own words]), edge("->"),
  node((3,0), [File behind\\ a related card]), edge("->"),
  node((4,0), [Link +\\ register]))
```
""", [z("1/1a", "Branching inside the sequence"), "[[Cards are a thinking tool]]"]))

add(zettel("1/5", "Serendipity by design", "luhmann", """
Because cards are filed by *connection*, not by topic, looking up one card shows unexpected neighbours. Schmidt calls this the fabrication of serendipity.

- Search finds what you asked for.
- The sequence shows what sits *next to* it.
- Links show what you once decided belongs with it.
""", [z("1/2", "Links across the box"), "[[Niklas Luhmann's Card Index]]"]))

# ── Zettel 2: Eco ───────────────────────────────────────────────────────────
add(zettel("2", "Eco's card file", "eco", """
Eco's method is built for one project with a deadline: the thesis. Cards are made from sources, then arranged by a plan.

```typst
#diagram(spacing: (1.1em, 1em), node-stroke: 0.5pt, node-corner-radius: 3pt,
  node((0,0), [Bibliography\\ cards]), edge("->"),
  node((1,0), [Reading\\ cards]), edge("->"),
  node((2,0), [Thematic +\\ quotation cards]), edge("->"),
  node((3,0), [Work plan]), edge("->"),
  node((4,0), [Chapter]),
  edge((3,0), (2,0), "->", bend: -40deg, [revise]))
```
""", [z("2/1", "Six kinds of card"), z("2/2", "The work plan"), "[[Eco on reading cards]]"]))

add(zettel("2/1", "Six kinds of card", "eco", """
| Card | Answers |
|---|---|
| Bibliographic | What exists, and where? |
| Reading | What does this source say? |
| Thematic | What do sources say on one topic? |
| Author | What does one author argue? |
| Quotation | What exactly was said, on which page? |
| Connection | How do two ideas meet? |
""", [z("2", ECO), "[[Eco on kinds of cards]]"]))

add(zettel("2/2", "The work plan", "eco", """
A provisional table of contents written first and rewritten often. Cards are filed under its chapters; when a card fits nowhere, the plan changes.

Notebauer: a card that links the chapters' cards in plan order, such as [[Thesis work plan]]. (Notebauer can't yet print the linked cards in that order.)
""", [z("2", ECO), "[[Eco on the work plan]]"]))

add(zettel("2/3", "Quote exactly or not at all", "eco", """
Eco's rule for quotation cards: copy the words exactly, in quotation marks, with the page; put your own comments in brackets so you never mistake them for the author's.

A Research card's two sections keep that line: **Quotation** above, **Response** below.
""", [z("2/1", "Six kinds of card"), z("1/4", "Writing as thinking")]))

# ── Zettel 3: Holiday–Greene commonplace ────────────────────────────────────
add(zettel("3", "The commonplace notecard", "commonplace", """
Robert Greene's system, described by Ryan Holiday: read with a pencil, wait, then copy what still matters onto cards, each with a theme.

```typst
#diagram(spacing: (1.1em, 1em), node-stroke: 0.5pt, node-corner-radius: 3pt,
  node((0,0), [Read +\\ mark]), edge("->"),
  node((1,0), [Wait a\\ week or two]), edge("->"),
  node((2,0), [Copy to card,\\ theme in corner]), edge("->"),
  node((3,0), [Box by\\ project]), edge("->"),
  node((4,0), [Lay out\\ + write]))
```
""", [z("3/1", "Themes sort the box"), "[[Greene reads, waits, then copies]]"]))

add(zettel("3/1", "Themes sort the box", "commonplace", """
A theme in the corner lets a whole box be re-sorted by hand in minutes. Unlike Luhmann's addresses, themes are broad and a card has one.

```typst
#cetz.canvas({
  import cetz.draw: *
  for (i, t) in ("STRATEGY", "POWER", "HISTORY").enumerate() {
    let x = i * 3.2
    rect((x, 0), (x + 2.8, 1.7), stroke: 0.5pt)
    content((x + 0.1, 1.55), anchor: "north-west", text(size: 6pt, weight: "bold", t))
    line((x + 0.2, 0.9), (x + 2.6, 0.9), stroke: 0.3pt + luma(160))
    line((x + 0.2, 0.6), (x + 2.6, 0.6), stroke: 0.3pt + luma(160))
    line((x + 0.2, 0.3), (x + 2.0, 0.3), stroke: 0.3pt + luma(160))
  }
})
```

In Notebauer, turn on Themes: a card's first tag prints there.
""", [z("3", "The commonplace notecard"), "[[A theme in the corner]]"]))

add(zettel("3/2", "Writing from the stack", "commonplace", """
When a chapter is due, pull its theme's cards, spread them out, order them, and write through the stack. The book is assembled from material gathered over years.

Notebauer: **Themes** in the library lists a theme's cards; drag them into order and print the stack.
""", [z("3/1", "Themes sort the box"), "[[One box per project]]"]))

# ── Zettel 4: Nabokov ───────────────────────────────────────────────────────
add(zettel("4", "Nabokov's novel on cards", "nabokov", """
Nabokov composed novels on ruled index cards, in pencil, writing whichever scene the pattern allowed and filling the gaps later, like a crossword.

```typst
#cetz.canvas({
  import cetz.draw: *
  let filled = ((0,2), (3,2), (1,1), (4,1), (2,0), (0,0))
  for x in range(5) { for y in range(3) {
    let f = filled.contains((x, y))
    rect((x * 0.95, y * 0.55), (x * 0.95 + 0.82, y * 0.55 + 0.45), stroke: 0.5pt, fill: if f { luma(225) } else { none })
  } }
  content((5.2, 0.8), anchor: "west", text(size: 6pt)[scenes written so far,\\ in no particular order])
})
```
""", [z("4/1", "Pencil and eraser"), "[[The pattern precedes the thing]]"]))

add(zettel("4/1", "Pencil and eraser", "nabokov", """
Each card held a passage that could be rewritten, replaced or moved without recopying the rest. Revision happens one card at a time.

Notebauer: one card per scene; the file is the card, so rewriting never disturbs its neighbours.
""", [z("4", NAB), z("4/2", "Order is decided last")]))

add(zettel("4/2", "Order is decided last", "nabokov", """
Cards let the order of scenes stay open until the end. *The Original of Laura* shows a book still in that state.

```typst
#diagram(spacing: (1.2em, 1em), node-stroke: 0.5pt, node-corner-radius: 3pt,
  node((0,0), [Pattern\\ (in the head)]), edge("->"),
  node((1,0), [Scenes on\\ cards, any order]), edge("->"),
  node((2,0), [Shuffle +\\ arrange]), edge("->"),
  node((3,0), [Typed\\ manuscript]),
  edge((2,0), (1,0), "->", bend: 40deg, [rewrite]))
```

See the sample novel in [[Novel in cards - read me]].
""", [z("4/1", "Pencil and eraser"), "[[A novel left as cards]]"]))

# ── Zettel 5: comparison and synthesis ──────────────────────────────────────
add(zettel("5", "Four methods compared", "method", """
| | Unit | Ordered by | Made for |
|---|---|---|---|
| **Luhmann** | one idea | fixed address + links | a lifetime |
| **Eco** | source, theme | the work plan | one thesis |
| **Holiday–Greene** | passage | theme, project | a book |
| **Nabokov** | scene | decided last | a novel |
""", [z("1", LUH), z("2", ECO), z("3", "The commonplace notecard"), z("4", NAB), z("5/1", "What each method needs from Notebauer")]))

add(zettel("5/1", "What each method needs from Notebauer", "method", """
```typst
#diagram(spacing: (1.2em, 0.55em), node-stroke: 0.5pt, node-corner-radius: 2pt,
  node((0,0), [Luhmann]), node((2,0), [IDs, Branch/Continue, links, register]),
  node((0,1), [Eco]), node((2,1), [Research + Bibliography cards, outline]),
  node((0,2), [Holiday–Greene]), node((2,2), [Themes, theme stacks, print]),
  node((0,3), [Nabokov]), node((2,3), [manual order, folder per work]),
  edge((0,0), (2,0), "->"), edge((0,1), (2,1), "->"), edge((0,2), (2,2), "->"), edge((0,3), (2,3), "->"))
```
""", [z("5", "Four methods compared")]))

# ── Index card, register, work plan, Quick cards ────────────────────────────
add(("Index - Four card methods.md", f"""---
cardify_index: true
---
# Index - Four card methods

Start here.

- Luhmann: {z('1', LUH)}
- Eco: {z('2', ECO)}
- Holiday–Greene: {z('3', 'The commonplace notecard')}
- Nabokov: {z('4', NAB)}
- Compared: {z('5', 'Four methods compared')}
"""))

# The Index: one index card per keyword, listing its entry cards (printed with card numbers).
for subject, links in [
    ("Addresses", [z('1/1', 'Fixed addresses')]),
    ("Branching", [z('1/1a', 'Branching inside the sequence')]),
    ("Commonplace book", [z('3', 'The commonplace notecard'), z('3/1', 'Themes sort the box')]),
    ("Index cards (Nabokov)", [z('4', NAB)]),
    ("Keyword register", [z('1/3', 'The keyword register')]),
    ("Quotation", [z('2/3', 'Quote exactly or not at all')]),
    ("Serendipity", [z('1/5', 'Serendipity by design')]),
    ("Thesis", [z('2', ECO), z('2/2', 'The work plan')]),
    ("Writing", [z('1/4', 'Writing as thinking'), z('3/2', 'Writing from the stack')]),
]:
    add((f"Index/{subject}.md", "---\ncardify_index: true\n---\n# " + subject + "\n\n" + "\n".join("- " + link for link in links) + "\n"))

add(("Thesis - Work Plan/Thesis work plan.md", f"""# Thesis work plan

#eco

Provisional table of contents (Eco, ch. 3). Rewrite it as the cards change it.

1. Why cards at all: {z('1/4', 'Writing as thinking')}
2. The reading card: [[Eco on reading cards]]
3. Addresses and links: {z('1/1', 'Fixed addresses')}, {z('1/2', 'Links across the box')}
4. Themes and projects: {z('3/1', 'Themes sort the box')}
5. The writer's cards: {z('4', NAB)}
6. Conclusion: {z('5', 'Four methods compared')}
"""))

add(("Quick/Luhmann used A6 slips, not 3×5 cards.md", "# Luhmann used A6 slips, not 3×5 cards\n\nHow should Notebauer handle other card sizes? Holiday uses 4×6.\n"))
add(("Quick/Where did Luhmann put bibliographic notes?.md", "# Where did Luhmann put bibliographic notes?\n\nOn the back of the card, as I recall. Check Schmidt.\n"))
add(("Quick/Check the quotations against the editions.md", "# Check the quotations against the editions\n\nCards marked (paraphrase) or (summary) restate the source. Add exact wording and page numbers from your copy before quoting in print.\n"))

# ── Nabokov sample: a short invented story kept as ordered scene cards ─────
add(("Novel in cards/Novel in cards - read me.md", """# Novel in cards - read me

#nabokov

A short invented story kept the Nabokov way: one scene per card, written in a different order (3, 1, 5, 2, 4) from the one they are read in. Each card's `order:` sets its place; sort this folder **Manually** to read the story.
"""))
scenes = [
    (3, "The lake in winter", "Ice creaks under the boat house. Marta counts the planks to the place where her brother fell through, and stops one short."),
    (1, "A letter with no stamp", "The envelope was pushed under the door at night. Inside: a map of the lake, and one plank inked in red."),
    (5, "Thaw", "In March the ice goes grey and soft. Marta rows out alone and finds the red plank floating, nailed to nothing."),
    (2, "The brother's handwriting", "She compares the map with his school notebooks. The red ink is his. The date on the map is after the accident."),
    (4, "The boat house key", "Their mother kept the only key. It is still on her ring, polished by thirty winters of a thumb."),
]
for order, (pos, title, text) in enumerate(scenes, start=1):
    add((f"Novel in cards/{title}.md", f"---\norder: {pos}\n---\n# {title}\n\n#nabokov\n\n{text}\n"))

import time
now = time.time()
for n, (path, text) in enumerate(cards):
    full = os.path.join(root, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "x", encoding="utf-8") as f:
        f.write(text)
    stamp = now - (len(cards) - n) * 3600
    os.utime(full, (stamp, stamp))
print(len(cards), "files written")
