use crate::{with_active_vault, OpenVault};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicUsize, Ordering},
};
use tauri::State;

#[derive(Debug, Serialize)]
pub struct Snapshot {
    boards: Vec<Value>,
    revision: Option<[u8; 32]>,
}

#[derive(Serialize)]
pub struct BoardLibrary {
    #[serde(flatten)]
    snapshot: Snapshot,
    folders: Vec<String>,
    existing_pins: HashSet<String>,
}

fn file(root: &Path) -> io::Result<PathBuf> {
    if root.canonicalize()? != root {
        return Err(io::Error::other("The vault folder has moved."));
    }
    Ok(root.join(".kaster-boards.json"))
}

fn read(path: &Path) -> io::Result<Snapshot> {
    match path.symlink_metadata() {
        Ok(metadata) if metadata.is_file() => {}
        Ok(_) => return Err(io::Error::other("The board file is not a regular file.")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return Ok(Snapshot {
                boards: Vec::new(),
                revision: None,
            });
        }
        Err(error) => return Err(error),
    }
    let data = fs::read(path)?;
    Ok(Snapshot {
        boards: serde_json::from_slice(&data)?,
        revision: Some(revision(&data)),
    })
}

fn revision(data: &[u8]) -> [u8; 32] {
    Sha256::digest(data).into()
}

fn folders(root: &Path, prefix: &str, result: &mut Vec<String>) -> io::Result<()> {
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if !entry.file_type()?.is_dir() {
            continue;
        }
        let name = entry.file_name();
        let Some(name) = name
            .to_str()
            .filter(|name| !name.starts_with('.') && !name.contains(['\\', ':']))
        else {
            continue;
        };
        let id = format!("{prefix}{name}");
        match folders(&entry.path(), &format!("{id}/"), result) {
            Ok(()) => result.push(id),
            Err(error) if error.kind() == io::ErrorKind::PermissionDenied => result.push(id),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

fn library(root: &Path) -> io::Result<BoardLibrary> {
    let snapshot = read(&file(root)?)?;
    let mut directories = Vec::new();
    folders(root, "", &mut directories)?;
    directories.sort_unstable();
    let existing_pins = snapshot
        .boards
        .iter()
        .filter(|board| board["sourceFolder"].is_string())
        .filter_map(|board| board["pins"].as_array())
        .flatten()
        .filter_map(|pin| pin["path"].as_str())
        .filter(|path| {
            let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
            if name.is_empty() || name.starts_with('.') || name.contains(['\\', ':', '\0']) {
                return false;
            }
            if !folder.is_empty()
                && directories
                    .binary_search_by(|item| item.as_str().cmp(folder))
                    .is_err()
            {
                return false;
            }
            root.join(format!("{path}.md"))
                .symlink_metadata()
                .is_ok_and(|info| info.is_file())
        })
        .map(str::to_owned)
        .collect();
    Ok(BoardLibrary {
        snapshot,
        folders: directories,
        existing_pins,
    })
}

fn write(root: &Path, expected: Option<[u8; 32]>, boards: Vec<Value>) -> io::Result<Snapshot> {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let path = file(root)?;
    let data = serde_json::to_vec(&boards)?;
    let temporary = root.join(format!(
        ".notebauer-boards-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let mut copy = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)?;
    let result = (|| {
        copy.write_all(&data)?;
        copy.sync_all()?;
        drop(copy);
        if read(&file(root)?)?.revision != expected {
            return Err(io::Error::other(
                "Boards changed on disk. Refresh before editing.",
            ));
        }
        fs::rename(&temporary, &path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result?;
    Ok(Snapshot {
        boards,
        revision: Some(revision(&data)),
    })
}

#[tauri::command]
pub async fn read_boards(
    state: State<'_, OpenVault>,
    vault_key: String,
) -> Result<BoardLibrary, String> {
    with_active_vault(state, vault_key, |vault| library(vault.root())).await
}

#[tauri::command]
pub async fn write_boards(
    state: State<'_, OpenVault>,
    vault_key: String,
    revision: Option<[u8; 32]>,
    boards: Vec<Value>,
) -> Result<Snapshot, String> {
    with_active_vault(state, vault_key, move |vault| {
        write(vault.root(), revision, boards)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn preserves_native_board_data_and_rejects_stale_edits() {
        let root =
            std::env::temp_dir().join(format!("notebauer-board-test-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let root = root.canonicalize().unwrap();
        fs::create_dir_all(root.join("Notes/Empty")).unwrap();
        fs::create_dir(root.join(".hidden")).unwrap();
        fs::write(root.join("Notes/Unreadable.md"), [0xff]).unwrap();
        let boards = vec![json!({
            "id": "980E3071-AF1F-43B4-80F9-4CB063FD2DB6", "name": "Existing",
            "pins": [{"path": "Notes/Unreadable"}, {"path": "Notes/Missing"}],
            "freeform": true, "snap": false, "sourceFolder": "Notes",
            "groups": [{"title": "Area", "frame": [[20, 30], [360, 216]]}],
            "piles": [{"position": [41, 32], "folders": ["Notes"], "excluded": ["Notes/Example"]}]
        })];
        let initial = write(&root, None, boards.clone()).unwrap();
        assert!(write(&root, None, vec![])
            .unwrap_err()
            .to_string()
            .contains("changed on disk"));
        let saved = read(&file(&root).unwrap()).unwrap();
        assert_eq!(saved.boards, boards);
        assert_eq!(saved.revision, initial.revision);
        let library = library(&root).unwrap();
        assert_eq!(library.folders, ["Notes", "Notes/Empty"]);
        assert_eq!(
            library.existing_pins,
            HashSet::from(["Notes/Unreadable".into()])
        );
        fs::remove_dir_all(root).unwrap();
    }
}
