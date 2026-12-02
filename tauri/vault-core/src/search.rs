use super::{
    links::{wiki_links, CardLinks, LinkIndex, WikiLink},
    Card,
};
use icu_normalizer::ComposingNormalizer;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, OnceLock};

static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"#([A-Za-z][\w/-]*)").unwrap());
static PRECEDES_TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\w#&/\\]$").unwrap());
static LINK_TARGET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[\[[^\]\n]*\]\]|\]\([^\n)]*\)|<[A-Za-z][^>\n]*>").unwrap());
static FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})").unwrap());
static TICKS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"`+").unwrap());

pub(super) fn folded(text: &str) -> String {
    ComposingNormalizer::new_nfc()
        .normalize(&text.to_lowercase())
        .into_owned()
}

pub(super) fn tags(text: &str) -> impl Iterator<Item = &str> {
    let body = &text[super::drafts::HEADER.find(text).map_or(0, |header| header.end())..];
    let mut seen = HashSet::new();
    positioned_tags(body).filter_map(move |(_, name)| seen.insert(folded(name)).then_some(name))
}

/// Move the first body tag into the card's typeset header, keeping later tags in place.
/// The renderer passes a body with frontmatter removed and LF line endings.
pub fn take_theme(body: &str) -> Option<(&str, String)> {
    let (offset, name) = positioned_tags(body).next()?;
    let end = offset + 1 + name.len();
    let start_of_line = body[..offset].rfind('\n').map_or(0, |pos| pos + 1);
    let end_of_line = body[end..].find('\n').map_or(body.len(), |pos| end + pos + 1);
    let range = if body[start_of_line..offset].trim().is_empty() && body[end..end_of_line].trim().is_empty() {
        let before = &body[..start_of_line];
        let extra = (before.is_empty() || before.ends_with("\n\n")) && body[end_of_line..].starts_with('\n');
        start_of_line..end_of_line + usize::from(extra)
    } else {
        let extra = body[..offset].ends_with(' ') && body[end..].starts_with(' ');
        offset..end + usize::from(extra)
    };
    let mut markdown = body.to_owned();
    markdown.replace_range(range, "");
    Some((name, markdown))
}

#[test]
fn typeset_theme_only_removes_the_first_body_tag() {
    let raw = "# Title\n\n`#code`\n\n#memory\n\nEvidence #memory #study";
    assert_eq!(take_theme(raw), Some(("memory", "# Title\n\n`#code`\n\nEvidence #memory #study".into())));
    assert_eq!(take_theme("Memory #study works"), Some(("study", "Memory works".into())));
    assert_eq!(take_theme("[[Paper#link]]\n`#code`"), None);
}

