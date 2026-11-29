// Files dropped in from outside the vault (Finder): a port of Swift's VaultImport.plan
// (Sources/Core/VaultImport.swift). Notes move into the chosen folder (.txt becomes .md),
// attachments (PDF, EPUB, images) into Attachments, folders whole. App bundles and other files
// stay where they are. Files already inside the vault are not moved (the app links them).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::Vault;

pub const ATTACHMENTS: &str = "Attachments";
const NOTES: [&str; 3] = ["md", "markdown", "txt"];
const ATTACHMENT_TYPES: [&str; 11] = ["pdf", "epub", "png", "jpg", "jpeg", "gif", "heic", "tif", "tiff", "webp", "svg"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImportKind {
    Note,
    Attachment,
    Folder,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Imported {
    pub from: PathBuf,
    /// The new vault path.
    pub to: String,
    pub kind: ImportKind,
}

fn kind(path: &Path) -> Option<ImportKind> {
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    if path.is_dir() {
        return (!["app", "bundle", "pkg", "framework"].contains(&extension.as_str())).then_some(ImportKind::Folder);
    }
    if NOTES.contains(&extension.as_str()) {
        Some(ImportKind::Note)
    } else if ATTACHMENT_TYPES.contains(&extension.as_str()) {
        Some(ImportKind::Attachment)
    } else {
        None
    }
}

/// The first free name: "base.ext", then "base 2.ext"… (`taken` holds names chosen in this drop).
fn free(folder: &Path, base: &str, extension: &str, taken: &[PathBuf]) -> PathBuf {
    let mut number = 1;
    loop {
        let stem = if number == 1 { base.to_owned() } else { format!("{base} {number}") };
        let name = if extension.is_empty() { stem } else { format!("{stem}.{extension}") };
        let candidate = folder.join(name);
        let lower = candidate.to_string_lossy().to_lowercase();
        if candidate.symlink_metadata().is_err() && !taken.iter().any(|path| path.to_string_lossy().to_lowercase() == lower) {
            return candidate;
        }
        number += 1;
    }
}

/// Moves a file or folder; across disks a file is copied and then removed.
fn move_in(from: &Path, to: &Path) -> io::Result<()> {
    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(error) if from.is_file() && error.raw_os_error() == Some(18) => {
            fs::copy(from, to)?;
            fs::remove_file(from)
        }
        Err(error) if error.raw_os_error() == Some(18) => Err(io::Error::other("Folders can only be moved in from the same disk. Copy it into your notes folder first.")),
        Err(error) => Err(error),
    }
}

impl Vault {
    /// Moves dropped files in. Returns what moved, the names left in place, and the vault paths of
    /// dropped files that were already inside the vault (for the app to link).
    pub fn import_dropped(&self, paths: &[PathBuf], folder: &str) -> io::Result<(Vec<Imported>, Vec<String>, Vec<String>)> {
        self.check_root()?;
        let destination = self.folder_path(folder)?;
        let attachments = self.0.join(ATTACHMENTS);
        let mut imported = Vec::new();
        let mut skipped = Vec::new();
        let mut taken: Vec<PathBuf> = Vec::new();
        let mut inside = Vec::new();
        for source in paths {
            let name = source.file_name().and_then(|name| name.to_str()).unwrap_or("").to_owned();
            if let Ok(path) = source.canonicalize() {
                if let Ok(relative) = path.strip_prefix(&self.0) {
                    inside.push(relative.to_string_lossy().replace('\\', "/"));
                    continue;
                }
            }
            let Some(kind) = kind(source) else {
                skipped.push(name);
                continue;
            };
            let target = match kind {
                ImportKind::Folder => free(&destination, &name, "", &taken),
                _ => {
                    let base = source.file_stem().and_then(|stem| stem.to_str()).unwrap_or("Untitled");
                    let extension = if kind == ImportKind::Note { "md".to_owned() } else { source.extension().and_then(|value| value.to_str()).unwrap_or("").to_owned() };
                    let folder = if kind == ImportKind::Note { destination.clone() } else { attachments.clone() };
                    if kind == ImportKind::Attachment {
                        fs::create_dir_all(&attachments)?;
                    }
                    free(&folder, base, &extension, &taken)
                }
            };
            move_in(source, &target)?;
            taken.push(target.clone());
            let to = target.strip_prefix(&self.0).map_err(|_| io::Error::other("Moved outside the vault."))?
                .to_string_lossy().replace('\\', "/");
            if kind == ImportKind::Note {
                self.refresh_card(&to)?;
            }
            imported.push(Imported { from: source.clone(), to, kind });
        }
        Ok((imported, skipped, inside))
    }
}

/// Swift's VaultImport message: "Moved 2 notes, 1 attachment into Notebauer." and what stayed.
pub fn import_message(imported: &[Imported], skipped: &[String]) -> String {
    let count = |n: usize, word: &str| format!("{n} {word}{}", if n == 1 { "" } else { "s" });
    let notes = imported.iter().filter(|item| item.kind == ImportKind::Note).count();
    let attachments = imported.iter().filter(|item| item.kind == ImportKind::Attachment).count();
    let folders = imported.iter().filter(|item| item.kind == ImportKind::Folder).count();
    let mut parts = Vec::new();
    if notes > 0 { parts.push(count(notes, "note")); }
    if attachments > 0 { parts.push(count(attachments, "attachment")); }
    if folders > 0 { parts.push(count(folders, "folder")); }
    let mut text = if parts.is_empty() { String::new() } else { format!("Moved {} into Notebauer.", parts.join(", ")) };
    if !skipped.is_empty() {
        let mut names = skipped.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
        if skipped.len() > 3 { names.push('…'); }
        if !text.is_empty() { text.push(' '); }
        text.push_str(&format!("Left in place (only notes, folders, PDFs and images can be dropped in): {names}."));
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_notes_attachments_and_folders_in_like_swift() {
        let base = std::env::temp_dir().join(format!("notebauer-import-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (root, outside) = (base.join("vault"), base.join("outside"));
        fs::create_dir_all(root.join("Quick")).unwrap();
        fs::write(root.join("Quick/Idea.md"), "# Taken").unwrap();
        fs::create_dir_all(outside.join("Folder")).unwrap();
        fs::write(outside.join("Idea.txt"), "plain").unwrap();
        fs::write(outside.join("paper.pdf"), "%PDF").unwrap();
        fs::write(outside.join("app.exe"), "x").unwrap();
        fs::write(outside.join("Folder/inside.md"), "# In").unwrap();
        fs::create_dir_all(outside.join("Tool.app")).unwrap();
        let vault = Vault::open(&root).unwrap();
        let paths: Vec<PathBuf> = ["Idea.txt", "paper.pdf", "app.exe", "Folder", "Tool.app"].iter().map(|name| outside.join(name)).collect();
        let mut paths = paths;
        paths.push(root.join("Quick/Idea.md"));
        let (imported, skipped, inside) = vault.import_dropped(&paths, "Quick").unwrap();
        assert_eq!(inside, ["Quick/Idea.md"]);
        let moved: Vec<_> = imported.iter().map(|item| (item.to.as_str(), item.kind)).collect();
        assert_eq!(moved, [("Quick/Idea 2.md", ImportKind::Note), ("Attachments/paper.pdf", ImportKind::Attachment), ("Quick/Folder", ImportKind::Folder)]);
        assert_eq!(skipped, ["app.exe", "Tool.app"]);
        assert!(!outside.join("Idea.txt").exists() && root.join("Quick/Idea 2.md").exists());
        assert!(root.join("Quick/Folder/inside.md").exists());
        assert_eq!(fs::read_to_string(root.join("Quick/Idea.md")).unwrap(), "# Taken", "files inside the vault are not moved");
        assert_eq!(import_message(&imported, &skipped),
            "Moved 1 note, 1 attachment, 1 folder into Notebauer. Left in place (only notes, folders, PDFs and images can be dropped in): app.exe, Tool.app.");
        assert!(vault.import_dropped(&[outside.join("x.md")], "../escape").is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
