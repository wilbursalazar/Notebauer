use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::{is_manuscript_folder, visible, Moved, Vault};

const FILE: &str = ".kaster-order";

fn read_order(path: &Path) -> io::Result<Option<String>> {
    match path.symlink_metadata() {
        Ok(meta) if meta.is_file() => fs::read_to_string(path).map(Some),
        Ok(_) => Err(io::Error::other("The manuscript order must be a regular file.")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn names(text: &str) -> impl Iterator<Item = &str> {
    text.split(['\n', '\r', '\u{0085}', '\u{000b}', '\u{000c}', '\u{2028}', '\u{2029}']).filter(|line| !line.is_empty())
}

fn stale() -> io::Error {
    io::Error::other("The manuscript order changed on disk. Try the reorder again.")
}

impl Vault {
    pub fn manuscript_order(&self, folder: &str) -> io::Result<Option<String>> {
        if !is_manuscript_folder(folder) {
            return Err(io::Error::other("Choose a folder in Exposition."));
        }
        match self.folder_path(folder) {
            Ok(folder) => read_order(&folder.join(FILE)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    pub(crate) fn check_manuscript_order(&self, folder: &str, expected: Option<&str>) -> io::Result<()> {
        if self.manuscript_order(folder)?.as_deref() != expected {
            return Err(stale());
        }
        Ok(())
    }

    pub(crate) fn restore_manuscript_order(&self, folder: &str, original: Option<&str>, written: &str) -> io::Result<()> {
        let path = self.folder_path(folder)?.join(FILE);
        match original {
            Some(text) => crate::relocate::replace_text(&path, written, text, "The manuscript order"),
            None if read_order(&path)?.as_deref() == Some(written) => fs::remove_file(path),
            None => Err(stale()),
        }
    }

    /// Swift's ManuscriptOrder writes one entry name per line in the containing folder.
    pub fn save_manuscript_order(&self, folder: &str, entries: &[String], expected: Option<&str>) -> io::Result<String> {
        if !is_manuscript_folder(folder) {
            return Err(io::Error::other("Choose a folder in Exposition."));
        }
        let folder = self.folder_path(folder)?;
        let path = folder.join(FILE);
        let mut seen = HashSet::new();
        for name in entries {
            if !visible(name) || name.contains('/') || names(name).next() != Some(name.as_str()) || !seen.insert(name) {
                return Err(io::Error::other("Choose distinct manuscripts or folders in Exposition."));
            }
            let meta = folder.join(name).symlink_metadata().map_err(|_| stale())?;
            if !meta.is_dir() && !(meta.is_file() && name.to_ascii_lowercase().ends_with(".md")) {
                return Err(stale());
            }
        }
        let text = entries.join("\n") + "\n";
        if read_order(&path)?.as_deref() != expected {
            return Err(stale());
        }
        if let Some(original) = expected {
            if original != text {
                crate::relocate::replace_text(&path, original, &text, "The manuscript order")?;
            }
        } else {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let temporary = folder.join(format!(".notebauer-order-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
            let result = (|| {
                let mut file = OpenOptions::new().write(true).create_new(true).open(&temporary)?;
                file.write_all(text.as_bytes())?;
                file.sync_all()?;
                drop(file);
                if read_order(&path)?.is_some() { return Err(stale()); }
                fs::rename(&temporary, &path)
            })();
            if result.is_err() { let _ = fs::remove_file(&temporary); }
            result?;
        }
        Ok(text)
    }

    pub(crate) fn manuscript_order_rename(&self, moved: &Moved) -> io::Result<Option<(PathBuf, String, String)>> {
        let Some((parent, before)) = moved.from.rsplit_once('/') else { return Ok(None) };
        let Some((destination, after)) = moved.to.rsplit_once('/') else { return Ok(None) };
        if parent != destination || !is_manuscript_folder(parent) { return Ok(None); }
        let path = self.folder_path(parent)?.join(FILE);
        let Some(original) = read_order(&path)? else { return Ok(None) };
        if !names(&original).any(|name| name == before) { return Ok(None); }
        let text = names(&original).map(|name| if name == before { after } else { name }).collect::<Vec<_>>().join("\n") + "\n";
        Ok(Some((path, original, text)))
    }
}
