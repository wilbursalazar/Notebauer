//! Finder drops for the main window (see file_drop_macos.m). The paths go to the page as
//! `notebauer-file-drop` with the point in web-view points and the view's width, so the page can
//! scale to CSS pixels under any interface zoom.

#[cfg(target_os = "macos")]
use std::sync::OnceLock;
#[cfg(target_os = "macos")]
use tauri::{Emitter, Manager};

#[cfg(target_os = "macos")]
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

#[cfg(target_os = "macos")]
extern "C" fn dropped(paths: *const std::ffi::c_char, x: f64, y: f64, width: f64) {
    if paths.is_null() {
        return;
    }
    let paths = unsafe { std::ffi::CStr::from_ptr(paths) }.to_string_lossy();
    let paths: Vec<&str> = paths.split('\n').filter(|path| !path.is_empty()).collect();
    if let Some(app) = APP.get() {
        let _ = app.emit_to(
            "main",
            "notebauer-file-drop",
            serde_json::json!({ "paths": paths, "x": x, "y": y, "width": width }),
        );
    }
}

#[tauri::command]
pub async fn enable_file_drops(window: tauri::WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("File drops are only for the main window.".into());
    }
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn notebauer_file_drops(
                window: *mut std::ffi::c_void,
                callback: extern "C" fn(*const std::ffi::c_char, f64, f64, f64),
            ) -> bool;
        }
        let _ = APP.set(window.app_handle().clone());
        let (sender, receiver) = std::sync::mpsc::channel();
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                let installed = target
                    .ns_window()
                    .map(|handle| unsafe { notebauer_file_drops(handle, dropped) })
                    .unwrap_or(false);
                let _ = sender.send(installed);
            })
            .map_err(|error| error.to_string())?;
        return receiver.recv().map_err(|error| error.to_string());
    }
    #[allow(unreachable_code)]
    Ok(false)
}
