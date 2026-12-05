use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs,
    io::{self, Write},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{typeset, with_active_vault, CreatedCard, OpenVault};
use notebauer_vault::{clean_title, DraftKind, Vault};

const PORT: u16 = 23120;
const MAX_CLIP: usize = 512 * 1024;

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Clip {
    title: String,
    text: String,
    source: String,
    author: String,
    published: String,
    site: String,
    selection: bool,
    page_text: String,
    headings: Vec<PageHeading>,
}

#[derive(Clone, Deserialize, Serialize)]
struct PageHeading {
    text: String,
    level: u8,
}

#[derive(Default)]
pub struct Captures {
    queue: Mutex<VecDeque<Clip>>,
    server: Mutex<Option<Arc<AtomicBool>>>,
}

impl Clip {
    fn title(&self) -> &str {
        if self.title.is_empty() {
            &self.source
        } else {
            &self.title
        }
    }

    fn validate(mut self) -> Result<Self, &'static str> {
        let source = url::Url::parse(self.source.trim()).map_err(|_| "Invalid source URL.")?;
        if !matches!(source.scheme(), "http" | "https")
            || !source.has_host()
            || !source.username().is_empty()
            || source.password().is_some()
        {
            return Err("Only web page URLs can be clipped.");
        }
        self.source = source.to_string();
        self.title = self.title.trim().chars().take(250).collect();
        self.author = self.author.trim().chars().take(400).collect();
        self.published = self.published.trim().chars().take(60).collect();
        self.site = self.site.trim().chars().take(250).collect();
        if self.text.trim().is_empty() && self.title.is_empty() {
            return Err("This page has no readable text or title.");
        }
        self.headings.truncate(160);
        self.headings.retain(|heading| {
            !heading.text.trim().is_empty()
                && (1..=6).contains(&heading.level)
                && heading.text.len() <= 512
        });
        Ok(self)
    }

    fn page_text(&self) -> &str {
        if !self.page_text.trim().is_empty() {
            self.page_text.trim()
        } else if !self.selection {
            self.text.trim()
        } else {
            ""
        }
    }
}

#[derive(Serialize)]
struct Snapshot<'a> {
    title: &'a str,
    url: &'a str,
    credit: String,
    paragraphs: Vec<SnapshotParagraph<'a>>,
}

#[derive(Serialize)]
struct SnapshotParagraph<'a> {
    text: &'a str,
    heading: u8,
}

impl<'a> Snapshot<'a> {
    fn new(clip: &'a Clip) -> Result<Self, String> {
        let page = clip.page_text();
        if page.is_empty() || page.len() > MAX_CLIP {
            return Err("The browser did not provide a readable page for the PDF snapshot.".into());
        }
        let mut headings = clip.headings.iter().peekable();
        let paragraphs = page
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(|text| {
                let heading = headings
                    .next_if(|heading| heading.text.trim() == text)
                    .map_or(0, |heading| heading.level);
                SnapshotParagraph { text, heading }
            })
            .collect();
        let credit = [&clip.author, &clip.site, &clip.published]
            .into_iter()
            .filter(|field| !field.is_empty())
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join(" · ");
        Ok(Self {
            title: clip.title(),
            url: &clip.source,
            credit,
            paragraphs,
        })
    }
}

