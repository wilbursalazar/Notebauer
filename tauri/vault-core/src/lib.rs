use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, RwLock};

mod bibliography;
mod drafts;
mod folders;
mod subjects;
mod preview;
mod relink;
pub use relink::{link_mapping, rewrite_links};
mod relocate;
mod order;
mod manuscript_order;
pub use relocate::{Moved, Relocated, Relocation};
mod links;
mod save_as;
mod search;
pub use drafts::{card_number_edit, clean_title, color_edit, orientation_edit, remove_tag_edit, theme_edit, CardTemplate, DraftKind, MetadataEdit, ZettelDraft};
pub use search::take_theme;
pub use save_as::legacy_filename_id;
pub use links::CardLinks;
pub use subjects::{is_index_subject, Subject, SubjectLink};

#[derive(Clone)]
pub struct Vault(PathBuf, Arc<RwLock<search::Index>>);

pub struct Card {
    pub id: String,
    pub title: String,
    pub manuscript: bool,
    pub kind: String,
    pub number: Option<String>,
    pub uid: Option<String>,
    pub zettel: bool,
    pub theme: Option<String>,
    pub tags: Vec<String>,
    pub portrait: Option<bool>,
    pub order: Option<f64>,
    pub modified_at: Option<f64>,
    /// The first words of the body, for the library list.
    pub preview: String,
    /// A colour label from the `color:` metadata.
    pub color: Option<String>,
    pub index_subject: bool,
}

