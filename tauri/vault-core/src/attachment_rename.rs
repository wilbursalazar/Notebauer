//! Swift's AttachmentRename: renaming a PDF or EPUB in the vault moves the file, points every
//! card's link to it at the new name (Markdown links, highlight page links and [[wiki]] links), and
//! moves the Reader's record of its citation and highlights. A failure undoes every step.

use std::fs;
use std::io;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

use crate::Vault;

static MARKDOWN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"\]\((<[^>\n]+>|[^)\s]+)((?:\s+"[^"\n]*")?)\)"#).unwrap());
static WIKI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[\[([^\]|#\n]+)((?:[#|][^\]\n]*)?)\]\]").unwrap());

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Some(byte) = std::str::from_utf8(&bytes[index + 1..index + 3]).ok().and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| text.to_owned())
}

/// Swift's linkCharacters: URL path characters without ( ) # ?.
fn encode(path: &str) -> String {
    let mut out = String::new();
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~!$&'*+,;=:@/".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// "a/b/../c" → Some("a/c"); None when it climbs out of the vault.
fn normalize(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => { parts.pop()?; }
            part => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

fn folder_of(id: &str) -> &str {
    id.rfind('/').map_or("", |index| &id[..index])
}

fn relative(folder: &str, file: &str) -> String {
    let base: Vec<&str> = folder.split('/').filter(|part| !part.is_empty()).collect();
    let target: Vec<&str> = file.split('/').collect();
    let mut common = 0;
    while common < base.len() && common + 1 < target.len() && base[common] == target[common] {
        common += 1;
    }
    let mut parts = vec![".."; base.len() - common];
    parts.extend(&target[common..]);
    parts.join("/")
}

fn file_name(id: &str) -> &str {
    id.rsplit('/').next().unwrap_or(id)
}

/// The card text with links to `old` pointing at `new` (vault paths), each in its own style: a
/// link from the vault root stays one ("/Attachments/…"), a relative link stays relative, and the
/// part after "#" (page, chapter, highlight) is kept.
pub fn retarget_attachment_links(text: &str, card: &str, old: &str, new: &str) -> String {
    let mut replacements: Vec<(std::ops::Range<usize>, String)> = Vec::new();
    for captures in MARKDOWN.captures_iter(text) {
        let group = captures.get(1).unwrap();
        let mut raw = group.as_str();
        let angled = raw.starts_with('<') && raw.ends_with('>');
        if angled {
            raw = &raw[1..raw.len() - 1];
        }
        if raw.contains("://") || raw.starts_with("mailto:") {
            continue;
        }
        let (path, fragment) = match raw.split_once('#') {
            Some((path, fragment)) => (path, Some(fragment)),
            None => (raw, None),
        };
        let path = decode(path);
        if path.is_empty() {
            continue;
        }
        let from_root = path.starts_with('/');
        let joined = if from_root { path[1..].to_owned() } else { format!("{}/{}", folder_of(card), path) };
        if normalize(&joined).as_deref() != Some(old) {
            continue;
        }
        let mut target = if from_root { format!("/{new}") } else { relative(folder_of(card), new) };
        if !angled {
            target = encode(&target);
        }
        if let Some(fragment) = fragment {
            target = format!("{target}#{fragment}");
        }
        if angled {
            target = format!("<{target}>");
        }
        replacements.push((group.range(), target));
    }
    for captures in WIKI.captures_iter(text) {
        let group = captures.get(1).unwrap();
        let name = group.as_str().trim();
        if name.to_lowercase() == file_name(old).to_lowercase() {
            replacements.push((group.range(), file_name(new).to_owned()));
        } else if name.to_lowercase() == old.to_lowercase() {
            replacements.push((group.range(), new.to_owned()));
        }
    }
    replacements.sort_by(|a, b| b.0.start.cmp(&a.0.start));
    let mut result = text.to_owned();
    for (range, replacement) in replacements {
        result.replace_range(range, &replacement);
    }
    result
}

impl Vault {
    /// Renames the PDF or EPUB `id` to `name` (its extension is kept if left out) and updates
    /// every link to it and its Reader record. Returns the new path and the cards updated.
    pub fn rename_attachment(&self, id: &str, name: &str) -> io::Result<(String, Vec<String>)> {
        let old = normalize(id).filter(|path| !path.is_empty()).ok_or_else(|| io::Error::other("Only files inside your notes folder can be renamed here."))?;
        let file = self.root().join(&old);
        if !file.is_file() {
            return Err(io::Error::other("Only files inside your notes folder can be renamed here."));
        }
        let mut clean = name.trim().replace(['/', ':'], "-");
        if clean.is_empty() || clean == "." || clean == ".." {
            return Err(io::Error::other("Give the file a name."));
        }
        let extension = old.rsplit_once('.').map(|(_, extension)| extension).unwrap_or("");
        let given = clean.rsplit_once('.').map(|(_, extension)| extension.to_lowercase());
        if !extension.is_empty() && given.as_deref() != Some(&extension.to_lowercase()) {
            clean = format!("{clean}.{extension}");
        }
        let new = match folder_of(&old) { "" => clean.clone(), folder => format!("{folder}/{clean}") };
        if new == old {
            return Ok((new, Vec::new()));
        }
        let destination = self.root().join(&new);
        if new.to_lowercase() != old.to_lowercase() && destination.exists() {
            return Err(io::Error::other(format!("There's already a file named “{clean}” there.")));
        }

        let mut writes = Vec::new();
        for card in self.list()? {
            let Ok(text) = self.read(&card.id) else { continue };
            let updated = retarget_attachment_links(&text, &card.id, &old, &new);
            if updated != text {
                writes.push((card.id, text, updated));
            }
        }
        // The Reader's citation and highlights for a vault file are keyed by its path.
        let reader = self.root().join(".kaster-reader.json");
        let reader_change = match fs::read(&reader) {
            Ok(bytes) => {
                let mut settings: Value = serde_json::from_slice(&bytes)?;
                match settings["pdfs"].as_object_mut().and_then(|pdfs| pdfs.remove(&old).map(|entry| (pdfs, entry))) {
                    Some((pdfs, entry)) => {
                        pdfs.insert(new.clone(), entry);
                        Some((bytes, serde_json::to_vec_pretty(&settings)?))
                    }
                    None => None,
                }
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(error),
        };

        fs::rename(&file, &destination)?;
        let mut written: Vec<&(String, String, String)> = Vec::new();
        let undo = |written: &[&(String, String, String)]| {
            for (card, original, updated) in written.iter().rev() {
                let _ = self.save(card, updated, original);
            }
            let _ = fs::rename(&destination, &file);
        };
        for write in &writes {
            if let Err(error) = self.save(&write.0, &write.1, &write.2) {
                undo(&written);
                return Err(error);
            }
            written.push(write);
        }
        if let Some((before, after)) = &reader_change {
            if fs::read(&reader).ok().as_ref() != Some(before) {
                undo(&written);
                return Err(io::Error::other("The Reader's records changed while renaming. Try again."));
            }
            if let Err(error) = fs::write(&reader, after) {
                undo(&written);
                return Err(error);
            }
        }
        Ok((new, writes.into_iter().map(|(card, _, _)| card).collect()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_follow_in_their_own_style() {
        let text = "[Report](../Attachments/My%20report.pdf#page=3) ![](/Attachments/My%20report.pdf) \
                    [x](<../Attachments/My report.pdf>) [[My report.pdf]] [[Attachments/My report.pdf#p]] \
                    [web](https://a.b/My%20report.pdf) [other](../Attachments/Other.pdf)";
        let result = retarget_attachment_links(text, "Research/Card.md", "Attachments/My report.pdf", "Attachments/Final (v2).pdf");
        assert_eq!(result, "[Report](../Attachments/Final%20%28v2%29.pdf#page=3) ![](/Attachments/Final%20%28v2%29.pdf) \
                    [x](<../Attachments/Final (v2).pdf>) [[Final (v2).pdf]] [[Attachments/Final (v2).pdf#p]] \
                    [web](https://a.b/My%20report.pdf) [other](../Attachments/Other.pdf)");
    }

    #[test]
    fn renaming_moves_the_file_links_and_reader_record() {
        let root = std::env::temp_dir().join(format!("attachment-rename-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("Attachments")).unwrap();
        fs::create_dir_all(root.join("Research")).unwrap();
        fs::write(root.join("Attachments/Book.pdf"), b"%PDF").unwrap();
        fs::write(root.join("Research/Card.md"), "# Card\n\n[Book](../Attachments/Book.pdf#page=2)\n").unwrap();
        fs::write(root.join(".kaster-reader.json"), r#"{"pdfs":{"Attachments/Book.pdf":{"highlights":[1]}}}"#).unwrap();
        let vault = Vault::open(&root).unwrap();
        let (new, cards) = vault.rename_attachment("Attachments/Book.pdf", "Better Book").unwrap();
        assert_eq!(new, "Attachments/Better Book.pdf");
        assert_eq!(cards, vec!["Research/Card.md".to_owned()]);
        assert!(root.join("Attachments/Better Book.pdf").is_file());
        assert_eq!(fs::read_to_string(root.join("Research/Card.md")).unwrap(), "# Card\n\n[Book](../Attachments/Better%20Book.pdf#page=2)\n");
        let reader: Value = serde_json::from_slice(&fs::read(root.join(".kaster-reader.json")).unwrap()).unwrap();
        assert_eq!(reader["pdfs"]["Attachments/Better Book.pdf"]["highlights"][0], 1);
        assert!(reader["pdfs"].get("Attachments/Book.pdf").is_none());
        fs::write(root.join("Attachments/Taken.pdf"), b"%PDF").unwrap();
        assert!(vault.rename_attachment("Attachments/Better Book.pdf", "Taken").is_err());
        let _ = fs::remove_dir_all(&root);
    }
}
