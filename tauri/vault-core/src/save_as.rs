use super::{drafts, visible, Vault};
use regex::Regex;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::sync::LazyLock;

static FILENAME_POLICY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^kaster_filename:[^\r\n]*").unwrap());
static DATE_ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^((?:[0-9]{12}|[0-9]{8}|[0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)").unwrap()
});
static DEBATE_ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^((?:AFF|DEF)-[0-9]+(?:[a-z]+[0-9]*)*(?:-(?:OB|EV|AR|RE|NT)-[0-9]+(?:[a-z]+[0-9]*)*)*)(?:[ _-]|$)").unwrap()
});

pub(super) fn card_id(text: &str) -> io::Result<Option<String>> {
    if !drafts::OPENING.is_match(text) {
        return Ok(None);
    }
    let header = drafts::HEADER.find(text);
    let mut fields = header
        .map_or(text, |header| header.as_str())
        .lines()
        .filter_map(|line| line.strip_prefix("card_id:"));
    let Some(value) = fields.next() else {
        return Ok(None);
    };
    let invalid =
        || io::Error::other("Could not read card_id metadata. Check its formatting before saving.");
    if fields.next().is_some() || header.is_none() {
        return Err(invalid());
    }
    let mut quote = None;
    let mut previous_space = true;
    let mut escaped = false;
    let end = value
        .char_indices()
        .find_map(|(index, ch)| {
            if escaped {
                escaped = false;
            } else if quote == Some('"') && ch == '\\' {
                escaped = true;
            } else if quote == Some(ch) {
                quote = None;
            } else if quote.is_none() {
                if ch == '#' && previous_space {
                    return Some(index);
                }
                if matches!(ch, '"' | '\'') {
                    quote = Some(ch);
                }
            }
            previous_space = ch.is_whitespace();
            None
        })
        .unwrap_or(value.len());
    let value = value[..end].trim();
    let id: String = if value.starts_with('"') {
        serde_json::from_str(value).map_err(|_| invalid())?
    } else if let Some(single) = value
        .strip_prefix('\'')
        .and_then(|value| value.strip_suffix('\''))
    {
        single.replace("''", "'")
    } else {
        value.into()
    };
    if id
        .chars()
        .any(|ch| matches!(ch, '\n' | '\r') || (ch.is_ascii_whitespace() && ch != ' '))
    {
        return Err(invalid());
    }
    Ok((!id.is_empty()).then_some(id))
}

fn filename_id<'a>(pattern: &Regex, name: &'a str) -> Option<&'a str> {
    pattern
        .captures(name)?
        .get(1)
        .map(|capture| capture.as_str())
}

pub(super) fn legacy_filename_id(name: &str) -> Option<&str> {
    filename_id(&DATE_ID, name)
        .or_else(|| filename_id(&drafts::FILE_ID, name))
        .or_else(|| filename_id(&DEBATE_ID, name))
}

fn check_ids(folder: &Path, target: &Path, wanted: &str) -> io::Result<()> {
    for file in fs::read_dir(folder)? {
        let file = file?;
        let name = file.file_name();
        let Some(name) = name.to_str().filter(|name| visible(name)) else {
            continue;
        };
        let path = file.path();
        let kind = file.file_type()?;
        if kind.is_dir() {
            check_ids(&path, target, wanted)?;
        } else if kind.is_file() && path != target && name.to_ascii_lowercase().ends_with(".md") {
            let text = fs::read_to_string(path)?;
            let id = card_id(&text)?;
            let stem = &name[..name.len() - 3];
            let legacy = filename_id(&DATE_ID, stem).or_else(|| {
                if id.is_none() {
                    filename_id(&drafts::FILE_ID, stem)
                } else {
                    None
                }
            });
            if [id.as_deref(), legacy, filename_id(&DEBATE_ID, stem)]
                .into_iter()
                .flatten()
                .any(|id| id.to_lowercase() == wanted)
            {
                return Err(io::Error::other(format!("That card ID is already used by {name}. Change the ID in Source before saving a copy.")));
            }
        }
    }
    Ok(())
}

