use crate::{with_active_vault, Card, OpenVault};
use serde::Serialize;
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

#[derive(Serialize)]
pub struct Context {
    card: Card,
    text: String,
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
            .inner_size(740., 640.)
            .min_inner_size(420., 360.);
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
    with_active_vault(vault, vault_key, move |vault| {
        let text = vault.read(&id)?;
        Ok(Context {
            card: vault.describe(&id, &text).into(),
            text,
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
    main.emit_to(EventTarget::webview_window("main"), "editor-window-link",
        serde_json::json!({ "id": editor.id, "vaultKey": editor.vault_key, "value": value, "wiki": wiki }))
        .and_then(|()| main.set_focus()).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn editor_window_return(window: WebviewWindow) -> Result<(), String> {
    let editor = context(&window)?;
    window.app_handle().emit_to(EventTarget::webview_window("main"), "editor-window-return",
        serde_json::json!({ "label": window.label(), "id": editor.id, "vaultKey": editor.vault_key }))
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
