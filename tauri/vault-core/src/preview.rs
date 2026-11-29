// A card's first words for the library list, without Markdown symbols.
// Mirrors Swift's `NotePreview.text` (Sources/App/NativeNoteList.swift).

use regex::Regex;
use std::sync::LazyLock;

static SYMBOLS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[\^[^\]]+\]|[*_>`=~]|^#+ |\[\[|\]\]|<!--[^>]*-->").unwrap()
});
static LINKS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[([^\]]*)\]\([^)]*\)").unwrap());
static HEADINGS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"#{1,6} ").unwrap());
static SPACE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());

/// The six colour labels a card can carry in its `color:` metadata.
pub const LABELS: [&str; 6] = ["red", "orange", "yellow", "green", "blue", "purple"];

/// Up to 220 characters from the body: the title line, blank lines and footnote
/// definitions are skipped, and at most four lines are read.
pub fn text(body: &str) -> String {
    let mut lines = Vec::new();
    let mut skipped_title = false;
    for line in body.split('\n') {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if !skipped_title && trimmed.starts_with("# ") {
            skipped_title = true;
            continue;
        }
        if trimmed.starts_with("[^") && trimmed.contains("]:") {
            continue;
        }
        lines.push(line);
        if lines.len() >= 4 {
            break;
        }
    }
    let joined = lines.join(" ");
    let plain = SYMBOLS.replace_all(&joined, "");
    let plain = LINKS.replace_all(&plain, "$1");
    let plain = HEADINGS.replace_all(&plain, "");
    let plain = SPACE.replace_all(&plain, " ");
    plain.trim().chars().take(220).collect()
}

/// The card's colour label, if its metadata names one of the six.
pub fn label(value: Option<&str>) -> Option<String> {
    let value = value?.to_ascii_lowercase();
    LABELS.contains(&value.as_str()).then_some(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_title_footnotes_and_markdown() {
        let body = "\n# Eco on reading cards\n\nRead **slowly** and see [[21/3a]] or [the note](x.md).\n[^1]: A footnote.\n## Part\nMore `code` here.";
        assert_eq!(text(body), "Read slowly and see 21/3a or the note. Part More code here.");
        assert_eq!(text("# Only a title\n"), "");
    }

    #[test]
    fn reads_at_most_four_lines_and_220_characters() {
        assert_eq!(text("a\nb\nc\nd\ne"), "a b c d");
        assert_eq!(text(&"x".repeat(300)).chars().count(), 220);
    }

    #[test]
    fn accepts_only_known_labels() {
        assert_eq!(label(Some("Blue")).as_deref(), Some("blue"));
        assert_eq!(label(Some("teal")), None);
        assert_eq!(label(None), None);
    }
}
