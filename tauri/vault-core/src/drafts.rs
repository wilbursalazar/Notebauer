use super::{visible, Card, Vault};
use regex::Regex;
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::sync::LazyLock;

pub(super) static OPENING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:\u{feff})?---[ \t]*(?:\r?\n|$)").unwrap());
pub(super) static HEADER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:\u{feff})?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)")
        .unwrap()
});
static CLOSING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)").unwrap());
static CARD_ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?m)^card_id:[ \t]*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^#\r\n]+))[ \t]*(?:#[^\r\n]*)?\r?$"#,
    )
    .unwrap()
});
static CARD_ID_FIELD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^card_id:[^\r\n]*").unwrap());
static CARD_TYPE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^card_type:[^\r\n]*").unwrap());
pub(super) static LUHMANN_ROOT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^([0-9]{1,6})(?:[/,][0-9]+)?(?:[a-z]+[0-9]*)*(?:[/,][0-9a-z]+)*$").unwrap()
});
pub(super) static FILE_ID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^([0-9]+(?:[a-z]+[0-9]*)*)(?:[ _-]|$)").unwrap());
static DATE_FILE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[0-9]{2}-[0-9]{2}-[0-9]{2}(?:[ _-]|$)").unwrap());
static DATE_BASE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[a-zA-Z]+[0-9]*)*$").unwrap());
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^#{1,6}(?:\s+|$)").unwrap());
static ORIENTATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?mi)^orientation:[^\r\n]*").unwrap());
static COLOR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^color:[^\r\n]*").unwrap());
static UID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^uid:[^\r\n]*").unwrap());

#[derive(Clone, Copy)]
pub enum CardTemplate {
    Idea,
    Reading,
    Index,
}

impl TryFrom<&str> for CardTemplate {
    type Error = io::Error;

    fn try_from(value: &str) -> io::Result<Self> {
        match value {
            "idea" => Ok(Self::Idea),
            "reading" => Ok(Self::Reading),
            "index" => Ok(Self::Index),
            _ => Err(io::Error::other("Choose a card template.")),
        }
    }
}

impl CardTemplate {
    fn kind(self) -> DraftKind {
        match self {
            Self::Idea => DraftKind::Zettel,
            Self::Reading => DraftKind::Research,
            Self::Index => DraftKind::Quick,
        }
    }

    pub fn markdown(self) -> &'static str {
        match self {
            Self::Idea => "# Idea\n\n\n\n## Related cards\n\n",
            Self::Reading => "# Reading note\n\n## Quotation or summary\n\n\n\n## My response\n\n\n\nSource: \n\n## Related cards\n\n",
            Self::Index => "# Index\n\n\n\n## Related cards\n\n- ",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DraftKind {
    Research,
    Zettel,
    Quick,
    Manuscript,
}

#[derive(Default)]
pub struct ZettelDraft<'a> {
    pub parent: Option<&'a str>,
    pub continuation: bool,
    pub proposed: Option<&'a str>,
}

pub fn card_number_edit(text: &str, number: &str) -> io::Result<Option<MetadataEdit>> {
    let number = number.trim();
    validate_number(number)?;
    if number_in(text) == Some(number) {
        return Ok(None);
    }
    frontmatter_change(text, &CARD_ID_FIELD, Some(format!("card_id: \"{number}\"")))
        .map(|edit| edit.map(|(range, insert)| text_edit(text, range, insert)))
}

pub(super) fn preserve_card_type(text: &mut String, kind: &str) -> io::Result<()> {
    set_field(text, &CARD_TYPE, format!("card_type: {kind}"))
}

fn validate_number(number: &str) -> io::Result<()> {
    if valid_number(number) {
        Ok(())
    } else {
        Err(io::Error::other("Enter a Zettel ID such as 21/3a, 02-12-26 or 02-12-26-0945."))
    }
}

pub(super) fn valid_number(number: &str) -> bool {
    number.len() <= 100 && (LUHMANN_ROOT.is_match(number) || DATE_BASE.is_match(number))
}

fn date_base(number: &str) -> Option<&str> {
    DATE_BASE.captures(number)?.get(1).map(|part| part.as_str())
}

impl TryFrom<&str> for DraftKind {
    type Error = io::Error;
    fn try_from(value: &str) -> io::Result<Self> {
        match value {
            "research" => Ok(Self::Research),
            "zettel" => Ok(Self::Zettel),
            "quick" => Ok(Self::Quick),
            "manuscript" => Ok(Self::Manuscript),
            _ => Err(io::Error::other("Choose a card type.")),
        }
    }
}

impl DraftKind {
    pub(super) fn folder(self) -> &'static str {
        match self {
            Self::Research => "Research",
            Self::Zettel => "Zettel",
            Self::Quick => "Quick",
            Self::Manuscript => "Workspaces/Exposition",
        }
    }

    pub fn template(self) -> &'static str {
        match self {
            Self::Research => "# \n\n## Quotation\n\n> \n\n## Response\n\n",
            Self::Zettel => "# \n\n\n\n## Related cards\n\n",
            Self::Quick => "# ",
            Self::Manuscript => "",
        }
    }
}

pub struct MetadataEdit {
    pub from: usize,
    pub to: usize,
    pub insert: String,
}

pub(super) fn field_range(text: &str, field: &Regex) -> io::Result<Option<std::ops::Range<usize>>> {
    let Some(opening) = OPENING.find(text) else {
        return Ok(None);
    };
    let header = HEADER
        .find(text)
        .ok_or_else(|| io::Error::other("Close the card frontmatter before saving it."))?;
    let metadata = &text[..header.end()];
    if let Some(found) = field.find(metadata) {
        let range = found.range();
        Ok(Some(
            range.start..range.end - usize::from(found.as_str().ends_with('\r')),
        ))
    } else {
        let closing = CLOSING
            .find_at(metadata, opening.end())
            .expect("header with closing delimiter");
        Ok(Some(closing.start()..closing.start()))
    }
}

pub fn orientation_edit(text: &str, portrait: bool) -> io::Result<MetadataEdit> {
    let name = if portrait { "portrait" } else { "landscape" };
    Ok(frontmatter_edit(text, &ORIENTATION, Some(format!("orientation: {name}")))?
        .expect("setting a value always supplies an edit"))
}

