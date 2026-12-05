use notebauer_vault::{color_edit, orientation_edit, theme_edit, DraftKind, MetadataEdit, Vault};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use tauri::{Manager, State};

mod board_window;
mod boards;
mod editor_windows;
mod exports;
mod library;
mod manuscript_scroll;
mod external_links;
mod paper;
mod reader;
mod reader_windows;
mod recovery;
mod titlebar;
mod typeset;
#[cfg(target_os = "ios")]
mod typst_embedded;
mod typeset_images;
#[cfg(target_os = "ios")]
mod pdf_output_ios;
mod zotero;
mod capture;
#[cfg(target_os = "ios")]
mod vault_access_ios;
#[cfg(desktop)]
mod watch;

type OpenVault = Arc<Mutex<Option<Vault>>>;
type ExternalCard = Arc<Mutex<Option<(String, Vault, String)>>>;

async fn with_active_vault<T: Send + 'static>(
    state: State<'_, OpenVault>,
    vault_key: String,
    action: impl FnOnce(&Vault) -> std::io::Result<T> + Send + 'static,
) -> Result<T, String> {
    let active = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let guard = active.lock().map_err(|error| error.to_string())?;
        let vault = guard.as_ref().ok_or("Open a vault first.")?;
        if recovery::vault_key(vault.root()) != vault_key {
            return Err("The active vault has changed.".into());
        }
        action(vault).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Clone, Serialize)]
struct Card {
    id: String,
    title: String,
    manuscript: bool,
    kind: String,
    external: bool,
    number: Option<String>,
    uid: Option<String>,
    zettel: bool,
    theme: Option<String>,
    tags: Vec<String>,
    portrait: Option<bool>,
    order: Option<f64>,
    modified_at: Option<f64>,
    preview: String,
    color: Option<String>,
    index_subject: bool,
}

impl From<notebauer_vault::Card> for Card {
    fn from(card: notebauer_vault::Card) -> Self {
        Self {
            id: card.id,
            title: card.title,
            manuscript: card.manuscript,
            kind: card.kind,
            external: false,
            number: card.number,
            uid: card.uid,
            zettel: card.zettel,
            theme: card.theme,
            tags: card.tags,
            portrait: card.portrait,
            order: card.order,
            modified_at: card.modified_at,
            preview: card.preview,
            color: card.color,
            index_subject: card.index_subject,
        }
    }
}

#[derive(Serialize)]
struct CreatedCard {
    card: Card,
    text: String,
}

#[derive(Serialize)]
struct IndexSubject {
    id: String,
    links: Vec<IndexSubjectLink>,
}

#[derive(Serialize)]
struct IndexSubjectLink {
    label: String,
    target: Option<String>,
    number: Option<String>,
}

#[derive(Serialize)]
struct BibliographyEntry {
    text: String,
    zotero: Option<String>,
    cards: Vec<String>,
}

#[derive(Serialize)]
struct CardLinks {
    incoming: Vec<(String, String)>,
    outgoing: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    titles: Option<std::collections::HashMap<String, String>>,
}

#[derive(Serialize)]
struct EditorEdit {
    from: usize,
    to: usize,
    insert: String,
}

impl From<MetadataEdit> for EditorEdit {
    fn from(edit: MetadataEdit) -> Self {
        Self { from: edit.from, to: edit.to, insert: edit.insert }
    }
}

#[derive(Deserialize)]
#[serde(tag = "field", content = "value", rename_all = "camelCase")]
enum CardMetadataChange {
    Color(Option<String>),
    Theme(String),
    RemoveTag(String),
    Number(String),
    AutoNumber(Option<String>),
}

#[derive(Serialize)]
struct Library {
    name: String,
    path: String,
    cards: Vec<Card>,
    folders: Vec<String>,
    session: u64,
    recovery_key: String,
    recovery: Option<recovery::Draft>,
    recovery_error: Option<String>,
}

#[derive(Clone, Serialize)]
struct VaultChanges {
    session: u64,
    full: Option<Vec<Card>>,
    folders: Option<Vec<String>>,
    updated: Vec<Card>,
    removed: Vec<String>,
    boards_changed: bool,
    media_changed: bool,
    manuscript_order_changed: bool,
    error: Option<String>,
}

impl VaultChanges {
    fn refresh(session: u64) -> Self {
        Self {
            session, full: None, folders: None, updated: Vec::new(), removed: Vec::new(),
            boards_changed: true, media_changed: true, manuscript_order_changed: true, error: None,
        }
    }

    fn rescan(&mut self, vault: &Vault) -> std::io::Result<()> {
        let (cards, folders) = vault.list_with_folders()?;
        self.full = Some(cards.into_iter().map(Card::from).collect());
        self.folders = Some(folders);
        Ok(())
    }
}

