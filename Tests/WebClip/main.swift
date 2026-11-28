@testable import NotebauerCore
import Foundation

// Citation tags win, several authors are kept, dates are normalised, entities decoded.
let scholarly = """
<html><head><title>Ignore me | Journal</title>
<meta name="citation_title" content="The Council of Nicaea &amp; Its Creed">
<meta name="citation_author" content="Ayres, Lewis">
<meta name="citation_author" content="Behr, John">
<meta name="citation_publication_date" content="2004/7/1">
<meta name="citation_journal_title" content="Journal of Early Christian Studies">
<meta property="og:site_name" content="Project Muse">
<link rel="canonical" href="/article/123">
</head><body></body></html>
"""
let a = WebPageMetadata.parse(html: scholarly, url: URL(string: "https://muse.jhu.edu/pub/1/article/123?x=1"))
precondition(a.title == "The Council of Nicaea & Its Creed", a.title)
precondition(a.authors == ["Ayres, Lewis", "Behr, John"], "\(a.authors)")
precondition(a.published == "2004-07-01", a.published)
precondition(a.site == "Project Muse", a.site)
precondition(a.url?.absoluteString == "https://muse.jhu.edu/article/123", a.url?.absoluteString ?? "")

// A news page: Open Graph and JSON-LD (inside @graph), authors as objects, ISO timestamp.
let news = """
<html><head><meta property="og:title" content="Why the Fathers Still Matter">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Site"},
{"@type":"NewsArticle","headline":"Why the Fathers Still Matter","datePublished":"2023-11-05T09:30:00Z",
"author":[{"@type":"Person","name":"Jane Doe"},{"@type":"Person","name":"John Roe"}],"publisher":{"@type":"Organization","name":"The Atlantic"}}]}</script>
<meta name="author" content="https://example.com/staff/jane">
</head></html>
"""
let b = WebPageMetadata.parse(html: news, url: URL(string: "https://www.theatlantic.com/ideas/fathers"))
precondition(b.title == "Why the Fathers Still Matter")
precondition(b.authors == ["Jane Doe", "John Roe"], "\(b.authors)")   // a profile link isn't an author
precondition(b.published == "2023-11-05", b.published)
precondition(b.site == "The Atlantic", b.site)

// A bare page: <title>, <time>, the host as the site; "A and B" splits; written dates parse.
let bare = "<html><head><title> A  Plain\nPage </title><meta name=\"author\" content=\"Mary Smith and Tom Brown\"></head><body><time datetime=\"2021-3-9\">March</time></body></html>"
let c = WebPageMetadata.parse(html: bare, url: URL(string: "https://www.example.org/x"))
precondition(c.title == "A Plain Page" && c.site == "example.org" && c.published == "2021-03-09", "\(c)")
precondition(c.authors == ["Mary Smith", "Tom Brown"], "\(c.authors)")
precondition(WebPageMetadata.isoDate("March 1, 2024") == "2024-03-01")
precondition(WebPageMetadata.isoDate("2019") == "2019")
precondition(WebPageMetadata.readableDate("2024-03-01") == "March 1, 2024" && WebPageMetadata.readableDate("2024-03") == "March 2024")
precondition(WebPageMetadata.decodeEntities("&#8220;Hi&#x201D; &amp; bye") == "“Hi” & bye")

// The card: header metadata, quoted passage, citation, and a snapshot link from the vault's top.
var card = WebClipCard(title: "Why the Fathers Still Matter", authors: ["Jane Doe", "John Roe"], published: "2023-11-05",
                       site: "The Atlantic", url: "https://www.theatlantic.com/ideas/fathers", accessed: "2026-11-27",
                       passage: "First line\n\nSecond: line")
card.note = "Use in chapter 2."
card.snapshot = "Attachments/Web Clips/Why the Fathers Still Matter — The Atlantic.pdf"
let markdown = card.markdown
precondition(markdown.hasPrefix("---\ntype: webpage\nsource: \"https://www.theatlantic.com/ideas/fathers\"\nauthor: Jane Doe; John Roe\npublished: 2023-11-05\nsite: The Atlantic\naccessed: 2026-11-27\n"), markdown)
precondition(markdown.contains("# Why the Fathers Still Matter\n\n> First line\n>\n> Second: line\n\nUse in chapter 2.\n\n"), markdown)
precondition(markdown.contains("Jane Doe and John Roe, “Why the Fathers Still Matter”, *The Atlantic*, November 5, 2023, <https://www.theatlantic.com/ideas/fathers> (accessed November 27, 2026)."), markdown)
precondition(markdown.contains("Snapshot: [Why the Fathers Still Matter — The Atlantic.pdf](/Attachments/Web%20Clips/Why%20the%20Fathers%20Still%20Matter%20%E2%80%94%20The%20Atlantic.pdf)"), markdown)
precondition(NotebauerFrontmatter.value("site", in: markdown) == "The Atlantic")
precondition(NotebauerFrontmatter.value("snapshot", in: markdown) == "/Attachments/Web Clips/Why the Fathers Still Matter — The Atlantic.pdf")
precondition(WebClipCard.snapshotName(title: "A/B: C?", site: "Site") == "A-B- C- — Site")
precondition(WebClipCard.snapshotName(title: "The Atlantic Daily", site: "The Atlantic") == "The Atlantic Daily")
print("Web clips read citation, Open Graph and JSON-LD details and become research cards with a citation and snapshot link.")