pub fn color_edit(text: &str, color: Option<&str>) -> io::Result<Option<MetadataEdit>> {
    let line = match color {
        Some(color) => {
            let label = super::preview::label(Some(color))
                .ok_or_else(|| io::Error::other("Choose a card colour."))?;
            Some(format!("color: {label}"))
        }
        None => None,
    };
    frontmatter_edit(text, &COLOR, line)
}

fn frontmatter_edit(text: &str, field: &Regex, line: Option<String>) -> io::Result<Option<MetadataEdit>> {
    Ok(frontmatter_change(text, field, line)?.map(|(range, insert)| text_edit(text, range, insert)))
}

fn frontmatter_change(text: &str, field: &Regex, line: Option<String>) -> io::Result<Option<(std::ops::Range<usize>, String)>> {
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let range = field_range(text, field)?;
    let edit = match (range, line) {
        (Some(range), Some(line)) if range.is_empty() => (range, line + newline),
        (Some(range), Some(line)) => (range, line),
        (Some(range), None) if !range.is_empty() => {
            let end = text[range.end..].find('\n').map_or(range.end, |index| range.end + index + 1);
            (range.start..end, String::new())
        }
        (None, Some(line)) => {
            let index = if text.starts_with('\u{feff}') { '\u{feff}'.len_utf8() } else { 0 };
            (index..index, format!("---{newline}{line}{newline}---{newline}"))
        }
        (_, None) => return Ok(None),
    };
    Ok(Some(edit))
}

fn set_field(text: &mut String, field: &Regex, line: String) -> io::Result<()> {
    if let Some((range, insert)) = frontmatter_change(text, field, Some(line))? {
        text.replace_range(range, &insert);
    }
    Ok(())
}

pub fn theme_edit(text: &str, theme: &str) -> io::Result<Option<MetadataEdit>> {
    let theme = theme.trim();
    let name = theme.strip_prefix('#').unwrap_or(theme);
    let token = format!("#{name}");
    if super::search::tags(&token).next() != Some(name) {
        return Err(io::Error::other("Enter one tag starting with a letter."));
    }
    let start = HEADER.find(text).map_or(0, |header| header.end());
    if super::search::tags(text).any(|tag| super::search::folded(tag) == super::search::folded(name)) {
        return Ok(None);
    }
    if let Some((offset, _)) = super::search::positioned_tags(&text[start..]).next() {
        let index = start + offset;
        return Ok(Some(text_edit(text, index..index, token + " ")));
    }
    let trimmed = text.trim_end();
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let separator = if trimmed.is_empty() { String::new() } else { newline.repeat(2) };
    let ending = if text.ends_with('\n') { newline } else { "" };
    Ok(Some(text_edit(text, trimmed.len()..text.len(), format!("{separator}{token}{ending}"))))
}

pub fn remove_tag_edit(text: &str, name: &str) -> Option<MetadataEdit> {
    let name = super::search::folded(name.trim().trim_start_matches('#'));
    let body = HEADER.find(text).map_or(0, |header| header.end());
    let removals: Vec<_> = super::search::positioned_tags(&text[body..])
        .filter(|(_, tag)| super::search::folded(tag) == name)
        .map(|(offset, tag)| {
            let start = body + offset;
            let end = start + tag.len() + 1;
            let end = end + usize::from(text.as_bytes().get(end) == Some(&b' '));
            start..end
        }).collect();
    let start = removals.first()?.start;
    let end = removals.last()?.end;
    let mut updated = text[start..end].to_owned();
    for range in removals.into_iter().rev() {
        updated.replace_range(range.start - start..range.end - start, "");
    }
    Some(text_edit(text, start..end, updated))
}

fn text_edit(text: &str, range: std::ops::Range<usize>, insert: String) -> MetadataEdit {
    // CodeMirror uses UTF-16 offsets.
    MetadataEdit {
        from: text[..range.start].encode_utf16().count(),
        to: text[..range.end].encode_utf16().count(),
        insert,
    }
}

fn number_in(text: &str) -> Option<&str> {
    let header = HEADER.find(text)?;
    let value = CARD_ID.captures(header.as_str())?;
    (1..=3)
        .find_map(|idx| value.get(idx))
        .map(|value| value.as_str().trim())
}

fn root_number(id: &str) -> Option<u32> {
    LUHMANN_ROOT.captures(id)?.get(1)?.as_str().parse().ok()
}

pub(super) fn authored_title(text: &str, manuscript: bool) -> Option<&str> {
    let body = if OPENING.is_match(text) {
        &text[HEADER.find(text)?.end()..]
    } else {
        text.trim_start_matches('\u{feff}')
    };
    body.lines().map(str::trim).find_map(|line| {
        if line.is_empty() || (line.starts_with("<!--") && line.ends_with("-->")) {
            return None;
        }
        if !manuscript && (line.starts_with("Related: ") && line.ends_with(" this card.")
            || line.split_whitespace().all(|word| word.starts_with('#') && super::search::tags(word).any(|tag| tag.len() + 1 == word.len())))
        {
            return None;
        }
        if !manuscript
            && matches!(
                line,
                "## Quotation" | ">" | "## Response" | "## Related cards" | "Author:" | "Year:"
            )
        {
            return None;
        }
        let title = HEADING
            .find(line)
            .map_or(line, |heading| &line[heading.end()..]);
        (!title.is_empty()).then_some(title)
    })
}

fn greatest_root(folder: &Path, prefix: &str, greatest: &mut u32) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str().filter(|name| visible(name)) else {
            continue;
        };
        let kind = entry.file_type()?;
        let id = format!("{prefix}{name}");
        if super::is_manuscript(&id) || id.eq_ignore_ascii_case("Workspaces/Exposition") {
            continue;
        }
        if kind.is_dir() {
            greatest_root(&entry.path(), &format!("{id}/"), greatest)?;
        } else if kind.is_file() && name.to_ascii_lowercase().ends_with(".md") {
            let text = fs::read_to_string(entry.path()).map_err(|error| {
                io::Error::other(format!(
                    "Cannot assign a card number while {name} is unreadable: {error}"
                ))
            })?;
            let id = number_in(&text).or_else(|| {
                if DATE_FILE.is_match(name) {
                    return None;
                }
                FILE_ID
                    .captures(&name[..name.len() - 3])
                    .and_then(|m| m.get(1))
                    .map(|m| m.as_str())
            });
            if let Some(root) = id.and_then(root_number) {
                *greatest = (*greatest).max(root);
            }
        }
    }
    Ok(())
}

