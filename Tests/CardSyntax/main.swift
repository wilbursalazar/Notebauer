@testable import NotebauerCore
import Foundation

// One definition of links, tags, frontmatter and titles: every reader agrees on the same card.
let card = """
---
uid: abc12345
...
# Canon

See [[Zettel/Apostolic succession#Origins|succession]] and ![[Diagram]] and \\[[escaped]].
Inline `[[not a link]]` stays code. A URL fragment https://x.org/#notatag is no tag; #canon is.

```
[[In a code block]] #alsotag
```

    [[Indented code]]
"""

// Wiki links: real ones only; embeds only when asked.
let links = CardSyntax.wikiLinks(in: card)
precondition(links.map(\.raw) == ["Zettel/Apostolic succession#Origins|succession"], "\(links.map(\.raw))")
precondition(CardSyntax.wikiLinks(in: card, includeEmbeds: true).map(\.raw) == ["Zettel/Apostolic succession#Origins|succession", "Diagram"])
let target = links[0].target
precondition(target.path == "Zettel/Apostolic succession" && target.fragment == "Origins" && target.alias == "succession" && target.name == "Apostolic succession" && target.label == "succession")
precondition(CardSyntax.WikiTarget(" /Folder/Card.md ").path == "Folder/Card" && CardSyntax.WikiTarget("Card#Part").label == "Card#Part" && CardSyntax.WikiTarget("#Part").path.isEmpty)

// The library's backlinks, rename, preview and register read the same links.
func libraryCard(_ path: String, _ content: String) -> LibraryCard { LibraryCard(url: URL(fileURLWithPath: "/v/\(path).md"), path: path, title: path, cardID: nil, content: content) }
let graph = LibraryLinks.build(cards: [libraryCard("Canon", card), libraryCard("Zettel/Apostolic succession", "# A"), libraryCard("In a code block", "# C"), libraryCard("Indented code", "# I")])
precondition(graph.outgoing["Canon"] == ["Zettel/Apostolic succession"], "Links inside code are not backlinks: \(String(describing: graph.outgoing["Canon"]))")
let renamed = NotebauerVault.rewriteLinks(in: card, from: ["Diagram", "In a code block"], to: "Figure")!
precondition(renamed.contains("![[Figure]]") && renamed.contains("[[In a code block]]"), "Rename follows embeds but never edits code")
let previewed = NotebauerTypesetter.rewriteWikiLinks(card, links: false)
precondition(previewed.contains("See succession and") && previewed.contains("[[In a code block]]") && previewed.contains("`[[not a link]]`"), previewed)
precondition(KeywordRegister.entry(in: "- Canon: [[A]], `[[code]]`, [[B|Bee]]")?.links == ["A", "B|Bee"])

// Tags: the same everywhere; a URL fragment is not a tag, and neither is code (like links,
// and as in Obsidian): a Typst drawing's #cetz.canvas or inline `#include` never becomes a tag.
precondition(CardSyntax.tags(in: card) == ["canon"], "\(CardSyntax.tags(in: card))")
precondition(CardSyntax.tags(in: "# T\n\n```typst\n#cetz.canvas({})\n```\nand `#notatag` but #real") == ["real"])
precondition(CardSyntax.firstTag(in: "```\n#code\n```\n#first") == "first")
precondition(CardSyntax.tags(in: "~~~\n#tilde\n~~~\n#after") == ["after"])
precondition(NotebauerText.tags(card) == CardSyntax.tags(in: card) && LibraryIndex.tags(in: card) == CardSyntax.tags(in: card))
precondition(CardSyntax.firstTag(in: card) == "canon" && NotebauerTypesetter.firstTag(in: card) == "canon")

// Frontmatter: `---` opens; `---` or `...` closes; every reader agrees.
precondition(NotebauerFrontmatter.fields(in: card)["uid"] == "abc12345" && NotebauerFrontmatter.value("uid", in: card) == "abc12345")
precondition(NoteEditing.title(in: card) == "Canon", "A '...' close ends the frontmatter for titles too")
precondition(NotebauerTypesetter.stripFrontmatter(card).hasPrefix("# Canon"))
precondition(MarkdownSource.lines(in: card).frontmatterEnd == 2)
let indented = " ---\nuid: x\n---\n# T"
precondition(NotebauerFrontmatter.fields(in: indented).isEmpty && MarkdownSource.lines(in: indented).frontmatterEnd == nil && NotebauerTypesetter.stripFrontmatter(indented) == indented, "An indented --- is not frontmatter anywhere")
precondition(CardSyntax.isFrontmatterOpening("\u{FEFF}---  ") && CardSyntax.isFrontmatterClosing("...\t") && !CardSyntax.isFrontmatterOpening("----x") && !CardSyntax.isFrontmatterClosing("…"))

// Titles: the heading, else the filename without its card ID, in the library and in rename alike.
let root = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-syntax-\(UUID().uuidString)", isDirectory: true).resolvingSymlinksInPath()
try! FileManager.default.createDirectory(at: root.appendingPathComponent("Zettel"), withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: root) }
let untitled = root.appendingPathComponent("Zettel/21-Apostolic succession.md")
try! Data("---\ncard_id: \"21\"\n---\nNo heading here.\n".utf8).write(to: untitled)
let scanned = LibrarySnapshot.load(folder: root)!.cards[0]
precondition(scanned.title == "No heading here." && scanned.title == NotebauerVault.displayTitle(for: untitled, text: scanned.content), scanned.title)
// With Themes on, the theme tag prints only as the header; with Themes off, tags stay in the body.
precondition(CardSyntax.removingFirstTag(from: "# T\n\n#method\n\nBody.\n") == "# T\n\nBody.\n")
precondition(CardSyntax.removingFirstTag(from: "# T\n\n#method #memory\n\nBody.") == "# T\n\n #memory\n\nBody.")
precondition(CardSyntax.removingFirstTag(from: "# T\n\nWatch first. #strategy #learning") == "# T\n\nWatch first.  #learning".replacingOccurrences(of: "  ", with: " "))
precondition(CardSyntax.removingFirstTag(from: "# T\n\n`#code` then #real") == "# T\n\n`#code` then ", "code is never the theme tag")
precondition(CardSyntax.removingFirstTag(from: "# T\n\nNo tags.") == "# T\n\nNo tags.")
let themedOn = NotebauerTypesetter.prepare("---\ncard_id: \"1\"\n---\n# T\n\n#method\n\nBody #method again.", links: false, themes: true)
precondition(themedOn.theme == "method" && themedOn.markdown == "# T\n\nBody #method again.", themedOn.markdown)
let themedOff = NotebauerTypesetter.prepare("# T\n\n#method\n\nBody.", links: false, themes: false)
precondition(themedOff.theme == nil && themedOff.markdown.contains("#method"), "Themes off: tags print inline, no header")
print("Card syntax: links, embeds, code, tags, frontmatter and titles agree everywhere passed")