fn store_snapshot(vault: &Vault, stem: &str, pdf: &[u8]) -> io::Result<PathBuf> {
    let mut folder = vault.folder_path("")?;
    for part in ["Attachments", "Web Clips"] {
        folder.push(part);
        match fs::create_dir(&folder) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
        if !folder.symlink_metadata()?.file_type().is_dir() || folder.canonicalize()? != folder {
            return Err(io::Error::other(
                "Web Clips must be a folder inside the vault.",
            ));
        }
    }
    for number in 1.. {
        let name = if number == 1 {
            format!("{stem}.pdf")
        } else {
            format!("{stem} {number}.pdf")
        };
        let path = folder.join(name);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(mut file) => {
                let result = file.write_all(pdf).and_then(|()| file.sync_all());
                drop(file);
                if let Err(error) = result {
                    let _ = fs::remove_file(&path);
                    return Err(error);
                }
                return Ok(path);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    unreachable!()
}

fn create_snapshot_card(
    vault: &Vault,
    clip: &Clip,
    text: &str,
    pdf: &[u8],
) -> io::Result<CreatedCard> {
    let stem = clean_title(clip.title());
    let path = store_snapshot(vault, if stem.is_empty() { "Web page" } else { &stem }, pdf)?;
    let filename = path.file_name().unwrap().to_string_lossy();
    let encoded =
        percent_encoding::utf8_percent_encode(&filename, percent_encoding::NON_ALPHANUMERIC);
    let text = format!(
        "{} [Read web snapshot](/Attachments/Web%20Clips/{encoded})\n",
        text.trim_end()
    );
    let result = vault.create_card(DraftKind::Research, &text);
    let (card, text) = match result {
        Ok(created) => created,
        Err(error) => {
            remove_failed_snapshot(&path, &error)?;
            return Err(error);
        }
    };
    let attachment = format!("Attachments/Web Clips/{filename}");
    if let Err(error) = crate::reader::cite_web_snapshot(
        vault,
        &attachment,
        &clip.author,
        clip.title(),
        &clip.published,
        &clip.source,
    ) {
        vault
            .rollback_new_card(&card.id, &text)
            .map_err(|cleanup| {
                io::Error::other(format!(
                    "{error} Could not roll back the card at {}: {cleanup}",
                    card.id
                ))
            })?;
        if vault.root().join(&card.id).exists() {
            return Err(io::Error::other(format!(
                "{error} The card at {} changed during save and was preserved.",
                card.id
            )));
        }
        remove_failed_snapshot(&path, &error)?;
        return Err(error);
    }
    Ok(CreatedCard {
        card: card.into(),
        text,
    })
}

fn remove_failed_snapshot(path: &std::path::Path, error: &io::Error) -> io::Result<()> {
    fs::remove_file(path).map_err(|cleanup| {
        io::Error::other(format!(
            "{error} Could not remove the snapshot at {}: {cleanup}",
            path.display()
        ))
    })
}

#[tauri::command]
pub async fn save_web_clip(
    state: State<'_, OpenVault>,
    vault_key: String,
    text: String,
    clip: Clip,
) -> Result<CreatedCard, String> {
    let clip = clip.validate()?;
    let (clip, pdf) = tauri::async_runtime::spawn_blocking(move || {
        let snapshot = Snapshot::new(&clip)?;
        let pdf = typeset::render_web_snapshot(&snapshot)?;
        Ok::<_, String>((clip, pdf))
    })
    .await
    .map_err(|error| error.to_string())??;
    with_active_vault(state, vault_key, move |vault| {
        create_snapshot_card(vault, &clip, &text, &pdf)
    })
    .await
}

fn enqueue(app: &AppHandle, clip: Clip) -> Result<(), &'static str> {
    let captures = app.state::<Captures>();
    let mut queue = captures
        .queue
        .lock()
        .map_err(|_| "Could not open capture.")?;
    if queue.len() >= 20 {
        return Err("Finish the pending captures first.");
    }
    queue.push_back(clip);
    drop(queue);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    let _ = app.emit_to("main", "notebauer-capture-ready", ());
    Ok(())
}

#[tauri::command]
pub fn take_capture(captures: tauri::State<'_, Captures>) -> Result<Option<Clip>, String> {
    Ok(captures
        .queue
        .lock()
        .map_err(|error| error.to_string())?
        .pop_front())
}

fn token_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join("clipper-pairing"))
}

