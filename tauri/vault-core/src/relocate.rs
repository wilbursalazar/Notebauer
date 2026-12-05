// Card and folder moves and renames, with links following: a port of Swift's CardMutationService
// rename / move / moveFolder (Sources/Core/CardMutations.swift), NotebauerVault.retitledFilename and
// NoteEditing.setTitle.
//
// Contract with the app:
// - The app saves affected drafts first. `expected` holds the text it last saved or read for any
//   file the operation may change; a file whose disk text differs is reported, nothing is written.
// - Every file is also checked again just before it is written (stale-file guard).
// - The result names each card's old and new id, and the new text of every file written, so open
//   editors can follow renames and refresh their baselines.
// - All or nothing: on a failure, finished steps are undone.

use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::LazyLock;

use regex::Regex;

use crate::relink::{link_mapping, rewrite_links};
use crate::{drafts, save_as, scan, visible, Card, Vault};

static DATE_ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^((?:[0-9]{12}|[0-9]{8}|[0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)").unwrap()
});
static LUHMANN_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^([0-9]+(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)").unwrap());
static DEBATE_ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^((?:AFF|DEF)-[0-9]+(?:[a-z]+[0-9]*)*(?:-(?:OB|EV|AR|RE|NT)-[0-9]+(?:[a-z]+[0-9]*)*)*)(?:[ _-]|$)").unwrap()
});
static FILENAME_POLICY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^kaster_filename:[^\r\n]*").unwrap());

/// What to move or rename. Card ids and folder paths are vault-relative.
#[derive(Debug, Clone)]
pub enum Relocation {
    /// Into another folder ("" is the vault's top).
    MoveCard { id: String, folder: String },
    /// Move a group in one transaction, including when cards become manuscripts by moving in.
    MoveCards { ids: Vec<String>, folder: String },
    /// Move chapters into an Exposition folder and save their placement with the relocation.
    MoveManuscripts {
        ids: Vec<String>,
        folder: String,
        entries: Vec<String>,
        expected_order: Option<String>,
    },
    /// New title: heading and filename change together.
    RenameCard { id: String, title: String },
    /// Change card type and file it under the new type's folder.
    ChangeCardType {
        id: String,
        kind: drafts::DraftKind,
        parent: Option<String>,
        timestamp: Option<String>,
        confirmed_destination: Option<String>,
    },
    /// Into another folder, with everything inside.
    MoveFolder { path: String, into: String },
    /// New name in the same parent folder.
    RenameFolder { path: String, name: String },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Moved {
    pub from: String,
    pub to: String,
}

pub struct Relocated {
    /// Every card that changed id (a folder move lists each card inside).
    pub moved: Vec<Moved>,
    /// The folder that moved, if any.
    pub folder: Option<Moved>,
    /// Every file written (after the move, by its new id) with its new text.
    pub updated: Vec<(String, String)>,
    /// The current card data for moved and updated cards.
    pub cards: Vec<Card>,
    /// With `dry_run`: the ids (before the move) of files that would be written or moved.
    pub affected: Vec<String>,
}

struct Plan {
    moves: Vec<Moved>,
    folder: Option<Moved>,
    manuscript_order: Option<ManuscriptPlacement>,
    /// (current id, new text, text read when planned)
    writes: Vec<(String, String, String)>,
    /// Cards that move but whose text does not change: (id, text read when planned).
    untouched: Vec<(String, String)>,
}

struct ManuscriptPlacement {
    folder: String,
    entries: Vec<String>,
    expected_order: Option<String>,
}

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message.to_owned())
}

fn stale(id: &str) -> io::Error {
    io::Error::other(format!("{id} changed on disk. Save or reopen it, then try again."))
}

fn join(folder: &str, name: &str) -> String {
    if folder.is_empty() { name.to_owned() } else { format!("{folder}/{name}") }
}

fn parent(id: &str) -> &str {
    id.rsplit_once('/').map_or("", |(parent, _)| parent)
}

fn file_name(id: &str) -> &str {
    id.rsplit('/').next().unwrap_or(id)
}

fn without_md(id: &str) -> &str {
    let suffix = id.len().saturating_sub(3);
    if id.get(suffix..).is_some_and(|end| end.eq_ignore_ascii_case(".md")) { &id[..suffix] } else { id }
}

/// Swift's NoteEditing.setTitle: replace the first `# ` heading after the front matter, or add one.
/// Text with an unterminated front matter is left alone.
pub(crate) fn set_title(title: &str, text: &str) -> String {
    let safe = title.lines().collect::<Vec<_>>().join(" ");
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    if drafts::OPENING.is_match(text) && drafts::HEADER.find(text).is_none() {
        return text.to_owned();
    }
    let bom = if text.starts_with('\u{feff}') { '\u{feff}'.len_utf8() } else { 0 };
    let body_start = drafts::HEADER.find(text).map_or(bom, |header| header.end());
    let mut offset = body_start;
    for line in text[body_start..].split_inclusive('\n') {
        let content = line.trim_end_matches(['\n', '\r']);
        if content.starts_with("# ") {
            return format!("{}# {safe}{}", &text[..offset], &text[offset + content.len()..]);
        }
        offset += line.len();
    }
    let before = if body_start > bom && !text[..body_start].ends_with('\n') { newline } else { "" };
    format!("{}{before}# {safe}{newline}{newline}{}", &text[..body_start], &text[body_start..])
}

/// Swift's "kaster_filename: explicit": the filename was chosen, so automatic renaming leaves it.
fn explicit_filename(text: &str) -> io::Result<String> {
    let mut result = text.to_owned();
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let line = "kaster_filename: explicit";
    if let Some(range) = drafts::field_range(text, &FILENAME_POLICY)? {
        let line = if range.is_empty() { format!("{line}{newline}") } else { line.to_owned() };
        result.replace_range(range, &line);
    } else {
        let bom = if text.starts_with('\u{feff}') { '\u{feff}'.len_utf8() } else { 0 };
        result.insert_str(bom, &format!("---{newline}{line}{newline}---{newline}"));
    }
    Ok(result)
}

fn capture<'a>(pattern: &Regex, name: &'a str) -> Option<&'a str> {
    pattern.captures(name)?.get(1).map(|found| found.as_str())
}

