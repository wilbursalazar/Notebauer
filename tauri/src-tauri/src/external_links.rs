use url::Url;

fn external_url(value: &str) -> Result<Url, String> {
    let value = value.trim();
    if value.chars().any(char::is_control) {
        return Err("The link is invalid.".into());
    }
    let url = Url::parse(value).map_err(|_| "The link is invalid.")?;
    let host = url.host_str().unwrap_or_default();
    match url.scheme() {
        "http" | "https" if !host.is_empty() => Ok(url),
        "zotero"
            if host.eq_ignore_ascii_case("select") || host.eq_ignore_ascii_case("open-pdf") || host.eq_ignore_ascii_case("open") =>
        {
            Ok(url)
        }
        _ => Err("This link type is not supported.".into()),
    }
}

#[tauri::command]
pub async fn open_external_card_link(value: String) -> Result<(), String> {
    let url = external_url(&value)?;
    tauri::async_runtime::spawn_blocking(move || open_url(url.as_str()))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(target_os = "macos")]
fn open_url(url: &str) -> Result<(), String> {
    let status = std::process::Command::new("/usr/bin/open")
        .args(["--", url])
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("Could not open this link.".into())
    }
}

#[cfg(target_os = "linux")]
fn open_url(url: &str) -> Result<(), String> {
    gtk::gio::AppInfo::launch_default_for_uri(url, None::<&gtk::gio::AppLaunchContext>)
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn open_url(url: &str) -> Result<(), String> {
    use std::{ffi::c_void, ptr::null};
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            window: *mut c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show: i32,
        ) -> *mut c_void;
    }
    let file: Vec<u16> = url.encode_utf16().chain([0]).collect();
    // The default verb opens the URI. ShellExecuteW returns a value above 32 on success.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            null(),
            file.as_ptr(),
            null(),
            null(),
            1,
        )
    };
    if result as usize > 32 {
        Ok(())
    } else {
        Err("Could not open this link.".into())
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
fn open_url(_: &str) -> Result<(), String> {
    Err("Opening external card links is currently available on desktop.".into())
}

#[cfg(test)]
mod tests {
    use super::external_url;

    #[test]
    fn desktop_links_only_open_web_and_supported_zotero_urls() {
        assert_eq!(
            external_url("  https://example.com/a%20b?q=a%26b  ")
                .unwrap()
                .as_str(),
            "https://example.com/a%20b?q=a%26b"
        );
        assert!(external_url("zotero://open-pdf/library/items/TEST?page=4").is_ok());
        assert!(external_url("zotero://select/library/items/TEST").is_ok());
        for link in [
            "zotero://debug/",
            "file:///tmp/info.txt",
            "javascript:alert(1)",
            "https://exa\nmple.com",
        ] {
            assert!(external_url(link).is_err(), "unexpectedly accepted {link}");
        }
    }
}