fn load_vault(
    app: &tauri::AppHandle,
    path: &std::path::Path,
    app_data: Result<std::path::PathBuf, String>,
    remember: bool,
    state: &OpenVault,
    external: &ExternalCard,
) -> Result<Library, String> {
    let vault = Vault::open(path).map_err(|error| error.to_string())?;
    let mut active = state.lock().map_err(|error| error.to_string())?;
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let session = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    #[cfg(desktop)]
    let (watcher, watch_error) = match watch::start(app.clone(), vault.clone(), state, session) {
        Ok(watcher) => (Some(watcher), None),
        Err(error) => (
            None,
            Some(format!("Could not watch vault changes: {error}")),
        ),
    };
    #[cfg(mobile)]
    let watch_error = {
        let _ = app;
        None
    };
    let (cards, folders) = vault.list_with_folders().map_err(|error| error.to_string())?;
    let cards = cards.into_iter().map(Card::from).collect();
    let recovery_key = recovery::vault_key(vault.root());
    let (recovery, recovery_error) = match app_data {
        Ok(folder) => {
            let remember_error = if remember {
                recovery::remember_vault(&folder, vault.root()).err()
            } else {
                None
            };
            match recovery::read(&folder, &recovery_key) {
                Ok(draft) => (
                    draft,
                    remember_error
                        .map(|error| format!("Could not remember the last vault: {error}")),
                ),
                Err(error) => (
                    None,
                    Some(format!("Could not read the recovered draft: {error}")),
                ),
            }
        }
        Err(error) => (
            None,
            Some(format!("Vault recovery data is unavailable: {error}")),
        ),
    };
    let outside = recovery
        .as_ref()
        .filter(|draft| draft.external)
        .and_then(|draft| {
            let id = draft.id.as_ref()?;
            let path = std::path::Path::new(id);
            if !path.is_absolute() {
                return None;
            }
            Some((
                id.clone(),
                Vault::open(path.parent()?).ok()?,
                path.file_name()?.to_str()?.to_owned(),
            ))
        });
    *external.lock().map_err(|error| error.to_string())? = outside;
    let library = Library {
        name: vault.name(),
        path: vault.root().to_string_lossy().into_owned(),
        cards,
        folders,
        session,
        recovery_key,
        recovery,
        recovery_error: recovery_error.or(watch_error),
    };
    let changed_vault = active.as_ref().is_some_and(|previous| previous.root() != vault.root());
    *active = Some(vault);
    #[cfg(desktop)]
    {
        *app.state::<watch::Active>()
            .lock()
            .map_err(|error| error.to_string())? = Some(watch::Session { id: session, watcher });
    }
    drop(active);
    #[cfg(desktop)]
    board_window::desktop::close(app);
    if changed_vault {
        reader_windows::close_all(app);
    }
    Ok(library)
}