pub fn clean_title(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| {
            if c.is_control() || "/:\\[]|#^\"<>?*".contains(c) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let mut filename = String::new();
    for ch in cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches([' ', '.'])
        .chars()
        .take(120)
    {
        if filename.len() + ch.len_utf8() > 220 {
            break;
        }
        filename.push(ch);
    }
    let filename = filename.trim_end_matches([' ', '.']).to_owned();
    let device = filename
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_lowercase();
    let numbered = |prefix| {
        device.strip_prefix(prefix).is_some_and(|suffix| {
            ["1", "2", "3", "4", "5", "6", "7", "8", "9", "¹", "²", "³"].contains(&suffix)
        })
    };
    if matches!(device.as_str(), "con" | "prn" | "aux" | "nul")
        || numbered("com")
        || numbered("lpt")
    {
        format!("Card {filename}")
    } else {
        filename
    }
}

fn used_numbers(root: &Path, except: Option<&str>) -> io::Result<HashSet<String>> {
    let mut used = HashSet::new();
    super::scan(root, "", &mut |path, text, _| {
        if except == Some(path.as_str()) || super::is_manuscript(&path) {
            return;
        }
        let stem = path.rsplit('/').next().unwrap_or(&path);
        let stem = stem.rsplit_once('.').map_or(stem, |(stem, _)| stem);
        if let Some(id) = number_in(text).or_else(|| super::save_as::legacy_filename_id(stem)) {
            used.insert(id.to_ascii_lowercase());
        }
    }, &mut |_| {})?;
    Ok(used)
}

fn next_related_number(root: &Path, parent: &str, continuation: bool) -> io::Result<String> {
    let parent = parent.trim();
    if parent.len() > 100 || !parent.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"/,-".contains(&byte)) {
        return Err(io::Error::other("Enter a parent card ID such as 21/3."));
    }
    let last = parent
        .as_bytes()
        .last()
        .copied()
        .ok_or_else(|| io::Error::other("Enter a parent card ID."))?;
    let used = used_numbers(root, None)?;
    if continuation {
        if date_base(parent) == Some(parent) {
            return Ok(next_timestamp(parent, &used));
        }
        let numeric = last.is_ascii_digit();
        let split = parent.trim_end_matches(|ch: char|
            if numeric { ch.is_ascii_digit() } else { ch.is_ascii_alphabetic() }).len();
        let (prefix, suffix) = parent.split_at(split);
        let upper = !numeric && suffix.bytes().all(|byte| byte.is_ascii_uppercase());
        let (start, end, extra) = if numeric { (b'0', b'9', b'1') } else { (b'a', b'z', b'a') };
        let mut next = suffix.to_ascii_lowercase().into_bytes();
        loop {
            if let Some(index) = next.iter().rposition(|value| *value < end) {
                next[index] += 1;
                next[index + 1..].fill(start);
            } else {
                next.fill(start);
                next.insert(0, extra);
            }
            let suffix = std::str::from_utf8(&next).expect("ASCII card number");
            let candidate = format!("{prefix}{}", if upper { suffix.to_ascii_uppercase() } else { suffix.to_owned() });
            validate_number(&candidate)?;
            if !used.contains(&candidate.to_ascii_lowercase()) {
                return Ok(candidate);
            }
        }
    }
    if parent.len() <= 6 && parent.bytes().all(|byte| byte.is_ascii_digit()) {
        let prefix = format!("{parent}/");
        let greatest = used
            .iter()
            .filter_map(|id| {
                let tail = id.strip_prefix(&prefix)?;
                let end = tail
                    .find(|ch: char| !ch.is_ascii_digit())
                    .unwrap_or(tail.len());
                tail[..end].parse::<u64>().ok()
            })
            .max()
            .unwrap_or(0);
        let next = greatest
            .checked_add(1)
            .ok_or_else(|| io::Error::other("No more child card numbers are available."))?;
        return Ok(format!("{prefix}{next}"));
    }
    for number in 1usize.. {
        let candidate = if last.is_ascii_alphabetic() {
            format!("{parent}{number}")
        } else {
            let mut index = number;
            let mut letters = Vec::new();
            while index > 0 {
                index -= 1;
                letters.push((b'a' + (index % 26) as u8) as char);
                index /= 26;
            }
            let suffix: String = letters.iter().rev().collect();
            let separator = if last.is_ascii_digit() { "" } else { "-" };
            format!("{parent}{separator}{suffix}")
        };
        if !used.contains(&candidate.to_ascii_lowercase()) {
            return Ok(candidate);
        }
    }
    unreachable!()
}

fn next_timestamp(base: &str, used: &HashSet<String>) -> String {
    if !used.contains(base) {
        return base.to_owned();
    }
    (2..).map(|count| format!("{base}-{count:02}")).find(|id| !used.contains(id))
        .expect("there are finitely many stored card IDs")
}

impl Vault {
    pub fn check_number(&self, number: &str, except: Option<&str>) -> io::Result<()> {
        validate_number(number)?;
        if used_numbers(&self.0, except)?.contains(&number.to_ascii_lowercase()) {
            return Err(io::Error::other(format!("Zettel ID {number} is already in use.")));
        }
        Ok(())
    }
    pub fn suggested_card_name(&self, text: &str) -> String {
        let stem = authored_title(text, false)
            .map(clean_title)
            .filter(|title| !title.is_empty());
        format!("{}.md", stem.as_deref().unwrap_or("Untitled"))
    }

    fn next_zettel(&self) -> io::Result<u32> {
        self.check_root()?;
        let mut greatest = 0;
        greatest_root(&self.0, "", &mut greatest)?;
        if greatest >= 999_999 {
            return Err(io::Error::other(
                "No more top-level card numbers are available.",
            ));
        }
        Ok(greatest + 1)
    }

