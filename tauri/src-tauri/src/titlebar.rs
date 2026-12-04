#[tauri::command]
pub async fn set_title_drag_regions(
    window: tauri::WebviewWindow,
    regions: Vec<[f64; 4]>,
) -> Result<(), String> {
    if window.label() != "main"
        || regions.len() > 12
        || regions.iter().flatten().any(|value| !value.is_finite())
    {
        return Err("Invalid main-window title bar geometry.".into());
    }
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn notebauer_title_drag_regions(
                window: *mut std::ffi::c_void,
                rects: *const f64,
                count: usize,
            );
        }
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(handle) = target.ns_window() {
                    unsafe {
                        notebauer_title_drag_regions(handle, regions.as_ptr().cast(), regions.len())
                    };
                }
            })
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}
