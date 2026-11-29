// Main-window title-bar dragging on macOS: the page reports where its title bar and controls are,
// and a native event monitor drags the window from the rest of the bar (window_drag_macos.m).
// Other platforms use Tauri's data-tauri-drag-region, so this does nothing there.

use serde::Deserialize;

#[derive(Deserialize, Clone, Copy)]
pub struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// `bar` and `controls` are in web view points from the top-left of the window's content.
#[tauri::command]
pub async fn set_title_drag_region(window: tauri::Window, bar: Rect, controls: Vec<Rect>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn notebauer_set_title_drag_region(handle: *mut std::ffi::c_void, rects: *const f64, count: usize);
        }
        let rects: Vec<f64> = std::iter::once(bar).chain(controls).flat_map(|rect| [rect.x, rect.y, rect.width, rect.height]).collect();
        let target = window.clone();
        return window
            .run_on_main_thread(move || {
                if let Ok(handle) = target.ns_window() {
                    unsafe { notebauer_set_title_drag_region(handle, rects.as_ptr(), rects.len() / 4) };
                }
            })
            .map_err(|error| error.to_string());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, bar, controls);
        Ok(())
    }
}
