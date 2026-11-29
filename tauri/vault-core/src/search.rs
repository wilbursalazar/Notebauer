use super::Card;
use icu_normalizer::ComposingNormalizer;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"#([A-Za-z][\w/-]*)").unwrap());
static PRECEDES_TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\w#&/]$").unwrap());
static FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})").unwrap());
static TICKS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"`+").unwrap());

fn folded(text: &str) -> String {
    ComposingNormalizer::new_nfc()
        .normalize(&text.to_lowercase())
        .into_owned()
}

pub(super) fn tags(text: &str) -> impl Iterator<Item = &str> {
    let mut fence = None;
    text.lines()
        .filter(move |line| {
            if let Some(delimiter) = fence {
                if FENCE.captures(line).is_some_and(|found| {
                    found.get(1).is_some_and(|marker| {
                        marker.as_str() == delimiter
                            && line[marker.end()..].trim_matches([' ', '\t']).is_empty()
                    })
                }) {
                    fence = None;
                }
                return false;
            }
            if let Some(delimiter) = FENCE.captures(line).and_then(|found| found.get(1)) {
                fence = Some(delimiter.as_str());
                return false;
            }
            line.contains('#')
        })
        .flat_map(|line| {
            // Backtick runs only hide content if they have a matching run of the same length.
            let ticks = TICKS.find_iter(line).collect::<Vec<_>>();
            let mut ticks = ticks.iter().peekable();
            let mut ranges = Vec::new();
            while let Some(open) = ticks.next() {
                let close = ticks.clone().find(|tick| tick.len() == open.len());
                if let Some(close) = close {
                    ranges.push(open.start()..close.end());
                    while ticks.peek().is_some_and(|tick| tick.end() <= close.end()) {
                        ticks.next();
                    }
                }
            }
            TAG.captures_iter(line).filter_map(move |matched| {
                let tag = matched.get(1).expect("tag capture");
                let start = tag.start() - 1;
                if ranges.iter().any(|range| range.contains(&start)) {
                    return None;
                }
                if let Some(ch) = line[..start].chars().next_back() {
                    if PRECEDES_TAG.is_match(ch.encode_utf8(&mut [0; 4])) {
                        return None;
                    }
                }
                Some(tag.as_str())
            })
        })
}

#[cfg(test)]
mod tests {
    use crate::Vault;
    use std::fs;

    #[test]
    fn indexes_native_queries_and_updates_only_the_saved_card() {
        let root = std::env::temp_dir().join(format!("notebauer-search-{}", std::process::id()));
        let manuscripts = root.join("Workspaces/Exposition");
        fs::create_dir_all(&manuscripts).unwrap();
        let first = "23-Primary.md";
        let initial = "---\ncard_id: \"235/7a\"\n---\n# Reading notes\nRésumé archive #Guides/Study #Quote\n`#Syntax`\n~~~typst\n#Ignored\n~~~\n";
        fs::write(root.join(first), initial).unwrap();
        fs::write(
            root.join("Another.md"),
            "# Another\n#Guides/StudyExtra #Quote #Syntax",
        )
        .unwrap();
        fs::write(
            manuscripts.join("Chapter.md"),
            "# Chapter\nRésumé archive #Quote",
        )
        .unwrap();
        let vault = Vault::open(&root).unwrap();
        vault.list().unwrap();
        assert_eq!(
            vault
                .search("#GUIDES/Study re\u{301}sume\u{301} archive #quote", false)
                .unwrap(),
            [first]
        );
        assert_eq!(vault.search("235/7A", false).unwrap(), [first]);
        assert_eq!(vault.search("#syntax", false).unwrap(), ["Another.md"]);
        assert!(vault.search("#ignored", false).unwrap().is_empty());
        assert_eq!(
            vault.search("résumé archive", true).unwrap(),
            ["Workspaces/Exposition/Chapter.md"]
        );
        vault
            .save(first, initial, "# Revised\nNew text #new")
            .unwrap();
        assert!(vault.search("#Guides/Study", false).unwrap().is_empty());
        assert_eq!(vault.search("new text #new", false).unwrap(), [first]);
        assert_eq!(vault.search("#syntax", false).unwrap(), ["Another.md"]);
        fs::remove_dir_all(root).unwrap();
    }
}

struct Entry {
    path: String,
    title: String,
    card_id: Option<String>,
    body: String,
    tags: HashSet<String>,
    manuscript: bool,
}

#[derive(Default)]
pub struct Index(HashMap<String, Entry>);

impl Index {
    pub fn remove(&mut self, id: &str) {
        self.0.remove(id);
    }

    pub fn update(&mut self, card: &Card, text: &str) {
        let path = card.id.get(..card.id.len() - 3).unwrap_or(&card.id);
        self.0.insert(
            card.id.clone(),
            Entry {
                path: folded(path),
                title: folded(&card.title),
                card_id: card.number.as_deref().map(folded),
                body: folded(text),
                tags: tags(text).map(folded).collect(),
                manuscript: card.manuscript,
            },
        );
    }

    pub fn find(&self, query: &str, manuscripts: bool) -> Vec<String> {
        let mut tags = Vec::new();
        let mut words = Vec::new();
        for word in query.split_whitespace() {
            if let Some(tag) = word.strip_prefix('#').filter(|tag| !tag.is_empty()) {
                tags.push(folded(tag));
            } else {
                words.push(word);
            }
        }
        let phrase = folded(&words.join(" "));
        self.0
            .iter()
            .filter_map(|(id, entry)| {
                (entry.manuscript == manuscripts
                    && tags.iter().all(|tag| entry.tags.contains(tag))
                    && (phrase.is_empty()
                        || entry.path.contains(&phrase)
                        || entry.title.contains(&phrase)
                        || entry
                            .card_id
                            .as_ref()
                            .is_some_and(|id| id.contains(&phrase))
                        || entry.body.contains(&phrase)))
                .then(|| id.clone())
            })
            .collect()
    }
}