fn explicit_filename(text: &str) -> io::Result<String> {
    let mut result = text.to_owned();
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let line = "kaster_filename: explicit";
    if let Some(range) = drafts::field_range(text, &FILENAME_POLICY)? {
        let line = if range.is_empty() {
            format!("{line}{newline}")
        } else {
            line.to_owned()
        };
        result.replace_range(range, &line);
    } else {
        let bom = if text.starts_with('\u{feff}') {
            '\u{feff}'.len_utf8()
        } else {
            0
        };
        result.insert_str(bom, &format!("---{newline}{line}{newline}---{newline}"));
    }
    Ok(result)
}

impl Vault {
    /// The destination parent comes from the native Save As picker.
    pub fn save_as(
        &self,
        parent: &Vault,
        name: &str,
        original: Option<&str>,
        text: &str,
    ) -> io::Result<String> {
        self.check_root()?;
        parent.check_root()?;
        if !visible(name) || name.contains('/') || !name.to_ascii_lowercase().ends_with(".md") {
            return Err(io::Error::other("Choose a Markdown filename."));
        }
        let target = parent.root().join(name);
        let previous = match fs::symlink_metadata(&target) {
            Ok(_) => Some(parent.read(name)?),
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(error),
        };
        if original.is_some_and(|expected| previous.as_deref() != Some(expected)) {
            return Err(io::Error::other(
                "The original changed on disk. Choose a different filename to preserve this draft.",
            ));
        }
        if let Some(id) = card_id(text)? {
            let unchanged = original
                .and_then(|before| card_id(before).ok().flatten())
                .is_some_and(|before| before.to_lowercase() == id.to_lowercase());
            if !unchanged {
                let wanted = id.to_lowercase();
                check_ids(self.root(), &target, &wanted)?;
                if !parent.root().starts_with(self.root()) {
                    check_ids(parent.root(), &target, &wanted)?;
                }
            }
        }
        let output = explicit_filename(text)?;
        if let Some(previous) = previous {
            return parent.save(name, &previous, &output);
        }
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&target)?;
        let result = file
            .write_all(output.as_bytes())
            .and_then(|()| file.sync_all());
        drop(file);
        if result.is_err() {
            let _ = fs::remove_file(&target);
        }
        result.map(|()| output)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_as_protects_a_conflicted_original_and_checks_both_roots_for_ids() {
        let fixture =
            std::env::temp_dir().join(format!("notebauer-save-as-{}", std::process::id()));
        let library = fixture.join("Vault");
        let outside = fixture.join("Outside");
        fs::create_dir_all(&library).unwrap();
        fs::create_dir(&outside).unwrap();
        let vault = Vault::open(&library).unwrap();
        let parent = Vault::open(&outside).unwrap();
        let original = "---\ncard_id: \"22/3a\"\nkaster_filename: automatic\n---\n# Original\n";
        fs::write(library.join("Original.md"), original).unwrap();
        let text = original.replace("# Original", "# Local version");
        assert!(vault
            .save_as(&parent, "Copy.md", None, &text)
            .unwrap_err()
            .to_string()
            .contains("already used"));
        assert!(!outside.join("Copy.md").exists());

        let text = text.replace("22/3a", "23");
        fs::write(outside.join("23-Existing.md"), "# Existing").unwrap();
        assert!(vault
            .save_as(&parent, "Copy.md", None, &text)
            .unwrap_err()
            .to_string()
            .contains("already used"));
        fs::write(library.join("Original.md"), "# External change").unwrap();
        assert!(vault
            .save_as(&vault, "Original.md", Some(original), &text)
            .unwrap_err()
            .to_string()
            .contains("changed on disk"));

        let local = text.replace("23", "24");
        let output = vault.save_as(&parent, "Copy.md", None, &local).unwrap();
        assert!(output.contains("card_id: \"24\"\nkaster_filename: explicit\n"));
        assert_eq!(parent.read("Copy.md").unwrap(), output);
        assert_eq!(vault.read("Original.md").unwrap(), "# External change");
        assert_eq!(
            card_id("---\ncard_id: \"id # two\" # comment\n---\n")
                .unwrap()
                .as_deref(),
            Some("id # two")
        );
        assert!(card_id("---\ncard_id: \"id1\"\ncard_id: \"id2\"\n---\n").is_err());
        fs::remove_dir_all(fixture).unwrap();
    }
}
