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

pub type Active = Mutex<Option<RecommendedWatcher>>;

#[derive(Clone, Serialize)]
struct Changes {
    session: u64,
    full: Option<Vec<Card>>,
    folders: Option<Vec<String>>,
    updated: Vec<Card>,
    removed: Vec<String>,
    boards_changed: bool,
    media_changed: bool,
    error: Option<String>,
}

#[derive(Default)]
struct Batch {
    full: bool,
    files: HashSet<String>,
    boards_changed: bool,
    media_changed: bool,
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
                    error: None,
                };
                if batch.full {
                    match vault.list_with_folders() {
                        Ok((cards, folders)) => {
                            change.full = Some(cards.into_iter().map(Card::from).collect());
                            change.folders = Some(folders);
                        }
                        Err(error) => change.error = Some(error.to_string()),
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
                drop(guard);
                let _ = app.emit("vault-changed", change);
            }
        })
        .map_err(|error| error.to_string())?;
    Ok(watcher)
}
