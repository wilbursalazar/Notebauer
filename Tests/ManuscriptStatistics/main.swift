@testable import NotebauerCore

let empty = ManuscriptStatistics(text: "")
precondition(empty.words == 0 && empty.characters == 0 && empty.readingMinutes == 0 && empty.estimatedPages == 0)
let punctuation = ManuscriptStatistics(text: "# ** ...")
precondition(punctuation.words == 0)
let text = ManuscriptStatistics(text: "Don't stop—café re-read.\n")
precondition(text.words == 4)
precondition(text.characters == 25 && text.charactersWithoutWhitespace == 22)
precondition(ManuscriptStatistics(text: "e\u{301}").words == 1)
precondition(ManuscriptStatistics(text: "e\u{301}").characters == 1)
let long = ManuscriptStatistics(text: String(repeating: "word ", count: 501))
precondition(long.words == 501 && long.readingMinutes == 3 && long.estimatedPages == 3)
print("ManuscriptStatistics passed")
