#[cfg(target_os = "macos")]
use std::sync::OnceLock;
#[cfg(target_os = "macos")]
use tauri::{Emitter, Manager};

#[cfg(target_os = "macos")]
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

#[cfg(target_os = "macos")]
extern "C" fn open_parent() {
    if let Some(app) = APP.get() {
        let _ = app.emit_to("main", "notebauer-manuscript-parent-swipe", ());
    }
}

#[tauri::command]
pub async fn set_manuscript_scroll_region(
    window: tauri::WebviewWindow,
    region: Option<[f64; 4]>,
) -> Result<(), String> {
    if window.label() != "main"
        || region.is_some_and(|[x, y, width, height]| {
            [x, y, width, height].iter().any(|value| !value.is_finite())
                || width <= 0.
                || height <= 0.
        })
    {
        return Err("Invalid manuscript scroll region.".into());
    }
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn notebauer_manuscript_scroll_region(
                window: *mut std::ffi::c_void,
                bounds: *const f64,
                open_parent: extern "C" fn(),
            );
        }
        let _ = APP.set(window.app_handle().clone());
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(handle) = target.ns_window() {
                    let bounds = region.as_ref().map_or(std::ptr::null(), |rect| rect.as_ptr());
                    unsafe { notebauer_manuscript_scroll_region(handle, bounds, open_parent) };
                }
            })
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    extern "C" {
        fn notebauer_manuscript_swipe_step(
            x: f64,
            y: f64,
            precise: bool,
            began: bool,
            inverted: bool,
            distance: *mut f64,
            opened: *mut bool,
        ) -> u8;
    }

    #[test]
    fn manuscript_swipes_navigate_once_in_the_fingers_direction() {
        let mut distance = 0.;
        let mut opened = false;
        let mut step = |x, y, precise, began, inverted| unsafe {
            notebauer_manuscript_swipe_step(x, y, precise, began, inverted, &mut distance, &mut opened)
        };
        assert_eq!(step(90., 0., false, true, true), 0);
        assert_eq!(step(10., 20., true, true, true), 0);
        assert_eq!(step(20., 10., true, false, true), 0);
        assert_eq!(step(-70., 0., true, false, true), 1);
        assert_eq!(step(30., 2., true, true, true), 1);
        assert_eq!(step(30., 0., true, false, true), 1);
        assert_eq!(step(1., 0., true, false, true), 2);
        assert_eq!(step(90., 0., true, false, true), 1);
        assert_eq!(step(-70., 0., true, true, false), 2);
    }
}
