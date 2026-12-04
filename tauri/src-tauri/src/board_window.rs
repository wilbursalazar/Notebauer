use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub enum Target {
    Board(String),
    Folder(String),
}

#[cfg(desktop)]
use desktop::open;

#[tauri::command]
pub async fn board_window_open(
    window: WebviewWindow,
    vault_key: String,
    session: u64,
    target: Option<Target>,
) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        open(window, vault_key, session, target).await?;
        Ok(true)
    }
    #[cfg(mobile)]
    {
        let _ = (window, vault_key, session, target);
        Ok(false)
    }
}

#[cfg(desktop)]
pub mod desktop {
    use super::{Target, WebviewWindow};
    use crate::{with_active_vault, Card, OpenVault};
    use serde::{Deserialize, Serialize};
    use std::{
        collections::HashMap,
        sync::{
            atomic::{AtomicU32, Ordering},
            Mutex,
        },
        time::Duration,
    };
    use tauri::{AppHandle, Emitter, EventTarget, Manager, State, WebviewWindowBuilder};
    use tokio::sync::oneshot;

    const LABEL: &str = "boards";
    const MAIN: &str = "main";

    type Reply = Result<Option<String>, String>;

    #[derive(Default)]
    pub struct BoardWindow {
        selection: Mutex<Option<Selection>>,
        pending: Mutex<HashMap<u32, oneshot::Sender<Reply>>>,
    }

    #[derive(Clone, Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Selection {
        vault_key: String,
        session: u64,
        target: Option<Target>,
    }

    #[derive(Serialize)]
    pub struct Context {
        #[serde(flatten)]
        selection: Selection,
        cards: Vec<Card>,
    }

    fn require(window: &WebviewWindow, label: &str) -> Result<(), String> {
        if window.label() == label {
            Ok(())
        } else {
            Err("This action belongs to a different workspace window.".into())
        }
    }

    impl BoardWindow {
        fn selection(&self) -> Result<Selection, String> {
            self.selection
                .lock()
                .map_err(|error| error.to_string())?
                .clone()
                .ok_or_else(|| "The Boards window has closed.".into())
        }
    }

    pub fn close(app: &AppHandle) {
        if let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.destroy();
        }
    }

    pub async fn open(
        window: WebviewWindow,
        vault_key: String,
        session: u64,
        target: Option<Target>,
    ) -> Result<(), String> {
        require(&window, MAIN)?;
        let app = window.app_handle();
        with_active_vault(app.state::<OpenVault>(), vault_key.clone(), |_| Ok(())).await?;
        let state = app.state::<BoardWindow>();
        let existing = app.get_webview_window(LABEL);
        if existing.is_none() || target.is_some() {
            *state.selection.lock().map_err(|error| error.to_string())? = Some(Selection {
                vault_key,
                session,
                target: target.clone(),
            });
        }
        if let Some(existing) = existing {
            if let Some(target) = target {
                existing
                    .emit_to(EventTarget::webview_window(LABEL), "board-window-select", target)
                    .map_err(|error| error.to_string())?;
            }
            if existing.is_minimized().map_err(|error| error.to_string())? {
                existing.unminimize().map_err(|error| error.to_string())?;
            }
            return existing.set_focus().map_err(|error| error.to_string());
        }
        WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App("index.html".into()))
            .title("Notebauer Boards")
            .inner_size(1120., 740.)
            .min_inner_size(500., 340.)
            .center()
            .build()
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    #[tauri::command]
    pub async fn board_window_context(
        window: WebviewWindow,
        state: State<'_, BoardWindow>,
        vault: State<'_, OpenVault>,
    ) -> Result<Context, String> {
        require(&window, LABEL)?;
        let selection = state.selection()?;
        let cards = with_active_vault(vault, selection.vault_key.clone(), |vault| {
            vault.list().map(|cards| cards.into_iter().map(Card::from).collect())
        })
        .await?;
        Ok(Context { selection, cards })
    }

    #[derive(Deserialize, Serialize)]
    #[serde(tag = "type", rename_all = "camelCase")]
    pub enum Action {
        Open {
            id: String,
        },
        Send {
            board: String,
            id: String,
            group: bool,
            destination: String,
            section: serde_json::Value,
        },
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Request {
        number: u32,
        vault_key: String,
        session: u64,
        action: Action,
    }

    #[tauri::command]
    pub async fn board_window_action(
        window: WebviewWindow,
        state: State<'_, BoardWindow>,
        action: Action,
    ) -> Reply {
        require(&window, LABEL)?;
        let selection = state.selection()?;
        let focus_main = matches!(&action, Action::Open { .. });
        let main = window
            .app_handle()
            .get_webview_window(MAIN)
            .ok_or("The main window has closed.")?;
        static NEXT: AtomicU32 = AtomicU32::new(1);
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        let (send, receive) = oneshot::channel();
        state.pending.lock().map_err(|error| error.to_string())?.insert(number, send);
        let message = Request {
            number,
            vault_key: selection.vault_key,
            session: selection.session,
            action,
        };
        let result = match main.emit_to(EventTarget::webview_window(MAIN), "board-window-action", &message) {
            Ok(()) => tokio::time::timeout(Duration::from_secs(15), receive).await
                .map_err(|_| "The main window did not respond.".to_string())
                .and_then(|reply| reply.map_err(|_| "The board request was canceled.".to_string()))
                .and_then(|reply| reply),
            Err(error) => Err(error.to_string()),
        };
        state.pending.lock().map_err(|error| error.to_string())?.remove(&number);
        if focus_main && result.is_ok() {
            main.set_focus().map_err(|error| error.to_string())?;
        }
        result
    }

    #[tauri::command]
    pub fn board_window_answer(
        window: WebviewWindow,
        state: State<'_, BoardWindow>,
        number: u32,
        notice: Option<String>,
        error: Option<String>,
    ) -> Result<(), String> {
        require(&window, MAIN)?;
        if let Some(send) = state.pending.lock().map_err(|error| error.to_string())?.remove(&number) {
            let _ = send.send(error.map_or_else(|| Ok(notice), Err));
        }
        Ok(())
    }
}
