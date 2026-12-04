//! Swift's UIDRepair: keeps permanent uids unique. A card copied outside Notebauer (Finder,
//! Obsidian) carries its original's uid, and Notebauer would treat the two as one card. The oldest
//! card keeps the uid; every newer copy gets a fresh one.

use std::collections::{BTreeMap, HashSet};
use std::io;
use std::sync::LazyLock;

use regex::Regex;

use crate::drafts::{new_uid, set_field, UID};
use crate::Vault;

static COPY_SUFFIX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(^|[ _-])copy( [0-9]+)?$").unwrap());
static NUMBER_SUFFIX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r" [0-9]+$").unwrap());

#[derive(Debug, Clone, PartialEq)]
pub struct UidFix {
    /// The copy that gets a new uid.
    pub id: String,
    pub title: String,
    /// The card that keeps the uid.
    pub keeper: String,
    pub uid: String,
    /// The copy's text when the fix was planned; the write needs the file to still hold it.
    pub original: String,
    pub text: String,
}

/// "Canon copy", "Canon copy 2", "Copy of Canon", "Canon 2": the names Finder, Obsidian and
/// Notebauer give duplicates.
pub fn looks_like_copy(id: &str) -> bool {
    let file = id.rsplit('/').next().unwrap_or(id);
    let name = file.strip_suffix(".md").or_else(|| file.strip_suffix(".MD")).unwrap_or(file).to_lowercase();
    name.starts_with("copy of ") || COPY_SUFFIX.is_match(&name) || (NUMBER_SUFFIX.is_match(&name) && !name.contains('-'))
}

/// "“Copy of Canon” had the same permanent ID as “Canon”; it now has its own."
pub fn uid_repair_message(fixes: &[UidFix]) -> String {
    match fixes {
        [] => String::new(),
        [fix] => format!("“{}” had the same permanent ID as “{}”; it now has its own.", fix.title, fix.keeper),
        _ => format!("{} copied cards had the same permanent ID as their originals; each now has its own.", fixes.len()),
    }
}

impl Vault {
    /// Fixes for every uid on more than one card. Age is the file's creation date (then its
    /// modification date, then its path), and a file named like a copy is always the copy.
    pub fn duplicate_uid_fixes(&self) -> io::Result<Vec<UidFix>> {
        let cards = self.list()?;
        let mut sharing: BTreeMap<String, Vec<_>> = BTreeMap::new();
        for card in &cards {
            if let Some(uid) = card.uid.as_deref().filter(|uid| !uid.is_empty()) {
                sharing.entry(uid.to_owned()).or_default().push(card);
            }
        }
        sharing.retain(|_, list| list.len() > 1);
        if sharing.is_empty() {
            return Ok(Vec::new());
        }
        let mut used: HashSet<String> = cards.iter().filter_map(|card| card.uid.clone()).collect();
        let mut fixes = Vec::new();
        for (_, mut list) in sharing {
            let age = |id: &str, modified: Option<f64>| self.created_at(id).ok().flatten().or(modified).unwrap_or(f64::INFINITY);
            list.sort_by(|a, b| {
                looks_like_copy(&a.id).cmp(&looks_like_copy(&b.id))
                    .then(age(&a.id, a.modified_at).total_cmp(&age(&b.id, b.modified_at)))
                    .then(a.id.cmp(&b.id))
            });
            let keeper = list[0].title.clone();
            for copy in &list[1..] {
                let original = self.read(&copy.id)?;
                let mut uid = new_uid()?;
                while used.contains(&uid) {
                    uid = new_uid()?;
                }
                let mut text = original.clone();
                if set_field(&mut text, &UID, format!("uid: {uid}")).is_err() || text == original {
                    continue;
                }
                used.insert(uid.clone());
                fixes.push(UidFix { id: copy.id.clone(), title: copy.title.clone(), keeper: keeper.clone(), uid, original, text });
            }
        }
        Ok(fixes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copy_names() {
        for name in ["Quick/Canon copy.md", "Quick/Canon copy 2.md", "Quick/Copy of Canon.md", "Quick/Canon 2.md", "Canon_copy.md"] {
            assert!(looks_like_copy(name), "{name}");
        }
        for name in ["Quick/Canon.md", "Zettel/21-3a Canon 2.md", "Quick/Copyright.md"] {
            assert!(!looks_like_copy(name), "{name}");
        }
    }

    #[test]
    fn the_copy_gets_a_new_uid_and_the_original_keeps_it() {
        let root = std::env::temp_dir().join(format!("uid-repair-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("Quick")).unwrap();
        let text = "---\nuid: abc123\n---\n# Canon\n\nBody\n";
        std::fs::write(root.join("Quick/Canon copy.md"), text).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(root.join("Quick/Canon.md"), text).unwrap();
        std::fs::write(root.join("Quick/Other.md"), "---\nuid: zzz999\n---\n# Other\n").unwrap();
        let vault = Vault::open(&root).unwrap();
        let fixes = vault.duplicate_uid_fixes().unwrap();
        assert_eq!(fixes.len(), 1);
        assert_eq!(fixes[0].id, "Quick/Canon copy.md");
        assert_ne!(fixes[0].uid, "abc123");
        assert_eq!(fixes[0].text, format!("---\nuid: {}\n---\n# Canon\n\nBody\n", fixes[0].uid));
        assert_eq!(uid_repair_message(&fixes), format!("“{}” had the same permanent ID as “{}”; it now has its own.", fixes[0].title, fixes[0].keeper));
        let _ = std::fs::remove_dir_all(&root);
    }
}
