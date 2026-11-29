// Card library commands: New Folder, Show in Finder, move / rename / Trash (Swift: createFolder,
// activateFileViewerSelecting, CardMutationService). Contract: tauri/CARD-LIBRARY-HANDOFF.md.

use std::collections::HashMap;
use std::path::Path;
use std::process::Command;

use notebauer_vault::{Moved, Relocation};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::{Card, OpenVault};

fn open_vault(state: &State<'_, OpenVault>) -> Result<notebauer_vault::Vault, String> {
    state
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or_else(|| "Open a vault first.".to_owned())
}

#[tauri::command]
pub async fn create_folder(state: State<'_, OpenVault>, parent: String, name: String) -> Result<String, String> {
    let vault = open_vault(&state)?;
    tauri::async_runtime::spawn_blocking(move || vault.create_folder(&parent, &name).map_err(|error| error.to_string()))
        .await
        .map_err(|error| error.to_string())?
}

/// Selects a card, file or folder in the system file manager.
#[tauri::command]
pub async fn reveal_in_folder(state: State<'_, OpenVault>, path: String) -> Result<(), String> {
    let vault = open_vault(&state)?;
    let target = vault.item_path(&path).map_err(|error| error.to_string())?;
    reveal(&target).map_err(|error| format!("Could not show the item: {error}"))
}

#[cfg(target_os = "macos")]
fn reveal(target: &Path) -> std::io::Result<()> {
    Command::new("/usr/bin/open").arg("-R").arg(target).spawn().map(|_| ())
}

#[cfg(target_os = "windows")]
fn reveal(target: &Path) -> std::io::Result<()> {
    let mut select = std::ffi::OsString::from("/select,");
    select.push(target.as_os_str());
    Command::new("explorer").arg(select).spawn().map(|_| ())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn reveal(target: &Path) -> std::io::Result<()> {
    // Most Linux file managers cannot select an item from the command line: open its folder.
    let folder = if target.is_dir() { target } else { target.parent().unwrap_or(target) };
    Command::new("xdg-open").arg(folder).spawn().map(|_| ())
}

/// What to move or rename, as the front end sends it: `{ "kind": "renameCard", "id": …, "title": … }`.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RelocationRequest {
    MoveCard { id: String, folder: String },
    RenameCard { id: String, title: String },
    MoveFolder { path: String, into: String },
    RenameFolder { path: String, name: String },
}

impl From<RelocationRequest> for Relocation {
    fn from(request: RelocationRequest) -> Self {
        match request {
            RelocationRequest::MoveCard { id, folder } => Relocation::MoveCard { id, folder },
            RelocationRequest::RenameCard { id, title } => Relocation::RenameCard { id, title },
            RelocationRequest::MoveFolder { path, into } => Relocation::MoveFolder { path, into },
            RelocationRequest::RenameFolder { path, name } => Relocation::RenameFolder { path, name },
        }
    }
}

#[derive(Serialize)]
pub struct MovedId {
    from: String,
    to: String,
}

impl From<Moved> for MovedId {
    fn from(moved: Moved) -> Self {
        Self { from: moved.from, to: moved.to }
    }
}

#[derive(Serialize)]
pub struct UpdatedFile {
    id: String,
    text: String,
}

#[derive(Serialize)]
pub struct RelocationResult {
    /// Every card whose id changed: update tabs, mirrors and recovery from these.
    moved: Vec<MovedId>,
    folder: Option<MovedId>,
    /// Every file written, by its new id, with its new text: refresh open editors' baselines.
    updated: Vec<UpdatedFile>,
    cards: Vec<Card>,
    /// With `dryRun`: ids (before the change) of files it would write or move. Save these first.
    affected: Vec<String>,
}