    pub fn auto_number_edit(&self, text: &str, timestamp: Option<&str>) -> io::Result<Option<MetadataEdit>> {
        if number_in(text).is_some() {
            return Ok(None);
        }
        card_number_edit(text, &self.propose_number(None, false, timestamp)?)
    }

    pub fn change_card_type(
        &self,
        kind: DraftKind,
        original: &str,
        parent: Option<&str>,
    ) -> io::Result<String> {
        self.change_card_type_with_id(kind, original, parent, None)
    }

    pub fn change_card_type_with_id(
        &self,
        kind: DraftKind,
        original: &str,
        parent: Option<&str>,
        timestamp: Option<&str>,
    ) -> io::Result<String> {
        if kind == DraftKind::Manuscript || (parent.is_some() && kind != DraftKind::Zettel) {
            return Err(io::Error::other("Choose a valid card type."));
        }
        // Validate frontmatter even when we have no fields to change.
        field_range(original, &UID)?;
        let mut text = original.to_owned();
        if self.describe("", original).uid.is_none() {
            set_field(&mut text, &UID, format!("uid: {}", new_uid()?))?;
        }
        if kind == DraftKind::Zettel && (parent.is_some()
            || !super::save_as::card_id(&text)?.is_some_and(|number| valid_number(&number))) {
            let number = self.propose_number(parent, false, timestamp)?;
            set_field(&mut text, &CARD_ID_FIELD, format!("card_id: \"{number}\""))?;
        }
        let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
        let mut sections = Vec::new();
        for section in kind.template().split("\n## ").skip(1) {
            let heading = section.lines().next().unwrap();
            let title = format!("## {heading}");
            let title = super::search::folded(&title);
            if text.lines().any(|line| super::search::folded(line.trim()) == title) {
                continue;
            }
            sections.push(format!("## {}", section.trim_end_matches('\n').replace('\n', newline)));
        }
        if !sections.is_empty() {
            let separator = newline.repeat(2);
            text.truncate(text.trim_end_matches(['\r', '\n']).len());
            text.push_str(&separator);
            text.push_str(&sections.join(&separator));
            text.push_str(newline);
        }
        Ok(text)
    }

    fn assign_card_number(&self, parent: Option<&str>, continuation: bool) -> io::Result<String> {
        match parent {
            Some(parent) => {
                validate_number(parent)?;
                next_related_number(&self.0, parent, continuation)
            }
            None => Ok(self.next_zettel()?.to_string()),
        }
    }

    fn propose_number(&self, parent: Option<&str>, continuation: bool, timestamp: Option<&str>) -> io::Result<String> {
        if parent.is_some() || timestamp.is_none() {
            return self.assign_card_number(parent, continuation);
        }
        let timestamp = timestamp.unwrap();
        if date_base(timestamp) != Some(timestamp) {
            return Err(io::Error::other("Choose a timestamp such as 02-12-26 or 02-12-26-0945."));
        }
        Ok(next_timestamp(timestamp, &used_numbers(&self.0, None)?))
    }

    pub fn begin_draft(&self, kind: DraftKind, portrait: bool) -> io::Result<String> {
        self.begin_related_draft(kind, portrait, None, false)
    }

    pub fn begin_related_draft(&self, kind: DraftKind, portrait: bool, parent: Option<&str>, continuation: bool) -> io::Result<String> {
        self.begin_draft_with_id(kind, portrait, parent, continuation, None)
    }

    pub fn begin_draft_with_id(&self, kind: DraftKind, portrait: bool, parent: Option<&str>, continuation: bool, timestamp: Option<&str>) -> io::Result<String> {
        if kind == DraftKind::Manuscript {
            return Ok(kind.template().into());
        }
        let uid = new_uid()?;
        let number = if kind == DraftKind::Zettel {
            format!("card_id: \"{}\"\n", self.propose_number(parent, continuation, timestamp)?)
        } else {
            String::new()
        };
        let orientation = if portrait { "portrait" } else { "landscape" };
        Ok(format!(
            "---\nuid: {uid}\norientation: {orientation}\n{number}---\n{}",
            kind.template()
        ))
    }

    pub fn begin_template(&self, template: CardTemplate, portrait: bool, timestamp: Option<&str>) -> io::Result<String> {
        let draft = self.begin_draft_with_id(template.kind(), portrait, None, false, timestamp)?;
        let header = HEADER.find(&draft).expect("a card draft has frontmatter").end();
        let mut text = draft[..header].to_owned() + template.markdown();
        if matches!(template, CardTemplate::Index) {
            static INDEX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^cardify_index:[^\r\n]*").unwrap());
            set_field(&mut text, &INDEX, "cardify_index: true".into())?;
        }
        Ok(text)
    }

    pub fn create_card(&self, kind: DraftKind, text: &str) -> io::Result<(Card, String)> {
        self.create_card_in(kind, text, None)
    }

    pub fn create_card_in(
        &self,
        kind: DraftKind,
        text: &str,
        folder: Option<&str>,
    ) -> io::Result<(Card, String)> {
        self.create_card_with_parent(kind, text, folder, None)
    }

    pub fn import_text(&self, filename: &str, text: &str, folder: Option<&str>) -> io::Result<Card> {
        self.check_root()?;
        let Some((stem, extension)) = filename.rsplit_once('.') else {
            return Err(io::Error::other("Choose a .txt or .md file."));
        };
        if filename.contains(['/', '\\']) || !(extension.eq_ignore_ascii_case("txt") || extension.eq_ignore_ascii_case("md")) {
            return Err(io::Error::other("Choose a .txt or .md file."));
        }
        if text.contains('\0') {
            return Err(io::Error::other("The file contains binary data."));
        }
        let stem = clean_title(stem);
        let stem = if visible(&stem) { stem.as_str() } else { "Imported note" };
        let directory = folder.unwrap_or_else(|| DraftKind::Quick.folder());
        let create_folders = directory.eq_ignore_ascii_case(DraftKind::Quick.folder()) ||
            directory.eq_ignore_ascii_case(DraftKind::Manuscript.folder());
        self.publish_card(directory, stem, text, create_folders, false)
    }