impl Vault {
    pub fn open(folder: &Path) -> io::Result<Self> {
        let canonical = folder.canonicalize()?;
        if !canonical.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Choose a folder.",
            ));
        }
        Ok(Self(canonical, Arc::default()))
    }

    pub fn name(&self) -> String {
        self.0
            .file_name()
            .unwrap_or(self.0.as_os_str())
            .to_string_lossy()
            .into_owned()
    }

    pub fn root(&self) -> &Path {
        &self.0
    }

    pub fn same_session(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.1, &other.1)
    }

    pub fn list(&self) -> io::Result<Vec<Card>> {
        self.list_with_folders().map(|(cards, _)| cards)
    }

    pub fn list_with_folders(&self) -> io::Result<(Vec<Card>, Vec<String>)> {
        let mut cards = Vec::new();
        let mut folders = Vec::new();
        let mut index = search::Index::default();
        scan(
            &self.0,
            "",
            &mut |id, text, modified_at| {
                let card = describe(id, text, modified_at);
                index.update(&card, text);
                cards.push(card);
            },
            &mut |path| folders.push(path),
        )?;
        *self
            .1
            .write()
            .map_err(|error| io::Error::other(error.to_string()))? = index;
        cards.sort_by_cached_key(|card| card.id.to_lowercase());
        folders.sort_unstable();
        Ok((cards, folders))
    }

    pub fn search(&self, query: &str, manuscripts: bool) -> io::Result<Vec<String>> {
        Ok(self
            .1
            .read()
            .map_err(|error| io::Error::other(error.to_string()))?
            .find(query, manuscripts))
    }

    pub fn links_for(&self, id: &str) -> io::Result<CardLinks> {
        Ok(self.1.read().map_err(|error| io::Error::other(error.to_string()))?.links_for(id))
    }

    pub fn index_document(&self, card: &Card, text: &str) {
        if let Ok(mut index) = self.1.write() {
            index.update(card, text);
        }
    }

    pub fn refresh_card(&self, id: &str) -> io::Result<Option<Card>> {
        match self.read(id) {
            Ok(text) => {
                let card = self.describe(id, &text);
                self.index_document(&card, &text);
                Ok(Some(card))
            }
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::NotFound
                        | io::ErrorKind::InvalidInput
                        | io::ErrorKind::PermissionDenied
                        | io::ErrorKind::InvalidData
                ) =>
            {
                if let Ok(mut index) = self.1.write() {
                    index.remove(id);
                }
                Ok(None)
            }
            Err(error) => Err(error),
        }
    }

    pub fn read(&self, id: &str) -> io::Result<String> {
        fs::read_to_string(self.card_path(id)?)
    }

    /// Reads a file selected explicitly, relative to its containing folder.
    pub fn read_picked_text(&self, name: &str) -> io::Result<String> {
        let text = fs::read_to_string(self.picked_text_path(name)?)?;
        if !is_markdown_name(name) { validate_plain_text(&text)?; }
        Ok(text)
    }

    pub fn find_card_link(&self, marker: &str) -> io::Result<Option<String>> {
        let candidates = self.search(marker, false)?;
        let mut stale = false;
        for id in candidates {
            if self.read(&id).is_ok_and(|text| text.contains(marker)) {
                return Ok(Some(id));
            }
            stale = true;
        }
        let mut found = None;
        if stale {
            scan(
                &self.0,
                "",
                &mut |id, text, _| {
                    if found.is_none() && text.contains(marker) {
                        found = Some(id);
                    }
                },
                &mut |_| {},
            )?;
        }
        Ok(found)
    }

    pub fn rollback_new_card(&self, id: &str, expected: &str) -> io::Result<()> {
        let path = self.card_path(id)?;
        if fs::read_to_string(&path)? == expected {
            fs::remove_file(path)?;
            self.refresh_card(id)?;
        }
        Ok(())
    }

    pub fn pdf_path(&self, id: &str) -> io::Result<PathBuf> {
        let message = "Invalid vault PDF path.";
        if !id.to_ascii_lowercase().ends_with(".pdf") {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, message));
        }
        self.regular_path(id, message)
    }

    pub fn describe(&self, id: &str, text: &str) -> Card {
        describe(id.to_owned(), text, modified_at(&self.0.join(id)))
    }

    pub fn created_at(&self, id: &str) -> io::Result<Option<f64>> {
        Ok(fs::metadata(self.card_path(id)?)?
            .created()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|time| time.as_secs_f64() * 1000.0))
    }

    pub fn pdf_beside(&self, id: &str) -> io::Result<PathBuf> {
        Ok(self.card_path(id)?.with_extension("pdf"))
    }

    pub fn pdf_beside_picked_text(&self, name: &str) -> io::Result<PathBuf> {
        let source = self.picked_text_path(name)?;
        let output = source.with_extension("pdf");
        if name.to_ascii_lowercase().ends_with(".pdf") {
            return Err(io::Error::other("Choose a different destination for the PDF."));
        }
        Ok(output)
    }

    pub fn save(&self, id: &str, expected: &str, text: &str) -> io::Result<String> {
        let file = self.card_path(id)?;
        self.save_document(id, file, expected, text, true)
    }

    /// Saves a picked document without treating a non-Markdown file as part of the card index.
    pub fn save_picked_text(&self, name: &str, expected: &str, text: &str) -> io::Result<String> {
        let file = self.picked_text_path(name)?;
        let markdown = is_markdown_name(name);
        if !markdown { validate_plain_text(text)?; }
        self.save_document(name, file, expected, text, markdown)
    }

    fn save_document(&self, id: &str, file: PathBuf, expected: &str, text: &str, markdown: bool) -> io::Result<String> {
        let conflict =
            || io::Error::other("This card changed on disk. Copy your edits before reopening it.");
        if fs::read_to_string(&file)? != expected {
            return Err(conflict());
        }
        let original = expected.strip_prefix('\u{FEFF}').unwrap_or(expected);
        let text = text.strip_prefix('\u{FEFF}').unwrap_or(text);
        let normalize = |text: &str| {
            let lf = text.replace("\r\n", "\n");
            if markdown { lf } else { lf.replace('\r', "\n") }
        };
        let normalized = normalize(text);
        if normalize(original) == normalized {
            return Ok(expected.to_owned());
        }
        if markdown && !is_manuscript(id) {
            let number = save_as::card_id(text).ok().flatten();
            if let Some(number) = number.filter(|number| drafts::valid_number(number)) {
                if save_as::card_id(original).ok().flatten().as_deref() != Some(&number) {
                    self.check_number(&number, Some(id))?;
                }
            }
        }
        let crlf = original.contains("\r\n") && !original.replace("\r\n", "").contains('\n');
        let text = if crlf {
            normalized.replace('\n', "\r\n")
        } else if !markdown && original.contains('\r') && !original.contains('\n') {
            normalized.replace('\n', "\r")
        } else {
            normalized
        };
        let content = if expected.starts_with('\u{FEFF}') {
            format!("\u{FEFF}{text}")
        } else {
            text
        };
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let temporary = file.with_file_name(format!(
            ".notebauer-{}-{}.tmp",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let mut copy = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&temporary)?;
        let result = (|| {
            copy.set_permissions(fs::metadata(&file)?.permissions())?;
            copy.write_all(content.as_bytes())?;
            copy.sync_all()?;
            drop(copy);
            if self.regular_path(id, "Invalid document path.")? != file || fs::read_to_string(&file)? != expected {
                return Err(conflict());
            }
            fs::rename(&temporary, &file)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result.map(|_| {
            if markdown { self.index_document(&self.describe(id, &content), &content); }
            content
        })
    }

    fn check_root(&self) -> io::Result<()> {
        if self.0.canonicalize()? != self.0 {
            return Err(io::Error::other("The vault folder has moved."));
        }
        Ok(())
    }

    fn card_path(&self, id: &str) -> io::Result<PathBuf> {
        let message = "Invalid vault card path.";
        if !is_markdown_name(id) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, message));
        }
        self.regular_path(id, message)
    }

    fn picked_text_path(&self, name: &str) -> io::Result<PathBuf> {
        let message = "Invalid picked file path.";
        if name.contains('/') {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, message));
        }
        self.regular_path(name, message)
    }

    fn regular_path(&self, id: &str, message: &str) -> io::Result<PathBuf> {
        let invalid = || io::Error::new(io::ErrorKind::InvalidInput, message);
        self.check_root()?;
        let mut path = self.0.clone();
        let mut parts = id.split('/').peekable();
        while let Some(part) = parts.next() {
            if !visible(part) {
                return Err(invalid());
            }
            path.push(part);
            let kind = path.symlink_metadata()?.file_type();
            if (parts.peek().is_some() && !kind.is_dir())
                || (parts.peek().is_none() && !kind.is_file())
            {
                return Err(invalid());
            }
        }
        Ok(path)
    }
}

