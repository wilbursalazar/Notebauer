import Foundation

/// Read-only statistics for the current manuscript's Markdown source.
struct ManuscriptStatistics: Equatable {
    static let enabledKey = "addon.manuscript-statistics.enabled"
    private static let wordPattern = try! NSRegularExpression(pattern: #"[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’\-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*"#)

    let words: Int
    let characters: Int
    let charactersWithoutWhitespace: Int

    init(text: String) {
        words = Self.wordPattern.numberOfMatches(in: text, range: NSRange(text.startIndex..., in: text))
        characters = text.count
        charactersWithoutWhitespace = text.lazy.filter { !$0.isWhitespace }.count
    }

    var readingMinutes: Int { words == 0 ? 0 : 1 + (words - 1) / 200 }
    var estimatedPages: Int { words == 0 ? 0 : 1 + (words - 1) / 250 }
}
