use crate::{with_active_vault, Card, OpenVault};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, sync::Mutex};
use tauri::{AppHandle, Emitter, EventTarget, Manager, State, WebviewWindow, WebviewWindowBuilder};

#[derive(Clone, Deserialize, Serialize)]
pub struct Target {
    id: String,
    page: Option<usize>,
    highlight: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Launch {
    title: String,
    parent_card: Option<String>,
    position: Option<[f64; 2]>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderWindow {
    vault_key: String,
    source: Target,
    parent_card: Option<String>,
}

#[derive(Default)]
pub struct Windows(Mutex<HashMap<String, ReaderWindow>>);

impl Windows {
    fn context(&self, label: &str) -> Result<ReaderWindow, String> {
        self.0
            .lock()
            .map_err(|error| error.to_string())?
            .get(label)
            .cloned()
            .ok_or_else(|| "This reader window has closed.".into())
    }
}

pub fn close_all(app: &AppHandle) {
    for (label, reader) in app.webview_windows() {
        if label.starts_with("reader-") {
            let _ = reader.destroy();
        }
    }
}

fn bring_forward(window: &WebviewWindow) -> tauri::Result<()> {
    #[cfg(desktop)]
    if window.is_minimized()? {
        window.unminimize()?;
    }
    window.set_focus()
}

#[tauri::command]
pub async fn reader_window_open(
    app: AppHandle,
    vault: State<'_, OpenVault>,
    windows: State<'_, Windows>,
    vault_key: String,
    target: Target,
    launch: Option<Launch>,
) -> Result<bool, String> {
    let label = format!(
        "reader-{}",
        URL_SAFE_NO_PAD.encode(Sha256::digest(format!("{vault_key}\n{}", target.id)))
    );
    if let Some(existing) = app.get_webview_window(&label) {
        if target.page.is_some() || target.highlight.is_some() {
            if let Some(context) = windows
                .0
                .lock()
                .map_err(|error| error.to_string())?
                .get_mut(&label)
            {
                context.source = target.clone();
            }
            existing
                .emit_to(
                    EventTarget::webview_window(&label),
                    "reader-window-reveal",
                    target,
                )
                .map_err(|error| error.to_string())?;
        }
        bring_forward(&existing).map_err(|error| error.to_string())?;
        return Ok(true);
    }
    let Some(launch) = launch else {
        return Ok(false);
    };
    let id = target.id.clone();
    with_active_vault(vault, vault_key.clone(), move |vault| vault.pdf_path(&id)).await?;
    windows.0.lock().map_err(|error| error.to_string())?.insert(
        label.clone(),
        ReaderWindow {
            vault_key,
            source: target,
            parent_card: launch.parent_card,
        },
    );

    let mut builder =
        WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("index.html".into()))
            .title(launch.title)
            .inner_size(840., 680.)
            .min_inner_size(480., 390.);
    if let Some([x, y]) = launch.position {
        builder = builder.position(x, y);
    }
    match builder.build() {
        Ok(window) => {
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    if let Ok(mut readers) = app.state::<Windows>().0.lock() {
                        readers.remove(&label);
                    }
                }
            });
            Ok(true)
        }
        Err(error) => {
            if let Ok(mut readers) = windows.0.lock() {
                readers.remove(&label);
            }
            Err(error.to_string())
        }
    }
}

#[tauri::command]
pub fn reader_window_context(
    window: WebviewWindow,
    windows: State<'_, Windows>,
) -> Result<ReaderWindow, String> {
    windows.context(window.label())
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Page {
        page: usize,
    },
    Return {
        page: usize,
        highlight: Option<String>,
    },
    Card {
        id: String,
        open: bool,
    },
    Close,
}

#[tauri::command]
pub async fn reader_window_action(
    window: WebviewWindow,
    windows: State<'_, Windows>,
    vault: State<'_, OpenVault>,
    action: Action,
) -> Result<(), String> {
    let mut context = windows.context(window.label())?;
    let main = window
        .app_handle()
        .get_webview_window("main")
        .ok_or("The main window has closed.")?;
    let main_target = EventTarget::webview_window("main");
    let result = match action {
        Action::Page { page } => {
            context.source.page = Some(page);
            main.emit_to(main_target, "reader-window-page", context)
        }
        Action::Return { page, highlight } => {
            context.source.page = Some(page);
            context.source.highlight = highlight;
            main.emit_to(main_target, "reader-window-return", context)
                .and_then(|()| window.destroy())
                .and_then(|()| bring_forward(&main))
        }
        Action::Card { id, open } => {
            let card = with_active_vault(vault, context.vault_key.clone(), move |vault| {
                vault.refresh_card(&id)
            })
            .await?
            .map(Card::from)
            .ok_or("This card could not be found.")?;
            main.emit_to(
                main_target,
                "reader-window-card",
                serde_json::json!({
                    "vaultKey": context.vault_key, "card": card, "open": open,
                }),
            )
            .and_then(|()| if open { bring_forward(&main) } else { Ok(()) })
        }
        Action::Close => window.destroy(),
    };
    result.map_err(|error| error.to_string())
}