fn is_markdown_name(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, extension)| extension.eq_ignore_ascii_case("md"))
}

fn validate_plain_text(text: &str) -> io::Result<()> {
    if text.bytes().any(|byte| (byte < b' ' && !matches!(byte, b'\t' | b'\n' | b'\r' | b'\x0c')) || byte == 0x7f) {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "Choose a UTF-8 plain-text file."));
    }
    Ok(())
}

fn visible(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.contains(['\\', ':', '\0'])
}

fn modified_at(path: &Path) -> Option<f64> {
    let time = fs::metadata(path).ok()?.modified().ok()?;
    Some(
        time.duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_secs_f64()
            * 1000.0,
    )
}

fn scan(
    folder: &Path,
    prefix: &str,
    visit: &mut impl FnMut(String, &str, Option<f64>),
    folder_found: &mut impl FnMut(String),
) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str().filter(|name| visible(name)) else {
            continue;
        };
        let id = format!("{prefix}{name}");
        let kind = entry.file_type()?;
        if kind.is_dir() {
            match scan(&entry.path(), &format!("{id}/"), visit, folder_found) {
                Ok(()) => folder_found(id),
                Err(error) if error.kind() == io::ErrorKind::PermissionDenied => folder_found(id),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
        } else if kind.is_file() && name.to_ascii_lowercase().ends_with(".md") {
            let path = entry.path();
            let Ok(text) = fs::read_to_string(&path) else {
                continue;
            };
            visit(id, &text, modified_at(&path));
        }
    }
    Ok(())
}

fn is_manuscript(id: &str) -> bool {
    id.to_ascii_lowercase().starts_with("workspaces/exposition/")
}

pub fn is_manuscript_folder(path: &str) -> bool {
    path.eq_ignore_ascii_case(drafts::DraftKind::Manuscript.folder()) || is_manuscript(path)
}

fn folder_card_kind(id: &str) -> Option<&'static str> {
    match id.split_once('/')?.0.to_ascii_lowercase().as_str() {
        "zettel" => Some("zettel"),
        "quick" => Some("quick"),
        "research" => Some("research"),
        "bibliography" => Some("bibliography"),
        _ => None,
    }
}