/// Swift's retitledFilename: Zettel cards with an ID use "21-3a-Title"; a filename ID is kept with
/// its separator; otherwise "Title.md".
fn retitled_filename(id: &str, text: &str, title: &str) -> Option<String> {
    let safe = drafts::clean_title(title);
    if safe.is_empty() {
        return None;
    }
    if id.split('/').next().is_some_and(|top| top.eq_ignore_ascii_case("zettel")) && id.contains('/') {
        if let Some(card_id) = save_as::card_id(text).ok().flatten() {
            let safe_id = card_id.replace(['/', ','], "-");
            return Some(format!("{safe_id}-{safe}.md"));
        }
    }
    let stem = without_md(file_name(id));
    let found = [capture(&DEBATE_ID, stem), capture(&DATE_ID, stem), capture(&LUHMANN_ID, stem)]
        .into_iter()
        .flatten()
        .max_by_key(|found| found.len());
    Some(match found {
        None => format!("{safe}.md"),
        Some(prefix) => {
            let separator = stem[prefix.len()..].chars().next().map_or(" ".to_owned(), String::from);
            format!("{prefix}{separator}{safe}.md")
        }
    })
}

/// Swift's uniqueURL: "Name.md", then "Name 2.md", "Name 3.md"… (the card itself does not count).
fn unique_name(folder: &Path, filename: &str, excluding: &Path) -> PathBuf {
    let (base, extension) = filename.rsplit_once('.').unwrap_or((filename, "md"));
    let mut candidate = folder.join(filename);
    let mut counter = 2;
    while candidate.symlink_metadata().is_ok() && !same_file(&candidate, excluding) {
        candidate = folder.join(format!("{base} {counter}.{extension}"));
        counter += 1;
    }
    candidate
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

static NEXT: AtomicUsize = AtomicUsize::new(0);

/// Replaces a file's text if it still holds `original` (temporary file, then rename).
pub(crate) fn replace_text(file: &Path, original: &str, text: &str, id: &str) -> io::Result<()> {
    if fs::read_to_string(file)? != original {
        return Err(stale(id));
    }
    let temporary = file.with_file_name(format!(".notebauer-{}-{}.tmp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    let result = (|| {
        let mut copy = OpenOptions::new().create_new(true).write(true).open(&temporary)?;
        copy.set_permissions(fs::metadata(file)?.permissions())?;
        copy.write_all(text.as_bytes())?;
        copy.sync_all()?;
        drop(copy);
        if fs::read_to_string(file)? != original {
            return Err(stale(id));
        }
        fs::rename(&temporary, file)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// Renames without replacing an existing item (a case-only rename of the same file is allowed).
fn move_item(from: &Path, to: &Path) -> io::Result<()> {
    if to.symlink_metadata().is_ok() && !same_file(from, to) {
        return Err(io::Error::new(io::ErrorKind::AlreadyExists, format!("{} already exists there.", to.file_name().and_then(|n| n.to_str()).unwrap_or("An item"))));
    }
    fs::rename(from, to)
}

impl Vault {
    fn move_destination(&self, folder: &str) -> io::Result<PathBuf> {
        match self.folder_path(folder) {
            Ok(path) => Ok(path),
            Err(error) if error.kind() == io::ErrorKind::NotFound &&
                folder.eq_ignore_ascii_case(drafts::DraftKind::Manuscript.folder()) => Ok(self.0.join(folder)),
            Err(_) => Err(invalid("Choose a folder in this vault.")),
        }
    }

    fn plan_card_moves(&self, ids: &[String], folder: &str) -> io::Result<Vec<Moved>> {
        let destination = self.move_destination(folder)?;
        let mut sources = HashSet::new();
        let mut names = HashSet::new();
        let mut moves = Vec::new();
        for id in ids.iter().filter(|id| sources.insert(*id)) {
            let source = self.card_path(id)?;
            let name = file_name(id);
            let to = join(folder, name);
            if to == *id { continue; }
            let target = destination.join(name);
            if !names.insert(crate::search::folded(name)) || (target.symlink_metadata().is_ok() && !same_file(&target, &source)) {
                let label = if folder.is_empty() { "the vault" } else { folder };
                return Err(invalid(&format!("{name} already exists in {label} or in the selection.")));
            }
            moves.push(Moved { from: id.clone(), to });
        }
        Ok(moves)
    }

    fn plan(&self, request: &Relocation) -> io::Result<Plan> {
        let mut texts: HashMap<String, String> = HashMap::new();
        scan(&self.0, "", &mut |id, text, _| { texts.insert(id, text.to_owned()); }, &mut |_| {})?;
        let read = |id: &str| texts.get(id).cloned().map_or_else(|| self.read(id), Ok);
        let mut moves = Vec::new();
        let mut folder = None;
        let mut manuscript_order = None;
        let mut renamed_text: Option<(String, String)> = None;
        match request {
            Relocation::MoveCard { id, folder } => moves = self.plan_card_moves(std::slice::from_ref(id), folder)?,
            Relocation::MoveCards { ids, folder } => moves = self.plan_card_moves(ids, folder)?,
            Relocation::MoveManuscripts { ids, folder, entries, expected_order } => {
                if !super::is_manuscript_folder(folder) || ids.iter().any(|id| !super::is_manuscript(id)) {
                    return Err(invalid("Choose manuscripts and a destination in Exposition."));
                }
                if self.manuscript_order(folder)?.as_ref() != expected_order.as_ref() {
                    return Err(crate::manuscript_order::stale_order());
                }
                moves = self.plan_card_moves(ids, folder)?;
                if moves.is_empty() || moves.iter().any(|entry| !entries.iter().any(|name| name == file_name(&entry.to))) {
                    return Err(invalid("Choose a position for each manuscript in the destination folder."));
                }
                manuscript_order = Some(ManuscriptPlacement {
                    folder: folder.clone(),
                    entries: entries.clone(),
                    expected_order: expected_order.clone(),
                });
            }
            Relocation::RenameCard { id, title } => {
                let source = self.card_path(id)?;
                let target = if super::is_manuscript(id) {
                    let name = drafts::clean_title(without_md(title.trim()));
                    if name.is_empty() { return Err(invalid("Enter a manuscript filename.")); }
                    let target = source.with_file_name(format!("{name}.md"));
                    if target.symlink_metadata().is_ok() && !same_file(&target, &source) {
                        return Err(io::Error::new(io::ErrorKind::AlreadyExists, "A manuscript with that name already exists."));
                    }
                    target
                } else {
                    let text = read(id)?;
                    let filename = retitled_filename(id, &text, title.trim()).ok_or_else(|| invalid("Enter a title."))?;
                    renamed_text = Some((id.clone(), explicit_filename(&set_title(title.trim(), &text))?));
                    unique_name(source.parent().unwrap_or(&self.0), &filename, &source)
                };
                let new_name = target.file_name().and_then(|name| name.to_str()).ok_or_else(|| invalid("Invalid title."))?;
                let to = join(parent(id), new_name);
                if to != *id {
                    moves.push(Moved { from: id.clone(), to });
                }
            }
            Relocation::ChangeCardType { id, kind, parent, timestamp, confirmed_destination } => {
                let source = self.card_path(id)?;
                let text = read(id)?;
                let card = self.describe(id, &text);
                if card.manuscript || *kind == drafts::DraftKind::Manuscript {
                    return Err(invalid("Choose a card type for a Markdown card."));
                }
                let mut new_text = self.change_card_type_with_id(*kind, &text, parent.as_deref(), timestamp.as_deref())?;
                let body = &text[drafts::HEADER.find(&text).map_or(0, |header| header.end())..];
                let heading = body.lines().find_map(|line| {
                    line.trim_start_matches('\u{feff}').strip_prefix("# ").map(str::trim)
                }).filter(|title| !title.is_empty());
                let stem = without_md(file_name(id));
                let title = heading.or_else(|| drafts::authored_title(&text, false)).unwrap_or_else(|| {
                    let prefix = card.number.as_deref().unwrap_or("").replace(['/', ','], "-");
                    if !prefix.is_empty() && stem.get(..prefix.len()).is_some_and(|p| p.eq_ignore_ascii_case(&prefix)) {
                        let rest = stem[prefix.len()..].trim_matches([' ', '_', '-']);
                        if !rest.is_empty() {
                            return rest;
                        }
                    }
                    stem
                });
                if heading.is_none() {
                    new_text = set_title(title, &new_text);
                }
                let title = drafts::clean_title(title);
                if title.is_empty() {
                    return Err(invalid("Enter a title."));
                }
                let filename = if *kind == drafts::DraftKind::Zettel {
                    let number = save_as::card_id(&new_text)?.ok_or_else(|| invalid("The card needs an ID."))?;
                    self.check_number(&number, Some(id))?;
                    let stem = drafts::clean_title(&number.replace(['/', ','], "-"));
                    format!("{stem}-{title}.md")
                } else {
                    format!("{title}.md")
                };
                let directory = kind.folder();
                let folder_path = match self.folder_path(directory) {
                    Ok(path) => path,
                    Err(error) if error.kind() == io::ErrorKind::NotFound => self.0.join(directory),
                    Err(error) => return Err(error),
                };
                let target = unique_name(&folder_path, &filename, &source);
                let name = target.file_name().and_then(|name| name.to_str()).ok_or_else(|| invalid("Invalid title."))?;
                let to = join(directory, name);
                if confirmed_destination.as_ref().is_some_and(|confirmed| confirmed != &to) {
                    return Err(io::Error::other("The destination changed. Review the new location and try again."));
                }
                if to != *id {
                    moves.push(Moved { from: id.clone(), to });
                }
                renamed_text = Some((id.clone(), new_text));
            }
            Relocation::MoveFolder { path, into } => {
                let name = file_name(path).to_owned();
                folder = Some(self.plan_folder(path, &join(into, &name), into)?);
            }
            Relocation::RenameFolder { path, name } => {
                let name = drafts::clean_title(name).trim().to_owned();
                if name.is_empty() || !visible(&name) {
                    return Err(invalid("Enter a folder name."));
                }
                let into = parent(path).to_owned();
                folder = Some(self.plan_folder(path, &join(&into, &name), &into)?);
            }
        }
        if let Some(Moved { from, to }) = &folder {
            let prefix = format!("{from}/");
            let mut inside: Vec<_> = texts.keys().filter(|id| id.starts_with(&prefix)).cloned().collect();
            inside.sort();
            moves.extend(inside.into_iter().map(|id| Moved { to: format!("{to}/{}", &id[prefix.len()..]), from: id }));
        }
        let paths: Vec<String> = texts.keys().map(|id| without_md(id).to_owned()).collect();
        let link_moves: Vec<(String, String)> = moves.iter().map(|m| (without_md(&m.from).to_owned(), without_md(&m.to).to_owned())).collect();
        let mapping = link_mapping(&paths, &link_moves);
        let destinations: HashMap<&str, &str> = moves.iter().map(|entry| (entry.from.as_str(), entry.to.as_str())).collect();
        let mut writes = Vec::new();
        let mut ids: Vec<&String> = texts.keys().collect();
        ids.sort();
        for id in ids {
            let original = &texts[id];
            let mut base = match &renamed_text {
                Some((renamed, text)) if renamed == id => text.clone(),
                _ => original.clone(),
            };
            if let Some(destination) = destinations.get(id.as_str()) {
                if super::folder_card_kind(destination).is_none() && !super::is_manuscript(destination) {
                    let kind = self.describe(id, original).kind;
                    if matches!(kind.as_str(), "research" | "bibliography") &&
                        self.describe(destination, &base).kind != kind {
                        drafts::preserve_card_type(&mut base, &kind)?;
                    }
                }
            }
            let updated = rewrite_links(&base, &mapping).unwrap_or(base);
            if updated != *original {
                writes.push((id.clone(), updated, original.clone()));
            }
        }
        let written: std::collections::HashSet<&str> = writes.iter().map(|(id, _, _)| id.as_str()).collect();
        let untouched = moves.iter().filter(|m| !written.contains(m.from.as_str()))
            .map(|m| Ok((m.from.clone(), read(&m.from)?)))
            .collect::<io::Result<Vec<_>>>()?;
        Ok(Plan { moves, folder, manuscript_order, writes, untouched })
    }

    fn plan_folder(&self, path: &str, to: &str, into: &str) -> io::Result<Moved> {
        if path.is_empty() {
            return Err(invalid("The vault itself cannot be moved."));
        }
        let root = drafts::DraftKind::Manuscript.folder();
        if root.eq_ignore_ascii_case(path) || root.to_ascii_lowercase().starts_with(&format!("{}/", path.to_ascii_lowercase())) {
            return Err(invalid("The Exposition workspace folder stays in place."));
        }
        let source = self.folder_path(path).map_err(|_| invalid("That folder is no longer in the vault."))?;
        let destination_parent = self.move_destination(into)?;
        if into == path || into.starts_with(&format!("{path}/")) {
            return Err(invalid("A folder cannot move inside itself."));
        }
        let target = destination_parent.join(file_name(to));
        if target.symlink_metadata().is_ok() && !same_file(&target, &source) {
            return Err(invalid(&format!("A folder named {} already exists there.", file_name(to))));
        }
        Ok(Moved { from: path.to_owned(), to: to.to_owned() })
    }

    /// Moves or renames a card or folder, rewriting links that point at what moved.
    /// `expected`: the text the app holds for files it has open (id → text). With `dry_run`, only
    /// works out what would change (`affected`, `moved`) and writes nothing.
    pub fn relocate(&self, request: &Relocation, expected: &HashMap<String, String>, dry_run: bool, prepared_ids: Option<&[String]>) -> io::Result<Relocated> {
        self.relocate_with(request, expected, dry_run, prepared_ids, |_, _| Ok(()))
    }

    /// Commits associated vault metadata while file and link edits can still be rolled back.
    pub fn relocate_with(&self, request: &Relocation, expected: &HashMap<String, String>, dry_run: bool,
        prepared_ids: Option<&[String]>, commit: impl FnOnce(&[Moved], Option<&Moved>) -> io::Result<()>,
    ) -> io::Result<Relocated> {
        let plan = self.plan(request)?;
        for (id, _, original) in &plan.writes {
            if expected.get(id).is_some_and(|text| text != original) {
                return Err(stale(id));
            }
        }
        for (id, original) in &plan.untouched {
            if expected.get(id).is_some_and(|text| text != original) {
                return Err(stale(id));
            }
        }
        let mut affected: Vec<String> = plan.writes.iter().map(|(id, _, _)| id.clone())
            .chain(plan.untouched.iter().map(|(id, _)| id.clone())).collect();
        affected.sort();
        affected.dedup();
        if let Some(prepared_ids) = prepared_ids {
            let prepared: std::collections::HashSet<_> = prepared_ids.iter().collect();
            if affected.iter().any(|id| !prepared.contains(id)) {
                return Err(io::Error::other("More cards would change than the workspace prepared. Try the file action again."));
            }
        }
        if dry_run {
            return Ok(Relocated { moved: plan.moves, folder: plan.folder, updated: Vec::new(), cards: Vec::new(), affected });
        }
        // Moved cards whose text did not change must still be what was planned.
        for (id, original) in &plan.untouched {
            if self.read(id)? != *original {
                return Err(stale(id));
            }
        }
        self.apply(&plan, commit)?;
        let new_id = |id: &str| plan.moves.iter().find(|m| m.from == id).map_or_else(|| id.to_owned(), |m| m.to.clone());
        for Moved { from, .. } in &plan.moves {
            self.refresh_card(from)?;
        }
        let mut cards = Vec::new();
        let mut updated = Vec::new();
        for (id, text, _) in &plan.writes {
            updated.push((new_id(id), text.clone()));
        }
        updated.sort();
        let mut refreshed: Vec<String> = plan.moves.iter().map(|m| m.to.clone()).chain(updated.iter().map(|(id, _)| id.clone())).collect();
        refreshed.sort();
        refreshed.dedup();
        for id in refreshed {
            if let Some(card) = self.refresh_card(&id)? {
                cards.push(card);
            }
        }
        Ok(Relocated { moved: plan.moves, folder: plan.folder, updated, cards, affected })
    }

    /// Where a card to be moved to the Trash is, after checking it still holds `expected` (the
    /// text the app last saved). The app moves the file to the system Trash, then calls
    /// `forget_card`. Swift asks first and refuses when the open card's edits could not be saved.
    pub fn trash_target(&self, id: &str, expected: Option<&str>) -> io::Result<PathBuf> {
        let file = self.card_path(id)?;
        if expected.is_some_and(|text| fs::read_to_string(&file).map_or(true, |disk| disk != text)) {
            return Err(stale(id));
        }
        Ok(file)
    }

    /// Drops a card that is gone from disk (moved to the Trash) from the search index.
    pub fn forget_card(&self, id: &str) -> io::Result<()> {
        self.refresh_card(id).map(|_| ())
    }

    /// Writes, then moves; on any failure, undoes what was done (moves back, texts restored).
    fn apply(&self, plan: &Plan, commit: impl FnOnce(&[Moved], Option<&Moved>) -> io::Result<()>) -> io::Result<()> {
        self.check_root()?;
        let order_changes = plan.folder.as_ref().into_iter().chain(&plan.moves)
            .map(|entry| self.manuscript_order_rename(entry)).collect::<io::Result<Vec<_>>>()?;
        let mut written: Vec<(PathBuf, String, String)> = Vec::new();
        let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
        let mut made = Vec::new();
        let mut placed_order = None;
        let result = (|| -> io::Result<()> {
            for (id, text, original) in &plan.writes {
                let file = self.card_path(id)?;
                replace_text(&file, original, text, id)?;
                written.push((file, original.clone(), text.clone()));
            }
            let steps: Vec<(PathBuf, PathBuf)> = match &plan.folder {
                Some(Moved { from, to }) => vec![(self.folder_path(from)?, self.0.join(to))],
                None => plan.moves.iter().map(|m| Ok((self.card_path(&m.from)?, self.0.join(&m.to)))).collect::<io::Result<_>>()?,
            };
            for (from, to) in steps {
                let relative = to.strip_prefix(&self.0).expect("vault-relative destination");
                let path = relative.to_str().ok_or_else(|| invalid("Invalid destination."))?;
                let path = path.replace(std::path::MAIN_SEPARATOR, "/");
                let destination = parent(&path);
                if let Err(error) = self.folder_path(destination) {
                    if error.kind() != io::ErrorKind::NotFound { return Err(error); }
                    let mut outer = "";
                    for end in destination.match_indices('/').map(|(end, _)| end).chain(std::iter::once(destination.len())) {
                        let prefix = &destination[..end];
                        if let Err(error) = self.folder_path(prefix) {
                            if error.kind() != io::ErrorKind::NotFound { return Err(error); }
                            let dir = self.folder_path(outer)?.join(file_name(prefix));
                            fs::create_dir(&dir)?;
                            made.push(dir);
                        }
                        outer = prefix;
                    }
                }
                move_item(&from, &to)?;
                moved.push((from, to));
            }
            for (file, original, text) in order_changes.into_iter().flatten() {
                replace_text(&file, &original, &text, "The manuscript order")?;
                written.push((file, original, text));
            }
            if let Some(order) = &plan.manuscript_order {
                let text = self.save_manuscript_order(&order.folder, &order.entries, order.expected_order.as_deref())?;
                placed_order = Some((order, text));
            }
            commit(&plan.moves, plan.folder.as_ref())
        })();
        if result.is_err() {
            if let Some((order, text)) = placed_order {
                let _ = self.restore_manuscript_order(&order.folder, order.expected_order.as_deref(), &text);
            }
            for (from, to) in moved.iter().rev() {
                let _ = fs::rename(to, from);
            }
            for folder in made.into_iter().rev() {
                let _ = fs::remove_dir(folder);
            }
            for (file, original, text) in written.iter().rev() {
                let _ = replace_text(file, text, original, "");
            }
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture(PathBuf, Vault);
    impl Drop for Fixture {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    fn vault(name: &str, files: &[(&str, &str)]) -> Fixture {
        let root = std::env::temp_dir().join(format!("notebauer-relocate-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for (path, text) in files {
            let file = root.join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text).unwrap();
        }
        fs::create_dir_all(root.join("Empty")).unwrap();
        let vault = Vault::open(&root).unwrap();
        Fixture(root.canonicalize().unwrap(), vault)
    }

    fn none() -> HashMap<String, String> { HashMap::new() }

    #[test]
    fn organizes_manuscripts_inside_exposition_without_retitling_the_text() {
        let first = "Workspaces/Exposition/Original.md";
        let text = "# A chapter heading\n\nWriting.\n";
        let fixture = vault("manuscript-organization", &[(first, text), ("Quick/Card.md", "[[Workspaces/Exposition/Original]]")]);
        let vault = &fixture.1;
        let folder = vault.create_manuscript_folder("Workspaces/Exposition", "Book").unwrap();
        let draft = vault.create_card_in(drafts::DraftKind::Manuscript, "# Another chapter\n", Some(&folder)).unwrap().0;
        assert_eq!(draft.id, "Workspaces/Exposition/Book/Another chapter.md");
        assert!(vault.create_card_in(drafts::DraftKind::Quick, "# Note", Some(&folder)).is_err());
        let root = "Workspaces/Exposition";
        let order = vault.save_manuscript_order(root, &["Original.md".into(), "Book".into()], None).unwrap();
        assert_eq!(order, "Original.md\nBook\n");
        assert!(vault.save_manuscript_order(root, &["Book".into(), "Original.md".into()], None).is_err());
        let renamed = Relocation::RenameCard { id: first.into(), title: "Working draft 📘".into() };
        let renamed = vault.relocate(&renamed, &none(), false, None).unwrap().moved.remove(0).to;
        assert_eq!(vault.manuscript_order(root).unwrap().as_deref(), Some("Working draft 📘.md\nBook\n"));
        assert_eq!(vault.read(&renamed).unwrap(), text);
        let moved = Relocation::MoveCard { id: renamed, folder };
        let moved = vault.relocate(&moved, &none(), false, None).unwrap().moved.remove(0).to;
        assert_eq!(vault.read(&moved).unwrap(), text);
        assert_eq!(vault.read("Quick/Card.md").unwrap(), "[[Workspaces/Exposition/Book/Working draft 📘]]");
    }

    #[test]
    fn manuscript_relocation_rolls_back_when_associated_metadata_cannot_commit() {
        let original = "Workspaces/Exposition/Original.md";
        let link = "[[Workspaces/Exposition/Original]]";
        let fixture = vault("manuscript-metadata-rollback", &[(original, "# Chapter"), ("Quick/Link.md", link)]);
        let order = "Original.md\n";
        fs::write(fixture.0.join("Workspaces/Exposition/.kaster-order"), order).unwrap();
        let rename = Relocation::RenameCard { id: original.into(), title: "Renamed".into() };
        let result = fixture.1.relocate_with(&rename, &none(), false, None, |moves, _| {
            assert_eq!(moves[0].to, "Workspaces/Exposition/Renamed.md");
            Err(io::Error::other("Boards changed on disk."))
        });
        assert!(result.is_err());
        assert_eq!(fixture.1.manuscript_order("Workspaces/Exposition").unwrap().as_deref(), Some(order));
        assert_eq!(fixture.1.read(original).unwrap(), "# Chapter");
        assert_eq!(fixture.1.read("Quick/Link.md").unwrap(), link);
        assert!(fixture.1.read("Workspaces/Exposition/Renamed.md").is_err());
    }

    #[test]
    fn moves_a_chapter_between_folders_at_the_requested_position() {
        let source = "Workspaces/Exposition/Source/New.md";
        let folder = "Workspaces/Exposition/Book";
        let destination = "Workspaces/Exposition/Book/New.md";
        let link = "[[Workspaces/Exposition/Source/New#Chapter]]";
        let text = "# Chapter\n\nA citation.[^1]\n\n[^1]: Source.\n";
        let fixture = vault("place-chapter", &[
            (source, text),
            ("Workspaces/Exposition/Book/Opening.md", "# Opening"),
            ("Workspaces/Exposition/Book/Final.md", "# Final"),
            ("Quick/Link.md", link),
        ]);
        let vault = &fixture.1;
        let request = Relocation::MoveManuscripts {
            ids: vec![source.into()],
            folder: folder.into(),
            entries: ["Opening.md", "New.md", "Final.md"].map(str::to_owned).to_vec(),
            expected_order: None,
        };
        let dry_run = vault.relocate(&request, &none(), true, None).unwrap();
        assert_eq!(vault.manuscript_order(folder).unwrap(), None);
        let result = vault.relocate(&request, &none(), false, Some(&dry_run.affected)).unwrap();
        assert_eq!(result.moved[0].to, destination);
        assert_eq!(vault.manuscript_order(folder).unwrap().as_deref(), Some("Opening.md\nNew.md\nFinal.md\n"));
        assert_eq!(vault.read(destination).unwrap(), text);
        assert_eq!(vault.read("Quick/Link.md").unwrap(), "[[Workspaces/Exposition/Book/New#Chapter]]");
        assert!(vault.read(source).is_err());

        let empty = vault.create_manuscript_folder("Workspaces/Exposition", "Empty").unwrap();
        let placement = Relocation::MoveManuscripts {
            ids: vec![destination.into()],
            folder: empty.clone(),
            entries: vec!["New.md".into()],
            expected_order: None,
        };
        let result = vault.relocate(&placement, &none(), false, None).unwrap();
        assert_eq!(vault.read(&result.moved[0].to).unwrap(), text);
        assert_eq!(vault.manuscript_order(&empty).unwrap().as_deref(), Some("New.md\n"));
    }

    #[test]
    fn chapter_placement_preserves_the_destination_order_on_conflict_or_rollback() {
        let source = "Workspaces/Exposition/Source/Chapter.md";
        let folder = "Workspaces/Exposition/Book";
        let destination = "Workspaces/Exposition/Book/Chapter.md";
        let order_path = "Workspaces/Exposition/Book/.kaster-order";
        let fixture = vault("place-chapter-conflict", &[
            (source, "# Chapter"),
            ("Workspaces/Exposition/Book/Final.md", "# Final"),
            ("Quick/Link.md", "[[Workspaces/Exposition/Source/Chapter]]"),
        ]);
        let vault = &fixture.1;
        let request = |expected_order| Relocation::MoveManuscripts {
            ids: vec![source.into()],
            folder: folder.into(),
            entries: vec!["Chapter.md".into(), "Final.md".into()],
            expected_order,
        };
        let fail_after_order = |_: &[Moved], _: Option<&Moved>| {
            assert_eq!(vault.manuscript_order(folder).unwrap().as_deref(), Some("Chapter.md\nFinal.md\n"));
            Err(io::Error::other("Boards changed on disk."))
        };
        assert!(vault.relocate_with(&request(None), &none(), false, None, fail_after_order).is_err());
        assert_eq!(vault.manuscript_order(folder).unwrap(), None);
        fs::write(fixture.0.join(order_path), "Final.md\n").unwrap();
        let stale = vault.relocate(&request(None), &none(), false, None).err().unwrap();
        assert!(stale.to_string().contains("manuscript order changed"));
        let existing_order = request(Some("Final.md\n".into()));
        assert!(vault.relocate_with(&existing_order, &none(), false, None, fail_after_order).is_err());
        assert_eq!(vault.manuscript_order(folder).unwrap().as_deref(), Some("Final.md\n"));
        assert_eq!(vault.read(source).unwrap(), "# Chapter");
        assert_eq!(vault.read("Quick/Link.md").unwrap(), "[[Workspaces/Exposition/Source/Chapter]]");
        assert!(vault.read(destination).is_err());

        fs::write(fixture.0.join(destination), "# Existing chapter").unwrap();
        assert!(vault.relocate(&existing_order, &none(), false, None).is_err());
        assert_eq!(vault.read(destination).unwrap(), "# Existing chapter");
        assert_eq!(vault.read(source).unwrap(), "# Chapter");
        assert_eq!(vault.manuscript_order(folder).unwrap().as_deref(), Some("Final.md\n"));
    }

    #[test]
    fn manuscript_conversion_rejects_a_stale_saved_editor_baseline() {
        let source = "Research/Draft.md";
        let folder = "Workspaces/Exposition";
        let destination = "Workspaces/Exposition/Draft.md";
        let link = "Quick/Link.md";
        let original = "# Draft\n";
        let edited = "# Draft\n\nA new citation.[^1]\n\n[^1]: Source.\n";
        let external = "# Draft\n\nAn external revision.\n";
        let fixture = vault("convert-editor-conflict", &[(source, original), (link, "[[Research/Draft]]")]);
        let vault = &fixture.1;
        let request = Relocation::MoveCards { ids: vec![source.into()], folder: folder.into() };
        let plan = vault.relocate(&request, &none(), true, None).unwrap();
        let baseline = vault.save(source, original, edited).unwrap();
        fs::write(fixture.0.join(source), external).unwrap();

        assert!(vault.save(source, &baseline, edited).unwrap_err().to_string().contains("changed on disk"));
        let expected = HashMap::from([(source.into(), baseline.clone())]);
        let error = vault.relocate(&request, &expected, false, Some(&plan.affected)).err().unwrap();
        assert!(error.to_string().contains("Research/Draft.md changed on disk"));
        assert_eq!(vault.read(source).unwrap(), external);
        assert_eq!(vault.read(link).unwrap(), "[[Research/Draft]]");
        assert!(!fixture.0.join(folder).exists());

        fs::write(fixture.0.join(source), baseline).unwrap();
        vault.relocate(&request, &expected, false, Some(&plan.affected)).unwrap();
        assert_eq!(vault.read(destination).unwrap(), edited);
        assert_eq!(vault.read(link).unwrap(), "[[Workspaces/Exposition/Draft]]");
    }

    #[test]
    fn converts_a_selection_as_one_change_and_can_move_it_back_to_cards() {
        let chapter = "---\r\nuid: chapter-1\r\ncolor: blue\r\n---\r\n# Opening chapter\r\n\r\nA paragraph.[^1]\r\n\r\n[^1]: A citation.\r\n";
        let note = "# Another chapter\n";
        let link = "[[Research/Draft#Opening chapter|Read the opening]]";
        let (first, second, reference) = ("Research/Draft.md", "Quick/Notes.md", "Quick/Reference.md");
        let f = vault("batch-manuscript-conversion", &[(first, chapter), (second, note), (reference, link), ("Quick/Draft.md", "Untouched")]);
        let shelf = "Workspaces/Exposition";
        let convert = |ids: &[&str]| Relocation::MoveCards { ids: ids.iter().map(|id| (*id).to_owned()).collect(), folder: shelf.into() };
        assert!(f.1.relocate(&convert(&[first, "Quick/Draft.md"]), &none(), false, None).is_err());
        assert!(!f.0.join("Workspaces").exists());

        let request = convert(&[first, second]);
        let plan = f.1.relocate(&request, &none(), true, None).unwrap();
        assert_eq!(plan.affected, [second, reference, first]);
        let result = f.1.relocate_with(&request, &none(), false, Some(&plan.affected), |_, _| Err(io::Error::other("Boards changed.")));
        assert!(result.is_err());
        assert!(!f.0.join("Workspaces").exists());
        assert_eq!(f.1.read(reference).unwrap(), link);
        assert_eq!(f.1.read(first).unwrap(), chapter);
        assert_eq!(f.1.read(second).unwrap(), note);

        let converted = f.1.relocate(&request, &none(), false, Some(&plan.affected)).unwrap();
        let manuscript = "Workspaces/Exposition/Draft.md";
        assert_eq!(converted.moved[0].to, manuscript);
        assert!(converted.cards.iter().find(|card| card.id == manuscript).unwrap().manuscript);
        assert_eq!(f.1.read(manuscript).unwrap(), chapter);
        assert_eq!(f.1.read("Workspaces/Exposition/Notes.md").unwrap(), note);
        assert_eq!(f.1.read(reference).unwrap(), "[[Workspaces/Exposition/Draft#Opening chapter|Read the opening]]");

        let restored = f.1.relocate(&Relocation::MoveCard { id: manuscript.into(), folder: "Research".into() }, &none(), false, None).unwrap();
        assert!(!restored.cards.iter().find(|card| card.id == first).unwrap().manuscript);
        assert_eq!(f.1.read(first).unwrap(), chapter);
        assert_eq!(f.1.read(reference).unwrap(), link);
    }

    #[test]
    fn promotion_plans_and_moves_a_branch_with_its_links() {
        let original = "---\r\nuid: stable01\r\ncolor: red\r\n---\r\n# Naïve 🖋\r\n\r\nBody.\r\n";
        let f = vault("promote", &[
            ("Quick/Notes.md", original),
            ("Zettel/21-Learning.md", "---\ncard_id: \"21\"\n---\n# Learning"),
            ("Zettel/21-1-Existing.md", "---\ncard_id: \"21/1\"\n---\n# Existing"),
            ("Links.md", "# Links\n\n[[Quick/Notes#Naïve|See note]]"),
        ]);
        let mut request = Relocation::ChangeCardType {
            id: "Quick/Notes.md".into(), kind: drafts::DraftKind::Zettel, parent: Some("21".into()),
            timestamp: None, confirmed_destination: None,
        };
        let preview = f.1.relocate(&request, &none(), true, None).unwrap();
        let to = "Zettel/21-2-Naïve 🖋.md";
        assert_eq!(preview.moved[0].to, to);
        assert_eq!(f.1.read("Quick/Notes.md").unwrap(), original);
        if let Relocation::ChangeCardType { confirmed_destination, .. } = &mut request {
            *confirmed_destination = Some(to.into());
        }
        let expected = HashMap::from([("Quick/Notes.md".to_owned(), original.to_owned())]);
        let result = f.1.relocate(&request, &expected, false, Some(&preview.affected)).unwrap();
        assert_eq!(result.moved, preview.moved);
        assert!(f.1.read("Quick/Notes.md").is_err());
        let updated = f.1.read(to).unwrap();
        assert!(updated.contains("uid: stable01\r\ncolor: red\r\ncard_id: \"21/2\"\r\n"));
        assert!(updated.ends_with("Body.\r\n\r\n## Related cards\r\n"));
        assert!(f.1.read("Links.md").unwrap().contains("[[Zettel/21-2-Naïve 🖋#Naïve|See note]]"));
    }

    #[test]
    fn type_change_preserves_existing_sections_and_rejects_a_changed_destination() {
        let original = "---\ncolor: blue\n---\n# Notes\n\n## response\n\nA response.\n";
        let f = vault("change-type", &[("Quick/Notes.md", original)]);
        let request = Relocation::ChangeCardType {
            id: "Quick/Notes.md".into(), kind: drafts::DraftKind::Research, parent: None,
            timestamp: None, confirmed_destination: Some("Research/Notes.md".into()),
        };
        fs::create_dir(f.0.join("Research")).unwrap();
        fs::write(f.0.join("Research/Notes.md"), "# Someone else's card").unwrap();
        assert!(f.1.relocate(&request, &none(), false, None).is_err());
        assert_eq!(f.1.read("Quick/Notes.md").unwrap(), original);
        fs::remove_file(f.0.join("Research/Notes.md")).unwrap();
        fs::remove_dir(f.0.join("Research")).unwrap();
        f.1.relocate(&request, &none(), false, None).unwrap();
        let text = f.1.read("Research/Notes.md").unwrap();
        assert!(text.contains("\nuid: "));
        assert!(text.contains("## response\n\nA response.\n\n## Quotation\n\n> \n"));
        assert!(!text.contains("## Response"));
    }

    #[test]
    fn titles_follow_swift() {
        assert_eq!(set_title("New", "# Old\n\nBody"), "# New\n\nBody");
        assert_eq!(set_title("New", "---\nx: 1\n---\nBody"), "---\nx: 1\n---\n# New\n\nBody");
        assert_eq!(set_title("New", "Body only"), "# New\n\nBody only");
        assert_eq!(set_title("New", "---\nunterminated"), "---\nunterminated");
        assert_eq!(set_title("Two\nlines", "# A"), "# Two lines");
        assert_eq!(retitled_filename("Quick/Old.md", "# Old", "New: idea").unwrap(), "New idea.md");
        assert_eq!(retitled_filename("Research/20240101-note.md", "# x", "Fresh").unwrap(), "20240101-Fresh.md");
        assert_eq!(retitled_filename("Zettel/21-1 Linking.md", "---\ncard_id: \"21/1\"\n---\n# Linking", "Joins").unwrap(), "21-1-Joins.md");
        assert_eq!(retitled_filename("Quick/21 Memory.md", "# Memory", "Recall").unwrap(), "21 Recall.md");
    }

    #[test]
    fn rename_card_updates_heading_filename_and_links() {
        let f = vault("rename", &[
            ("Quick/Old.md", "# Old\n\nSee [[Other]]."),
            ("Quick/Other.md", "# Other\n\n[[Old]], [[Old#Part|label]], `[[Old]]`, [[Quick/Old]]"),
            ("Quick/Taken.md", "# Taken"),
        ]);
        let result = f.1.relocate(&Relocation::RenameCard { id: "Quick/Old.md".into(), title: "Taken".into() }, &none(), false, None).unwrap();
        assert_eq!(result.moved, vec![Moved { from: "Quick/Old.md".into(), to: "Quick/Taken 2.md".into() }]);
        let renamed = fs::read_to_string(f.0.join("Quick/Taken 2.md")).unwrap();
        assert!(renamed.starts_with("---\nkaster_filename: explicit\n---\n# Taken\n"), "{renamed}");
        let other = fs::read_to_string(f.0.join("Quick/Other.md")).unwrap();
        assert_eq!(other, "# Other\n\n[[Taken 2]], [[Taken 2#Part|label]], `[[Old]]`, [[Quick/Taken 2]]");
        assert!(!f.0.join("Quick/Old.md").exists());
        let ids: Vec<_> = result.updated.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(ids, ["Quick/Other.md", "Quick/Taken 2.md"]);
    }

    #[test]
    fn move_card_keeps_bare_links_and_rewrites_paths() {
        let f = vault("move", &[
            ("Quick/Solo.md", "# Solo"),
            ("Topics/Ref.md", "[[Solo]] and [[Quick/Solo|s]]"),
        ]);
        let result = f.1.relocate(&Relocation::MoveCard { id: "Quick/Solo.md".into(), folder: "Topics".into() }, &none(), false, None).unwrap();
        assert_eq!(result.moved[0].to, "Topics/Solo.md");
        assert_eq!(fs::read_to_string(f.0.join("Topics/Ref.md")).unwrap(), "[[Solo]] and [[Topics/Solo|s]]");
        assert!(result.cards.iter().any(|card| card.id == "Topics/Solo.md"));
        let clash = f.1.relocate(&Relocation::MoveCard { id: "Topics/Solo.md".into(), folder: "Missing".into() }, &none(), false, None);
        assert!(clash.is_err());
    }

    #[test]
    fn collecting_research_in_an_untyped_folder_preserves_type_and_tags() {
        let f = vault("research-collection", &[
            ("Research/Source.md", "---\ncolor: blue\n---\n# Source\n\n#history"),
            ("Exposition/Other.md", "# Other"),
        ]);
        let result = f.1.relocate(&Relocation::MoveCard {
            id: "Research/Source.md".into(), folder: "Exposition".into(),
        }, &none(), false, None).unwrap();
        let card = result.cards.iter().find(|item| item.id == "Exposition/Source.md").unwrap();
        assert_eq!(card.kind, "research");
        assert_eq!(card.tags, ["history"]);
        assert_eq!(card.color.as_deref(), Some("blue"));
    }

    #[test]
    fn ambiguous_bare_links_are_left_alone() {
        let f = vault("ambiguous", &[
            ("Quick/Note.md", "# Note"),
            ("Research/Note.md", "# Note"),
            ("Ref.md", "[[Note]] [[Research/Note]]"),
        ]);
        f.1.relocate(&Relocation::RenameCard { id: "Research/Note.md".into(), title: "Memo".into() }, &none(), false, None).unwrap();
        assert_eq!(fs::read_to_string(f.0.join("Ref.md")).unwrap(), "[[Note]] [[Research/Memo]]");
    }

    #[test]
    fn folder_rename_moves_cards_and_path_links() {
        let f = vault("folder", &[
            ("Topics/Logic/Modal.md", "# Modal\n[[Topics/Logic/Syllogism#Form]]"),
            ("Topics/Logic/Syllogism.md", "# Syllogism"),
            ("Ref.md", "[[Topics/Logic/Modal|m]] [[Syllogism]]"),
        ]);
        let result = f.1.relocate(&Relocation::RenameFolder { path: "Topics/Logic".into(), name: "Reasoning".into() }, &none(), false, None).unwrap();
        assert_eq!(result.folder, Some(Moved { from: "Topics/Logic".into(), to: "Topics/Reasoning".into() }));
        assert_eq!(result.moved.len(), 2);
        assert_eq!(fs::read_to_string(f.0.join("Ref.md")).unwrap(), "[[Topics/Reasoning/Modal|m]] [[Syllogism]]");
        assert_eq!(fs::read_to_string(f.0.join("Topics/Reasoning/Modal.md")).unwrap(), "# Modal\n[[Topics/Reasoning/Syllogism#Form]]");
        assert!(!f.0.join("Topics/Logic").exists());
        assert!(f.1.relocate(&Relocation::MoveFolder { path: "Topics".into(), into: "Topics/Reasoning".into() }, &none(), false, None).is_err());
        let into_empty = f.1.relocate(&Relocation::MoveFolder { path: "Topics/Reasoning".into(), into: "Empty".into() }, &none(), false, None).unwrap();
        assert_eq!(into_empty.folder.unwrap().to, "Empty/Reasoning");
    }

    #[test]
    fn stale_files_stop_the_change() {
        let f = vault("stale", &[("Quick/Old.md", "# Old"), ("Ref.md", "[[Old]]")]);
        let mut expected = HashMap::new();
        expected.insert("Ref.md".to_string(), "an older text".to_string());
        let error = f.1.relocate(&Relocation::RenameCard { id: "Quick/Old.md".into(), title: "New".into() }, &expected, false, None).err().unwrap();
        assert!(error.to_string().contains("Ref.md changed on disk"));
        assert!(f.0.join("Quick/Old.md").exists());
        assert_eq!(fs::read_to_string(f.0.join("Ref.md")).unwrap(), "[[Old]]");
        let mut moved = HashMap::new();
        moved.insert("Quick/Old.md".to_string(), "# Different".to_string());
        assert!(f.1.relocate(&Relocation::MoveCard { id: "Quick/Old.md".into(), folder: "".into() }, &moved, false, None).is_err());
    }

    #[test]
    fn dry_run_lists_affected_files_without_writing() {
        let f = vault("dry", &[("Quick/Old.md", "# Old"), ("Ref.md", "[[Old]]"), ("Plain.md", "nothing")]);
        let result = f.1.relocate(&Relocation::RenameCard { id: "Quick/Old.md".into(), title: "New".into() }, &none(), true, None).unwrap();
        assert_eq!(result.affected, ["Quick/Old.md", "Ref.md"]);
        assert_eq!(result.moved[0].to, "Quick/New.md");
        assert!(f.0.join("Quick/Old.md").exists());
        assert_eq!(fs::read_to_string(f.0.join("Ref.md")).unwrap(), "[[Old]]");
        fs::write(f.0.join("Plain.md"), "[[Old]]").unwrap();
        let request = Relocation::RenameCard { id: "Quick/Old.md".into(), title: "New".into() };
        assert!(f.1.relocate(&request, &none(), false, Some(&result.affected)).is_err());
        assert!(f.0.join("Quick/Old.md").exists());
        assert_eq!(fs::read_to_string(f.0.join("Ref.md")).unwrap(), "[[Old]]");
    }

    #[test]
    fn trash_checks_the_saved_text() {
        let f = vault("trash", &[("Quick/Old.md", "# Old")]);
        assert!(f.1.trash_target("Quick/Old.md", Some("# Old")).unwrap().ends_with("Quick/Old.md"));
        assert!(f.1.trash_target("Quick/Old.md", Some("# Edited")).is_err());
        assert!(f.1.trash_target("../outside.md", None).is_err());
        assert!(f.1.trash_target("Quick/Gone.md", None).is_err());
    }

    #[test]
    fn a_failed_move_restores_rewritten_links() {
        let f = vault("rollback", &[("Quick/Old.md", "# Old"), ("Ref.md", "[[Quick/Old]]")]);
        let plan = f.1.plan(&Relocation::MoveCard { id: "Quick/Old.md".into(), folder: "Empty".into() }).unwrap();
        // Something takes the destination after planning.
        fs::write(f.0.join("Empty/Old.md"), "# Squatter").unwrap();
        assert!(f.1.apply(&plan, |_, _| Ok(())).is_err());
        assert_eq!(fs::read_to_string(f.0.join("Ref.md")).unwrap(), "[[Quick/Old]]");
        assert_eq!(fs::read_to_string(f.0.join("Quick/Old.md")).unwrap(), "# Old");
    }
}
