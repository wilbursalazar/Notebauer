// The Exposition sidebar (Wilbur, 18 Dec: "it should be obvious if you want a multi doc manuscript or if you just
// use a single longform doc, what's going on and where everything is"). Only your writing, in two kinds:
//   Manuscripts: a folder of chapters, one file each, opened out in their order.
//   Documents:   one long file.
// Disk folder names never show here; every folder inside the writing folder is a manuscript.
import React, { useEffect, useState } from 'react';
import { invoke } from './backend.js';
import { Glyph } from './icons.jsx';
import { arrangeManuscripts, entryName, useManuscriptOrder } from './manuscript-library.jsx';
import { parentOf, reorderedIds } from './library-file-ops.js';
import { isExposition, manuscriptName } from './card-library.js';
import './exposition-list.css';

const titleOrder = new Intl.Collator(undefined, { numeric: true });

function Row({ depth = 0, icon, name, meta, active, expanded, onToggle, onOpen, onMenu, busy, label }) {
  return <li role="treeitem" aria-selected={active || undefined} aria-expanded={expanded} aria-label={label ?? name}
    className="expo-row" style={{ '--depth': depth }} tabIndex={0}
    onClick={busy ? undefined : onOpen}
    onKeyDown={event => { if (!busy && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onOpen?.(); } }}
    onContextMenu={onMenu}>
    {onToggle ? <button type="button" className="expo-disclosure" aria-label={expanded ? `Fold ${name}` : `Open out ${name}`} tabIndex={-1}
      onClick={event => { event.stopPropagation(); onToggle(); }}><Glyph name="disclosure" size={10} /></button>
      : <span className="expo-disclosure" aria-hidden="true" />}
    {icon}
    <span className="expo-name">{name}</span>
    {meta != null && <span className="expo-meta">{meta}</span>}
  </li>;
}

function Chapters({ book, vaultKey, revision, entries, active, busy, open, menu, newChapter, saveOrder }) {
  const snapshot = useManuscriptOrder(vaultKey, book, revision);
  const ids = arrangeManuscripts(entries.map(entry => entry.id), snapshot?.order);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const move = (id, offset) => {
    const index = ids.indexOf(id);
    const next = reorderedIds(ids, [id], offset < 0 ? ids[index - 1] : ids[index + 2]);
    return saveOrder(book, next, snapshot?.order ?? null);
  };
  return <>
    {ids.map((id, index) => <Row key={id} depth={1} active={id === active} busy={busy}
      icon={<span className="expo-number">{index + 1}</span>} name={manuscriptName(id)} label={`Chapter ${index + 1}: ${manuscriptName(id)}`}
      onOpen={() => open(byId.get(id))}
      onMenu={event => menu(event, 'chapter', id, {
        first: index === 0, last: index === ids.length - 1,
        earlier: () => move(id, -1), later: () => move(id, 1),
      })} />)}
    <li className="expo-add" style={{ '--depth': 1 }}>
      <button type="button" disabled={busy} onClick={() => newChapter(book)}><Glyph name="plus" size={11} />New Chapter</button>
    </li>
  </>;
}

export default function ExpositionList({ root, folders, manuscripts, draft, active, vaultKey, revision, busy,
  open, newDocument, newManuscript, newChapter, menu, saveOrder }) {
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
  const activeBook = (active && books.find(book => active.startsWith(book + '/'))) || (draft?.draftFolder && chapters.has(draft.draftFolder) ? draft.draftFolder : null);
  // The manuscript you are writing in is always opened out, so you can see where you are.
  useEffect(() => {
    if (activeBook && !opened.has(activeBook)) setOpened(previous => new Set([...previous, activeBook]));
  }, [activeBook]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify([...opened])); } catch { /* storage unavailable */ } }, [opened, storageKey]);
  const toggle = book => setOpened(previous => {
    const next = new Set(previous);
    if (next.has(book)) next.delete(book); else next.add(book);
    return next;
  });

  const draftRow = draft && <Row key="draft" depth={0} active busy={busy} name={draft.title || 'Untitled'} meta="Unsaved"
    icon={<Glyph name="exposition" size={15} className="expo-icon" />} />;
  const draftInBook = draft?.draftFolder && chapters.has(draft.draftFolder) ? draft.draftFolder : null;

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
      const expanded = opened.has(book) || book === activeBook;
      return <React.Fragment key={book}>
        <Row depth={0} name={entryName(book)} busy={busy} expanded={expanded} onToggle={() => toggle(book)}
          icon={<Glyph name={expanded ? 'bookOpen' : 'bookClosed'} size={15} className="expo-icon" />}
          meta={own.length === 1 ? '1 chapter' : `${own.length} chapters`}
          onOpen={() => { if (!expanded) toggle(book); if (own.length && !(active && active.startsWith(book + '/'))) open(own.find(entry => parentOf(entry.id) === book) ?? own[0]); }}
          onMenu={event => menu(event, 'manuscript', book, { chapters: own.length })} />
        {expanded && <Chapters book={book} vaultKey={vaultKey} revision={revision} entries={own.filter(entry => parentOf(entry.id) === book)}
          active={active} busy={busy} open={open} menu={menu} newChapter={newChapter} saveOrder={saveOrder} />}
        {expanded && draftInBook === book && draftRow}
      </React.Fragment>;
    })}
    <li role="presentation" className="expo-heading">
      <span title="One long file each">Documents</span>
      <button type="button" aria-label="New Document" title="New Document: one long file" disabled={busy} onClick={newDocument}><Glyph name="plus" size={12} /></button>
    </li>
    {!documents.length && !(draft && !draftInBook) && <li role="presentation" className="expo-hint">One long file: an essay, an article, a thesis in one piece.</li>}
    {draft && !draftInBook && draftRow}
    {documents.map(entry => <Row key={entry.id} depth={0} active={entry.id === active} busy={busy} name={manuscriptName(entry.id)}
      icon={<Glyph name="exposition" size={15} className="expo-icon" />}
      meta={isExposition(entry.id) ? null : parentOf(entry.id).split('/').at(-1)}
      onOpen={() => open(entry)} onMenu={event => menu(event, 'document', entry.id, {})} />)}
  </ul>;
}

/** Saves a manuscript's chapter order (the folder's order file), as the old folder view did. */
export async function saveChapterOrder(vaultKey, folder, ids, expected) {
  await invoke('save_manuscript_order', { vaultKey, folder, names: ids.map(entryName), expected });
}