fn recovery_folder(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("recovery"))
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn checkpoint_draft(
    app: tauri::AppHandle,
    key: String,
    draft: Option<recovery::Draft>,
) -> Result<(), String> {
    let folder = recovery_folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        recovery::write(&folder, &key, draft).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn choose_vault(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
) -> Result<Option<Library>, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let recovery_folder = recovery_folder(&app);
        let dialog = app.dialog().file().set_title("Open Notebauer Vault");
        let state = Arc::clone(state.inner());
        let external = Arc::clone(external.inner());
        tauri::async_runtime::spawn_blocking(move || {
            let Some(folder) = dialog.blocking_pick_folder() else {
                return Ok::<_, String>(None);
            };
            let folder = folder.into_path().map_err(|error| error.to_string())?;
            load_vault(&app, &folder, recovery_folder, true, &state, &external).map(Some)
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(target_os = "ios")]
    {
        load_scoped_vault(app, state, external, true).await
    }
    #[cfg(all(mobile, not(target_os = "ios")))]
    {
        let _ = (app, state, external);
        Err("Vault selection is currently available on desktop.".into())
    }
}

#[tauri::command]
async fn reopen_vault(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
) -> Result<Option<Library>, String> {
    #[cfg(target_os = "ios")]
    {
        load_scoped_vault(app, state, external, false).await
    }
    #[cfg(not(target_os = "ios"))]
    {
        let folder = recovery_folder(&app)?;
        let state = Arc::clone(state.inner());
        let external = Arc::clone(external.inner());
        tauri::async_runtime::spawn_blocking(move || {
            let Some(last) = recovery::last_vault(&folder).map_err(|error| error.to_string())? else {
                return Ok(None);
            };
            load_vault(&app, &last, Ok(folder), false, &state, &external)
                .map(Some)
                .map_err(|error| format!("Could not reopen the last vault: {error}"))
        })
        .await
        .map_err(|error| error.to_string())?
    }
}

#[cfg(target_os = "ios")]
async fn load_scoped_vault(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    choose: bool,
) -> Result<Option<Library>, String> {
    let Some(access) = vault_access_ios::folder(choose).await? else { return Ok(None); };
    let state = Arc::clone(state.inner());
    let external = Arc::clone(external.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let result = load_vault(&app, access.path(), recovery_folder(&app), false, &state, &external)?;
        access.accept();
        Ok(Some(result))
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn refresh_vault(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    session: u64,
    vault_key: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let _ = vault_key;
        let state = Arc::clone(state.inner());
        tauri::async_runtime::spawn_blocking(move || {
            let active = state.lock().map_err(|error| error.to_string())?;
            let vault = active.as_ref().ok_or("Open a vault first.")?;
            let watched = app.state::<watch::Active>();
            let mut watched = watched.lock().map_err(|error| error.to_string())?;
            let watched = watched.as_mut().filter(|active| active.id == session)
                .ok_or("The active vault has changed.")?;
            watch::refresh(&app, vault, &state, watched)
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(mobile)]
    {
        use tauri::Emitter;
        let key = vault_key.ok_or("Open a vault first.")?;
        let change = with_active_vault(state, key, move |vault| {
            let mut change = VaultChanges::refresh(session);
            change.rescan(vault)?;
            Ok(change)
        }).await?;
        app.emit("vault-changed", change).map_err(|error| error.to_string())?;
        Ok(None)
    }
}

#[tauri::command]
async fn save_manuscript_copy(
    state: State<'_, OpenVault>,
    id: Option<String>,
    text: String,
) -> Result<CreatedCard, String> {
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let guard = state.lock().map_err(|error| error.to_string())?;
        let vault = guard.as_ref().ok_or("Open a vault first.")?;
        let card = vault
            .save_manuscript_copy(id.as_deref(), &text)
            .map_err(|error| error.to_string())?;
        Ok(CreatedCard {
            card: card.into(),
            text,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn card_template_defaults() -> std::collections::BTreeMap<&'static str, &'static str> {
    use notebauer_vault::CardTemplate;
    [
        ("quick", DraftKind::Quick.template()),
        ("research", DraftKind::Research.template()),
        ("zettel", DraftKind::Zettel.template()),
        ("idea", CardTemplate::Idea.markdown()),
        ("reading", CardTemplate::Reading.markdown()),
        ("index", CardTemplate::Index.markdown()),
    ].into()
}

#[tauri::command]
async fn begin_draft(
    state: State<'_, OpenVault>,
    kind: String,
    portrait: bool,
    parent: Option<String>,
    continuation: Option<bool>,
    template: Option<String>,
    timestamp: Option<String>,
) -> Result<String, String> {
    let kind = DraftKind::try_from(kind.as_str()).map_err(|error| error.to_string())?;
    let vault = state
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or("Open a vault first.")?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(template) = template {
            let template = notebauer_vault::CardTemplate::try_from(template.as_str()).map_err(|error| error.to_string())?;
            vault.begin_template(template, portrait, timestamp.as_deref())
        } else {
            vault.begin_draft_with_id(kind, portrait, parent.as_deref(), continuation.unwrap_or(false), timestamp.as_deref())
        }.map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn change_draft_type(
    state: State<'_, OpenVault>,
    kind: String,
    text: String,
    parent: Option<String>,
    timestamp: Option<String>,
) -> Result<String, String> {
    let kind = DraftKind::try_from(kind.as_str()).map_err(|error| error.to_string())?;
    let vault = state.lock().map_err(|error| error.to_string())?.clone().ok_or("Open a vault first.")?;
    tauri::async_runtime::spawn_blocking(move || {
        vault.change_card_type_with_id(kind, &text, parent.as_deref(), timestamp.as_deref()).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn index_subjects(
    state: State<'_, OpenVault>,
    vault_key: String,
    query: String,
) -> Result<Vec<IndexSubject>, String> {
    with_active_vault(state, vault_key, move |vault| {
        Ok(vault.index_subjects(&query)?.into_iter().map(|subject| IndexSubject {
            id: subject.id,
            links: subject.links.into_iter().map(|link| IndexSubjectLink {
                label: link.label, target: link.target, number: link.number,
            }).collect(),
        }).collect())
    }).await
}

#[tauri::command]
async fn read_bibliography(state: State<'_, OpenVault>, vault_key: String) -> Result<Vec<BibliographyEntry>, String> {
    with_active_vault(state, vault_key, |vault| {
        Ok(vault.bibliography()?.into_iter().map(|entry| BibliographyEntry {
            text: entry.text,
            zotero: entry.zotero,
            cards: entry.cards.into_iter().collect(),
        }).collect())
    }).await
}

#[tauri::command]
async fn find_index_subject(
    state: State<'_, OpenVault>,
    vault_key: String,
    title: String,
) -> Result<Option<String>, String> {
    with_active_vault(state, vault_key, move |vault| vault.find_index_subject(&title)).await
}

#[tauri::command]
async fn save_index_subject(
    state: State<'_, OpenVault>,
    vault_key: String,
    title: String,
    entry: Option<String>,
    subject: Option<String>,
    expected: Option<String>,
) -> Result<CreatedCard, String> {
    with_active_vault(state, vault_key, move |vault| {
        let (card, text) = vault.save_index_subject(
            &title, entry.as_deref(), subject.as_deref(), expected.as_deref(),
        )?;
        Ok(CreatedCard { card: card.into(), text })
    }).await
}

#[tauri::command]
async fn create_card(
    state: State<'_, OpenVault>,
    kind: String,
    text: String,
    vault_key: Option<String>,
    folder: Option<String>,
    parent: Option<String>,
    continuation: Option<bool>,
    proposed_number: Option<String>,
) -> Result<Option<CreatedCard>, String> {
    let kind = DraftKind::try_from(kind.as_str()).map_err(|error| error.to_string())?;
    let vault = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let guard = vault.lock().map_err(|error| error.to_string())?;
        let vault = guard.as_ref().ok_or("Open a vault first.")?;
        if vault_key.is_some_and(|key| key != recovery::vault_key(vault.root())) {
            return Err("The active vault has changed.".into());
        }
        let zettel = notebauer_vault::ZettelDraft {
            parent: parent.as_deref(),
            continuation: continuation.unwrap_or(false),
            proposed: proposed_number.as_deref(),
        };
        match vault.create_card_from_draft(kind, &text, folder.as_deref(), zettel) {
            Ok((card, text)) => Ok(Some(CreatedCard {
                card: card.into(),
                text,
            })),
            Err(error) if error.kind() == std::io::ErrorKind::InvalidInput => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn open_or_create_linked_quick_card(
    state: State<'_, OpenVault>,
    title: String,
) -> Result<Card, String> {
    let vault = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let guard = vault.lock().map_err(|error| error.to_string())?;
        let vault = guard.as_ref().ok_or("Open a vault first.")?;
        vault
            .open_or_create_linked_quick_card(&title)
            .map(Into::into)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn card_links(
    state: State<'_, OpenVault>,
    vault_key: String,
    id: String,
    include_titles: Option<bool>,
) -> Result<CardLinks, String> {
    with_active_vault(state, vault_key, move |vault| {
        let links = vault.links_for(&id)?;
        let titles = include_titles.unwrap_or(false).then(|| {
            links.incoming.iter().map(|(id, _)| id).chain(&links.outgoing)
                .filter_map(|id| {
                    let text = vault.read(id).ok()?;
                    Some((id.clone(), vault.describe(id, &text).title))
                })
                .collect()
        });
        Ok(CardLinks {
            incoming: links.incoming,
            outgoing: links.outgoing,
            titles,
        })
    })
    .await
}

#[tauri::command]
async fn card_created_at(
    state: State<'_, OpenVault>,
    vault_key: String,
    id: String,
) -> Result<Option<f64>, String> {
    with_active_vault(state, vault_key, move |vault| vault.created_at(&id)).await
}

#[tauri::command]
fn change_orientation(text: String, portrait: bool) -> Result<EditorEdit, String> {
    orientation_edit(&text, portrait).map(Into::into).map_err(|error| error.to_string())
}

#[tauri::command]
async fn card_metadata_edit(state: State<'_, OpenVault>, id: Option<String>, text: String, change: CardMetadataChange) -> Result<Option<EditorEdit>, String> {
    let edit = match change {
        CardMetadataChange::Color(value) => color_edit(&text, value.as_deref()),
        CardMetadataChange::Theme(value) => theme_edit(&text, &value),
        CardMetadataChange::RemoveTag(value) => Ok(notebauer_vault::remove_tag_edit(&text, &value)),
        CardMetadataChange::AutoNumber(timestamp) => {
            let active = Arc::clone(state.inner());
            tauri::async_runtime::spawn_blocking(move || {
                let guard = active.lock().map_err(|_| std::io::Error::other("The vault is unavailable."))?;
                let vault = guard.as_ref().ok_or_else(|| std::io::Error::other("Open a vault first."))?;
                vault.auto_number_edit(&text, timestamp.as_deref())
            }).await.map_err(|error| error.to_string())?
        }
        CardMetadataChange::Number(value) => {
            let active = Arc::clone(state.inner());
            tauri::async_runtime::spawn_blocking(move || {
                let edit = notebauer_vault::card_number_edit(&text, &value)?;
                if edit.is_some() {
                    let guard = active.lock().map_err(|_| std::io::Error::other("The vault is unavailable."))?;
                    let vault = guard.as_ref().ok_or_else(|| std::io::Error::other("Open a vault first."))?;
                    vault.check_number(value.trim(), id.as_deref())?;
                }
                Ok(edit)
            }).await.map_err(|error| error.to_string())?
        }
    };
    edit.map(|edit| edit.map(Into::into)).map_err(|error| error.to_string())
}

#[tauri::command]
async fn search_cards(
    state: State<'_, OpenVault>,
    query: String,
    manuscripts: bool,
) -> Result<Vec<String>, String> {
    let vault = state
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or("Open a vault first.")?;
    tauri::async_runtime::spawn_blocking(move || {
        vault
            .search(&query, manuscripts)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn import_text_file(
    state: State<'_, OpenVault>, vault_key: String, filename: String, text: String, folder: Option<String>,
) -> Result<Card, String> {
    with_active_vault(state, vault_key, move |vault| {
        Ok(vault.import_text(&filename, &text, folder.as_deref())?.into())
    }).await
}

#[tauri::command]
async fn open_markdown_file(
    app: tauri::AppHandle, state: State<'_, OpenVault>, external: State<'_, ExternalCard>,
) -> Result<Option<CreatedCard>, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let state = Arc::clone(state.inner());
        let external = Arc::clone(external.inner());
        return tauri::async_runtime::spawn_blocking(move || {
            let vault = state.lock().map_err(|error| error.to_string())?.clone().ok_or("Open a vault first.")?;
            let file = app.dialog().file().set_title("Open Markdown File").set_directory(vault.root())
                .add_filter("Markdown", &["md"]).blocking_pick_file();
            let Some(file) = file else { return Ok(None); };
            let file = file.into_path().map_err(|error| error.to_string())?.canonicalize().map_err(|error| error.to_string())?;
            let name = file.file_name().and_then(|name| name.to_str()).ok_or("Choose a Markdown file.")?.to_owned();
            if !name.to_ascii_lowercase().ends_with(".md") { return Err("Choose a Markdown file.".into()); }
            if let Ok(relative) = file.strip_prefix(vault.root()) {
                let id = relative.to_string_lossy().replace(std::path::MAIN_SEPARATOR, "/");
                let text = vault.read(&id).map_err(|error| error.to_string())?;
                let card = vault.describe(&id, &text);
                vault.index_document(&card, &text);
                return Ok(Some(CreatedCard { card: card.into(), text }));
            }
            let folder = Vault::open(file.parent().ok_or("Choose a Markdown file.")?).map_err(|error| error.to_string())?;
            let text = folder.read(&name).map_err(|error| error.to_string())?;
            let id = file.to_string_lossy().into_owned();
            let card = Card { id: id.clone(), external: true, ..folder.describe(&name, &text).into() };
            *external.lock().map_err(|error| error.to_string())? = Some((id, folder, name));
            Ok(Some(CreatedCard { card, text }))
        }).await.map_err(|error| error.to_string())?;
    }
    #[cfg(mobile)]
    {
        let _ = (app, state, external);
        Err("Open Markdown File is available on desktop.".into())
    }
}

#[tauri::command]
async fn read_card(
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: String,
) -> Result<String, String> {
    if let Some((_, folder, name)) = external
        .lock()
        .map_err(|error| error.to_string())?
        .as_ref()
        .filter(|(outside, _, _)| outside == &id)
    {
        return folder.read(name).map_err(|error| error.to_string());
    }
    let vault = state
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or("Open a vault first.")?;
    vault.read(&id).map_err(|error| error.to_string())
}

#[tauri::command]
async fn save_card(
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: String,
    expected: String,
    text: String,
) -> Result<CreatedCard, String> {
    let vault = Arc::clone(state.inner());
    let external = Arc::clone(external.inner());
    tauri::async_runtime::spawn_blocking(move || {
        if let Some((_, folder, name)) = external
            .lock()
            .map_err(|error| error.to_string())?
            .as_ref()
            .filter(|(outside, _, _)| outside == &id)
        {
            let text = folder
                .save(name, &expected, &text)
                .map_err(|error| error.to_string())?;
            let card = Card {
                id,
                external: true,
                ..folder.describe(name, &text).into()
            };
            return Ok(CreatedCard { card, text });
        }
        let guard = vault.lock().map_err(|error| error.to_string())?;
        let vault = guard.as_ref().ok_or("Open a vault first.")?;
        let text = vault
            .save(&id, &expected, &text)
            .map_err(|error| error.to_string())?;
        Ok(CreatedCard {
            card: vault.describe(&id, &text).into(),
            text,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn save_card_as(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: Option<String>,
    expected: String,
    text: String,
) -> Result<Option<CreatedCard>, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let state = Arc::clone(state.inner());
        let external = Arc::clone(external.inner());
        tauri::async_runtime::spawn_blocking(move || {
            let vault = state
                .lock()
                .map_err(|error| error.to_string())?
                .clone()
                .ok_or("Open a vault first.")?;
            let source = id
                .as_ref()
                .map(|id| {
                    let outside = external.lock().map_err(|error| error.to_string())?;
                    Ok::<_, String>(
                        outside
                            .as_ref()
                            .filter(|(key, _, _)| key == id)
                            .map_or_else(
                                || vault.root().join(id),
                                |(_, folder, name)| folder.root().join(name),
                            ),
                    )
                })
                .transpose()?;
            let suggestion = source
                .as_ref()
                .and_then(|source| source.file_name())
                .and_then(|name| name.to_str())
                .map(str::to_owned)
                .unwrap_or_else(|| vault.suggested_card_name(&text));
            let folder = source
                .as_ref()
                .and_then(|source| source.parent())
                .filter(|folder| folder.is_dir())
                .unwrap_or(vault.root());
            let picker = app
                .dialog()
                .file()
                .set_title("Save As")
                .set_directory(folder)
                .set_file_name(suggestion)
                .add_filter("Markdown", &["md"]);
            let Some(target) = picker.blocking_save_file() else {
                return Ok(None);
            };
            let mut target = target.into_path().map_err(|error| error.to_string())?;
            if target.extension().is_none() {
                target.set_extension("md");
            }
            let name = target
                .file_name()
                .and_then(|name| name.to_str())
                .ok_or("Choose a Markdown filename.")?
                .to_owned();
            let parent = Vault::open(target.parent().ok_or("Choose a folder.")?)
                .map_err(|error| error.to_string())?;
            let target = parent.root().join(&name);
            let original = source
                .as_ref()
                .filter(|source| {
                    **source == target
                        || source
                            .canonicalize()
                            .ok()
                            .zip(target.canonicalize().ok())
                            .is_some_and(|(source, target)| source == target)
                })
                .map(|_| expected.as_str());
            let text = vault
                .save_as(&parent, &name, original, &text)
                .map_err(|error| error.to_string())?;
            let card = if let Ok(relative) = target.strip_prefix(vault.root()) {
                let card = vault.describe(
                    &relative
                        .to_string_lossy()
                        .replace(std::path::MAIN_SEPARATOR, "/"),
                    &text,
                );
                vault.index_document(&card, &text);
                card.into()
            } else {
                let id = target.to_string_lossy().into_owned();
                let card = Card {
                    id: id.clone(),
                    external: true,
                    ..parent.describe(&name, &text).into()
                };
                *external.lock().map_err(|error| error.to_string())? = Some((id, parent, name));
                card
            };
            Ok(Some(CreatedCard { card, text }))
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(mobile)]
    {
        let _ = (app, state, external, id, expected, text);
        Err("Save As is currently available on desktop.".into())
    }
}

fn asset_root(
    state: &OpenVault,
    external: &ExternalCard,
    id: &str,
) -> Result<Option<typeset::AssetRoot>, String> {
    if let Some((_, folder, name)) = external
        .lock()
        .map_err(|error| error.to_string())?
        .as_ref()
        .filter(|(key, _, _)| key == id)
    {
        return Ok(Some(typeset::AssetRoot::indexed(folder, name)));
    }
    Ok(state
        .lock()
        .map_err(|error| error.to_string())?
        .as_ref()
        .map(|vault| typeset::AssetRoot::indexed(vault, id)))
}

#[tauri::command]
async fn preview_pdf(
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: String,
    text: String,
    portrait: bool,
    font_size: u8,
    color: bool,
    layout: Option<typeset::CardLayout>,
    document: Option<bool>,
    interactive: Option<bool>,
    native_title: Option<String>,
    manuscript_paper: Option<paper::ManuscriptPaper>,
) -> Result<tauri::ipc::Response, String> {
    let assets = asset_root(&state, &external, &id)?;
    let manuscript_paper = paper::manuscript_for(&id, manuscript_paper);
    let data = tauri::async_runtime::spawn_blocking(move || {
        typeset::render_preview(
            &text, &id, portrait, font_size, color, assets, layout.unwrap_or_default(), typeset::PreviewOptions {
                document: document.unwrap_or_default(), interactive: interactive.unwrap_or_default(), manuscript_paper,
            },
        )
    })
    .await
    .map_err(|error| error.to_string())??;
    if let Some(title) = native_title {
        #[cfg(target_os = "ios")]
        {
            pdf_output_ios::preview(&data, &title).await?;
            return Ok(tauri::ipc::Response::new(Vec::new()));
        }
        #[cfg(not(target_os = "ios"))]
        let _ = title;
    }
    Ok(tauri::ipc::Response::new(data))
}

#[tauri::command]
async fn export_pdf(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: String,
    text: String,
    portrait: bool,
    font_size: u8,
    color: bool,
    layout: Option<typeset::CardLayout>,
    document: Option<bool>,
    manuscript_paper: Option<paper::ManuscriptPaper>,
    title: Option<String>,
    share: Option<bool>,
) -> Result<bool, String> {
    let paper = paper::for_output(&app, document, &id, manuscript_paper).await;
    let assets = asset_root(&state, &external, &id)?;
    let name = title.unwrap_or_else(|| exports::title_from_id(&id).to_owned());
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        typeset::render(&text, &id, portrait, font_size, color, assets, layout.unwrap_or_default(), paper)
    }).await.map_err(|error| error.to_string())??;
    if share.unwrap_or_default() {
        #[cfg(target_os = "ios")]
        return pdf_output_ios::share(&bytes, Some(&exports::filename(&name, exports::PDF.1))).await;
        #[cfg(not(target_os = "ios"))]
        return Err("The native share sheet is available on iPhone and iPad.".into());
    }
    exports::save(&app, &name, exports::PDF, bytes).await
}

#[tauri::command]
async fn share_note(text: String, markdown_title: Option<String>) -> Result<bool, String> {
    #[cfg(target_os = "ios")]
    {
        if text.trim().is_empty() {
            return Err("Add some writing before sharing this note.".into());
        }
        let name = markdown_title.map(|title| exports::filename(&title, "md"));
        pdf_output_ios::share(text.as_bytes(), name.as_deref()).await
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (text, markdown_title);
        Err("The native share sheet is available on iPhone and iPad.".into())
    }
}

#[tauri::command]
async fn export_manuscript_file(app: tauri::AppHandle, title: String, file: exports::ExpositionFile) -> Result<bool, String> {
    let (format, bytes) = tauri::async_runtime::spawn_blocking(move || file.encode())
        .await.map_err(|error| error.to_string())??;
    exports::save(&app, &title, format, bytes).await
}

#[tauri::command]
async fn manuscript_export_image(
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: String,
    location: String,
) -> Result<Option<String>, String> {
    let assets = asset_root(&state, &external, &id)?;
    tauri::async_runtime::spawn_blocking(move || assets.and_then(|root| root.export_image(&location)))
        .await.map_err(|error| error.to_string())
}

#[tauri::command]
async fn save_pdf_beside(
    app: tauri::AppHandle,
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: String,
    text: String,
    portrait: bool,
    font_size: u8,
    color: bool,
    layout: Option<typeset::CardLayout>,
    document: Option<bool>,
    manuscript_paper: Option<paper::ManuscriptPaper>,
) -> Result<String, String> {
    let paper = paper::for_output(&app, document, &id, manuscript_paper).await;
    let assets = asset_root(&state, &external, &id)?;
    let vault = state
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or("Open a vault first.")?;
    let external = Arc::clone(external.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let path = match external.lock().map_err(|error| error.to_string())?.as_ref() {
            Some((key, folder, name)) if key == &id => folder.pdf_beside(name),
            _ => vault.pdf_beside(&id),
        }
        .map_err(|error| error.to_string())?;
        let pdf = typeset::render(
            &text, &id, portrait, font_size, color, assets, layout.unwrap_or_default(), paper,
        )?;
        typeset::save_output(&path, &pdf)?;
        Ok(path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn can_print() -> bool {
    cfg!(any(target_os = "macos", target_os = "linux", target_os = "ios"))
}

#[tauri::command]
fn request_quit(window: tauri::WebviewWindow) -> Result<(), String> {
    window.app_handle().get_webview_window("main").unwrap_or(window)
        .close().map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn desktop_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem};

    let menu = Menu::default(app)?;
    let menus = menu.items()?;
    // Tauri puts the application menu first and its standard Quit action last.
    if let Some(application) = menus.first().and_then(|menu| menu.as_submenu()) {
        let settings = MenuItem::with_id(app, "notebauer-settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
        application.insert(&settings, 1)?;
        let items = application.items()?;
        if let Some(quit) = items.last().and_then(|item| item.as_predefined_menuitem()) {
            let routed_quit = MenuItem::with_id(
                app,
                "notebauer-quit",
                quit.text()?,
                true,
                Some("CmdOrCtrl+Q"),
            )?;
            application.remove_at(items.len() - 1)?;
            application.append(&routed_quit)?;
        }
    }
    Ok(menu)
}

#[tauri::command]
async fn print_card(
    window: tauri::Window,
    state: State<'_, OpenVault>,
    external: State<'_, ExternalCard>,
    id: String,
    text: String,
    portrait: bool,
    font_size: u8,
    color: bool,
    layout: Option<typeset::CardLayout>,
    document: Option<bool>,
    manuscript_paper: Option<paper::ManuscriptPaper>,
) -> Result<bool, String> {
    #[cfg(any(target_os = "macos", target_os = "linux", target_os = "ios"))]
    {
        let paper = paper::for_output(window.app_handle(), document, &id, manuscript_paper).await;
        let assets = asset_root(&state, &external, &id)?;
        let pdf = tauri::async_runtime::spawn_blocking(move || {
            typeset::render(
                &text, &id, portrait, font_size, color, assets, layout.unwrap_or_default(), paper,
            )
        })
        .await
        .map_err(|error| error.to_string())??;
        send_to_printer(&window, pdf, color).await
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "ios")))]
    {
        let _ = (
            window, state, external, id, text, portrait, font_size, color, layout, document, manuscript_paper,
        );
        Err("Direct card printing is unavailable on this platform.".into())
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
async fn send_to_printer(window: &tauri::Window, pdf: Vec<u8>, _color: bool) -> Result<bool, String> {
    let (send, receive) = tokio::sync::oneshot::channel();
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            let outcome = print_on_main_thread(parent, &pdf);
            let _ = send.send(outcome);
        })
        .map_err(|error| error.to_string())?;
    match receive.await.map_err(|error| error.to_string())? {
        1 => Ok(true),
        0 => Ok(false),
        _ => Err("Could not prepare the print job.".into()),
    }
}

#[cfg(target_os = "ios")]
async fn send_to_printer(_window: &tauri::Window, pdf: Vec<u8>, color: bool) -> Result<bool, String> {
    pdf_output_ios::print(&pdf, color).await
}

#[derive(Serialize)]
struct BatchPrint {
    printed: usize,
    skipped: usize,
    cancelled: bool,
}

#[tauri::command]
async fn print_batch(
    window: tauri::Window,
    state: State<'_, OpenVault>,
    ids: Vec<String>,
    fallback_portrait: bool,
    font_size: u8,
    color: bool,
    layout: Option<typeset::CardLayout>,
) -> Result<BatchPrint, String> {
    #[cfg(any(target_os = "macos", target_os = "linux", target_os = "ios"))]
    {
        let vault = state
            .lock()
            .map_err(|error| error.to_string())?
            .clone()
            .ok_or("Open a vault first.")?;
        let (jobs, skipped) = tauri::async_runtime::spawn_blocking(move || {
            let mut groups = [Vec::new(), Vec::new()];
            let mut skipped = 0;
            for id in ids {
                match vault.read(&id) {
                    Ok(text) => {
                        let portrait = typeset::portrait_from(&text, fallback_portrait);
                        groups[usize::from(portrait)].push((id, text));
                    }
                    Err(_) => skipped += 1,
                }
            }
            let mut jobs = Vec::new();
            for (index, group) in groups
                .iter()
                .enumerate()
                .filter(|(_, group)| !group.is_empty())
            {
                let cards = group.iter().map(|(id, text)| {
                    (
                        id.as_str(),
                        text.as_str(),
                        Some(typeset::AssetRoot::indexed(&vault, id)),
                    )
                });
                let pdf = typeset::render_group(
                    cards, index == 1, font_size, color, layout.unwrap_or_default(),
                )?;
                jobs.push((group.len(), pdf));
            }
            if jobs.is_empty() {
                return Err("Could not read any cards in the print list.".into());
            }
            Ok::<_, String>((jobs, skipped))
        })
        .await
        .map_err(|error| error.to_string())??;
        let mut outcome = BatchPrint {
            printed: 0,
            skipped,
            cancelled: false,
        };
        for (count, pdf) in jobs {
            if !send_to_printer(&window, pdf, color).await? {
                outcome.cancelled = true;
                break;
            }
            outcome.printed += count;
        }
        Ok(outcome)
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "ios")))]
    {
        let _ = (window, state, ids, fallback_portrait, font_size, color, layout);
        Err("Direct card printing is unavailable on this platform.".into())
    }
}

#[tauri::command]
async fn print_bibliography(
    window: tauri::Window,
    entries: Vec<String>,
    portrait: bool,
    font_size: u8,
    color: bool,
    layout: typeset::CardLayout,
) -> Result<bool, String> {
    #[cfg(any(target_os = "macos", target_os = "linux", target_os = "ios"))]
    {
        if entries.is_empty() { return Ok(false); }
        let pdf = tauri::async_runtime::spawn_blocking(move || {
            let first_letter = |citation: &str| citation.chars().find(|character| character.is_alphabetic()).map(|c| c.to_uppercase().to_string()).unwrap_or_default();
            let cards: Vec<_> = entries.chunks(5).map(|chunk| {
                let title = if entries.len() <= 5 { "Bibliography".to_owned() }
                else {
                    let first = first_letter(&chunk[0]);
                    let last = first_letter(&chunk[chunk.len() - 1]);
                    if first == last { format!("Bibliography {first}") } else { format!("Bibliography {first}–{last}") }
                };
                format!("# {title}\n\n{}\n", chunk.join("\n\n"))
            }).collect();
            typeset::render_group(cards.iter().map(|text| ("Bibliography.md", text.as_str(), None)), portrait, font_size, color, layout)
        }).await.map_err(|error| error.to_string())??;
        send_to_printer(&window, pdf, color).await
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "ios")))]
    {
        let _ = (window, entries, portrait, font_size, color, layout);
        Err("Direct card printing is unavailable on this platform.".into())
    }
}

#[cfg(target_os = "macos")]
fn print_on_main_thread(_window: tauri::Window, pdf: &[u8]) -> std::ffi::c_int {
    extern "C" {
        fn notebauer_print_pdf(bytes: *const u8, length: usize) -> std::ffi::c_int;
    }
    // PDFKit copies the bytes before running the operation.
    unsafe { notebauer_print_pdf(pdf.as_ptr(), pdf.len()) }
}

#[cfg(target_os = "linux")]
fn print_on_main_thread(window: tauri::Window, pdf: &[u8]) -> std::ffi::c_int {
    use gtk::glib::translate::ToGlibPtr;
    extern "C" {
        fn notebauer_gtk_print_pdf(
            parent: *mut gtk::ffi::GtkWindow,
            bytes: *const u8,
            length: usize,
        ) -> std::ffi::c_int;
    }
    let Ok(parent) = window.gtk_window() else {
        return -1;
    };
    let pointer: *mut gtk::ffi::GtkApplicationWindow = parent.to_glib_none().0;
    // The GTK window stays alive for the synchronous operation, and Poppler owns a copy of the PDF bytes.
    unsafe { notebauer_gtk_print_pdf(pointer.cast(), pdf.as_ptr(), pdf.len()) }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(watch::Active::default())
        .manage(board_window::desktop::BoardWindow::default());
    #[cfg(target_os = "macos")]
    let builder = builder.menu(desktop_menu).on_menu_event(|app, event| {
        if event.id().as_ref() == "notebauer-quit" {
            if let Some(window) = app.get_webview_window("main") {
                let _ = request_quit(window);
            }
        }
        if event.id().as_ref() == "notebauer-settings" {
            use tauri::Emitter;
            let _ = app.emit_to("main", "notebauer-settings", ());
        }
    });
    #[cfg(target_os = "macos")]
    let builder = builder.setup(|app| {
        capture::install_mac_status_item(app.handle());
        Ok(())
    });
    builder
        .manage(capture::Captures::default())
        .manage(OpenVault::default())
        .manage(ExternalCard::default())
        .manage(reader_windows::Windows::default())
        .manage(editor_windows::Windows::default())
        .manage(editor_windows::FileSaves::default())
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                reader_windows::close_all(window.app_handle());
                #[cfg(desktop)]
                board_window::desktop::close(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            board_window::board_window_open,
            #[cfg(desktop)]
            board_window::desktop::board_window_context,
            #[cfg(desktop)]
            board_window::desktop::board_window_action,
            #[cfg(desktop)]
            board_window::desktop::board_window_answer,
            capture::browser_clipper_code,
            capture::save_web_clip,
            capture::take_capture,
            zotero::zotero_libraries,
            zotero::zotero_collections,
            zotero::zotero_search,
            zotero::zotero_source,
            zotero::zotero_bibliography,
            open_markdown_file,
            import_text_file,
            titlebar::set_title_drag_regions,
            manuscript_scroll::set_manuscript_scroll_region,
            choose_vault,
            reopen_vault,
            refresh_vault,
            checkpoint_draft,
            card_template_defaults,
            begin_draft,
            change_draft_type,
            index_subjects,
            read_bibliography,
            find_index_subject,
            save_index_subject,
            create_card,
            open_or_create_linked_quick_card,
            external_links::open_external_card_link,
            card_links,
            card_created_at,
            change_orientation,
            card_metadata_edit,
            search_cards,
            read_card,
            library::create_folder,
            library::create_manuscript_folder,
            library::read_manuscript_order,
            library::read_research_texts,
            library::save_manuscript_order,
            library::reveal_in_folder,
            library::relocate,
            library::trash_card,
            library::save_manual_order,
            boards::read_boards,
            boards::write_boards,
            reader::reader_media,
            reader::reader_entry,
            reader::reader_card_links,
            reader::reader_pdf,
            reader::reader_update,
            reader::reader_make_card,
            reader::reader_import,
            reader_windows::reader_window_open,
            reader_windows::reader_window_context,
            reader_windows::reader_window_action,
            editor_windows::editor_window_open,
            editor_windows::editor_window_prepare_file,
            editor_windows::editor_window_file_prepared,
            editor_windows::editor_window_finish_file,
            editor_windows::editor_windows_open,
            editor_windows::editor_window_focus,
            editor_windows::editor_window_context,
            editor_windows::editor_window_link,
            editor_windows::editor_window_printed,
            #[cfg(desktop)]
            editor_windows::editor_window_show_board,
            editor_windows::editor_window_return,
            editor_windows::editor_window_request_return,
            editor_windows::editor_window_returned,
            save_card,
            save_card_as,
            save_manuscript_copy,
            preview_pdf,
            export_pdf,
            export_manuscript_file,
            share_note,
            manuscript_export_image,
            save_pdf_beside,
            can_print,
            print_card,
            print_batch,
            print_bibliography,
            request_quit
        ])
        .run(tauri::generate_context!())
        .expect("could not launch Notebauer");
}
