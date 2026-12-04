use crate::{is_manuscript, scan, Vault};
use regex::Regex;
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    io,
    sync::LazyLock,
};

static FOOTNOTE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\[\^([^\]\s]+)\]:[ \t]*(.*)$").unwrap());
static ZOTERO: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"\[((?:\\.|[^\]\\])*)\]\((zotero://select/(?:library|groups/\d+)/items/[A-Za-z0-9]+)\)",
    )
    .unwrap()
});
static TRAILING_PAGE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i),\s*(?:pp?\.\s*)?(?:\d+|[ivxlcdm]+)(?:\s*[-–—]\s*(?:\d+|[ivxlcdm]+))?\s*\.?\s*$",
    )
    .unwrap()
});

pub struct Citation {
    pub text: String,
    pub zotero: Option<String>,
    pub cards: BTreeSet<String>,
}

fn sources(markdown: &str) -> impl Iterator<Item = (String, String, Option<String>)> + '_ {
    let body = crate::drafts::HEADER
        .find(markdown)
        .map_or(markdown, |header| &markdown[header.end()..]);
    let mut fence: Option<(char, usize)> = None;
    let mut labels = HashSet::new();
    body.lines().filter_map(move |line| {
        let trimmed = line.trim_start_matches(' ');
        let indent = line.len() - trimmed.len();
        if indent < 4 {
            if let Some(marker @ ('~' | '`')) = trimmed.chars().next() {
                let run = trimmed
                    .chars()
                    .take_while(|character| *character == marker)
                    .count();
                if run >= 3 {
                    if fence.is_none() {
                        fence = Some((marker, run));
                    } else if fence.is_some_and(|(start, length)| start == marker && run >= length)
                        && trimmed[run..].trim().is_empty()
                    {
                        fence = None;
                    }
                    return None;
                }
            }
        }
        if fence.is_some() {
            return None;
        }
        let citation = if let Some(definition) = FOOTNOTE.captures(line) {
            if !labels.insert(definition.get(1)?.as_str()) {
                return None;
            }
            definition.get(2)?.as_str().trim()
        } else {
            let legacy = line.strip_prefix("Source:")?.trim();
            if !legacy.contains("zotero://select/") {
                return None;
            }
            legacy
        };
        if let Some(link) = ZOTERO.captures(citation) {
            let url = link[2].to_owned();
            let label = link[1].replace("\\[", "[").replace("\\]", "]");
            return Some((url.clone(), label, Some(url)));
        }
        let web = citation.starts_with('[')
            && (citation.contains("](https://") || citation.contains("](http://"));
        let has_title = citation
            .find(['*', '_', '“', '"'])
            .is_some_and(|start| citation[..start].chars().count() <= 60);
        if citation.contains("[[")
            || !(web || has_title)
            || !citation.chars().any(char::is_alphabetic)
        {
            return None;
        }
        let mut text = TRAILING_PAGE.replace(citation, "").trim().to_owned();
        if !text.ends_with(['.', '!', '?', '”', '"']) {
            text.push('.');
        }
        let key = text
            .to_lowercase()
            .replace(['*', '_', '“', '”', '"', '\'', '.', ','], "");
        Some((
            key.split_whitespace().collect::<Vec<_>>().join(" "),
            text,
            None,
        ))
    })
}

impl Vault {
    pub fn bibliography(&self) -> io::Result<Vec<Citation>> {
        self.check_root()?;
        let mut entries = BTreeMap::new();
        scan(
            self.root(),
            "",
            &mut |id, text, _| {
                if is_manuscript(&id) {
                    return;
                }
                for (key, text, zotero) in sources(text) {
                    entries
                        .entry(key)
                        .or_insert_with(|| Citation {
                            text,
                            zotero,
                            cards: BTreeSet::new(),
                        })
                        .cards
                        .insert(id.clone());
                }
            },
            &mut |_| {},
        )?;
        let mut result: Vec<_> = entries.into_values().collect();
        result.sort_by_cached_key(|entry| {
            entry
                .text
                .trim_start_matches(['(', '*', '_', '“', '"'])
                .to_lowercase()
        });
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn citations_group_pages_and_skip_wiki_links_and_code() {
        let text = "[^1]: Archer, *Quotations*, 25–32\n[^2]: Archer, *Quotations*, 45\n[^3]: [[Related]]\n~~~md\n[^4]: Example, *Ignore*\n~~~\nSource: [Author, *Book*](zotero://select/library/items/BOOK)";
        let items: Vec<_> = sources(text).collect();
        assert_eq!(items.len(), 3);
        assert_eq!(items[0], items[1]);
        assert_eq!(items[0].1, "Archer, *Quotations*.");
        assert_eq!(
            items[2].2.as_deref(),
            Some("zotero://select/library/items/BOOK")
        );
    }
}