/// Moves or renames a card or folder; links to it follow. `expected` maps ids of files the app
/// holds open to the text it last saved; any mismatch stops the change before anything is written.
#[tauri::command]
pub async fn relocate(
    state: State<'_, OpenVault>,
    request: RelocationRequest,
    expected: Option<HashMap<String, String>>,
    dry_run: Option<bool>,
) -> Result<RelocationResult, String> {
    let vault = open_vault(&state)?;
    let request = Relocation::from(request);
    let expected = expected.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let result = vault.relocate(&request, &expected, dry_run.unwrap_or(false)).map_err(|error| error.to_string())?;
        Ok(RelocationResult {
            moved: result.moved.into_iter().map(MovedId::from).collect(),
            folder: result.folder.map(MovedId::from),
            updated: result.updated.into_iter().map(|(id, text)| UpdatedFile { id, text }).collect(),
            cards: result.cards.into_iter().map(Card::from).collect(),
            affected: result.affected,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Moves a card to the system Trash after checking it still holds `expected` (the saved text).
/// The app asks first, as Swift does, and keeps unsaved text if saving it failed.
#[tauri::command]
pub async fn trash_card(state: State<'_, OpenVault>, id: String, expected: Option<String>) -> Result<String, String> {
    let vault = open_vault(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let file = vault.trash_target(&id, expected.as_deref()).map_err(|error| error.to_string())?;
        move_to_trash(&file)?;
        vault.forget_card(&id).map_err(|error| error.to_string())?;
        Ok(id)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(target_os = "macos")]
fn move_to_trash(file: &Path) -> Result<(), String> {
    use std::os::unix::ffi::OsStrExt;
    extern "C" {
        fn notebauer_trash(path: *const std::ffi::c_char, error: *mut std::ffi::c_char, length: usize) -> bool;
    }
    let path = std::ffi::CString::new(file.as_os_str().as_bytes()).map_err(|_| "Invalid card path.".to_owned())?;
    let mut error = [0 as std::ffi::c_char; 512];
    if unsafe { notebauer_trash(path.as_ptr(), error.as_mut_ptr(), error.len()) } {
        Ok(())
    } else {
        Err(unsafe { std::ffi::CStr::from_ptr(error.as_ptr()) }.to_string_lossy().into_owned())
    }
}

/// The freedesktop.org Trash: the file goes to $XDG_DATA_HOME/Trash/files with an info record,
/// so file managers can restore it. Only within the same file system (no copying).
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn move_to_trash(file: &Path) -> Result<(), String> {
    use std::io::Write;
    let data = std::env::var_os("XDG_DATA_HOME").map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".local/share")))
        .ok_or("Could not find the Trash folder.")?;
    let trash = data.join("Trash");
    let (files, info) = (trash.join("files"), trash.join("info"));
    std::fs::create_dir_all(&files).and_then(|_| std::fs::create_dir_all(&info)).map_err(|error| error.to_string())?;
    let name = file.file_name().and_then(|name| name.to_str()).ok_or("Invalid card path.")?;
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, ""));
    for attempt in 1..=1000 {
        let candidate = if attempt == 1 { name.to_owned() } else { format!("{stem} {attempt}.{extension}") };
        let record = info.join(format!("{candidate}.trashinfo"));
        let Ok(mut handle) = std::fs::OpenOptions::new().write(true).create_new(true).open(&record) else { continue };
        let encoded: String = file.to_string_lossy().bytes().map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' => (byte as char).to_string(),
            other => format!("%{other:02X}"),
        }).collect();
        let now = std::process::Command::new("date").arg("+%Y-%m-%dT%H:%M:%S").output()
            .ok().map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned()).unwrap_or_default();
        let written = writeln!(handle, "[Trash Info]\nPath={encoded}\nDeletionDate={now}");
        if let Err(error) = written.and_then(|_| std::fs::rename(file, files.join(&candidate))) {
            let _ = std::fs::remove_file(&record);
            return Err(format!("Could not move the card to the Trash: {error}"));
        }
        return Ok(());
    }
    Err("Could not make a Trash record for the card.".to_owned())
}

#[cfg(target_os = "windows")]
fn move_to_trash(_file: &Path) -> Result<(), String> {
    Err("Moving cards to the Recycle Bin is not available on Windows yet.".to_owned())
}

#[derive(Serialize)]
pub struct OrderResult {
    /// Every card written, with its new text: refresh open editors' baselines.
    updated: Vec<UpdatedFile>,
    cards: Vec<Card>,
}

/// Saves a dragged Manual order: `ids` in their new order get `order:` 10, 20, 30… (Swift's
/// saveManualOrder). Only changed cards are written, all or none. Call after the editor has saved;
/// `expected` holds the text the app has for open cards.
#[tauri::command]
pub async fn save_manual_order(
    state: State<'_, OpenVault>,
    ids: Vec<String>,
    expected: Option<HashMap<String, String>>,
) -> Result<OrderResult, String> {
    let vault = open_vault(&state)?;
    let expected = expected.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let (written, cards) = vault.save_manual_order(&ids, &expected).map_err(|error| error.to_string())?;
        Ok(OrderResult {
            updated: written.into_iter().map(|(id, text)| UpdatedFile { id, text }).collect(),
            cards: cards.into_iter().map(Card::from).collect(),
        })
    })
    .await
    .map_err(|error| error.to_string())?
}
