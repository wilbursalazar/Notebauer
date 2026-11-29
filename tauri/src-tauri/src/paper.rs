const US_LETTER: (f64, f64) = (612.0, 792.0);

pub async fn for_output(app: &tauri::AppHandle, document: Option<bool>) -> Option<(f64, f64)> {
    if document.unwrap_or_default() {
        Some(default_size(app).await)
    } else {
        None
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
async fn default_size(app: &tauri::AppHandle) -> (f64, f64) {
    extern "C" {
        fn notebauer_default_paper(width: *mut f64, height: *mut f64);
    }
    let (send, receive) = tokio::sync::oneshot::channel();
    if app
        .run_on_main_thread(move || {
            let (mut width, mut height) = (0.0_f64, 0.0_f64);
            unsafe { notebauer_default_paper(&mut width, &mut height) };
            let paper = if width.is_finite() && height.is_finite() && width.min(height) > 64.8 {
                (width.min(height), width.max(height))
            } else {
                US_LETTER
            };
            let _ = send.send(paper);
        })
        .is_err()
    {
        return US_LETTER;
    }
    receive.await.unwrap_or(US_LETTER)
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
async fn default_size(_: &tauri::AppHandle) -> (f64, f64) {
    US_LETTER
}
