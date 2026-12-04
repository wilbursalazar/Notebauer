use crate::{drafts, links::wiki_links, Card, Vault};
use regex::Regex;
use std::io;
use std::sync::LazyLock;

static KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^(?:cardify_index|'cardify_index'|"cardify_index")[ \t]*:"#).unwrap());
static MAPPING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^(?:[A-Za-z_][A-Za-z0-9_. -]*|'(?:[^']|'')+'|"(?:[^"\\]|\\.)+"):(?:[ \t]|$)"#).unwrap()
});
static TRUE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^cardify_index[ \t]*:[ \t]*true[ \t]*(?:#.*)?$").unwrap());

pub fn is_index_subject(text: &str) -> bool {
    let Some(header) = drafts::HEADER.find(text) else { return false };
    let mut found = false;
    let mut has_mapping = false;
    for line in header.as_str().lines().skip(1) {
        let value = line.trim();
        if matches!(line.trim_end(), "---" | "...") { break; }
        if value.is_empty() || value.starts_with('#') { continue; }
        if line.starts_with(' ') {
            if !has_mapping || value == "---" || KEY.is_match(value) { return false; }
            continue;
        }
        if !MAPPING.is_match(line) { return false; }
        has_mapping = true;
        if KEY.is_match(line) {
            if found || !TRUE.is_match(line) { return false; }
            found = true;
        }
    }
    found
}

pub struct SubjectLink {
    pub destination: String,
    pub label: String,
    pub target: Option<String>,
    pub title: Option<String>,
    pub number: Option<String>,
}

pub struct Subject {
    pub id: String,
    pub links: Vec<SubjectLink>,
}

impl Vault {
    pub fn index_subjects(&self, query: &str) -> io::Result<Vec<Subject>> {
        Ok(self.1.read().map_err(|error| io::Error::other(error.to_string()))?.index_subjects(query))
    }

    pub fn index_links(&self, id: &str, text: &str) -> io::Result<Vec<SubjectLink>> {
        if !text.contains("[[") { return Ok(Vec::new()); }
        Ok(self.1.read().map_err(|error| io::Error::other(error.to_string()))?.index_links(id, &wiki_links(text)))
    }

    pub fn find_index_subject(&self, title: &str) -> io::Result<Option<String>> {
        let title = drafts::clean_title(title.trim());
        if title.is_empty() { return Err(io::Error::other("Enter a subject name.")); }
        Ok(self.1.read().map_err(|error| io::Error::other(error.to_string()))?.find_index_subject(&title))
    }

    pub fn save_index_subject(
        &self,
        title: &str,
        entry: Option<&str>,
        subject: Option<&str>,
        expected: Option<&str>,
    ) -> io::Result<(Card, String)> {
        let title = drafts::clean_title(title.trim());
        if self.find_index_subject(&title)?.as_deref() != subject {
            return Err(io::Error::other("The Index changed. Choose a subject again."));
        }
        let link = if let Some(id) = entry {
            self.card_path(id)?;
            let index = self.1.read().map_err(|error| io::Error::other(error.to_string()))?;
            let destination = index.index_reference(id)?;
            if destination.contains([']', '[', '#', '|', '\r', '\n']) {
                return Err(io::Error::other("This card's path cannot be used as a wiki link."));
            }
            Some(destination)
        } else { None };
        if let Some(id) = subject {
            let raw = self.read(id)?;
            if !is_index_subject(&raw) || expected.is_some_and(|expected| expected != raw) {
                return Err(io::Error::other("The subject changed on disk. Reopen it before editing the Index."));
            }
            let mut text = raw.clone();
            if let (Some(link), Some(entry)) = (link, entry) {
                let index = self.1.read().map_err(|error| io::Error::other(error.to_string()))?;
                let has_entry = index.index_links(id, &wiki_links(&raw)).iter()
                    .any(|existing| existing.target.as_deref() == Some(entry));
                if !has_entry {
                    text = adding_link(&raw, &link);
                }
            }
            let text = self.save(id, &raw, &text)?;
            return Ok((self.describe(id, &text), text));
        }
        let text = format!("---\ncardify_index: true\nuid: {}\n---\n# {title}\n\n{}", drafts::new_uid()?,
            link.map_or_else(String::new, |link| format!("- [[{link}]]\n")));
        let card = self.publish_card("Index", &title, &text, true, false)?;
        Ok((card, text))
    }
}

fn adding_link(text: &str, link: &str) -> String {
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let start = drafts::HEADER.find(text).map_or(0, |header| header.end());
    let mut offset = start;
    let mut last = None;
    for line in text[start..].split_inclusive('\n') {
        offset += line.len();
        if line.trim_start().starts_with("- ") { last = Some(offset); }
    }
    if let Some(after) = last {
        let prefix = if text[..after].ends_with('\n') { "" } else { newline };
        return format!("{}{prefix}- [[{link}]]{newline}{}", &text[..after], &text[after..]);
    }
    format!("{}{newline}{newline}- [[{link}]]{newline}", text.trim_end_matches(['\r', '\n']))
}
