// Main-window title-bar dragging on macOS (the overlay title bar has no native drag area under
// the webview). See window_drag_macos.m for why Tauri's start_dragging does nothing there.

/// Starts dragging the calling window while the left mouse button is held. True when a drag
/// started; false when the button was already released (a click, not a drag). Elsewhere, Tauri's
/// own start_dragging works and this does nothing.
#[tauri::command]
pub async fn drag_main_window(window: tauri::Window) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn notebauer_drag_window(handle: *mut std::ffi::c_void) -> bool;
        }
        let (send, receive) = tokio::sync::oneshot::channel();
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                let started = target.ns_window().map(|handle| unsafe { notebauer_drag_window(handle) }).unwrap_or(false);
                let _ = send.send(started);
            })
            .map_err(|error| error.to_string())?;
        return receive.await.map_err(|error| error.to_string());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = window;
        Ok(false)
    }
}
