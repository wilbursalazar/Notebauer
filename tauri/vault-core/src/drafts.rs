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
pub(super) static LUHMANN_ROOT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^([0-9]{1,6})(?:[/,][0-9]+)?(?:[a-z]+[0-9]*)*(?:[/,][0-9a-z]+)*$").unwrap()
});
pub(super) static FILE_ID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^([0-9]+(?:[a-z]+[0-9]*)*)(?:[ _-]|$)").unwrap());
static DATE_FILE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[0-9]{2}-[0-9]{2}-[0-9]{2}(?:[ _-]|$)").unwrap());
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^#{1,6}(?:\s+|$)").unwrap());
static ORIENTATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?mi)^orientation:[^\r\n]*").unwrap());
static COLOR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^color:[^\r\n]*").unwrap());
static UID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^uid:[^\r\n]*").unwrap());

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DraftKind {
    Research,
    Zettel,
    Quick,
    Manuscript,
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

    fn template(self) -> &'static str {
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
    let name = theme.strip_prefix('#').unwrap_or(theme);
    let token = format!("#{name}");
    if super::search::tags(&token).next() != Some(name) {
        return Err(io::Error::other("Enter one tag starting with a letter."));
    }
    let start = HEADER.find(text).map_or(0, |header| header.end());
    if let Some((offset, first)) = super::search::positioned_tags(&text[start..]).next() {
        if super::search::folded(first) == super::search::folded(name) {
            return Ok(None);
        }
        let index = start + offset;
        return Ok(Some(text_edit(text, index..index, token + " ")));
    }
    let trimmed = text.trim_end();
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let separator = if trimmed.is_empty() { String::new() } else { newline.repeat(2) };
    let ending = if text.ends_with('\n') { newline } else { "" };
    Ok(Some(text_edit(text, trimmed.len()..text.len(), format!("{separator}{token}{ending}"))))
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

fn greatest_root(folder: &Path, greatest: &mut u32) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str().filter(|name| visible(name)) else {
            continue;
        };
        let kind = entry.file_type()?;
        if kind.is_dir() {
            greatest_root(&entry.path(), greatest)?;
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

fn next_reader_branch(root: &Path, parent: &str) -> io::Result<String> {
    let parent = parent.trim();
    let last = parent
        .as_bytes()
        .last()
        .copied()
        .ok_or_else(|| io::Error::other("Enter a parent card ID."))?;
    if parent.len() > 100
        || !parent
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"/,-".contains(&byte))
    {
        return Err(io::Error::other("Enter a parent card ID such as 21/3."));
    }
    let mut used = HashSet::new();
    super::scan(
        root,
        "",
        &mut |path, text, _| {
            if let Ok(Some(id)) = super::save_as::card_id(text) {
                used.insert(id.to_ascii_lowercase());
            }
            if let Some(stem) = path
                .rsplit('/')
                .next()
                .and_then(|name| name.rsplit_once('.').map(|(stem, _)| stem))
            {
                if let Some(id) = super::save_as::legacy_filename_id(stem) {
                    used.insert(id.to_ascii_lowercase());
                }
            }
        },
        &mut |_| {},
    )?;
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

impl Vault {
    pub fn suggested_card_name(&self, text: &str) -> String {
        let stem = authored_title(text, false)
            .map(clean_title)
            .filter(|title| !title.is_empty());
        format!("{}.md", stem.as_deref().unwrap_or("Untitled"))
    }

    fn next_zettel(&self) -> io::Result<u32> {
        self.check_root()?;
        let mut greatest = 0;
        greatest_root(&self.0, &mut greatest)?;
        if greatest >= 999_999 {
            return Err(io::Error::other(
                "No more top-level card numbers are available.",
            ));
        }
        Ok(greatest + 1)
    }

    pub fn change_card_type(
        &self,
        kind: DraftKind,
        original: &str,
        parent: Option<&str>,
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
        if kind == DraftKind::Zettel && super::save_as::card_id(&text)?.is_none() {
            let number = self.assign_card_number(parent)?;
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

    fn assign_card_number(&self, parent: Option<&str>) -> io::Result<String> {
        match parent {
            Some(parent) if LUHMANN_ROOT.is_match(parent) => next_reader_branch(&self.0, parent),
            Some(_) => Err(io::Error::other("Choose a Zettel with a valid parent ID.")),
            None => Ok(self.next_zettel()?.to_string()),
        }
    }

    pub fn begin_draft(&self, kind: DraftKind, portrait: bool) -> io::Result<String> {
        if kind == DraftKind::Manuscript {
            return Ok(kind.template().into());
        }
        let uid = new_uid()?;
        let number = if kind == DraftKind::Zettel {
            format!("card_id: \"{}\"\n", self.next_zettel()?)
        } else {
            String::new()
        };
        let orientation = if portrait { "portrait" } else { "landscape" };
        Ok(format!(
            "---\nuid: {uid}\norientation: {orientation}\n{number}---\n{}",
            kind.template()
        ))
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

    pub fn create_card_with_parent(
        &self,
        kind: DraftKind,
        text: &str,
        folder: Option<&str>,
        parent: Option<&str>,
    ) -> io::Result<(Card, String)> {
        self.check_root()?;
        if folder.is_some_and(|folder| {
            let path = folder.to_ascii_lowercase();
            kind == DraftKind::Manuscript
                || path == "workspaces/exposition"
                || path.starts_with("workspaces/exposition/")
        }) {
            return Err(io::Error::other("Choose a card folder outside Exposition."));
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
            let number = self.assign_card_number(parent)?;
            let range = field_range(&text, &CARD_ID_FIELD)?
                .ok_or_else(|| io::Error::other("The Zettel draft is missing its frontmatter."))?;
            let mut line = format!("card_id: \"{number}\"");
            if range.is_empty() {
                line.push_str(if text.contains("\r\n") { "\r\n" } else { "\n" });
            }
            text.replace_range(range, &line);
            stem = format!("{}-{stem}", number.replace(['/', ','], "-"));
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
            let number = next_reader_branch(&self.0, parent.unwrap_or_default())?;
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

    fn publish_card(
        &self,
        directory: &str,
        stem: &str,
        text: &str,
        create_folders: bool,
        exact_name: bool,
    ) -> io::Result<Card> {
        let mut folder = self.0.clone();
        for part in directory.split('/') {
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
            let card = self.describe(&format!("{directory}/{name}"), text);
            self.index_document(&card, text);
            return Ok(card);
        }
        unreachable!()
    }
}

fn new_uid() -> io::Result<String> {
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
}
