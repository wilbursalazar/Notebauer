use crate::{recovery, with_active_vault, Card, OpenVault};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use notebauer_vault::{clean_title, DraftKind, Vault};
use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::LazyLock,
};
use tauri::State;

const COLORS: [&str; 5] = ["#ffd400", "#ff6666", "#5fb236", "#2ea8e5", "#a28ae5"];
const LINK_ESCAPE: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'(')
    .add(b')')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'[')
    .add(b'\\')
    .add(b']')
    .add(b'^')
    .add(b'`')
    .add(b'{')
    .add(b'|')
    .add(b'}');
static HYPHEN_BREAK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"-\s*\n\s*").unwrap());
static LINE_BREAK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*\n\s*").unwrap());

fn visible(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.contains(['\\', ':'])
}

fn pdf_name(name: &str) -> bool {
    visible(name) && name.to_ascii_lowercase().ends_with(".pdf")
}

fn read_file(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match path.symlink_metadata() {
        Ok(metadata) if metadata.is_file() => fs::read(path).map(Some),
        Ok(_) => Err(io::Error::other("Reader settings are not a regular file.")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn notes(path: &Path) -> io::Result<(Value, Option<Vec<u8>>)> {
    let bytes = read_file(path)?;
    let value: Value = match bytes.as_ref() {
        Some(bytes) => serde_json::from_slice(bytes)?,
        None => json!({ "pdfs": {} }),
    };
    if !value["pdfs"].is_object() {
        return Err(io::Error::other("Reader settings are invalid."));
    }
    Ok((value, bytes))
}

#[derive(Serialize)]
pub struct Media {
    path: String,
    highlights: usize,
}

fn list(folder: &Path, prefix: &str, settings: &Value, files: &mut Vec<Media>) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str().filter(|name| visible(name)) else {
            continue;
        };
        let kind = entry.file_type()?;
        let id = format!("{prefix}{name}");
        if kind.is_dir() {
            match list(&entry.path(), &format!("{id}/"), settings, files) {
                Err(error)
                    if matches!(
                        error.kind(),
                        io::ErrorKind::NotFound | io::ErrorKind::PermissionDenied
                    ) => {}
                other => other?,
            }
        } else if kind.is_file() && pdf_name(name) {
            let highlights = settings["pdfs"][&id]["highlights"]
                .as_array()
                .map_or(0, Vec::len);
            files.push(Media {
                path: id,
                highlights,
            });
        }
    }
    Ok(())
}

#[derive(Deserialize, Serialize)]
pub struct Citation {
    author: String,
    title: String,
    year: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    url: Option<String>,
}

pub(crate) fn cite_web_snapshot(
    vault: &Vault, id: &str, author: &str, title: &str, published: &str, url: &str,
) -> io::Result<()> {
    vault.pdf_path(id)?;
    let year = published.get(..4).filter(|year| year.bytes().all(|byte| byte.is_ascii_digit())).unwrap_or_default();
    let citation = Citation { author: author.into(), title: title.into(), year: year.into(), url: Some(url.into()) };
    update(vault.root(), id, Change::Citation { citation }).map(|_| ())
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Highlight {
    id: String,
    #[serde(rename = "kind")]
    highlight_kind: String,
    page_index: usize,
    page_label: String,
    text: String,
    rects: Vec<[[f64; 2]; 2]>,
    color: String,
    created: String,
    note: String,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Change {
    Citation {
        citation: Citation,
    },
    Add {
        highlight: Highlight,
    },
    Edit {
        id: String,
        note: String,
        color: String,
    },
    Remove {
        id: String,
    },
}

fn update(root: &Path, id: &str, change: Change) -> io::Result<Value> {
    let file = root.join(".kaster-reader.json");
    let (mut settings, expected) = notes(&file)?;
    let pdfs = settings["pdfs"].as_object_mut().unwrap();
    let entry = pdfs
        .entry(id)
        .or_insert_with(|| json!({ "highlights": [] }));
    if !entry.is_object() {
        return Err(io::Error::other("This PDF's Reader settings are invalid."));
    }
    match change {
        Change::Citation { citation } => entry["citation"] = serde_json::to_value(citation)?,
        other => {
            let highlights = entry["highlights"]
                .as_array_mut()
                .ok_or_else(|| io::Error::other("This PDF's highlights are invalid."))?;
            match other {
                Change::Add { highlight } => {
                    let parsed_id = highlight.id.as_bytes();
                    let valid_id = parsed_id.len() == 36
                        && parsed_id.iter().enumerate().all(|(index, byte)| {
                            if [8, 13, 18, 23].contains(&index) {
                                *byte == b'-'
                            } else {
                                byte.is_ascii_hexdigit()
                            }
                        });
                    let valid_kind = match highlight.highlight_kind.as_str() {
                        "text" => !highlight.text.trim().is_empty() && !highlight.rects.is_empty(),
                        "area" => {
                            highlight.rects.len() == 1
                                && highlight.rects[0][1].iter().all(|size| *size > 8.)
                        }
                        _ => false,
                    };
                    if !valid_id
                        || !valid_kind
                        || highlight.rects.iter().any(|rect| {
                            rect.iter().flatten().any(|value| !value.is_finite())
                                || rect[1].iter().any(|size| *size <= 0.)
                        })
                        || !COLORS.contains(&highlight.color.as_str())
                        || highlights
                            .iter()
                            .any(|item| item["id"] == highlight.id.as_str())
                    {
                        return Err(io::Error::other(
                            "Select text on a PDF page to highlight it.",
                        ));
                    }
                    highlights.push(serde_json::to_value(highlight)?);
                }
                Change::Edit { id, note, color } => {
                    if !COLORS.contains(&color.as_str()) {
                        return Err(io::Error::other("Invalid highlight color."));
                    }
                    let item = highlights
                        .iter_mut()
                        .find(|mark| mark["id"] == id.as_str())
                        .ok_or_else(|| {
                            io::Error::other("The highlight is no longer in this PDF.")
                        })?;
                    item["note"] = note.into();
                    item["color"] = color.into();
                }
                Change::Remove { id } => highlights.retain(|mark| mark["id"] != id.as_str()),
                Change::Citation { .. } => unreachable!(),
            }
        }
    }
    save_notes(&file, &settings, expected.as_deref())?;
    Ok(settings["pdfs"][id].clone())
}

fn save_notes(file: &Path, settings: &Value, expected: Option<&[u8]>) -> io::Result<()> {
    recovery::persist_before_replace(file, settings, || {
        if read_file(file)?.as_deref() != expected {
            return Err(io::Error::other(
                "Reader notes changed on disk. Reopen the PDF before editing.",
            ));
        }
        Ok(())
    })
}

fn excerpt_title(text: &str) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut count = 0;
    let title = flat
        .split_whitespace()
        .take_while(|word| {
            count += word.chars().count() + usize::from(count > 0);
            count <= 60
        })
        .collect::<Vec<_>>()
        .join(" ");
    let title = if title.is_empty() {
        flat.chars().take(60).collect()
    } else {
        title
    };
    let title = clean_title(title.trim_matches(|ch| ".,;:!?—–-\"'“”‘’()[] ".contains(ch)));
    if title.is_empty() {
        "Highlight".into()
    } else {
        title
    }
}

fn card_body(
    id: &str,
    highlight: &Value,
    citation: &Citation,
    kind: DraftKind,
    title: &str,
    figure: Option<&str>,
) -> io::Result<String> {
    let body = if let Some(name) = figure {
        let encoded = utf8_percent_encode(name, LINK_ESCAPE);
        format!("![{name}](../Attachments/{encoded})[^1]")
    } else {
        let text = highlight["text"]
            .as_str()
            .filter(|text| !text.trim().is_empty())
            .ok_or_else(|| {
                io::Error::other("The highlight needs text before it can become a card.")
            })?;
        let joined = HYPHEN_BREAK.replace_all(text, "");
        let quote = LINE_BREAK.replace_all(&joined, " ");
        format!("> {}[^1]", quote.trim())
    };
    let author = citation.author.trim();
    let book = citation.title.trim();
    let year = citation.year.trim();
    let web_url = citation.url.as_deref().and_then(|url| url::Url::parse(url).ok())
        .filter(|url| matches!(url.scheme(), "http" | "https") && url.has_host());
    let book_title = (!book.is_empty()).then(|| {
        if let Some(url) = web_url {
            let label = book.replace('\\', "\\\\").replace('[', "\\[").replace(']', "\\]");
            format!("[*{label}*](<{url}>)")
        } else {
            format!("*{book}*")
        }
    });
    let cite = [
        (!author.is_empty()).then(|| author.to_owned()),
        book_title,
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>()
    .join(", ");
    let year = if year.is_empty() {
        String::new()
    } else {
        format!(" ({year})")
    };
    let page_label = highlight["pageLabel"]
        .as_str()
        .unwrap_or_default()
        .replace('[', "\\[")
        .replace(']', "\\]");
    let page = highlight["pageIndex"]
        .as_u64()
        .and_then(|index| index.checked_add(1))
        .ok_or_else(|| io::Error::other("The highlight's page is invalid."))?;
    let encoded = utf8_percent_encode(id, LINK_ESCAPE);
    let mark = highlight["id"].as_str().unwrap_or_default();
    let footnote =
        format!("[^1]: {cite}{year}, [{page_label}](/{encoded}#page={page}&highlight={mark}).\n");
    let note = highlight["note"].as_str().unwrap_or_default().trim();
    let response = if note.is_empty() {
        "\n".into()
    } else {
        format!("{note}\n")
    };
    Ok(match kind {
        DraftKind::Research => {
            format!("# {title}\n\n## Quotation\n\n{body}\n\n## Response\n\n{response}\n{footnote}")
        }
        DraftKind::Zettel => {
            format!("# {title}\n\n{body}\n\n{response}\n## Related cards\n\n{footnote}")
        }
        _ => {
            let note = if note.is_empty() {
                String::new()
            } else {
                format!("{note}\n\n")
            };
            format!("# {title}\n\n{body}\n\n{note}{footnote}")
        }
    })
}

#[derive(Serialize)]
pub struct ReaderCard {
    card: Card,
    entry: Value,
}

fn save_figure(root: &Path, stem: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    let folder = root.join("Attachments");
    match fs::create_dir(&folder) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error),
    }
    if folder.canonicalize()? != folder || !folder.symlink_metadata()?.is_dir() {
        return Err(io::Error::other(
            "Attachments must be a folder inside the vault.",
        ));
    }
    for number in 1.. {
        let name = if number == 1 {
            format!("{stem}.png")
        } else {
            format!("{stem} {number}.png")
        };
        let path = folder.join(name);
        match fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&path)
        {
            Ok(mut file) => {
                let written = file.write_all(bytes).and_then(|()| file.sync_all());
                drop(file);
                if let Err(error) = written {
                    let _ = fs::remove_file(path);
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

fn remembered_card<'a>(entry: &'a Value, highlight: &'a Value, mark: &str) -> Option<&'a str> {
    entry["cards"][mark].as_str().or_else(|| highlight["card"].as_str())
}

fn resolve_card(vault: &Vault, remembered: Option<&str>, mark: &str) -> io::Result<Option<String>> {
    if let Some(path) = remembered.map(|path| format!("{path}.md")) {
        if vault.read(&path).is_ok() {
            return Ok(Some(path));
        }
    }
    vault.find_card_link(&format!("highlight={mark}"))
}

fn make_card(
    vault: &Vault,
    id: &str,
    mark: &str,
    kind: Option<DraftKind>,
    parent: Option<String>,
    figure_png: Option<String>,
) -> io::Result<ReaderCard> {
    vault.pdf_path(id)?;
    let file = vault.root().join(".kaster-reader.json");
    let (mut settings, expected) = notes(&file)?;
    let entry = &mut settings["pdfs"][id];
    if !entry["cards"].is_null() && !entry["cards"].is_object() {
        return Err(io::Error::other("This PDF's linked cards are invalid."));
    }
    let highlight = entry["highlights"]
        .as_array()
        .and_then(|highlights| highlights.iter().find(|item| item["id"] == mark))
        .ok_or_else(|| io::Error::other("The highlight is no longer in this PDF."))?;
    let remembered = remembered_card(entry, highlight, mark);
    let existing = resolve_card(vault, remembered, mark)?;
    if let Some(path) = existing {
        let text = vault.read(&path)?;
        let card = vault.describe(&path, &text).into();
        let stem = path.rsplit_once('.').unwrap().0;
        if remembered != Some(stem) {
            entry["cards"][mark] = stem.into();
            save_notes(&file, &settings, expected.as_deref())?;
        }
        return Ok(ReaderCard {
            card,
            entry: settings["pdfs"][id].clone(),
        });
    }
    let kind = kind.ok_or_else(|| {
        io::Error::other("The card linked to this highlight is no longer available.")
    })?;
    let area = highlight["kind"] == "area";
    if kind == DraftKind::Manuscript || (!area && highlight["kind"] != "text") {
        return Err(io::Error::other("Choose a card type for this highlight."));
    }
    let citation: Citation = serde_json::from_value(entry["citation"].clone())?;
    let page_label = highlight["pageLabel"].as_str().unwrap_or_default();
    let source_title = if citation.title.is_empty() {
        Path::new(id)
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or("PDF")
    } else {
        &citation.title
    };
    let (title, figure) = if area {
        let bytes = figure_png
            .and_then(|encoded| BASE64.decode(encoded).ok())
            .filter(|bytes| bytes.starts_with(b"\x89PNG\r\n\x1a\n"))
            .ok_or_else(|| io::Error::other("The selected figure could not be captured."))?;
        let stem = clean_title(&format!("{source_title} p{page_label} figure"));
        let path = save_figure(vault.root(), &stem, &bytes)?;
        (
            clean_title(&format!("Figure from {source_title}, {page_label}")),
            Some((path, bytes)),
        )
    } else {
        (
            excerpt_title(highlight["text"].as_str().unwrap_or_default()),
            None,
        )
    };
    let parent = if kind == DraftKind::Zettel {
        entry["zettelParent"]
            .as_str()
            .map(str::to_owned)
            .or(parent)
            .map(|value| value.trim().to_owned())
    } else {
        None
    };
    let name = figure
        .as_ref()
        .and_then(|(path, _)| path.file_name()?.to_str());
    let result = card_body(id, highlight, &citation, kind, &title, name).and_then(|body| {
        let (card, text) = vault.create_reader_card(kind, &title, &body, parent.as_deref())?;
        let entry = &mut settings["pdfs"][id];
        entry["cards"][mark] = card.id.trim_end_matches(".md").into();
        if let Some(parent) = parent {
            entry["zettelParent"] = parent.into();
        }
        if let Err(error) = save_notes(&file, &settings, expected.as_deref()) {
            let _ = vault.rollback_new_card(&card.id, &text);
            return Err(error);
        }
        Ok(ReaderCard {
            card: card.into(),
            entry: settings["pdfs"][id].clone(),
        })
    });
    if result.is_err() {
        if let Some((path, bytes)) = figure {
            if fs::read(&path).is_ok_and(|current| current == bytes) {
                let _ = fs::remove_file(path);
            }
        }
    }
    result
}

#[tauri::command]
pub async fn reader_make_card(
    state: State<'_, OpenVault>,
    vault_key: String,
    id: String,
    highlight: String,
    kind: Option<String>,
    parent: Option<String>,
    figure_png: Option<String>,
) -> Result<ReaderCard, String> {
    let kind = kind
        .as_deref()
        .map(DraftKind::try_from)
        .transpose()
        .map_err(|error| error.to_string())?;
    with_active_vault(state, vault_key, move |vault| {
        make_card(vault, &id, &highlight, kind, parent, figure_png)
    })
    .await
}

#[tauri::command]
pub async fn reader_media(
    state: State<'_, OpenVault>,
    vault_key: String,
) -> Result<Vec<Media>, String> {
    with_active_vault(state, vault_key, |vault| {
        let (settings, _) = notes(&vault.root().join(".kaster-reader.json"))?;
        let mut files = Vec::new();
        list(vault.root(), "", &settings, &mut files)?;
        Ok(files)
    })
    .await
}

#[tauri::command]
pub async fn reader_entry(
    state: State<'_, OpenVault>,
    vault_key: String,
    id: String,
) -> Result<Value, String> {
    with_active_vault(state, vault_key, move |vault| {
        vault.pdf_path(&id)?;
        let (settings, _) = notes(&vault.root().join(".kaster-reader.json"))?;
        Ok(settings["pdfs"][&id].clone())
    })
    .await
}

#[tauri::command]
pub async fn reader_card_links(
    state: State<'_, OpenVault>,
    vault_key: String,
    id: String,
) -> Result<HashMap<String, String>, String> {
    with_active_vault(state, vault_key, move |vault| {
        vault.pdf_path(&id)?;
        let (settings, _) = notes(&vault.root().join(".kaster-reader.json"))?;
        let entry = &settings["pdfs"][&id];
        let mut links = HashMap::new();
        for item in entry["highlights"].as_array().into_iter().flatten() {
            let Some(mark) = item["id"].as_str() else { continue; };
            let remembered = remembered_card(entry, item, mark);
            if let Some(path) = resolve_card(vault, remembered, mark)?
                .or_else(|| remembered.map(|path| format!("{path}.md")))
            {
                links.insert(mark.to_owned(), path);
            }
        }
        Ok(links)
    })
    .await
}

#[tauri::command]
pub async fn reader_pdf(
    state: State<'_, OpenVault>,
    vault_key: String,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    with_active_vault(state, vault_key, move |vault| {
        fs::read(vault.pdf_path(&id)?)
    })
    .await
    .map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn reader_update(
    state: State<'_, OpenVault>,
    vault_key: String,
    id: String,
    change: Change,
) -> Result<Value, String> {
    with_active_vault(state, vault_key, move |vault| {
        vault.pdf_path(&id)?;
        update(vault.root(), &id, change)
    })
    .await
}

#[cfg(desktop)]
fn copy_selected(
    vault: &notebauer_vault::Vault,
    paths: Vec<std::path::PathBuf>,
) -> io::Result<Vec<String>> {
    use std::fs::OpenOptions;
    let root = vault.root();
    let attachments = root.join("Attachments");
    let mut added = Vec::new();
    let mut existing = Vec::new();
    let result = (|| {
        for source in paths {
            let source = source.canonicalize()?;
            let Some(name) = source
                .file_name()
                .and_then(|name| name.to_str())
                .filter(|name| pdf_name(name))
            else {
                continue;
            };
            if let Ok(relative) = source.strip_prefix(root) {
                let id = relative
                    .to_string_lossy()
                    .replace(std::path::MAIN_SEPARATOR, "/");
                vault.pdf_path(&id)?;
                existing.push(id);
                continue;
            }
            match fs::create_dir(&attachments) {
                Ok(()) => {}
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
            if attachments.canonicalize()? != attachments {
                return Err(io::Error::other(
                    "Attachments must be a folder inside the vault.",
                ));
            }
            let mut source = fs::File::open(&source)?;
            if !source.metadata()?.is_file() {
                return Err(io::Error::other("Choose a regular PDF file."));
            }
            let (stem, extension) = name.rsplit_once('.').unwrap();
            for number in 1.. {
                let name = if number == 1 {
                    name.to_owned()
                } else {
                    format!("{stem} {number}.{extension}")
                };
                let path = attachments.join(&name);
                match OpenOptions::new().create_new(true).write(true).open(&path) {
                    Ok(mut target) => {
                        added.push(format!("Attachments/{name}"));
                        io::copy(&mut source, &mut target)?;
                        target.sync_all()?;
                        break;
                    }
                    Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(error) => return Err(error),
                }
            }
        }
        Ok(())
    })();
    if result.is_err() {
        for path in &added {
            let _ = fs::remove_file(root.join(path));
        }
    }
    result?;
    added.extend(existing);
    Ok(added)
}

#[tauri::command]
pub async fn reader_import(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    vault_key: String,
) -> Result<Vec<String>, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let dialog = app
            .dialog()
            .file()
            .set_title("Add PDFs")
            .add_filter("PDF", &["pdf"]);
        let paths = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_files())
            .await
            .map_err(|error| error.to_string())?;
        let Some(paths) = paths else {
            return Ok(Vec::new());
        };
        let paths = paths
            .into_iter()
            .map(|entry| entry.into_path().map_err(|error| error.to_string()))
            .collect::<Result<Vec<_>, _>>()?;
        with_active_vault(state, vault_key, move |vault| copy_selected(vault, paths)).await
    }
    #[cfg(mobile)]
    {
        let _ = (app, state, vault_key);
        Err("Adding PDFs is available on desktop.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_saved_web_highlight_cites_the_original_and_the_local_page() {
        let citation = Citation {
            author: "Researcher".into(),
            title: "An article".into(),
            year: "2026".into(),
            url: Some("https://example.com/article".into()),
        };
        let mark = json!({"id":"mark", "text":"Evidence.", "pageIndex":2, "pageLabel":"3"});
        let card = card_body("Attachments/Web Clips/Article.pdf", &mark, &citation, DraftKind::Research, "Evidence", None).unwrap();
        assert!(card.contains("[*An article*](<https://example.com/article>) (2026)"));
        assert!(card.contains("[3](/Attachments/Web%20Clips/Article.pdf#page=3&highlight=mark)"));
    }

    #[test]
    fn rolls_back_a_new_figure_when_card_creation_fails() {
        let root =
            std::env::temp_dir().join(format!("notebauer-figure-rollback-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::create_dir(root.join("Attachments")).unwrap();
        fs::write(root.join("Book.pdf"), b"fixture").unwrap();
        fs::write(root.join("Attachments/Book p12 figure.png"), b"original").unwrap();
        let state = json!({ "pdfs": { "Book.pdf": {
            "citation": { "author": "", "title": "Book", "year": "" },
            "highlights": [{ "id": "area", "kind": "area", "text": "", "pageIndex": 0, "pageLabel": "12" }]
        }}});
        let file = root.join(".kaster-reader.json");
        fs::write(&file, serde_json::to_vec(&state).unwrap()).unwrap();
        let vault = Vault::open(&root).unwrap();
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
        assert!(make_card(
            &vault,
            "Book.pdf",
            "area",
            Some(DraftKind::Zettel),
            Some("invalid parent".into()),
            Some(png.into())
        )
        .is_err());
        assert_eq!(
            fs::read(root.join("Attachments/Book p12 figure.png")).unwrap(),
            b"original"
        );
        assert!(!root.join("Attachments/Book p12 figure 2.png").exists());
        assert_eq!(notes(&file).unwrap().0, state);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reuses_renamed_highlight_card_before_the_index_refreshes() {
        let root =
            std::env::temp_dir().join(format!("notebauer-highlight-card-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let vault = Vault::open(&root).unwrap();
        let id = "Notes.pdf";
        let mark = "5204A1E1-6DBA-4EA4-AD96-49D6A51985DD";
        fs::write(root.join(id), b"fixture").unwrap();
        fs::write(root.join(".kaster-reader.json"), serde_json::to_vec(&json!({
            "pdfs": {id: {
                "citation": {"author": "Jane Doe", "title": "Notes", "year": "2026"},
                "highlights": [{"id": mark, "kind": "text", "text": "A para-\ngraph.", "pageIndex": 2, "pageLabel": "vii"}]
            }}
        })).unwrap()).unwrap();
        let created = make_card(&vault, id, mark, Some(DraftKind::Quick), None, None).unwrap();
        let moved = "Quick/Moved passage.md";
        fs::rename(root.join(&created.card.id), root.join(moved)).unwrap();
        let linked = make_card(&vault, id, mark, None, None, None).unwrap();
        assert_eq!(linked.card.id, moved);
        assert_eq!(linked.entry["cards"][mark], "Quick/Moved passage");
        let body = vault.read(moved).unwrap();
        assert!(body.contains("> A paragraph.[^1]"));
        assert!(body.contains(&format!("[vii](/Notes.pdf#page=3&highlight={mark})")));
        assert_eq!(fs::read_dir(root.join("Quick")).unwrap().count(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn saves_pdf_entry_without_rewriting_other_readers_and_lists_highlight_counts() {
        let root =
            std::env::temp_dir().join(format!("notebauer-reader-test-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::create_dir(root.join(".hidden")).unwrap();
        fs::write(root.join(".hidden/Skip.pdf"), b"fixture").unwrap();
        fs::write(root.join("Example.PDF"), b"fixture").unwrap();
        let file = root.join(".kaster-reader.json");
        let other =
            json!({ "highlights": [], "cards": {"note": "Quick/Note"}, "zettelParent": "21" });
        fs::write(
            &file,
            serde_json::to_vec(&json!({ "pdfs": { "zotero:BOOK": other } })).unwrap(),
        )
        .unwrap();
        update(
            &root,
            "Example.PDF",
            Change::Citation {
                citation: Citation {
                    author: "Author".into(),
                    title: "Example".into(),
                    year: "2026".into(),
                    url: None,
                },
            },
        )
        .unwrap();
        update(
            &root,
            "Example.PDF",
            Change::Add {
                highlight: Highlight {
                    id: "5204A1E1-6DBA-4EA4-AD96-49D6A51985DD".into(),
                    highlight_kind: "text".into(),
                    page_index: 0,
                    page_label: "i".into(),
                    text: "Passage".into(),
                    rects: vec![[[12., 20.], [60., 8.]]],
                    color: "#ffd400".into(),
                    created: "2026-11-28T00:00:00Z".into(),
                    note: String::new(),
                },
            },
        )
        .unwrap();
        let (settings, _) = notes(&file).unwrap();
        let mut media = Vec::new();
        list(&root, "", &settings, &mut media).unwrap();
        assert_eq!(media.len(), 1);
        assert_eq!(media[0].path, "Example.PDF");
        assert_eq!(media[0].highlights, 1);
        assert_eq!(settings["pdfs"]["zotero:BOOK"], other);
        fs::remove_dir_all(root).unwrap();
    }
}
