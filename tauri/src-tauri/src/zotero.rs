use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{collections::BTreeMap, io::Read, sync::LazyLock, time::Duration};

static CLIENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::AgentBuilder::new()
        .try_proxy_from_env(false)
        .redirects(0)
        .timeout_connect(Duration::from_secs(2))
        .timeout(Duration::from_secs(10))
        .build()
});

fn library_path(library: &str) -> Result<String, String> {
    match library {
        "personal" => Ok("users/0".into()),
        group if !group.is_empty() && group.bytes().all(|c| c.is_ascii_digit()) => {
            Ok(format!("groups/{group}"))
        }
        _ => Err("Choose a Zotero library.".into()),
    }
}

fn item_key(key: &str) -> Result<&str, String> {
    if !key.is_empty() && key.len() <= 32 && key.bytes().all(|c| c.is_ascii_alphanumeric()) {
        Ok(key)
    } else {
        Err("The Zotero item key is invalid.".into())
    }
}

fn citation_style(style: &str) -> Result<&str, String> {
    match style {
        "chicago-notes-bibliography" | "apa" | "modern-language-association" => Ok(style),
        _ => Err("Choose a supported Zotero citation style.".into()),
    }
}

async fn get<T: DeserializeOwned + Send + 'static>(
    path: &str,
    params: &[(&str, &str)],
) -> Result<T, String> {
    let mut url = url::Url::parse("http://127.0.0.1:23119/api/").unwrap();
    url.set_path(&format!("/api/{path}"));
    url.query_pairs_mut().extend_pairs(params.iter().copied());
    tauri::async_runtime::spawn_blocking(move || {
        let response = match CLIENT.get(url.as_str()).set("Zotero-API-Version", "3").set("Accept", "application/json").call() {
            Ok(response) if response.status() == 200 => response,
            Err(ureq::Error::Status(403, _)) => return Err("In Zotero, enable Settings → Advanced → Allow other applications on this computer to communicate with Zotero.".into()),
            Err(ureq::Error::Status(404, _)) => return Err("Zotero could not find this source.".into()),
            Err(ureq::Error::Status(code, _)) => return Err(format!("Zotero returned HTTP {code}.")),
            Ok(response) => return Err(format!("Zotero returned HTTP {}.", response.status())),
            Err(_) => return Err("Could not reach Zotero. Open the Zotero desktop app.".into()),
        };
        const LIMIT: usize = 8 * 1024 * 1024;
        let mut result = Vec::new();
        response.into_reader().take(LIMIT as u64 + 1).read_to_end(&mut result).map_err(|error| error.to_string())?;
        if result.len() > LIMIT { return Err("Zotero's response was too large. Try a narrower search.".into()); }
        serde_json::from_slice(&result).map_err(|error| format!("Zotero returned an unreadable response: {error}"))
    }).await.map_err(|error| error.to_string())?
}

#[derive(Deserialize)]
struct Group {
    id: u64,
    data: GroupData,
}

#[derive(Deserialize)]
struct GroupData {
    name: Option<String>,
}

