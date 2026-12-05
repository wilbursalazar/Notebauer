use crate::{with_active_vault, Card, OpenVault};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Mutex};
use tauri::{AppHandle, Emitter, EventTarget, Manager, State, WebviewWindow, WebviewWindowBuilder};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Editor {
    vault_key: String,
    id: String,
}

#[derive(Default)]
pub struct Windows(Mutex<HashMap<String, Editor>>);

type FileSave = (u32, tokio::sync::oneshot::Sender<Option<String>>);

#[derive(Default)]
pub struct FileSaves(Mutex<HashMap<String, FileSave>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Context {
    card: Card,
    text: String,
    vault_key: String,
    vault_cards: Option<Vec<Card>>,
}

fn require_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Use the main workspace to move a tab into a window.".into())
    }
}

fn context(window: &WebviewWindow) -> Result<Editor, String> {
    window
        .state::<Windows>()
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .get(window.label())
        .cloned()
        .ok_or_else(|| "This editor window has closed.".into())
}

#[tauri::command]
pub async fn editor_window_prepare_file(
    window: WebviewWindow,
    saves: State<'_, FileSaves>,
    label: String,
    request: u32,
) -> Result<Option<String>, String> {
    require_main(&window)?;
    let child = window
        .app_handle()
        .get_webview_window(&label)
        .ok_or("The detached editor has closed.")?;
    context(&child)?;
    let (send, receive) = tokio::sync::oneshot::channel();
    saves
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(label.clone(), (request, send));
    let result = match child.emit_to(
        EventTarget::webview_window(&label),
        "editor-window-prepare-file",
        request,
    ) {
        Ok(()) => tokio::time::timeout(std::time::Duration::from_secs(5), receive)
            .await
            .map_err(|_| "The detached editor did not respond.".to_string())
            .and_then(|value| value.map_err(|error| error.to_string())),
        Err(error) => Err(error.to_string()),
    };
    let mut pending = saves.0.lock().map_err(|error| error.to_string())?;
    if pending
        .get(&label)
        .is_some_and(|(number, _)| *number == request)
    {
        pending.remove(&label);
    }
    result
}

#[tauri::command]
pub fn editor_window_file_prepared(
    window: WebviewWindow,
    saves: State<'_, FileSaves>,
    request: u32,
    expected: Option<String>,
) -> Result<(), String> {
    let mut pending = saves.0.lock().map_err(|error| error.to_string())?;
    let label = window.label();
    if pending
        .get(label)
        .is_some_and(|(number, _)| *number == request)
    {
        if let Some((_, send)) = pending.remove(label) {
            let _ = send.send(expected);
        }
    }
    Ok(())
}

#[derive(Deserialize, Serialize)]
pub struct FileUpdate {
    card: serde_json::Value,
    text: String,
}

#[tauri::command]
pub fn editor_window_finish_file(
    window: WebviewWindow,
    windows: State<'_, Windows>,
    label: String,
    request: u32,
    update: Option<FileUpdate>,
    removed: bool,
) -> Result<(), String> {
    require_main(&window)?;
    let Some(child) = window.app_handle().get_webview_window(&label) else {
        return Ok(());
    };
    context(&child)?;
    if removed {
        return child.destroy().map_err(|error| error.to_string());
    }
    if let Some(ref update) = update {
        let id = update.card["id"]
            .as_str()
            .ok_or("The new card path is missing.")?;
        if let Some(editor) = windows
            .0
            .lock()
            .map_err(|error| error.to_string())?
            .get_mut(&label)
        {
            editor.id = id.to_owned();
        }
        if let Some(title) = update.card["title"].as_str() {
            let _ = child.set_title(title);
        }
    }
    child
        .emit_to(
            EventTarget::webview_window(&label),
            "editor-window-finish-file",
            serde_json::json!({ "request": request, "update": update }),
        )
        .map_err(|error| error.to_string())
}

pub fn has_open(app: &AppHandle) -> Result<bool, String> {
    Ok(!app
        .state::<Windows>()
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .is_empty())
}

#[tauri::command]
pub fn editor_windows_open(app: AppHandle) -> Result<bool, String> {
    has_open(&app)
}

