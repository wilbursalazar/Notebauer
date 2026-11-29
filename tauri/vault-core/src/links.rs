use super::{drafts::HEADER, search::folded};
use regex::Regex;
use std::collections::HashMap;
use std::sync::LazyLock;

static FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})").unwrap());
static INLINE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\.|(`+)|(!?)\[\[([^\]\n]+)\]\]").unwrap());

pub(super) struct WikiLink {
    target: String,
    pub(super) snippet: String,
}

pub(super) fn wiki_links(text: &str) -> Vec<WikiLink> {
    if !text.contains("[[") {
        return Vec::new();
    }
    let body = &text[HEADER.find(text).map_or(0, |header| header.end())..];
    let mut links = Vec::new();
    let mut fence: Option<&str> = None;
    for line in body.lines() {
        if let Some(marker) = FENCE.captures(line).and_then(|matched| matched.get(1)) {
            if let Some(open) = fence {
                if marker.as_str().starts_with(open) && line[marker.end()..].trim().is_empty() {
                    fence = None;
                }
            } else {
                fence = Some(marker.as_str());
            }
            continue;
        }
        if fence.is_some()
            || line.starts_with("    ")
            || line.starts_with('\t')
            || !line.contains("[[")
        {
            continue;
        }
        let tokens: Vec<_> = INLINE.captures_iter(line).collect();
        let mut index = 0;
        while let Some(matched) = tokens.get(index) {
            index += 1;
            if let Some(ticks) = matched.get(1) {
                if let Some(close) = tokens[index..]
                    .iter()
                    .position(|token| token.get(1).is_some_and(|end| end.len() == ticks.len()))
                {
                    index += close + 1;
                }
            } else if let Some(raw) = matched.get(3).filter(|_| matched[2].is_empty()) {
                let path = raw
                    .as_str()
                    .split(['|', '#'])
                    .next()
                    .unwrap_or_default()
                    .trim()
                    .trim_start_matches('/');
                let mut target = folded(path);
                if target.ends_with(".md") {
                    target.truncate(target.len() - 3);
                }
                if !target.is_empty() {
                    links.push(WikiLink {
                        target,
                        snippet: line.trim().chars().take(180).collect(),
                    });
                }
            }
        }
    }
    links
}

#[derive(Default)]
pub struct CardLinks {
    pub incoming: Vec<(String, String)>,
    pub outgoing: Vec<String>,
}

pub(super) struct LinkIndex<'a> {
    paths: HashMap<&'a str, Option<&'a str>>,
    names: HashMap<&'a str, Option<&'a str>>,
}

impl<'a> LinkIndex<'a> {
    pub(super) fn new(cards: impl Iterator<Item = (&'a str, &'a str)>) -> Self {
        let mut index = Self {
            paths: HashMap::new(),
            names: HashMap::new(),
        };
        for (id, path) in cards {
            let name = path.rsplit('/').next().unwrap_or(path);
            index
                .paths
                .entry(path)
                .and_modify(|entry| *entry = None)
                .or_insert(Some(id));
            index
                .names
                .entry(name)
                .and_modify(|entry| *entry = None)
                .or_insert(Some(id));
        }
        index
    }

    pub(super) fn resolve(&self, source: &str, link: &WikiLink) -> Option<&'a str> {
        let target = &link.target;
        if !target.contains('/') {
            return self.names.get(target.as_str()).copied().flatten();
        }
        if let Some(found) = self.paths.get(target.as_str()) {
            return *found;
        }
        if !(target.starts_with("./") || target.starts_with("../")) {
            return None;
        }
        let mut path: Vec<_> = source.split('/').collect();
        path.pop();
        for part in target.split('/') {
            match part {
                ".." => {
                    path.pop()?;
                }
                "." => {}
                "" => return None,
                _ => path.push(part),
            }
        }
        self.paths.get(path.join("/").as_str()).copied().flatten()
    }
}
