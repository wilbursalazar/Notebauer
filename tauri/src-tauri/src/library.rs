// Card library commands: New Folder and Show in Finder (Swift: createFolder, activateFileViewerSelecting).

use std::path::Path;
use std::process::Command;
use tauri::State;

use crate::OpenVault;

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
