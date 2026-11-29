// Manual card order: Swift's saveManualOrder (Sources/App/ContentView+Folders.swift). After a drag,
// the cards in their new order get `order:` 10, 20, 30… in their front matter; only cards whose value
// changes are written, all of them or none. The editor saves first; the app passes the text it holds
// for open cards as `expected`, and gets back each written card's new text to refresh its baseline.

use std::collections::HashMap;
use std::io;
use std::sync::LazyLock;

use regex::Regex;

use crate::relocate::replace_text;
use crate::{drafts, Card, Vault};

static ORDER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^order:[^\r\n]*").unwrap());

/// The text with `order: value` set in its front matter (added, with a front matter if needed).
pub(crate) fn set_order(text: &str, value: &str) -> io::Result<Option<String>> {
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let line = format!("order: {value}");
    let mut result = text.to_owned();
    match drafts::field_range(text, &ORDER)? {
        Some(range) if range.is_empty() => result.insert_str(range.start, &format!("{line}{newline}")),
        Some(range) => {
            let current = text[range.clone()].trim_start_matches("order:").trim().trim_matches(['"', '\'']);
            if current == value {
                return Ok(None);
            }
            result.replace_range(range, &line);
        }
        None => {
            let bom = if text.starts_with('\u{feff}') { '\u{feff}'.len_utf8() } else { 0 };
            result.insert_str(bom, &format!("---{newline}{line}{newline}---{newline}"));
        }
    }
    Ok(Some(result))
}

impl Vault {
    /// Saves a dragged order. Returns (id, new text) for each card written, and their card data.
    pub fn save_manual_order(&self, ids: &[String], expected: &HashMap<String, String>) -> io::Result<(Vec<(String, String)>, Vec<Card>)> {
        let mut writes = Vec::new();
        for (index, id) in ids.iter().enumerate() {
            let original = self.read(id)?;
            if expected.get(id).is_some_and(|text| *text != original) {
                return Err(io::Error::other(format!("{id} changed on disk. Save or reopen it, then try again.")));
            }
            if let Some(updated) = set_order(&original, &((index + 1) * 10).to_string())? {
                writes.push((id.clone(), self.card_path(id)?, original, updated));
            }
        }
        let mut done: Vec<(std::path::PathBuf, String, String)> = Vec::new();
        for (id, file, original, updated) in &writes {
            if let Err(error) = replace_text(file, original, updated, id) {
                for (file, original, updated) in done.iter().rev() {
                    let _ = replace_text(file, updated, original, "");
                }
                return Err(error);
            }
            done.push((file.clone(), original.clone(), updated.clone()));
        }
        let mut cards = Vec::new();
        for (id, ..) in &writes {
            if let Some(card) = self.refresh_card(id)? {
                cards.push(card);
            }
        }
        Ok((writes.into_iter().map(|(id, _, _, text)| (id, text)).collect(), cards))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn sets_order_like_swift() {
        assert_eq!(set_order("# A", "10").unwrap().unwrap(), "---\norder: 10\n---\n# A");
        assert_eq!(set_order("---\ntitle: x\n---\n# A", "20").unwrap().unwrap(), "---\ntitle: x\norder: 20\n---\n# A");
        assert_eq!(set_order("---\norder: 5\n---\n", "30").unwrap().unwrap(), "---\norder: 30\n---\n");
        assert_eq!(set_order("---\norder: 30\n---\n", "30").unwrap(), None);
        assert_eq!(set_order("---\r\nx: 1\r\n---\r\nA", "10").unwrap().unwrap(), "---\r\nx: 1\r\norder: 10\r\n---\r\nA");
        assert!(set_order("---\nunterminated", "10").is_err());
    }

    #[test]
    fn saves_a_dragged_order_all_or_nothing() {
        let root = std::env::temp_dir().join(format!("notebauer-order-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("Quick")).unwrap();
        fs::write(root.join("Quick/A.md"), "# A").unwrap();
        fs::write(root.join("Quick/B.md"), "---\norder: 10\n---\n# B").unwrap();
        fs::write(root.join("Quick/C.md"), "# C").unwrap();
        let vault = Vault::open(&root).unwrap();
        let ids: Vec<String> = ["Quick/B.md", "Quick/C.md", "Quick/A.md"].iter().map(|s| s.to_string()).collect();
        let (written, cards) = vault.save_manual_order(&ids, &HashMap::new()).unwrap();
        // B already had order 10: only C and A are written.
        assert_eq!(written.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["Quick/C.md", "Quick/A.md"]);
        assert_eq!(cards.iter().map(|c| c.order).collect::<Vec<_>>(), [Some(20.0), Some(30.0)]);
        let mut expected = HashMap::new();
        expected.insert("Quick/A.md".to_string(), "# stale".to_string());
        let reversed: Vec<String> = ids.iter().rev().cloned().collect();
        assert!(vault.save_manual_order(&reversed, &expected).is_err());
        assert_eq!(fs::read_to_string(root.join("Quick/A.md")).unwrap(), "---\norder: 30\n---\n# A");
        fs::remove_dir_all(root).unwrap();
    }
}
