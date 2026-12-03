use crate::{Card, OpenVault};
use notebauer_vault::Vault;
use notify::event::{CreateKind, ModifyKind, RemoveKind};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub type Active = Mutex<Option<Session>>;

pub struct Session {
    pub id: u64,
    pub watcher: Option<RecommendedWatcher>,
}

#[derive(Clone, Serialize)]
struct Changes {
    session: u64,
    full: Option<Vec<Card>>,
    folders: Option<Vec<String>>,
    updated: Vec<Card>,
    removed: Vec<String>,
    boards_changed: bool,
    media_changed: bool,
    manuscript_order_changed: bool,
    error: Option<String>,
}

impl Changes {
    fn rescan(&mut self, vault: &Vault) -> std::io::Result<()> {
        let (cards, folders) = vault.list_with_folders()?;
        self.full = Some(cards.into_iter().map(Card::from).collect());
        self.folders = Some(folders);
        Ok(())
    }
}

pub fn refresh(
    app: &AppHandle,
    vault: &Vault,
    state: &OpenVault,
    session: &mut Session,
) -> Result<Option<String>, String> {
    let mut change = Changes {
        session: session.id,
        full: None,
        folders: None,
        updated: Vec::new(),
        removed: Vec::new(),
        boards_changed: true,
        media_changed: true,
        manuscript_order_changed: true,
        error: None,
    };
    let mut warning = None;
    if session.watcher.is_none() {
        match start(app.clone(), vault.clone(), state, session.id) {
            Ok(watcher) => session.watcher = Some(watcher),
            Err(error) => warning = Some(format!("Notes refreshed. Could not watch vault changes: {error}")),
        }
    }
    change.rescan(vault).map_err(|error| error.to_string())?;
    app.emit("vault-changed", change).map_err(|error| error.to_string())?;
    Ok(warning)
}

#[derive(Default)]
struct Batch {
    full: bool,
    files: HashSet<String>,
    boards_changed: bool,
    media_changed: bool,
    manuscript_order_changed: bool,
}

impl Batch {
    fn add(&mut self, root: &Path, event: notify::Result<Event>) {
        let Ok(event) = event else {
            self.full = true;
            return;
        };
        if event.need_rescan() {
            self.full = true;
        }
        if matches!(event.kind, EventKind::Access(_)) {
            return;
        }
        for path in event.paths {
            let Ok(relative) = path.strip_prefix(root) else {
                continue;
            };
            let Some(relative) = relative.to_str() else {
                continue;
            };
            let id = relative.replace(std::path::MAIN_SEPARATOR, "/");
            if id == ".kaster-boards.json" {
                self.boards_changed = true;
                continue;
            }
            if id == ".kaster-reader.json" {
                self.media_changed = true;
                continue;
            }
            if id.strip_suffix("/.kaster-order").is_some_and(notebauer_vault::is_manuscript_folder) {
                self.manuscript_order_changed = true;
                continue;
            }
            if id
                .split('/')
                .any(|part| part.starts_with('.') || part.contains(['\\', ':']))
            {
                continue;
            }
            if id.is_empty()
                || path.is_dir()
                || matches!(
                    event.kind,
                    EventKind::Create(CreateKind::Folder) | EventKind::Remove(RemoveKind::Folder)
                )
            {
                self.full = true;
            } else if id.to_ascii_lowercase().ends_with(".md") {
                self.files.insert(id);
            } else if id.to_ascii_lowercase().ends_with(".pdf") {
                self.media_changed = true;
            } else if path.extension().is_none()
                && matches!(
                    event.kind,
                    EventKind::Create(_)
                        | EventKind::Remove(_)
                        | EventKind::Modify(ModifyKind::Name(_))
                        | EventKind::Any
                )
            {
                self.full = true;
            }
        }
    }
}

pub fn start(
    app: AppHandle,
    vault: Vault,
    state: &OpenVault,
    session: u64,
) -> Result<RecommendedWatcher, String> {
    let (send, received) = mpsc::channel();
    let mut watcher = notify::recommended_watcher(move |event| {
        let _ = send.send(event);
    })
    .map_err(|error| error.to_string())?;
    watcher
        .watch(vault.root(), RecursiveMode::Recursive)
        .map_err(|error| error.to_string())?;
    let state = std::sync::Arc::downgrade(state);
    std::thread::Builder::new()
        .name("vault-watch".into())
        .spawn(move || {
            while let Ok(event) = received.recv() {
                let deadline = Instant::now() + Duration::from_millis(250);
                let mut batch = Batch::default();
                batch.add(vault.root(), event);
                while let Ok(event) =
                    received.recv_timeout(deadline.saturating_duration_since(Instant::now()))
                {
                    batch.add(vault.root(), event);
                    if Instant::now() >= deadline {
                        break;
                    }
                }
                if !batch.full
                    && batch.files.is_empty()
                    && !batch.boards_changed
                    && !batch.media_changed
                    && !batch.manuscript_order_changed
                {
                    continue;
                }
                let Some(state) = state.upgrade() else { break };
                let Ok(guard) = state.lock() else { break };
                if !guard
                    .as_ref()
                    .is_some_and(|active| active.same_session(&vault))
                {
                    break;
                }
                let mut change = Changes {
                    session,
                    full: None,
                    folders: None,
                    updated: Vec::new(),
                    removed: Vec::new(),
                    boards_changed: batch.boards_changed,
                    media_changed: batch.media_changed,
                    manuscript_order_changed: batch.manuscript_order_changed,
                    error: None,
                };
                if batch.full {
                    if let Err(error) = change.rescan(&vault) {
                        change.error = Some(error.to_string());
                    }
                } else {
                    for id in batch.files {
                        match vault.refresh_card(&id) {
                            Ok(Some(card)) => change.updated.push(card.into()),
                            Ok(None) => change.removed.push(id),
                            Err(error) => change.error = Some(error.to_string()),
                        }
                    }
                }
                // A manual scan uses the same lock, so subscribers receive changes in scan order.
                let _ = app.emit("vault-changed", change);
            }
        })
        .map_err(|error| error.to_string())?;
    Ok(watcher)
}