    pub fn create_card_with_parent(
        &self,
        kind: DraftKind,
        text: &str,
        folder: Option<&str>,
        parent: Option<&str>,
    ) -> io::Result<(Card, String)> {
        self.create_card_from_draft(kind, text, folder, ZettelDraft { parent, ..Default::default() })
    }

    pub fn create_card_from_draft(
        &self, kind: DraftKind, text: &str, folder: Option<&str>, zettel: ZettelDraft<'_>,
    ) -> io::Result<(Card, String)> {
        self.check_root()?;
        if let Some(folder) = folder {
            let manuscript = kind == DraftKind::Manuscript;
            if manuscript != super::is_manuscript_folder(folder) {
                let message = if manuscript { "Choose a folder in Exposition for the manuscript." }
                    else { "Choose a card folder outside Exposition." };
                return Err(io::Error::other(message));
            }
        }
        let mut text = text.to_owned();
        let title = authored_title(&text, kind == DraftKind::Manuscript)
            .ok_or_else(|| {
                io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "Enter a title or some text before saving.",
                )
            })?
            .to_owned();
        let mut stem = clean_title(&title);
        if stem.is_empty() {
            return Err(io::Error::other(
                "The title needs a character allowed in a file name.",
            ));
        }
        if kind == DraftKind::Zettel {
            let requested = super::save_as::card_id(&text)?;
            let number = match (zettel.proposed, requested) {
                (Some(proposed), Some(number)) if number != proposed => {
                    self.check_number(&number, None)?;
                    number
                }
                (_, requested) => self.propose_number(zettel.parent, zettel.continuation,
                    zettel.proposed.or(requested.as_deref()).and_then(date_base))?,
            };
            set_field(&mut text, &CARD_ID_FIELD, format!("card_id: \"{number}\""))?;
            stem = format!("{}-{stem}", number.replace(['/', ','], "-"));
        }
        if kind == DraftKind::Research && folder.is_some_and(|path|
            !path.split('/').next().is_some_and(|top| top.eq_ignore_ascii_case("Research"))) {
            preserve_card_type(&mut text, "research")?;
        }
        if kind == DraftKind::Zettel && folder.is_some_and(|path|
            !path.split('/').next().is_some_and(|top| top.eq_ignore_ascii_case("Zettel"))) {
            preserve_card_type(&mut text, "zettel")?;
        }
        let card = self.publish_card(
            folder.unwrap_or_else(|| kind.folder()),
            &stem,
            &text,
            folder.is_none(),
            false,
        )?;
        Ok((card, text))
    }

    pub fn open_or_create_linked_quick_card(&self, title: &str) -> io::Result<Card> {
        self.check_root()?;
        let title = title.trim();
        let stem = clean_title(title);
        if stem.is_empty() || title.chars().any(char::is_control) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "This link has no valid card title.",
            ));
        }
        let folder = DraftKind::Quick.folder();
        let text = format!("---\nuid: {}\n---\n# {title}\n\n", new_uid()?);
        match self.publish_card(folder, &stem, &text, true, true) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                let id = format!("{folder}/{stem}.md");
                let text = self.read(&id)?;
                let card = self.describe(&id, &text);
                self.index_document(&card, &text);
                Ok(card)
            }
            result => result,
        }
    }

    pub fn create_reader_card(
        &self,
        kind: DraftKind,
        title: &str,
        body: &str,
        parent: Option<&str>,
    ) -> io::Result<(Card, String)> {
        self.check_root()?;
        let (stem, text) = if kind == DraftKind::Zettel {
            let number = next_related_number(&self.0, parent.unwrap_or_default(), false)?;
            let stem = format!("{}-{title}", number.replace(['/', ','], "-"));
            (stem, format!("---\ncard_id: \"{number}\"\n---\n\n{body}"))
        } else {
            (title.to_owned(), body.to_owned())
        };
        let card = self.publish_card(kind.folder(), &stem, &text, true, false)?;
        Ok((card, text))
    }

    pub fn save_manuscript_copy(&self, id: Option<&str>, text: &str) -> io::Result<Card> {
        self.check_root()?;
        let (folder, stem) = if let Some(id) = id {
            let (folder, filename) = id
                .rsplit_once('/')
                .ok_or_else(|| io::Error::other("Invalid manuscript path."))?;
            let (stem, extension) = filename
                .rsplit_once('.')
                .ok_or_else(|| io::Error::other("Invalid manuscript filename."))?;
            let prefix = folder.to_ascii_lowercase();
            if !(prefix == "workspaces/exposition" || prefix.starts_with("workspaces/exposition/"))
                || !visible(filename)
                || !extension.eq_ignore_ascii_case("md")
            {
                return Err(io::Error::other("Invalid manuscript path."));
            }
            (folder, stem)
        } else {
            (DraftKind::Manuscript.folder(), "Untitled manuscript")
        };
        let stem = format!("{} (copy)", clean_title(stem));
        self.publish_card(folder, &stem, text, true, false)
    }

    pub(super) fn publish_card(
        &self,
        directory: &str,
        stem: &str,
        text: &str,
        create_folders: bool,
        exact_name: bool,
    ) -> io::Result<Card> {
        let mut folder = self.0.clone();
        for part in directory.split('/').filter(|_| !directory.is_empty()) {
            if !visible(part) {
                return Err(io::Error::other("Invalid vault folder."));
            }
            folder.push(part);
            if create_folders {
                if let Err(error) = fs::create_dir(&folder) {
                    if error.kind() != io::ErrorKind::AlreadyExists {
                        return Err(error);
                    }
                }
            }
            if !folder.symlink_metadata()?.file_type().is_dir() || folder.canonicalize()? != folder
            {
                return Err(io::Error::other(
                    "The card folder must be inside the vault.",
                ));
            }
        }
        for suffix in 1.. {
            let name = if suffix == 1 {
                format!("{stem}.md")
            } else {
                format!("{stem} {suffix}.md")
            };
            let path = folder.join(&name);
            let mut file = match OpenOptions::new().create_new(true).write(true).open(&path) {
                Ok(file) => file,
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists && !exact_name => {
                    continue
                }
                Err(error) => return Err(error),
            };
            let result = file
                .write_all(text.as_bytes())
                .and_then(|()| file.sync_all());
            drop(file);
            if let Err(error) = result {
                let _ = fs::remove_file(path);
                return Err(error);
            }
            let id = if directory.is_empty() { name } else { format!("{directory}/{name}") };
            let card = self.describe(&id, text);
            self.index_document(&card, text);
            return Ok(card);
        }
        unreachable!()
    }
}