fn describe(id: String, text: &str, modified_at: Option<f64>) -> Card {
    let manuscript = is_manuscript(&id);
    let filename = id.rsplit('/').next().unwrap_or(&id);
    let stem = filename.rsplit_once('.').map_or(filename, |(stem, _)| stem);
    let title = drafts::authored_title(text, manuscript)
        .unwrap_or(stem)
        .to_owned();
    let metadata_id = save_as::card_id(text).ok().flatten();
    let inferred_zettel = metadata_id.as_deref().is_some_and(|id| drafts::LUHMANN_ROOT.is_match(id));
    let number = metadata_id.or_else(|| save_as::legacy_filename_id(stem).map(str::to_owned));
    let header = drafts::HEADER.find(text);
    let metadata = |key| {
        header.and_then(|header| {
            let value = header
                .as_str()
                .lines()
                .find_map(|line| line.strip_prefix(key))?
                .trim();
            let unquote = |quote| value.strip_prefix(quote)?.strip_suffix(quote);
            let value = unquote('"').or_else(|| unquote('\'')).unwrap_or(value);
            (!value.is_empty()).then_some(value)
        })
    };
    let uid = metadata("uid:").map(str::to_owned);
    let kind = if manuscript { "manuscript" } else {
        folder_card_kind(&id)
            .or_else(|| metadata("card_type:").filter(|kind| matches!(*kind, "quick" | "research" | "zettel" | "bibliography")))
            .unwrap_or(if inferred_zettel { "zettel" } else { "quick" })
    };
    let portrait = metadata("orientation:").map(|value| value.eq_ignore_ascii_case("portrait"));
    let order = metadata("order:")
        .and_then(|value| value.parse::<f64>().ok())
        .filter(|value| value.is_finite());
    let zettel = kind == "zettel" && number.as_deref().is_some_and(drafts::valid_number);
    let color = preview::label(metadata("color:"));
    let preview = preview::text(&text[header.map_or(0, |header| header.end())..]);
    let tags: Vec<String> = search::tags(text).map(str::to_owned).collect();
    let theme = zettel.then(|| tags.first().cloned()).flatten();
    let index_subject = !manuscript && id != "Register.md" && is_index_subject(text);
    Card {
        id,
        title,
        manuscript,
        kind: kind.to_owned(),
        number,
        uid,
        zettel,
        theme,
        tags,
        portrait,
        order,
        modified_at,
        preview,
        color,
        index_subject,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn board_tree_uses_native_card_type_and_first_body_tag() {
        let text = "---\ncard_id: '21/3a'\nexample: '#Header'\n---\n`#Code`\n~~~text\n#Fenced\n~~~\n#Memory #Second\n";
        let card = describe("Other/Note.md".into(), text, None);
        assert!(card.zettel);
        assert_eq!(card.theme.as_deref(), Some("Memory"));
        assert!(!describe("Quick/Note.md".into(), text, None).zettel);
        assert!(describe("zettel/21 Imported.md".into(), "# Imported", None).zettel);
        assert!(!describe("Other/21 Imported.md".into(), "# Imported", None).zettel);
        assert!(!describe("Zettel/202501011200 Imported.md".into(), "# Imported", None).zettel);
    }

    #[test]
    fn opens_native_markdown_and_preserves_bytes_on_conflict() {
        let root =
            std::env::temp_dir().join(format!("notebauer-rust-vault-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::create_dir_all(root.join("Workspaces/Exposition")).unwrap();
        fs::write(root.join(".Hidden.md"), "# Hidden").unwrap();
        fs::write(root.join("Workspaces/Exposition/Draft.md"), "# Draft").unwrap();
        let relative = "Card.MD";
        let old = "\u{FEFF}---\r\nuid: example\r\n...\r\n# First\r\n";
        fs::write(root.join(relative), old).unwrap();
        let vault = Vault::open(&root).unwrap();
        let cards = vault.list().unwrap();
        assert_eq!(cards.len(), 2);
        assert_eq!(cards[0].title, "First");
        assert!(cards[1].manuscript);
        let saved = vault
            .save(relative, old, "---\nuid: example\n...\n# Edited\n")
            .unwrap();
        assert_eq!(saved, "\u{FEFF}---\r\nuid: example\r\n...\r\n# Edited\r\n");
        assert!(vault.save(relative, old, "# Conflict").is_err());
        assert!(vault.read("../Card.MD").is_err());
        assert_eq!(vault.read(relative).unwrap(), saved);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn picked_plain_text_stays_outside_the_card_index_and_preserves_disk_bytes() {
        let root = std::env::temp_dir().join(format!("notebauer-picked-text-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let vault = Vault::open(&root).unwrap();
        let old = "\u{FEFF}Notes\r\nRésumé\r\n";
        fs::write(root.join("Field notes"), old).unwrap();
        fs::write(root.join("Binary.txt"), b"\0PNG").unwrap();
        fs::write(root.join("Malformed.txt"), [0xff]).unwrap();
        assert!(vault.read("Field notes").is_err());
        assert_eq!(vault.read_picked_text("Field notes").unwrap(), old);
        assert!(vault.read_picked_text("Binary.txt").is_err());
        assert!(vault.read_picked_text("Malformed.txt").is_err());
        assert!(vault.read_picked_text("../Field notes").is_err());
        assert_eq!(vault.save_picked_text("Field notes", old, "Notes\nRésumé\n").unwrap(), old);
        let saved = vault.save_picked_text("Field notes", old, "Notes\nEdited\n").unwrap();
        assert_eq!(saved, "\u{FEFF}Notes\r\nEdited\r\n");
        assert!(vault.save_picked_text("Field notes", old, "Conflict").is_err());
        assert_eq!(fs::read(root.join("Field notes")).unwrap(), saved.as_bytes());
        assert_eq!(vault.pdf_beside_picked_text("Field notes").unwrap(), vault.root().join("Field notes.pdf"));
        assert!(vault.list().unwrap().is_empty());
        fs::remove_dir_all(root).unwrap();
    }
}