#[tauri::command]
pub fn browser_clipper_code(
    app: AppHandle,
    enable: Option<bool>,
) -> Result<Option<String>, String> {
    let file = token_file(&app)?;
    let state = app.state::<Captures>();
    let mut active = state.server.lock().map_err(|error| error.to_string())?;
    if enable == Some(false) {
        match fs::remove_file(&file) {
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
        if let Some(stop) = active.take() {
            stop.store(true, Ordering::Release);
        }
        return Ok(None);
    }
    let token = match fs::read_to_string(&file) {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound && enable != Some(true) => {
            return Ok(None)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let mut bytes = [0u8; 24];
            getrandom::fill(&mut bytes).map_err(|error| error.to_string())?;
            bytes.iter().map(|byte| format!("{byte:02x}")).collect()
        }
        Err(error) => return Err(error.to_string()),
    };
    if active.is_none() {
        let server = tiny_http::Server::http((std::net::Ipv4Addr::LOCALHOST, PORT))
            .map_err(|_| "Port 23120 is in use. Quit the other Notebauer copy and retry.")?;
        if enable == Some(true) {
            fs::create_dir_all(file.parent().unwrap()).map_err(|error| error.to_string())?;
            let mut options = fs::OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
            options
                .open(&file)
                .and_then(|mut file| file.write_all(token.as_bytes()))
                .map_err(|error| error.to_string())?;
        }
        let stop = Arc::new(AtomicBool::new(false));
        *active = Some(stop.clone());
        let code = token.clone();
        let handle = app.clone();
        std::thread::spawn(move || {
            while !stop.load(Ordering::Acquire) {
                match server.recv_timeout(Duration::from_millis(300)) {
                    Ok(Some(request)) if !stop.load(Ordering::Acquire) => {
                        serve(request, &handle, &code)
                    }
                    Ok(_) => {}
                    Err(_) => break,
                }
            }
        });
    }
    Ok(Some(token))
}

fn serve(mut request: tiny_http::Request, app: &AppHandle, code: &str) {
    let header = |name| {
        request
            .headers()
            .iter()
            .find(|header| header.field.equiv(name))
            .map(|header| header.value.as_str())
    };
    let origin = header("Origin")
        .filter(|origin| {
            origin.starts_with("chrome-extension://") || origin.starts_with("moz-extension://")
        })
        .map(str::to_owned);
    let authenticated = header("X-Notebauer-Clipper").is_some_and(|value| value == code);
    let respond = |request: tiny_http::Request, status, text: &str| {
        let mut response = tiny_http::Response::from_string(text).with_status_code(status);
        if let Some(origin) = &origin {
            for (key, value) in [
                ("Access-Control-Allow-Origin", origin.as_str()),
                ("Access-Control-Allow-Methods", "POST, OPTIONS"),
                (
                    "Access-Control-Allow-Headers",
                    "Content-Type, X-Notebauer-Clipper",
                ),
                ("Access-Control-Allow-Private-Network", "true"),
            ] {
                response.add_header(tiny_http::Header::from_bytes(key, value).unwrap());
            }
        }
        let _ = request.respond(response);
    };
    if request.url() != "/clip" {
        return respond(request, 404, "Unknown route.");
    }
    if request.method() == &tiny_http::Method::Options && origin.is_some() {
        return respond(request, 204, "");
    }
    if request.method() != &tiny_http::Method::Post
        || !authenticated
        || origin.is_none() && header("Origin").is_some()
    {
        return respond(request, 403, "Pair this extension in Notebauer Settings.");
    }
    if !request
        .body_length()
        .is_some_and(|length| length <= MAX_CLIP)
    {
        return respond(request, 413, "The clip exceeds 512 KB.");
    }
    let clip = serde_json::from_reader::<_, Clip>(request.as_reader())
        .map_err(|_| "The browser sent an invalid clip.");
    match clip
        .and_then(Clip::validate)
        .and_then(|clip| enqueue(app, clip))
    {
        Ok(()) => respond(request, 202, "Sent to Notebauer."),
        Err(error) => respond(request, 400, error),
    }
}

#[cfg(target_os = "macos")]
static MAC_APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

#[cfg(target_os = "macos")]
pub fn install_mac_status_item(app: &AppHandle) {
    unsafe extern "C" {
        fn notebauer_install_capture();
    }
    let _ = MAC_APP.set(app.clone());
    unsafe { notebauer_install_capture() };
}

#[cfg(target_os = "macos")]
#[no_mangle]
extern "C" fn notebauer_open_capture(text: *const std::ffi::c_char) {
    if let Some(app) = MAC_APP.get() {
        let text = if text.is_null() {
            String::new()
        } else {
            unsafe { std::ffi::CStr::from_ptr(text) }
                .to_string_lossy()
                .into_owned()
        };
        let _ = enqueue(
            app,
            Clip {
                text,
                ..Default::default()
            },
        );
    }
}

/// Finder's "Add to Notebauer" service: newline-separated paths, handled like a drop with no
/// point, so they move into the folder shown.
#[cfg(target_os = "macos")]
#[no_mangle]
extern "C" fn notebauer_import_files(paths: *const std::ffi::c_char) {
    if paths.is_null() {
        return;
    }
    let paths = unsafe { std::ffi::CStr::from_ptr(paths) }.to_string_lossy();
    let paths: Vec<&str> = paths.split('\n').filter(|path| !path.is_empty()).collect();
    if let Some(app) = MAC_APP.get() {
        let _ = app.emit_to(
            "main",
            "notebauer-file-drop",
            serde_json::json!({ "paths": paths, "x": -1, "y": -1, "width": 0 }),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selected_passage_and_snapshot_use_distinct_text() {
        let clip = Clip {
            title: "Article".into(),
            text: "Selected passage.".into(),
            selection: true,
            page_text: "Introduction\n\nSelected passage.\n\nOutside the selection.".into(),
            source: "https://example.com/article".into(),
            headings: vec![PageHeading {
                text: "Introduction".into(),
                level: 2,
            }],
            ..Default::default()
        }
        .validate()
        .unwrap();
        let snapshot = Snapshot::new(&clip).unwrap();
        assert_eq!(snapshot.paragraphs[0].heading, 2);
        assert_eq!(snapshot.paragraphs[2].text, "Outside the selection.");
        assert_eq!(clip.text, "Selected passage.");
        let legacy = Clip {
            page_text: String::new(),
            ..clip
        };
        assert!(Snapshot::new(&legacy).is_err());
        assert_eq!(
            Snapshot::new(&Clip {
                selection: false,
                ..legacy
            })
            .unwrap()
            .paragraphs[0]
                .text,
            "Selected passage."
        );
    }

    #[test]
    fn snapshot_link_keeps_the_source_and_never_replaces_an_existing_attachment() {
        let root =
            std::env::temp_dir().join(format!("notebauer-capture-save-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let vault = Vault::open(&root).unwrap();
        let clip = Clip {
            title: "A Book (Part 2)".into(),
            source: "https://example.com/article".into(),
            author: "Author".into(),
            published: "2026-12-02".into(),
            ..Default::default()
        };
        let text = "# A Book (Part 2)\n\nAn excerpt.[^1]\n\n[^1]: [Original](https://example.com/article).";
        for (suffix, pdf) in [("", b"first".as_slice()), (" 2", b"second".as_slice())] {
            let result = create_snapshot_card(&vault, &clip, text, pdf).unwrap();
            assert!(result.text.contains(
                "https://example.com/article). [Read web snapshot](/Attachments/Web%20Clips/"
            ));
            assert_eq!(
                fs::read(root.join(format!("Attachments/Web Clips/A Book (Part 2){suffix}.pdf")))
                    .unwrap(),
                pdf
            );
            let notes: serde_json::Value =
                serde_json::from_slice(&fs::read(root.join(".kaster-reader.json")).unwrap())
                    .unwrap();
            let id = format!("Attachments/Web Clips/A Book (Part 2){suffix}.pdf");
            assert_eq!(
                notes["pdfs"][id.as_str()]["citation"],
                serde_json::json!({
                    "author":"Author", "title":"A Book (Part 2)", "year":"2026", "url":"https://example.com/article"
                })
            );
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn failed_card_save_rolls_back_the_snapshot() {
        let root =
            std::env::temp_dir().join(format!("notebauer-capture-rollback-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::write(root.join("Research"), b"not a directory").unwrap();
        let vault = Vault::open(&root).unwrap();
        let clip = Clip {
            title: "Article".into(),
            ..Default::default()
        };
        assert!(create_snapshot_card(&vault, &clip, "# Article\n\nSource.", b"pdf").is_err());
        assert_eq!(
            fs::read_dir(root.join("Attachments/Web Clips"))
                .unwrap()
                .count(),
            0
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn failed_reader_metadata_rolls_back_the_card_and_pdf() {
        let root =
            std::env::temp_dir().join(format!("notebauer-capture-reader-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::write(root.join(".kaster-reader.json"), b"invalid Reader data").unwrap();
        let vault = Vault::open(&root).unwrap();
        let clip = Clip {
            title: "Article".into(),
            ..Default::default()
        };
        assert!(create_snapshot_card(&vault, &clip, "# Article\n\nSource.", b"pdf").is_err());
        assert_eq!(fs::read_dir(root.join("Research")).unwrap().count(), 0);
        assert_eq!(
            fs::read_dir(root.join("Attachments/Web Clips"))
                .unwrap()
                .count(),
            0
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    #[ignore = "requires the Typst executable"]
    fn renders_a_searchable_snapshot() {
        let clip = Clip {
            title: "Snapshot reference".into(),
            text: "An isolated excerpt.".into(),
            page_text: format!(
                "Beginning of the article.\n{}\nThe last line is still available.",
                "One paragraph of captured text.\n".repeat(130)
            ),
            source: "https://example.com/snapshot".into(),
            selection: true,
            ..Default::default()
        };
        let snapshot = Snapshot::new(&clip).unwrap();
        let pdf = typeset::render_web_snapshot(&snapshot).unwrap();
        assert!(pdf.starts_with(b"%PDF-"));
        if let Some(destination) = std::env::var_os("NOTEBAUER_TEST_SNAPSHOT_PDF") {
            fs::write(destination, pdf).unwrap();
        }
    }
}
