// The Exposition sidebar (Wilbur, 18 Dec: "it should be obvious if you want a multi doc manuscript or if you just
// use a single longform doc, what's going on and where everything is"). Only your writing, in two kinds:
//   Manuscripts: a folder of chapters, one file each, opened out in their order.
//   Documents:   one long file.
// Disk folder names never show here; every folder inside the writing folder is a manuscript.
import React, { useEffect, useState } from 'react';
import { invoke } from './backend.js';
import { Glyph } from './icons.jsx';
import { arrangeManuscripts, entryName } from './manuscript-library.jsx';
import { parentOf, reorderedIds } from './library-file-ops.js';
import { isExposition, manuscriptName } from './card-library.js';
import './exposition-list.css';

const titleOrder = new Intl.Collator(undefined, { numeric: true });

function Row({ chapter, color, icon, name, meta, metaTitle, active, expanded, onToggle, onOpen, onMenu, busy, label }) {
  return <li role="treeitem" aria-selected={active || undefined} aria-expanded={expanded} aria-label={label ?? name}
    className="expo-row" data-chapter={chapter || undefined} data-color={color || undefined} tabIndex={0}
    onClick={busy ? undefined : onOpen}
    onKeyDown={event => { if (!busy && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onOpen?.(); } }}
    onContextMenu={onMenu}>
    {onToggle ? <button type="button" className="expo-disclosure" aria-label={expanded ? `Fold ${name}` : `Open out ${name}`} tabIndex={-1}
      onClick={event => { event.stopPropagation(); onToggle(); }}><Glyph name="disclosure" size={10} /></button>
      : <span className="expo-disclosure" aria-hidden="true" />}
    {icon}
    <span className="expo-name">{name}</span>
    {meta != null && <span className="expo-meta" title={metaTitle}>{meta}</span>}
  </li>;
}

// Each folder owns its order file. Expand subfolders in place without moving any files.
export async function chapterOrder(vaultKey, book, entries) {
  const children = new Map();
  for (const { id } of entries) {
    if (!id.startsWith(book + '/')) continue;
    let child = id;
    while (child !== book) {
      const folder = parentOf(child);
      if (children.has(folder)) { children.get(folder).add(child); break; }
      children.set(folder, new Set([child]));
      child = folder;
    }
  }
  const orders = new Map();
  async function expand(folder) {
    const order = await invoke('read_manuscript_order', { vaultKey, folder });
    const siblings = arrangeManuscripts([...children.get(folder)], order);
    orders.set(folder, { order, siblings });
    return (await Promise.all(siblings.map(id => children.has(id) ? expand(id) : id))).flat();
  }
  return { ids: children.size ? await expand(book) : [], orders };
}