pub(super) fn positioned_tags(text: &str) -> impl Iterator<Item = (usize, &str)> {
    let mut fence = None;
    text.split_inclusive('\n')
        .scan(0, |offset, line| {
            let start = *offset;
            *offset += line.len();
            Some((start, line.trim_end_matches(['\r', '\n'])))
        })
        .filter(move |(_, line)| {
            if let Some(delimiter) = fence {
                if FENCE.captures(line).is_some_and(|found| {
                    found.get(1).is_some_and(|marker| {
                        marker.as_str().starts_with(delimiter)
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
            line.contains('#') && !line.starts_with("    ") && !line.starts_with('\t')
        })
        .flat_map(|(offset, line)| {
            // Backtick runs only hide content if they have a matching run of the same length.
            let ticks = TICKS.find_iter(line).collect::<Vec<_>>();
            let mut ticks = ticks.iter().peekable();
            let mut ranges: Vec<_> = LINK_TARGET.find_iter(line).map(|target| target.range()).collect();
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
                Some((offset + start, tag.as_str()))
            })
        })
}

#[cfg(test)]
mod tests {
    use crate::Vault;
    use std::fs;

    #[test]
    fn wiki_backlinks_are_unambiguous_and_follow_saved_index_changes() {
        let root =
            std::env::temp_dir().join(format!("notebauer-wiki-links-{}", std::process::id()));
        fs::create_dir_all(root.join("Research")).unwrap();
        fs::create_dir_all(root.join("Quick")).unwrap();
        fs::write(root.join("Research/Book.md"), "# Research Book").unwrap();
        fs::write(root.join("Quick/Book.md"), "# Quick Book").unwrap();
        let id = "Quick/Source.md";
        let text = "# Source\n\n[[Book]]\n\nRead [[../Research/Book.md#Heading|the book]].\n[[Research/Book]]\n\n`[[Quick/Book]]`\n![[Quick/Book]]\n\\[[Quick/Book]]\n~~~\n[[Quick/Book]]\n~~~~\n";
        fs::write(root.join(id), text).unwrap();
        let vault = Vault::open(&root).unwrap();
        vault.list().unwrap();
        assert_eq!(vault.links_for(id).unwrap().outgoing, ["Research/Book.md"]);
        assert_eq!(
            vault.links_for("Research/Book.md").unwrap().incoming,
            [(
                id.to_owned(),
                "Read [[../Research/Book.md#Heading|the book]].".to_owned()
            )]
        );
        assert!(vault
            .links_for("Quick/Book.md")
            .unwrap()
            .incoming
            .is_empty());
        vault
            .save(id, text, "# Source\n\n[[Quick/Book]]\n")
            .unwrap();
        assert!(vault
            .links_for("Research/Book.md")
            .unwrap()
            .incoming
            .is_empty());
        assert_eq!(vault.links_for(id).unwrap().outgoing, ["Quick/Book.md"]);
        fs::write(root.join("Book.md"), "# Root Book").unwrap();
        vault.list().unwrap();
        vault
            .save(id, "# Source\n\n[[Quick/Book]]\n", "# Source\n\n[[/Book]]\n")
            .unwrap();
        assert_eq!(vault.links_for(id).unwrap().outgoing, ["Book.md"]);
        fs::remove_dir_all(root).unwrap();
    }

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
    display_title: String,
    card_id: Option<String>,
    number: Option<String>,
    body: String,
    tags: HashSet<String>,
    manuscript: bool,
    index_subject: bool,
    links: Vec<WikiLink>,
}

#[derive(Default)]
pub struct Index(HashMap<String, Entry>, OnceLock<LinkIndex>);

impl Index {
    pub fn remove(&mut self, id: &str) {
        if self.0.remove(id).is_some() {
            self.1.take();
        }
    }

    pub fn update(&mut self, card: &Card, text: &str) {
        let path = card.id.get(..card.id.len() - 3).unwrap_or(&card.id);
        if self.0.insert(
            card.id.clone(),
            Entry {
                path: folded(path),
                title: folded(&card.title),
                display_title: card.title.clone(),
                card_id: card.number.as_deref().map(folded),
                number: card.number.clone().filter(|id| super::drafts::valid_number(id)),
                body: folded(text),
                tags: tags(text).map(folded).collect(),
                manuscript: card.manuscript,
                index_subject: card.index_subject,
                links: wiki_links(text),
            },
        ).is_none() {
            self.1.take();
        }
    }

    pub fn find_index_subject(&self, title: &str) -> Option<String> {
        let title = folded(title);
        self.0.iter().filter(|(_, entry)| entry.index_subject && entry.title == title)
            .map(|(id, _)| id).min().cloned()
    }

    pub fn index_subjects(&self, query: &str) -> Vec<super::Subject> {
        let query = folded(query.trim());
        let index = self.link_index();
        self.0.iter().filter(|(_, entry)| entry.index_subject &&
            (entry.title.contains(&query) || entry.body.contains(&query))).map(|(id, entry)| {
            super::Subject { id: id.clone(), links: self.resolve_subject_links(index, &entry.path, &entry.links) }
        }).collect()
    }

    pub fn index_links(&self, id: &str, links: &[WikiLink]) -> Vec<super::SubjectLink> {
        if links.is_empty() { return Vec::new(); }
        let index = self.link_index();
        let source = folded(id.strip_suffix(".md").unwrap_or(id));
        self.resolve_subject_links(index, &source, links)
    }

    pub fn index_reference(&self, id: &str) -> std::io::Result<String> {
        let card = self.0.get(id).ok_or_else(|| std::io::Error::other("Refresh Notes before adding this card."))?;
        let shortened = id.get(..id.len() - 3).unwrap_or(id);
        let leaf = shortened.rsplit('/').next().unwrap_or(shortened);
        let unique = self.0.values().filter(|entry| entry.path.rsplit('/').next() == card.path.rsplit('/').next()).take(2).count() == 1;
        Ok(if unique { leaf } else { shortened }.to_owned())
    }

    fn link_index(&self) -> &LinkIndex {
        self.1.get_or_init(|| LinkIndex::new(self.0.iter().map(|(id, card)| (id.as_str(), card.path.as_str()))))
    }

    fn resolve_subject_links(&self, index: &LinkIndex, path: &str, links: &[WikiLink]) -> Vec<super::SubjectLink> {
        links.iter().map(|link| {
            let target = index.resolve(path, link);
            let card = target.and_then(|id| self.0.get(id));
            super::SubjectLink {
                destination: link.destination.clone(),
                label: link.label.clone(),
                target: target.map(str::to_owned),
                title: card.map(|card| card.display_title.clone()),
                number: card.and_then(|card| card.number.clone()),
            }
        }).collect()
    }

    pub fn links_for(&self, id: &str) -> CardLinks {
        let Some(card) = self.0.get(id) else {
            return CardLinks::default();
        };
        let index = self.link_index();
        let mut seen = HashSet::new();
        let outgoing = card
            .links
            .iter()
            .filter_map(|link| index.resolve(&card.path, link))
            .filter(|target| seen.insert(*target))
            .map(str::to_owned)
            .collect();
        let incoming = self
            .0
            .iter()
            .filter_map(|(source, card)| {
                let link = card
                    .links
                    .iter()
                    .find(|link| index.resolve(&card.path, link) == Some(id))?;
                Some((source.clone(), link.snippet.clone()))
            })
            .collect();
        CardLinks { incoming, outgoing }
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