#[tauri::command]
pub async fn editor_window_open(
    window: WebviewWindow,
    vault: State<'_, OpenVault>,
    vault_key: String,
    id: String,
    position: Option<[f64; 2]>,
) -> Result<String, String> {
    require_main(&window)?;
    let title = with_active_vault(vault, vault_key.clone(), {
        let id = id.clone();
        move |vault| Ok(vault.describe(&id, &vault.read(&id)?).title)
    })
    .await?;
    let app = window.app_handle();
    let windows = app.state::<Windows>();
    let label = {
        let editors = windows.0.lock().map_err(|error| error.to_string())?;
        editors
            .iter()
            .find(|(_, editor)| editor.id == id && editor.vault_key == vault_key)
            .map(|(label, _)| label.clone())
    };
    if let Some(label) = label {
        editor_window_focus(window, label.clone())?;
        return Ok(label);
    }
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let label = format!(
        "editor-{}",
        NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    );
    let editor = Editor { vault_key, id };
    windows
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(label.clone(), editor.clone());
    let builder =
        WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::App("index.html".into()))
            .title(title)
            .disable_drag_drop_handler()
            .inner_size(740., 640.)
            .min_inner_size(420., 360.);
    let builder = match position {
        Some([x, y]) if x.is_finite() && y.is_finite() => builder.position(x - 32., y - 18.),
        _ => builder,
    };
    match builder.build() {
        Ok(child) => {
            let app = app.clone();
            let closed = label.clone();
            child.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    if let Ok(mut editors) = app.state::<Windows>().0.lock() {
                        editors.remove(&closed);
                    }
                    let _ = app.emit_to(
                        EventTarget::webview_window("main"),
                        "editor-window-closed",
                        &closed,
                    );
                }
            });
            Ok(label)
        }
        Err(error) => {
            if let Ok(mut editors) = windows.0.lock() {
                editors.remove(&label);
            }
            Err(error.to_string())
        }
    }
}

#[tauri::command]
pub fn editor_window_focus(window: WebviewWindow, label: String) -> Result<bool, String> {
    require_main(&window)?;
    if !label.starts_with("editor-") {
        return Ok(false);
    }
    let Some(editor) = window.app_handle().get_webview_window(&label) else {
        return Ok(false);
    };
    #[cfg(desktop)]
    if editor.is_minimized().map_err(|error| error.to_string())? {
        editor.unminimize().map_err(|error| error.to_string())?;
    }
    editor.set_focus().map_err(|error| error.to_string())?;
    Ok(true)
}

#[tauri::command]
pub async fn editor_window_context(
    window: WebviewWindow,
    vault: State<'_, OpenVault>,
) -> Result<Context, String> {
    let Editor { vault_key, id } = context(&window)?;
    let key = vault_key.clone();
    with_active_vault(vault, vault_key, move |vault| {
        let text = vault.read(&id)?;
        let card: Card = vault.describe(&id, &text).into();
        let vault_cards = if card.manuscript {
            Some(vault.list()?.into_iter().map(Into::into).collect())
        } else {
            None
        };
        Ok(Context {
            card,
            text,
            vault_key: key,
            vault_cards,
        })
    })
    .await
}

#[tauri::command]
pub fn editor_window_link(window: WebviewWindow, value: String, wiki: bool) -> Result<(), String> {
    let editor = context(&window)?;
    let app = window.app_handle();
    let main = app
        .get_webview_window("main")
        .ok_or("The main window has closed.")?;
    #[cfg(desktop)]
    if main.is_minimized().map_err(|error| error.to_string())? {
        main.unminimize().map_err(|error| error.to_string())?;
    }
    main.set_focus().map_err(|error| error.to_string())?;
    main.emit_to(EventTarget::webview_window("main"), "editor-window-link",
        serde_json::json!({ "id": editor.id, "vaultKey": editor.vault_key, "value": value, "wiki": wiki }))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn editor_window_return(window: WebviewWindow) -> Result<(), String> {
    let editor = context(&window)?;
    window.app_handle().emit_to(EventTarget::webview_window("main"), "editor-window-return",
        serde_json::json!({ "label": window.label(), "id": editor.id, "vaultKey": editor.vault_key }))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn editor_window_request_return(window: WebviewWindow, label: String) -> Result<(), String> {
    require_main(&window)?;
    let child = window.app_handle().get_webview_window(&label).ok_or("The detached editor has closed.")?;
    context(&child)?;
    child.emit_to(EventTarget::webview_window(&label), "editor-window-request-return", ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn editor_window_printed(window: WebviewWindow) -> Result<(), String> {
    let editor = context(&window)?;
    window
        .app_handle()
        .emit_to(
            EventTarget::webview_window("main"),
            "editor-window-printed",
            editor,
        )
        .map_err(|error| error.to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn editor_window_show_board(window: WebviewWindow, board_id: String) -> Result<(), String> {
    let editor = context(&window)?;
    let app = window.app_handle();
    let main = app
        .get_webview_window("main")
        .ok_or("The main window has closed.")?;
    let session = app
        .state::<crate::watch::Active>()
        .lock()
        .map_err(|error| error.to_string())?
        .as_ref()
        .ok_or("Open a vault first.")?
        .id;
    crate::board_window::desktop::open(
        main,
        editor.vault_key,
        session,
        Some(crate::board_window::Target::Board(board_id)),
    )
    .await
}

#[tauri::command]
pub fn editor_window_returned(
    window: WebviewWindow,
    label: String,
    opened: bool,
) -> Result<(), String> {
    require_main(&window)?;
    if !label.starts_with("editor-") {
        return Err("This editor window does not exist.".into());
    }
    let Some(child) = window.app_handle().get_webview_window(&label) else {
        return Ok(());
    };
    if opened {
        child
            .destroy()
            .and_then(|()| window.set_focus())
            .map_err(|error| error.to_string())
    } else {
        child
            .emit_to(
                EventTarget::webview_window(&label),
                "editor-window-return-blocked",
                (),
            )
            .map_err(|error| error.to_string())
    }
}
