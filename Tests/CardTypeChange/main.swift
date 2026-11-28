@testable import NotebauerCore
import Foundation

// Changing a card's type adds the new type's sections it lacks, at the end, and changes nothing else.
let quick = "#replacement\n\n# test\n"
let research = NotebauerMode.research.addingMissingSections(to: quick)
precondition(research == "#replacement\n\n# test\n\n## Quotation\n\n> \n\n## Response\n", research.debugDescription)
precondition(NotebauerMode.research.addingMissingSections(to: research) == research, "adding twice changes nothing")

// Sections already there (in any case or spacing) are not repeated; only the missing one is added.
let partial = "# Idea\n\nSome thoughts.\n\n## response\n\nMine.\n"
let partialResearch = NotebauerMode.research.addingMissingSections(to: partial)
precondition(partialResearch == "# Idea\n\nSome thoughts.\n\n## response\n\nMine.\n\n## Quotation\n\n> \n", partialResearch.debugDescription)

// A Zettel gains Related cards; frontmatter and body are kept exactly.
let withMeta = "---\nuid: abc12345\n---\n# Idea\n\nBody [[Link]].\n"
let zettel = NotebauerMode.zettel.addingMissingSections(to: withMeta)
precondition(zettel == withMeta + "\n## Related cards\n", zettel.debugDescription)

// Bibliography fields are added only when missing, matched by name.
let source = "# A book\n\nauthor: Someone\n"
precondition(NotebauerMode.bibliography.addingMissingSections(to: source) == "# A book\n\nauthor: Someone\n\nYear: \n")

// A Quick card's template has no sections, so becoming Quick changes nothing.
precondition(NotebauerMode.quick.addingMissingSections(to: research) == research)

// Windows line endings stay Windows line endings.
let crlf = "# test\r\n\r\nBody\r\n"
let crlfResearch = NotebauerMode.research.addingMissingSections(to: crlf)
precondition(crlfResearch == "# test\r\n\r\nBody\r\n\r\n## Quotation\r\n\r\n> \r\n\r\n## Response\r\n", crlfResearch.debugDescription)
precondition(!crlfResearch.replacingOccurrences(of: "\r\n", with: "").contains("\n"), "no bare line feeds")

// An empty draft just gets the sections.
precondition(NotebauerMode.research.addingMissingSections(to: "") == "\n\n## Quotation\n\n> \n\n## Response\n")

print("Card type change: missing sections added once, at the end, nothing else changed passed")