function Chapters({ book, vaultKey, revision, entries, draft, active, busy, open, menu, newChapter, saveOrder }) {
  const [snapshot, setSnapshot] = useState(null);
  const paths = JSON.stringify(entries.map(entry => entry.id));
  useEffect(() => {
    let live = true;
    chapterOrder(vaultKey, book, entries).then(result => {
      if (live) setSnapshot(result);
    }).catch(error => { if (live) setSnapshot({ error: String(error) }); });
    return () => { live = false; };
  }, [vaultKey, book, revision, paths]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const ids = snapshot?.ids?.filter(id => byId.has(id)) ?? [];
  const chapterMenu = (event, id) => {
    const folder = parentOf(id);
    const { siblings, order } = snapshot.orders.get(folder);
    const index = siblings.indexOf(id);
    const moveBefore = target => saveOrder(folder, reorderedIds(siblings, [id], target), order);
    menu(event, 'chapter', id, {
      first: index === 0, last: index === siblings.length - 1,
      earlier: () => moveBefore(siblings[index - 1]), later: () => moveBefore(siblings[index + 2]),
    });
  };
  return <>
    {snapshot?.error && <li role="alert">{snapshot.error}</li>}
    {ids.map((id, index) => <Row key={id} chapter color={byId.get(id).color} active={id === active} busy={busy}
      icon={<span className="expo-number">{index + 1}</span>} name={manuscriptName(id)} label={`Chapter ${index + 1}: ${manuscriptName(id)}`}
      onOpen={() => open(byId.get(id))}
      onMenu={event => chapterMenu(event, id)} />)}
    {/* A chapter not saved yet is already the next one, where it will be once it is (Wilbur, 30 Dec). */}
    {draft && <Row chapter active busy={busy} icon={<span className="expo-number">{ids.length + 1}</span>} name={draft.title || 'Untitled'} meta="Unsaved"
      label={`Chapter ${ids.length + 1}: ${draft.title || 'Untitled'}`} />}
    <li className="expo-add">
      <button type="button" disabled={busy} onClick={() => newChapter(book)}><span className="expo-plus"><Glyph name="plus" size={11} /></span>New Chapter</button>
    </li>
  </>;
}

export default function ExpositionList({ root, folders, manuscripts, colours = {}, draft, active, vaultKey, revision, busy,
  open, openBook, newDocument, newManuscript, newChapter, menu, saveOrder }) {
  const books = (folders ?? []).filter(path => parentOf(path) === root).sort(titleOrder.compare);
  const chapters = new Map(books.map(book => [book, []]));
  const documents = [];
  for (const entry of manuscripts) {
    const folder = parentOf(entry.id);
    if (chapters.has(folder)) chapters.get(folder).push(entry);
    else if (folder === root || !isExposition(entry.id)) documents.push(entry);
    else {
      // A file in a folder inside a manuscript belongs to that manuscript.
      const book = books.find(path => folder.startsWith(path + '/'));
      if (book) chapters.get(book).push(entry); else documents.push(entry);
    }
  }
  documents.sort((a, b) => titleOrder.compare(manuscriptName(a.id), manuscriptName(b.id)));

  const storageKey = 'exposition-open:' + vaultKey;
  const [opened, setOpened] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(storageKey) ?? '[]')); } catch { return new Set(); }
  });
  const draftInBook = draft?.draftFolder ? books.find(book => `${draft.draftFolder}/`.startsWith(`${book}/`)) ?? null : null;
  const activeBook = (active && books.find(book => active.startsWith(book + '/'))) || draftInBook;
  // The manuscript you are writing in is always opened out, so you can see where you are.
  useEffect(() => {
    if (activeBook && !opened.has(activeBook)) setOpened(previous => new Set([...previous, activeBook]));
  }, [activeBook, active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify([...opened])); } catch { /* storage unavailable */ } }, [opened, storageKey]);
  const toggle = book => setOpened(previous => {
    const next = new Set(previous);
    if (next.has(book)) next.delete(book); else next.add(book);
    return next;
  });

  if (!books.length && !documents.length && !draft) return <div className="expo-empty">
    <p>Start with one of these. You can turn a document into a chapter later.</p>
    <button type="button" disabled={busy} onClick={newDocument}><Glyph name="exposition" size={18} />
      <span><strong>New Document</strong><small>One long file: an essay, an article, a thesis in one piece.</small></span></button>
    <button type="button" disabled={busy} onClick={newManuscript}><Glyph name="bookClosed" size={18} />
      <span><strong>New Manuscript</strong><small>A book or thesis with each chapter in its own file.</small></span></button>
  </div>;

  return <ul className="expo-list" role="tree" aria-label="Your writing">
    <li role="presentation" className="expo-heading">
      <span title="A folder of chapters, one file each, in order">Manuscripts</span>
      <button type="button" aria-label="New Manuscript" title="New Manuscript: chapters in separate files" disabled={busy} onClick={newManuscript}><Glyph name="plus" size={12} /></button>
    </li>
    {!books.length && <li role="presentation" className="expo-hint">A book or thesis with each chapter in its own file.</li>}
    {books.map(book => {
      const own = chapters.get(book);
      const expanded = opened.has(book);
      return <React.Fragment key={book}>
        <Row name={entryName(book)} color={colours[book]} busy={busy} expanded={expanded} onToggle={() => toggle(book)}
          icon={<Glyph name={expanded ? 'bookOpen' : 'bookClosed'} size={15} className="expo-icon" />}
          meta={expanded ? null : own.length} metaTitle={own.length === 1 ? '1 chapter' : `${own.length} chapters`}
          onOpen={() => { if (!expanded) toggle(book); if (own.length && !(active && active.startsWith(book + '/'))) openBook(book); }}
          onMenu={event => menu(event, 'manuscript', book, { chapters: own.length })} />
        {expanded && <Chapters book={book} vaultKey={vaultKey} revision={revision} entries={own} draft={draftInBook === book ? draft : null}
          active={active} busy={busy} open={open} menu={menu} newChapter={newChapter} saveOrder={saveOrder} />}
      </React.Fragment>;
    })}
    <li role="presentation" className="expo-heading">
      <span title="One long file each">Documents</span>
      <button type="button" aria-label="New Document" title="New Document: one long file" disabled={busy} onClick={newDocument}><Glyph name="plus" size={12} /></button>
    </li>
    {!documents.length && !(draft && !draftInBook) && <li role="presentation" className="expo-hint">One long file: an essay, an article, a thesis in one piece.</li>}
    {draft && !draftInBook && <Row active busy={busy} name={draft.title || 'Untitled'} meta="Unsaved" icon={<Glyph name="exposition" size={15} className="expo-icon" />} />}
    {documents.map(entry => <Row key={entry.id} color={entry.color} active={entry.id === active} busy={busy} name={manuscriptName(entry.id)}
      icon={<Glyph name="exposition" size={15} className="expo-icon" />}
      meta={isExposition(entry.id) ? null : parentOf(entry.id).split('/').at(-1)}
      onOpen={() => open(entry)} onMenu={event => menu(event, 'document', entry.id, {})} />)}
  </ul>;
}

/** Saves a manuscript's chapter order (the folder's order file), as the old folder view did. */
export async function saveChapterOrder(vaultKey, folder, ids, expected) {
  await invoke('save_manuscript_order', { vaultKey, folder, names: ids.map(entryName), expected });
}

/** A new chapter goes after the ones already there, not where its name falls in the alphabet. */
export async function placeChapterLast(vaultKey, id, manuscripts) {
  const book = parentOf(id);
  if (!isExposition(parentOf(book))) return; // a document, not a chapter
  const { orders } = await chapterOrder(vaultKey, book, manuscripts.filter(entry => entry.id !== id));
  const current = orders.get(book);
  if (current?.siblings.length) await saveChapterOrder(vaultKey, book, [...current.siblings, id], current.order);
}
