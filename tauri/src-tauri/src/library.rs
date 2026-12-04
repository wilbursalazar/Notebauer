// Card library commands: New Folder, Show in Finder, move / rename / Trash (Swift: createFolder,
// activateFileViewerSelecting, CardMutationService).

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::Command;

use notebauer_vault::{is_manuscript_folder, DraftKind, Moved, Relocation};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::{with_active_vault, Card, OpenVault};

fn open_vault(state: &State<'_, OpenVault>) -> Result<notebauer_vault::Vault, String> {
    state
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or_else(|| "Open a vault first.".to_owned())
}

#[tauri::command]
pub async fn read_manuscript_order(state: State<'_, OpenVault>, vault_key: String, folder: String) -> Result<Option<String>, String> {
    with_active_vault(state, vault_key, move |vault| vault.manuscript_order(&folder)).await
}

#[tauri::command]
pub async fn read_research_texts(state: State<'_, OpenVault>, vault_key: String, ids: Vec<String>) -> Result<HashMap<String, String>, String> {
    with_active_vault(state, vault_key, move |vault| {
        Ok(ids.into_iter().filter_map(|id| vault.read(&id).ok().map(|text| (id, text))).collect())
    }).await
}

#[tauri::command]
pub async fn save_manuscript_order(state: State<'_, OpenVault>, vault_key: String, folder: String, names: Vec<String>, expected: Option<String>) -> Result<String, String> {
    with_active_vault(state, vault_key, move |vault| vault.save_manuscript_order(&folder, &names, expected.as_deref())).await
}

