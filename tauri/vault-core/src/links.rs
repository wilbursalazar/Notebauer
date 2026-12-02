use super::{drafts::HEADER, search::folded};
use regex::Regex;
use std::collections::HashMap;
use std::sync::LazyLock;

static FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})").unwrap());
static INLINE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\.|(`+)|(!?)\[\[([^\]\n]+)\]\]").unwrap());

pub(super) struct WikiLink {
    pub(super) destination: String,
    pub(super) label: String,
    anchored: bool,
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
                let raw = raw.as_str();
                let destination = raw.split('|').next().unwrap_or_default().trim();
                let raw_path = destination.split('#').next().unwrap_or_default().trim();
                let anchored = raw_path.starts_with('/');
                let path = raw_path.trim_start_matches('/');
                let mut target = folded(path);
                if target.ends_with(".md") {
                    target.truncate(target.len() - 3);
                }
                if !target.is_empty() {
                    links.push(WikiLink {
                        destination: destination.to_owned(),
                        label: raw.split_once('|').map_or_else(
                            || path.rsplit('/').next().unwrap_or(path).trim_end_matches(".md").to_owned(),
                            |(_, label)| label.trim().to_owned(),
                        ),
                        target,
                        anchored,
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

pub(super) struct LinkIndex {
    paths: HashMap<String, Option<String>>,
    names: HashMap<String, Option<String>>,
}

impl LinkIndex {
    pub(super) fn new<'a>(cards: impl Iterator<Item = (&'a str, &'a str)>) -> Self {
        let mut index = Self {
            paths: HashMap::new(),
            names: HashMap::new(),
        };
        for (id, path) in cards {
            let name = path.rsplit('/').next().unwrap_or(path);
            index
                .paths
                .entry(path.to_owned())
                .and_modify(|entry| *entry = None)
                .or_insert_with(|| Some(id.to_owned()));
            index
                .names
                .entry(name.to_owned())
                .and_modify(|entry| *entry = None)
                .or_insert_with(|| Some(id.to_owned()));
        }
        index
    }

    pub(super) fn resolve(&self, source: &str, link: &WikiLink) -> Option<&str> {
        let target = &link.target;
        if !link.anchored && !target.contains('/') {
            return self.names.get(target.as_str()).and_then(Option::as_deref);
        }
        if let Some(found) = self.paths.get(target.as_str()) {
            return found.as_deref();
        }
        if link.anchored || !(target.starts_with("./") || target.starts_with("../")) {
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
        self.paths.get(path.join("/").as_str()).and_then(Option::as_deref)
    }
}