#[derive(Deserialize)]
struct CollectionRecord {
    key: String,
    data: CollectionData,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CollectionData {
    name: String,
    parent_collection: Option<serde_json::Value>,
}

#[derive(Serialize)]
pub struct Collection {
    key: String,
    name: String,
    parent: Option<String>,
}

#[tauri::command]
pub async fn zotero_collections(library: String) -> Result<Vec<Collection>, String> {
    let path = library_path(&library)?;
    let records: Vec<CollectionRecord> =
        get(&format!("{path}/collections"), &[("sort", "title")]).await?;
    Ok(records
        .into_iter()
        .map(|record| Collection {
            key: record.key,
            name: record.data.name,
            parent: record
                .data
                .parent_collection
                .and_then(|parent| parent.as_str().map(str::to_owned)),
        })
        .collect())
}

#[derive(Serialize)]
pub struct Library {
    id: String,
    name: String,
}

#[tauri::command]
pub async fn zotero_libraries() -> Result<Vec<Library>, String> {
    let groups: Vec<Group> = get("users/0/groups", &[("limit", "100")]).await?;
    let mut groups: Vec<_> = groups
        .into_iter()
        .map(|group| Library {
            id: group.id.to_string(),
            name: group
                .data
                .name
                .filter(|name| !name.is_empty())
                .unwrap_or_else(|| format!("Group {}", group.id)),
        })
        .collect();
    groups.sort_by_cached_key(|group| group.name.to_lowercase());
    groups.insert(
        0,
        Library {
            id: "personal".into(),
            name: "My Library".into(),
        },
    );
    Ok(groups)
}

#[derive(Deserialize)]
struct Item {
    key: String,
    data: ItemData,
    #[serde(default)]
    citation: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct ItemData {
    title: String,
    date: String,
    creators: Vec<Creator>,
    parent_item: Option<String>,
    item_type: String,
    content_type: String,
    filename: String,
    link_mode: String,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Creator {
    last_name: String,
    name: String,
}

#[derive(Serialize)]
pub struct Source {
    key: String,
    title: String,
    author: String,
    date: String,
    citation: Option<String>,
    attachment: Option<String>,
    attachments: Vec<Attachment>,
    library: String,
}

#[derive(Serialize)]
struct Attachment {
    key: String,
    title: String,
}

impl Item {
    fn source(
        self,
        library: String,
        attachment: Option<String>,
        attachments: Vec<Attachment>,
    ) -> Result<Source, String> {
        item_key(&self.key)?;
        let author = self
            .data
            .creators
            .first()
            .map(|creator| {
                if creator.last_name.is_empty() {
                    &creator.name
                } else {
                    &creator.last_name
                }
            })
            .cloned()
            .unwrap_or_default();
        Ok(Source {
            key: self.key,
            title: self.data.title,
            author,
            date: self.data.date,
            citation: self.citation,
            attachment,
            attachments,
            library,
        })
    }
}

#[tauri::command]
pub async fn zotero_search(
    library: String,
    collection: Option<String>,
    query: String,
    full_text: bool,
    start: u32,
) -> Result<Vec<Source>, String> {
    let path = library_path(&library)?;
    let path = match collection {
        Some(collection) => format!("{path}/collections/{}/items/top", item_key(&collection)?),
        None => format!("{path}/items/top"),
    };
    let mode = if full_text {
        "everything"
    } else {
        "titleCreatorYear"
    };
    let start = start.to_string();
    let items: Vec<Item> = get(
        &path,
        &[
            ("q", query.trim()),
            ("qmode", mode),
            ("sort", "dateModified"),
            ("direction", "desc"),
            ("include", "data"),
            ("limit", "41"),
            ("start", &start),
            ("itemType", "-attachment"),
            ("itemType", "-note"),
            ("itemType", "-annotation"),
        ],
    )
    .await?;
    items
        .into_iter()
        .filter(|item| {
            !matches!(
                item.data.item_type.as_str(),
                "attachment" | "note" | "annotation"
            )
        })
        .map(|item| item.source(library.clone(), None, Vec::new()))
        .collect()
}

#[tauri::command]
pub async fn zotero_source(
    library: String,
    key: String,
    style: String,
    attachment_only: bool,
) -> Result<Source, String> {
    let style = citation_style(&style)?;
    let path = library_path(&library)?;
    item_key(&key)?;
    let mut attachment = attachment_only.then(|| key.clone());
    let mut key = key;
    if attachment_only {
        let file: Item = get(&format!("{path}/items/{key}"), &[("include", "data")]).await?;
        key = file
            .data
            .parent_item
            .ok_or("This Zotero attachment has no parent item.")?;
        item_key(&key)?;
    }
    let item: Item = get(
        &format!("{path}/items/{key}"),
        &[("include", "data,citation"), ("style", style)],
    )
    .await?;
    let attachments = if attachment.is_none() {
        let children: Vec<Item> = get(
            &format!("{path}/items/{key}/children"),
            &[("include", "data"), ("limit", "100")],
        )
        .await
        .unwrap_or_default();
        let attachments: Vec<_> = children
            .into_iter()
            .filter(|child| {
                child.data.item_type == "attachment"
                    && child.data.link_mode != "linked_url"
                    && matches!(
                        child.data.content_type.as_str(),
                        "application/pdf" | "application/epub+zip"
                    )
                    && item_key(&child.key).is_ok()
            })
            .map(|child| {
                let title = if child.data.filename.is_empty() {
                    child.data.title
                } else {
                    child.data.filename
                };
                Attachment {
                    key: child.key,
                    title,
                }
            })
            .collect();
        if attachments.len() == 1 {
            attachment = Some(attachments[0].key.clone());
        }
        attachments
    } else {
        Vec::new()
    };
    item.source(library, attachment, attachments)
}

#[derive(Deserialize)]
pub struct SourceKey {
    library: String,
    key: String,
}

#[derive(Deserialize, Serialize)]
pub struct BibliographyEntry {
    key: String,
    bib: String,
    #[serde(skip_deserializing)]
    library: String,
}

#[tauri::command]
pub async fn zotero_bibliography(
    sources: Vec<SourceKey>,
    style: String,
) -> Result<Vec<BibliographyEntry>, String> {
    let style = citation_style(&style)?;
    let mut libraries = BTreeMap::<String, Vec<String>>::new();
    for SourceKey { library, key } in sources {
        library_path(&library)?;
        item_key(&key)?;
        libraries.entry(library).or_default().push(key);
    }
    let mut entries = Vec::new();
    for (library, mut keys) in libraries {
        let path = library_path(&library)?;
        keys.sort_unstable();
        keys.dedup();
        for batch in keys.chunks(50) {
            let found: Vec<BibliographyEntry> = get(
                &format!("{path}/items"),
                &[
                    ("itemKey", &batch.join(",")),
                    ("include", "bib"),
                    ("style", style),
                    ("limit", "50"),
                ],
            )
            .await?;
            if let Some(key) = batch.iter().find(|key| {
                !found
                    .iter()
                    .any(|entry| entry.key == **key && !entry.bib.is_empty())
            }) {
                return Err(format!("Zotero could not format source {key}."));
            }
            entries.extend(
                found
                    .into_iter()
                    .filter(|entry| batch.contains(&entry.key))
                    .map(|entry| BibliographyEntry {
                        library: library.clone(),
                        ..entry
                    }),
            );
        }
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::BibliographyEntry;

    #[test]
    fn bibliography_accepts_zoteros_library_object() {
        let entry: BibliographyEntry = serde_json::from_str(
            r#"{
            "key":"SOURCE12","library":{"type":"user","id":0},"bib":"<div>A source.</div>"
        }"#,
        )
        .unwrap();
        assert_eq!(entry.key, "SOURCE12");
        assert_eq!(entry.bib, "<div>A source.</div>");
    }
}