#[tauri::command]
pub async fn create_folder(state: State<'_, OpenVault>, parent: String, name: String) -> Result<String, String> {
    let vault = open_vault(&state)?;
    tauri::async_runtime::spawn_blocking(move || vault.create_folder(&parent, &name).map_err(|error| error.to_string()))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn create_manuscript_folder(state: State<'_, OpenVault>, parent: String, name: String) -> Result<String, String> {
    let vault = open_vault(&state)?;
    tauri::async_runtime::spawn_blocking(move || vault.create_manuscript_folder(&parent, &name).map_err(|error| error.to_string()))
        .await.map_err(|error| error.to_string())?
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
    MoveCards { ids: Vec<String>, folder: String },
    #[serde(rename_all = "camelCase")]
    MoveManuscripts { ids: Vec<String>, folder: String, entries: Vec<String>, expected_order: Option<String> },
    RenameCard { id: String, title: String },
    #[serde(rename_all = "camelCase")]
    ChangeCardType { id: String, card_type: String, parent: Option<String>, timestamp: Option<String>, confirmed_destination: Option<String> },
    MoveFolder { path: String, into: String },
    RenameFolder { path: String, name: String },
}

impl TryFrom<RelocationRequest> for Relocation {
    type Error = std::io::Error;

    fn try_from(request: RelocationRequest) -> Result<Self, Self::Error> {
        Ok(match request {
            RelocationRequest::MoveCard { id, folder } => Relocation::MoveCard { id, folder },
            RelocationRequest::MoveCards { ids, folder } => Relocation::MoveCards { ids, folder },
            RelocationRequest::MoveManuscripts { ids, folder, entries, expected_order } =>
                Relocation::MoveManuscripts { ids, folder, entries, expected_order },
            RelocationRequest::RenameCard { id, title } => Relocation::RenameCard { id, title },
            RelocationRequest::ChangeCardType { id, card_type, parent, timestamp, confirmed_destination } => Relocation::ChangeCardType {
                id, kind: DraftKind::try_from(card_type.as_str())?, parent, timestamp, confirmed_destination,
            },
            RelocationRequest::MoveFolder { path, into } => Relocation::MoveFolder { path, into },
            RelocationRequest::RenameFolder { path, name } => Relocation::RenameFolder { path, name },
        })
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
#[serde(rename_all = "camelCase")]
pub struct RelocationResult {
    /// Every card whose id changed: update tabs, mirrors and recovery from these.
    moved: Vec<MovedId>,
    folder: Option<MovedId>,
    /// Every file written, by its new id, with its new text: refresh open editors' baselines.
    updated: Vec<UpdatedFile>,
    cards: Vec<Card>,
    /// With `dryRun`: ids (before the change) of files it would write or move. Save these first.
    affected: Vec<String>,
    /// Board pins and folder boards were rewritten to follow the move (Swift's BoardFiles.following).
    boards_updated: bool,
    /// Set when the cards moved but the board file could not follow; show it to the person.
    boards_warning: Option<String>,
}

/// Moves or renames a card or folder; links to it follow. `expected` maps ids of files the app
/// holds open to the text it last saved; any mismatch stops the change before anything is written.
#[tauri::command]
pub async fn relocate(
    state: State<'_, OpenVault>,
    request: RelocationRequest,
    expected: Option<HashMap<String, String>>,
    dry_run: Option<bool>,
    prepared_ids: Option<Vec<String>>,
) -> Result<RelocationResult, String> {
    let state = state.inner().clone();
    let request = Relocation::try_from(request).map_err(|error| error.to_string())?;
    let expected = expected.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let active = state.lock().map_err(|error| error.to_string())?;
        let vault = active.as_ref().ok_or("Open a vault first.")?;
        let dry_run = dry_run.unwrap_or(false);
        let board_file = vault.root().join(".kaster-boards.json");
        let board_before = (!dry_run).then(|| fs::read(&board_file));
        let mut boards_updated = false;
        let mut boards_warning = None;
        let result = vault.relocate_with(&request, &expected, dry_run, prepared_ids.as_deref(), |moves, folder| {
            if moves.is_empty() && folder.is_none() { return Ok(()); }
            let manuscript_move = moves.iter().chain(folder).any(|entry|
                is_manuscript_folder(&entry.from) || is_manuscript_folder(&entry.to));
            let result = match board_before {
                Some(Ok(original)) => boards_following(&board_file, &original, moves, folder),
                Some(Err(error)) if error.kind() == std::io::ErrorKind::NotFound => {
                    if manuscript_move && board_file.symlink_metadata().is_ok() {
                        Err(std::io::Error::other("Boards changed on disk."))
                    } else { Ok(false) }
                }
                Some(Err(error)) => Err(error),
                None => Ok(false),
            };
            match result {
                Ok(updated) => { boards_updated = updated; Ok(()) }
                Err(error) if manuscript_move => Err(std::io::Error::other(format!("Could not update the manuscript’s research stacks: {error}"))),
                Err(error) => {
                    boards_warning = Some(format!("The cards moved, but boards could not follow: {error}"));
                    Ok(())
                }
            }
        }).map_err(|error| error.to_string())?;
        Ok(RelocationResult {
            moved: result.moved.into_iter().map(MovedId::from).collect(),
            folder: result.folder.map(MovedId::from),
            updated: result.updated.into_iter().map(|(id, text)| UpdatedFile { id, text }).collect(),
            cards: result.cards.into_iter().map(Card::from).collect(),
            affected: result.affected,
            boards_updated,
            boards_warning,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Swift's BoardFiles.following: pins whose path moved take the new path, and a folder board whose
/// folder moved takes the new folder (and name). True when anything changed.
fn follow_moves(boards: &mut [Value], moved: &[Moved], folder: Option<&Moved>) -> bool {
    let strip = |id: &str| id.strip_suffix(".md").or_else(|| id.strip_suffix(".MD")).unwrap_or(id).to_owned();
    let paths: HashMap<String, String> = moved.iter().map(|m| (strip(&m.from), strip(&m.to))).collect();
    let manuscripts: HashMap<&str, &str> = moved.iter().map(|m| (m.from.as_str(), m.to.as_str())).collect();
    let mut changed = false;
    for board in boards.iter_mut() {
        if let Some(new) = board.get("manuscript").and_then(Value::as_str).and_then(|path| manuscripts.get(path)) {
            board["manuscript"] = Value::String((*new).to_owned());
            changed = true;
        }
        if let (Some(folder), Some(source)) = (folder, board.get("sourceFolder").and_then(Value::as_str).map(str::to_owned)) {
            if source == folder.from || source.starts_with(&format!("{}/", folder.from)) {
                let path = format!("{}{}", folder.to, &source[folder.from.len()..]);
                board["sourceFolder"] = Value::String(path.clone());
                board["name"] = Value::String(path);
                changed = true;
            }
        }
        if let Some(pins) = board.get_mut("pins").and_then(Value::as_array_mut) {
            for pin in pins {
                let Some(new) = pin.get("path").and_then(Value::as_str).and_then(|path| paths.get(path)).cloned() else { continue };
                pin["path"] = Value::String(new);
                changed = true;
            }
        }
    }
    changed
}

/// Rewrites the board file to follow a move, if it still holds `original` (like write_boards).
fn boards_following(file: &Path, original: &[u8], moved: &[Moved], folder: Option<&Moved>) -> std::io::Result<bool> {
    if fs::read(file)? != original {
        return Err(std::io::Error::other("Boards changed on disk."));
    }
    let mut boards: Vec<Value> = serde_json::from_slice(original)?;
    if !follow_moves(&mut boards, moved, folder) {
        return Ok(false);
    }
    let data = serde_json::to_vec(&boards)?;
    let temporary = file.with_file_name(format!(".notebauer-boards-follow-{}", std::process::id()));
    let result = (|| {
        let mut copy = fs::OpenOptions::new().write(true).create_new(true).open(&temporary)?;
        std::io::Write::write_all(&mut copy, &data)?;
        copy.sync_all()?;
        drop(copy);
        if fs::read(file)? != original {
            return Err(std::io::Error::other("Boards changed on disk."));
        }
        fs::rename(&temporary, file)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result.map(|_| true)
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn boards_follow_card_and_folder_moves_like_swift() {
        let mut boards = vec![
            json!({ "id": "A", "name": "Topics/Logic", "sourceFolder": "Topics/Logic", "pins": [
                { "path": "Topics/Logic/Modal", "position": [0, 0] }, { "path": "Quick/Other", "uid": "U" } ] }),
            json!({ "id": "B", "name": "Loose", "pins": [{ "path": "Quick/Old" }], "extra": { "kept": true } }),
            json!({ "id": "C", "name": "Topics/Logic/Deep", "sourceFolder": "Topics/Logic/Deep", "pins": [] }),
            json!({ "id": "D", "manuscript": "Workspaces/Exposition/Old.md", "piles": [{"id":"section"}] }),
        ];
        let moved = vec![
            Moved { from: "Topics/Logic/Modal.md".into(), to: "Topics/Reasoning/Modal.md".into() },
            Moved { from: "Quick/Old.md".into(), to: "Quick/New.md".into() },
            Moved { from: "Workspaces/Exposition/Old.md".into(), to: "Workspaces/Exposition/New.md".into() },
        ];
        let folder = Moved { from: "Topics/Logic".into(), to: "Topics/Reasoning".into() };
        assert!(follow_moves(&mut boards, &moved, Some(&folder)));
        assert_eq!(boards[0]["sourceFolder"], "Topics/Reasoning");
        assert_eq!(boards[0]["name"], "Topics/Reasoning");
        assert_eq!(boards[0]["pins"][0]["path"], "Topics/Reasoning/Modal");
        assert_eq!(boards[0]["pins"][1]["path"], "Quick/Other");
        assert_eq!(boards[1]["pins"][0]["path"], "Quick/New");
        assert_eq!(boards[1]["extra"]["kept"], true);
        assert_eq!(boards[2]["sourceFolder"], "Topics/Reasoning/Deep");
        assert_eq!(boards[3]["manuscript"], "Workspaces/Exposition/New.md");
        assert_eq!(boards[3]["piles"][0]["id"], "section");
        assert!(!follow_moves(&mut boards, &[], None));
    }

    #[test]
    fn a_changed_board_file_is_left_alone() {
        let dir = std::env::temp_dir().join(format!("notebauer-boards-follow-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join(".kaster-boards.json");
        let original = br#"[{"id":"B","name":"x","pins":[{"path":"Quick/Old"}]}]"#.to_vec();
        fs::write(&file, &original).unwrap();
        let moved = vec![Moved { from: "Quick/Old.md".into(), to: "Quick/New.md".into() }];
        fs::write(&file, b"[]").unwrap();
        assert!(boards_following(&file, &original, &moved, None).is_err());
        assert_eq!(fs::read(&file).unwrap(), b"[]");
        fs::write(&file, &original).unwrap();
        assert!(boards_following(&file, &original, &moved, None).unwrap());
        assert!(String::from_utf8(fs::read(&file).unwrap()).unwrap().contains("Quick/New"));
        fs::remove_dir_all(dir).unwrap();
    }
}

#[derive(Serialize)]
pub struct ImportedFile {
    from: String,
    /// The new vault path.
    to: String,
    kind: &'static str,
}

#[derive(Serialize)]
pub struct ImportResult {
    imported: Vec<ImportedFile>,
    skipped: Vec<String>,
    /// Dropped files already in the vault (vault paths): link them.
    inside: Vec<String>,
    message: String,
}

/// Files dropped in from Finder (Swift's importDroppedFiles): notes move into `folder` (.txt
/// becomes .md), PDFs, EPUBs and images into Attachments, folders whole. Others stay in place.
/// Files already in the vault are left for the app to link.
#[tauri::command]
pub async fn import_dropped(state: State<'_, OpenVault>, paths: Vec<String>, folder: String) -> Result<ImportResult, String> {
    let vault = open_vault(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let paths: Vec<std::path::PathBuf> = paths.into_iter().map(std::path::PathBuf::from).collect();
        let (imported, skipped, inside) = vault.import_dropped(&paths, &folder).map_err(|error| error.to_string())?;
        let message = notebauer_vault::import_message(&imported, &skipped);
        Ok(ImportResult {
            imported: imported.into_iter().map(|item| ImportedFile {
                from: item.from.to_string_lossy().into_owned(),
                to: item.to,
                kind: match item.kind {
                    notebauer_vault::ImportKind::Note => "note",
                    notebauer_vault::ImportKind::Attachment => "attachment",
                    notebauer_vault::ImportKind::Folder => "folder",
                },
            }).collect(),
            skipped,
            inside,
            message,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
pub struct UidRepair {
    fixed: Vec<String>,
    message: String,
}

/// Swift's repairDuplicateUIDs: copies made outside Notebauer carry their original's permanent
/// uid; each gets its own (the oldest card keeps it). Cards in `skip` (open with unsaved edits)
/// wait until they are saved, and a card that changed since planning is left alone.
#[tauri::command]
pub async fn repair_duplicate_uids(state: State<'_, OpenVault>, skip: Vec<String>) -> Result<UidRepair, String> {
    let vault = open_vault(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let fixes = vault.duplicate_uid_fixes().map_err(|error| error.to_string())?;
        let ready: Vec<_> = fixes.into_iter()
            .filter(|fix| !skip.contains(&fix.id))
            .filter(|fix| vault.save(&fix.id, &fix.original, &fix.text).is_ok())
            .collect();
        Ok(UidRepair { fixed: ready.iter().map(|fix| fix.id.clone()).collect(), message: notebauer_vault::uid_repair_message(&ready) })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
pub struct AttachmentRenamed {
    id: String,
    cards: Vec<String>,
}

/// Swift's AttachmentRename: renames a PDF or EPUB and moves every link to it, its highlight
/// links and its Reader record with it; a failure undoes every step.
#[tauri::command]
pub async fn rename_attachment(state: State<'_, OpenVault>, id: String, name: String) -> Result<AttachmentRenamed, String> {
    let vault = open_vault(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (id, cards) = vault.rename_attachment(&id, &name).map_err(|error| error.to_string())?;
        Ok(AttachmentRenamed { id, cards })
    })
    .await
    .map_err(|error| error.to_string())?
}