pub(super) fn new_uid() -> io::Result<String> {
    let mut random = [0; 8];
    getrandom::fill(&mut random).map_err(|error| io::Error::other(error.to_string()))?;
    let chars = b"abcdefghjkmnpqrstuvwxyz23456789";
    Ok(random
        .iter()
        .map(|byte| chars[*byte as usize % chars.len()] as char)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn promoted_draft_rechecks_its_branch_number_on_first_save() {
        let dir = std::env::temp_dir().join(format!("notebauer-converted-draft-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let vault = Vault::open(&dir).unwrap();
        let quick = vault.begin_draft(DraftKind::Quick, true).unwrap();
        let draft = vault.change_card_type(DraftKind::Zettel, &quick, Some("21")).unwrap();
        assert!(draft.contains("card_id: \"21/1\""));
        assert!(vault.create_card_with_parent(DraftKind::Zettel, &draft, None, Some("21")).is_err());
        fs::create_dir(dir.join("Zettel")).unwrap();
        fs::write(dir.join("Zettel/21-1-First.md"), "---\ncard_id: \"21/1\"\n---\n# First").unwrap();
        let draft = draft.replacen("\n# ", "\n# Draft", 1);
        let (card, written) = vault.create_card_with_parent(DraftKind::Zettel, &draft, None, Some("21")).unwrap();
        assert_eq!(card.id, "Zettel/21-2-Draft.md");
        assert_eq!(card.uid, vault.describe("", &quick).uid);
        assert!(written.contains("orientation: portrait\ncard_id: \"21/2\"\n"));
        assert!(written.contains("## Related cards"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn missing_wiki_link_creates_one_quick_card_and_reuses_existing_content() {
        let root =
            std::env::temp_dir().join(format!("notebauer-linked-quick-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let vault = Vault::open(&root).unwrap();
        let card = vault
            .open_or_create_linked_quick_card("A new card?")
            .unwrap();
        assert_eq!(card.id, "Quick/A new card.md");
        assert!(card.uid.is_some());
        assert!(vault.read(&card.id).unwrap().ends_with("# A new card?\n\n"));
        fs::write(root.join(&card.id), "# Existing text\n").unwrap();
        let existing = vault
            .open_or_create_linked_quick_card("A new card?")
            .unwrap();
        assert_eq!(existing.id, card.id);
        assert_eq!(vault.read(&existing.id).unwrap(), "# Existing text\n");
        assert_eq!(fs::read_dir(root.join("Quick")).unwrap().count(), 1);
        assert!(vault.open_or_create_linked_quick_card("???").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn saves_in_a_selected_existing_folder_and_never_recreates_a_missing_one() {
        let root =
            std::env::temp_dir().join(format!("notebauer-selected-folder-{}", std::process::id()));
        fs::create_dir_all(root.join("Notes/Empty")).unwrap();
        fs::create_dir_all(root.join(".Hidden/Child")).unwrap();
        let vault = Vault::open(&root).unwrap();
        let (cards, folders) = vault.list_with_folders().unwrap();
        assert!(cards.is_empty());
        assert_eq!(folders, ["Notes", "Notes/Empty"]);
        let (card, _) = vault
            .create_card_in(DraftKind::Quick, "# Quote", Some("Notes/Empty"))
            .unwrap();
        assert_eq!(card.id, "Notes/Empty/Quote.md");
        let (copy, _) = vault
            .create_card_in(DraftKind::Quick, "# Quote", Some("Notes/Empty"))
            .unwrap();
        assert_eq!(copy.id, "Notes/Empty/Quote 2.md");
        assert!(vault
            .create_card_in(DraftKind::Quick, "# Quote", Some("Notes/Missing"))
            .is_err());
        assert!(vault
            .create_card_in(DraftKind::Quick, "# Quote", Some("../Outside"))
            .is_err());
        assert!(!root.join("Notes/Missing").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn text_import_copies_markdown_verbatim_and_indexes_the_selected_destination() {
        let root = std::env::temp_dir().join(format!("notebauer-text-import-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let vault = Vault::open(&root).unwrap();
        let source = "# Café notes\r\n\r\n[[Source]] follows.\r\n\r\n```typst\r\n#example\r\n```\r\n";
        fs::write(root.join("Notes.TXT"), source).unwrap();
        let card = vault.import_text("Notes.TXT", source, None).unwrap();
        assert_eq!(card.id, "Quick/Notes.md");
        assert_eq!(vault.read(&card.id).unwrap(), source);
        let second = vault.import_text("Notes.txt", "Another note", None).unwrap();
        assert_eq!(second.id, "Quick/Notes 2.md");
        assert_eq!(vault.read(&card.id).unwrap(), source);

        let manuscript = vault.import_text("Outline.txt", source, Some("Workspaces/Exposition")).unwrap();
        assert_eq!(manuscript.id, "Workspaces/Exposition/Outline.md");
        assert!(manuscript.manuscript);
        assert_eq!(vault.read(&manuscript.id).unwrap(), source);
        assert_eq!(vault.search("Café", true).unwrap(), [manuscript.id]);
        assert_eq!(fs::read_to_string(root.join("Notes.TXT")).unwrap(), source);
        assert!(vault.import_text("Notes.pdf", source, None).is_err());
        assert!(vault.import_text("Notes.txt", "bin\0ary", None).is_err());
        assert!(vault.import_text("Notes.txt", source, Some("../Outside")).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn manuscript_copy_preserves_the_original_and_uses_the_next_free_name() {
        let root =
            std::env::temp_dir().join(format!("notebauer-manuscript-copy-{}", std::process::id()));
        let directory = root.join("Workspaces/Exposition/Book");
        fs::create_dir_all(&directory).unwrap();
        fs::write(directory.join("Chapter.md"), "# External revision").unwrap();
        fs::write(directory.join("Chapter (copy).md"), "# Earlier copy").unwrap();
        let vault = Vault::open(&root).unwrap();
        let original = "Workspaces/Exposition/Book/Chapter.md";
        let local = "# Unsaved revision\n\nContinuation.";
        let copy = vault.save_manuscript_copy(Some(original), local).unwrap();
        assert_eq!(copy.id, "Workspaces/Exposition/Book/Chapter (copy) 2.md");
        assert_eq!(vault.read(&copy.id).unwrap(), local);
        assert_eq!(vault.read(original).unwrap(), "# External revision");
        assert_eq!(
            fs::read_to_string(directory.join("Chapter (copy).md")).unwrap(),
            "# Earlier copy"
        );
        fs::remove_file(directory.join("Chapter.md")).unwrap();
        assert!(vault.save_manuscript_copy(Some(original), local).is_ok());
        assert!(vault
            .save_manuscript_copy(Some("Workspaces/Exposition/../../Outside.md"), local)
            .is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn creates_native_cards_and_checks_the_number_again_on_save() {
        let root = std::env::temp_dir().join(format!("notebauer-drafts-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::write(
            root.join("92-Branch.md"),
            "---\ncard_id: \"22/3a\"\n---\n# Branch",
        )
        .unwrap();
        fs::write(root.join("26-11-28 Dated import.md"), "# Dated").unwrap();
        let vault = Vault::open(&root).unwrap();
        let draft = vault.begin_draft(DraftKind::Zettel, true).unwrap();
        assert_eq!(number_in(&draft), Some("23"));
        assert!(draft.contains("orientation: portrait"));
        assert!(draft.ends_with("# \n\n\n\n## Related cards\n\n"));
        assert_eq!(vault.list().unwrap().len(), 2);
        fs::write(root.join("23-Another card.md"), "# Another card").unwrap();
        let (card, text) = vault
            .create_card(
                DraftKind::Zettel,
                &draft.replacen("# ", "# Card", 1).replace('\n', "\r\n"),
            )
            .unwrap();
        assert_eq!(card.id, "Zettel/24-Card.md");
        assert!(text.contains("orientation: portrait\r\ncard_id: \"24\"\r\n"));
        assert_eq!(vault.read(&card.id).unwrap(), text);

        let research = vault.begin_draft(DraftKind::Research, false).unwrap();
        assert!(research.ends_with("# \n\n## Quotation\n\n> \n\n## Response\n\n"));
        assert!(vault.create_card(DraftKind::Research, &research).is_err());
        let research = research.replacen("# ", "# Evidence", 1);
        for name in ["Research/Evidence.md", "Research/Evidence 2.md"] {
            assert_eq!(
                vault
                    .create_card(DraftKind::Research, &research)
                    .unwrap()
                    .0
                    .id,
                name
            );
        }
        let quick = vault.begin_draft(DraftKind::Quick, false).unwrap() + "Thought";
        assert_eq!(
            vault.create_card(DraftKind::Quick, &quick).unwrap().0.id,
            "Quick/Thought.md"
        );
        let manuscript = vault
            .create_card(DraftKind::Manuscript, "Essay\n")
            .unwrap()
            .0;
        assert_eq!(manuscript.id, "Workspaces/Exposition/Essay.md");
        assert!(manuscript.manuscript);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn templates_and_unnumbered_zettels_use_the_next_card_id() {
        let root = std::env::temp_dir().join(format!("notebauer-templates-{}", std::process::id()));
        fs::create_dir_all(root.join("Workspaces/Exposition")).unwrap();
        fs::create_dir(root.join("Zettel")).unwrap();
        fs::write(root.join("Workspaces/Exposition/900-Manuscript.md"), "# A book").unwrap();
        fs::write(root.join("Zettel/12-Evidence.md"), "# Evidence").unwrap();
        let raw = "# Legacy Zettel\n\nOriginal text.\n";
        fs::write(root.join("Zettel/Legacy.md"), raw).unwrap();
        let vault = Vault::open(&root).unwrap();

        let edit = vault.auto_number_edit(raw, None).unwrap().unwrap();
        let numbered = edit.insert + raw;
        assert_eq!(number_in(&numbered), Some("13"));
        assert!(numbered.ends_with(raw));
        assert!(vault.auto_number_edit(&numbered, None).unwrap().is_none());
        assert!(vault.save("Zettel/Legacy.md", raw, &numbered).is_ok());

        let idea = vault.begin_template(CardTemplate::Idea, true, None).unwrap();
        assert_eq!(number_in(&idea), Some("14"));
        assert!(idea.ends_with(CardTemplate::Idea.markdown()));
        let (saved, _) = vault.create_card(DraftKind::Zettel, "# Idea without frontmatter").unwrap();
        assert_eq!(saved.number.as_deref(), Some("14"));
        let reading = vault.begin_template(CardTemplate::Reading, false, None).unwrap();
        assert!(reading.ends_with(CardTemplate::Reading.markdown()));
        assert!(number_in(&reading).is_none());
        let index = vault.begin_template(CardTemplate::Index, false, None).unwrap();
        assert!(crate::is_index_subject(&index));
        let (saved, _) = vault.create_card(DraftKind::Quick, &index).unwrap();
        assert!(saved.index_subject);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn dated_drafts_recheck_collisions_and_keep_their_type_outside_the_zettel_folder() {
        let root = std::env::temp_dir().join(format!("notebauer-dates-{}", std::process::id()));
        fs::create_dir_all(root.join("Topics")).unwrap();
        fs::write(root.join("Topics/02-12-26-Capture.md"), "# Capture").unwrap();
        let vault = Vault::open(&root).unwrap();
        let day = vault.begin_draft_with_id(DraftKind::Zettel, false, None, false, Some("02-12-26")).unwrap();
        assert_eq!(number_in(&day), Some("02-12-26-02"));
        let minute = "02-12-26-0935";
        let draft = vault.begin_draft_with_id(DraftKind::Zettel, true, None, false, Some(minute)).unwrap();
        assert_eq!(number_in(&draft), Some(minute));
        fs::write(root.join("Topics/02-12-26-0935-External.md"), "# External").unwrap();
        let (saved, written) = vault.create_card_from_draft(DraftKind::Zettel,
            &draft.replacen("# ", "# New thought", 1), Some("Topics"),
            ZettelDraft { proposed: Some(minute), ..Default::default() }).unwrap();
        assert_eq!(saved.id, "Topics/02-12-26-0935-02-New thought.md");
        assert_eq!(saved.number.as_deref(), Some("02-12-26-0935-02"));
        assert!(saved.zettel);
        assert!(written.contains("card_type: zettel"));
        let (parent, _) = vault.create_card(DraftKind::Zettel, &day.replacen("# ", "# Parent", 1)).unwrap();
        let branch = vault.begin_related_draft(DraftKind::Zettel, false, parent.number.as_deref(), false).unwrap();
        assert_eq!(number_in(&branch), Some("02-12-26-02a"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn changes_orientation_without_rewriting_body_or_other_metadata() {
        let original = "\u{feff}---\r\ntags: 🧪\r\n...\r\n# First\r\n";
        let change = orientation_edit(original, true).unwrap();
        let start = "\u{feff}---\r\ntags: 🧪\r\n".encode_utf16().count();
        assert_eq!((change.from, change.to), (start, start));
        assert_eq!(change.insert, "orientation: portrait\r\n");
        let original = "---\norientation: portrait\n---\n# First";
        let change = orientation_edit(original, false).unwrap();
        assert_eq!(&original[change.from..change.to], "orientation: portrait");
        assert_eq!(change.insert, "orientation: landscape");
        assert_eq!(
            orientation_edit("# First", true).unwrap().insert,
            "---\norientation: portrait\n---\n"
        );
        assert!(orientation_edit("---\nuid: note\n# First", true).is_err());
    }

    #[test]
    fn label_edits_preserve_utf16_positions_and_other_lines() {
        let text = "\u{feff}---\r\nuid: 🧪\r\ncolor: red\r\n...\r\n# First\r\n";
        let from = "\u{feff}---\r\nuid: 🧪\r\n".encode_utf16().count();
        let set = color_edit(text, Some("blue")).unwrap().unwrap();
        assert_eq!((set.from, set.to, set.insert.as_str()), (from, from + 10, "color: blue"));
        let clear = color_edit(text, None).unwrap().unwrap();
        assert_eq!((clear.from, clear.to, clear.insert.as_str()), (from, from + 12, ""));
        assert!(color_edit("# Heading", None).unwrap().is_none());
        assert!(color_edit("---\nuid: note", Some("red")).is_err());
        assert!(color_edit("# Heading", Some("red\nuid: other")).is_err());
    }

    #[test]
    fn theme_edits_follow_swift_and_skip_metadata_and_code() {
        let header = "---\nexample: '#front'\n---\n# First 🧪\n\n`#inline`\n~~~\n#fenced\n~~~\n";
        let text = format!("{header}#heresy #Christology\n");
        let change = theme_edit(&text, "#councils").unwrap().unwrap();
        let start = header.encode_utf16().count();
        assert_eq!((change.from, change.to, change.insert.as_str()), (start, start, "#councils "));
        assert!(theme_edit(&text, "HERESY").unwrap().is_none());
        let append = theme_edit("# Plain\n\nNo tags here.\n", "quote").unwrap().unwrap();
        assert_eq!(append.insert, "\n\n#quote\n");
        assert!(theme_edit("# Plain", "quote #other").is_err());
    }

    #[test]
    fn tags_are_deduplicated_and_removed_without_touching_code_or_link_destinations() {
        let original = "---\nexample: '#hidden'\n---\n# Card\n\n#Alpha #beta\n`#Alpha` [[#Alpha]]\n#ALPHA\n";
        assert_eq!(super::super::search::tags(original).collect::<Vec<_>>(), ["Alpha", "beta"]);
        assert!(theme_edit(original, "BETA").unwrap().is_none());
        let edit = remove_tag_edit(original, "Alpha").unwrap();
        let next = format!("{}{}{}", &original[..edit.from], edit.insert, &original[edit.to..]);
        assert!(next.contains("#beta\n`#Alpha` [[#Alpha]]"));
        assert_eq!(super::super::search::tags(&next).collect::<Vec<_>>(), ["beta"]);
        assert_eq!(authored_title("# \n\n#tag\n", false), None);
    }

    #[test]
    fn zettel_children_and_siblings_allocate_again_on_save_and_reject_duplicate_manual_ids() {
        let root = std::env::temp_dir().join(format!("notebauer-related-id-{}", std::process::id()));
        fs::create_dir_all(root.join("Zettel")).unwrap();
        let vault = Vault::open(&root).unwrap();
        for (id, name) in [("21", "Parent"), ("21/1", "First"), ("21/2", "Second")] {
            fs::write(root.join(format!("Zettel/{name}.md")), format!("---\ncard_id: \"{id}\"\n---\n# {name}\n")).unwrap();
        }
        let continuation = vault.begin_related_draft(DraftKind::Zettel, false, Some("21/1"), true).unwrap();
        assert_eq!(number_in(&continuation), Some("21/3"));
        let branch = vault.begin_related_draft(DraftKind::Zettel, false, Some("21/1"), false).unwrap();
        assert_eq!(number_in(&branch), Some("21/1a"));
        let (card, _) = vault.create_card_from_draft(DraftKind::Zettel,
            &continuation.replace("# \n", "# Third\n"), Some(""), ZettelDraft {
                parent: Some("21/1"), continuation: true, proposed: Some("21/3"),
            }).unwrap();
        assert_eq!(card.id, "21-3-Third.md");
        let attempted = continuation.replace("21/3", "21/2").replace("# \n", "# Duplicate\n");
        assert!(vault.create_card_from_draft(DraftKind::Zettel, &attempted, None, ZettelDraft {
            parent: Some("21/1"), continuation: true, proposed: Some("21/3"),
        }).err().expect("duplicate must be rejected").to_string().contains("already in use"));
        fs::remove_dir_all(root).unwrap();
    }
}
