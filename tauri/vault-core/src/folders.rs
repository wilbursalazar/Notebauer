// Folder actions for the card library: New Folder and locating an item to show in Finder.
// Mirrors Swift's ContentView.createFolder (Sources/App/ContentView+Folders.swift).

use std::fs;
use std::io;
use std::path::PathBuf;

use crate::{drafts, visible, Vault};

impl Vault {
    /// A folder inside the vault ("" is the vault itself). Every part must be a visible,
    /// real directory: no symlinks, no hidden names, nothing outside the vault.
    pub fn folder_path(&self, path: &str) -> io::Result<PathBuf> {
        let invalid = || io::Error::new(io::ErrorKind::InvalidInput, "Invalid vault folder path.");
        self.check_root()?;
        let mut folder = self.0.clone();
        if path.is_empty() {
            return Ok(folder);
        }
        for part in path.split('/') {
            if !visible(part) || part == ".." {
                return Err(invalid());
            }
            folder.push(part);
            if !folder.symlink_metadata()?.file_type().is_dir() {
                return Err(invalid());
            }
        }
        Ok(folder)
    }

    /// Creates `name` inside `parent` and returns its vault path. The name is cleaned like a
    /// card title; an existing folder of that name is left alone and reported.
    pub fn create_folder(&self, parent: &str, name: &str) -> io::Result<String> {
        let name = drafts::clean_title(name).trim().to_owned();
        if name.is_empty() || !visible(&name) || name == ".." {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "Enter a folder name."));
        }
        let folder = self.folder_path(parent)?.join(&name);
        fs::create_dir(&folder).map_err(|error| {
            if error.kind() == io::ErrorKind::AlreadyExists {
                io::Error::new(error.kind(), format!("A folder named {name} already exists there."))
            } else {
                error
            }
        })?;
        Ok(if parent.is_empty() { name } else { format!("{parent}/{name}") })
    }

    pub fn create_manuscript_folder(&self, parent: &str, name: &str) -> io::Result<String> {
        if !crate::is_manuscript_folder(parent) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "Choose a folder in Exposition."));
        }
        if parent.eq_ignore_ascii_case(drafts::DraftKind::Manuscript.folder()) {
            let (workspaces, exposition) = parent.split_once('/').unwrap();
            for (outer, inner, path) in [("", workspaces, workspaces), (workspaces, exposition, parent)] {
                match self.folder_path(path) {
                    Ok(_) => {},
                    Err(error) if error.kind() == io::ErrorKind::NotFound => { self.create_folder(outer, inner)?; },
                    Err(error) => return Err(error),
                }
            }
        }
        self.create_folder(parent, name)
    }

    /// A card, file or folder in the vault, for Show in Finder.
    pub fn item_path(&self, path: &str) -> io::Result<PathBuf> {
        self.regular_path(path, "Invalid vault path.").or_else(|_| self.folder_path(path))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault(name: &str) -> (PathBuf, Vault) {
        let root = std::env::temp_dir().join(format!("notebauer-folders-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("Zettel/Sub")).unwrap();
        fs::write(root.join("Zettel/Card.md"), "# Card").unwrap();
        let vault = Vault::open(&root).unwrap();
        (root, vault)
    }

    #[test]
    fn creates_folders_inside_the_vault_only() {
        let (root, vault) = vault("create");
        assert_eq!(vault.create_folder("", "Ideas").unwrap(), "Ideas");
        assert_eq!(vault.create_folder("Zettel/Sub", "Deep: one?").unwrap(), "Zettel/Sub/Deep one");
        assert!(root.join("Zettel/Sub/Deep one").is_dir());
        let again = vault.create_folder("", "Ideas").unwrap_err();
        assert!(again.to_string().contains("already exists"));
        assert!(vault.create_folder("", "   ").is_err());
        // Titles are cleaned as in Swift: a leading dot never makes a hidden folder.
        assert!(!vault.create_folder("", ".hidden").unwrap().starts_with('.'));
        assert!(vault.create_folder("../outside", "x").is_err());
        assert!(vault.create_folder("Zettel/Card.md", "x").is_err());
        assert!(vault.create_folder("Missing", "x").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finds_items_to_show() {
        let (root, vault) = vault("item");
        assert!(vault.item_path("Zettel/Card.md").unwrap().is_file());
        assert!(vault.item_path("Zettel/Sub").unwrap().is_dir());
        assert!(vault.item_path("").unwrap().is_dir());
        assert!(vault.item_path("../etc").is_err());
        assert!(vault.item_path("Zettel/Nope.md").is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
