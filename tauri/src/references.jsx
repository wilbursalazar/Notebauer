import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { displayCardTitle } from './app-layout.js';

const subjectOrder = new Intl.Collator(undefined, { numeric: true });
const compareSubjects = (a, b) => subjectOrder.compare(a.title, b.title);

export function ReferenceSheet({ kind, vaultKey, cards, close, openCard, newSubject, print, zoom }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const index = kind === 'index';
  const title = index ? 'Index' : 'Bibliography';
  const indexQuery = index ? query.trim() : '';
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    let live = true;
    const command = index ? 'index_subjects' : 'read_bibliography';
    const timer = setTimeout(() => invoke(command, index ? { vaultKey, query: indexQuery } : { vaultKey }).then(result => {
      if (live) { setRows(result); setError(''); }
    }, error => { if (live) setError(String(error)); }), indexQuery ? 120 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [index, indexQuery, vaultKey, cards]);
  const visible = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (index || !search) return rows;
    return rows?.filter(row => row.text.toLowerCase().includes(search) || row.cards.some(id => cards.get(id)?.title.toLowerCase().includes(search)));
  }, [query, index, rows, cards]);
  const subjects = index ? [...cards.values()].filter(card => card.index_subject).sort(compareSubjects) : [];
  const rowsById = index && visible ? new Map(visible.map(row => [row.id, row])) : null;
  const orderedRows = rowsById ? subjects.map(card => rowsById.get(card.id)).filter(Boolean) : visible;
  const cardName = (id, fallback) => displayCardTitle(cards.get(id)?.title ?? fallback ?? id);

  return <dialog ref={dialog} className="reference-sheet" aria-label={title} onCancel={close} style={{ zoom: 1 / zoom }}>
    <header><h2>{title}</h2><div className="actions">
      {index && <button type="button" onClick={newSubject}>New Subject…</button>}
      {print && <button type="button" disabled={index ? !subjects.length : !visible?.length}
        onClick={() => print(index ? subjects : visible.map(row => row.text))}>{index ? 'Print Index' : 'Print Bibliography Cards'}</button>}
    </div></header>
    <input type="search" aria-label={index ? 'Filter subjects' : 'Search sources and cards'}
      placeholder={index ? 'Filter subjects' : 'Search sources and cards'} value={query} onChange={event => setQuery(event.target.value)} />
    <div className="reference-rows" aria-live="polite">
      {error ? <p role="alert">{error}</p> : !orderedRows ? <p>Loading…</p> : !orderedRows.length ? <p>
        {query ? 'No matches.' : index ? 'No subjects yet. Choose New Subject… or add a card to the Index.' : 'No sources cited on cards yet.'}
      </p> : index ? orderedRows.map(subject => <section key={subject.id}>
        <div className="reference-subject">
          <button type="button" onClick={() => openCard(subject.id)}>{cardName(subject.id)}</button><span>{subject.links.length}</span>
        </div>
        <div className="reference-chips">{subject.links.map((link, position) => <button type="button" key={position} disabled={!link.target}
          onClick={() => openCard(link.target)}>{cardName(link.target, link.label)}{link.number ? ` (${link.number})` : ''}</button>)}</div>
      </section>) : visible.map(row => <section key={row.zotero ?? row.text}>
        <div className="reference-source"><span>{row.text}</span>{row.zotero && <button type="button" onClick={() =>
          void invoke('open_external_card_link', { value: row.zotero }).catch(error => setError(String(error)))}>Show in Zotero</button>}</div>
        <div className="reference-chips">{row.cards.filter(id => cards.has(id)).map(id => <button type="button" key={id}
          onClick={() => openCard(id)}>{cardName(id)}</button>)}</div>
      </section>)}
    </div>
    <footer><button type="button" className="primary" onClick={close}>Done</button></footer>
  </dialog>;
}

export function IndexSubjectSheet({ entry, cards, error, save, close, zoom }) {
  const dialog = useRef(null);
  const suggestions = useId();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} className="reference-subject-dialog" aria-label={entry ? 'Add to Index' : 'New Subject'} onCancel={close} style={{ zoom: 1 / zoom }}>
    <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      try { if (await save(title.trim(), entry?.id)) close(); }
      finally { setBusy(false); }
    }}>
      <h2>{entry ? 'Add to Index' : 'New Subject'}</h2>
      {entry && <p>{displayCardTitle(entry.title)}</p>}
      <label>Subject <input autoFocus list={suggestions} value={title} onChange={event => setTitle(event.target.value)} required /></label>
      <datalist id={suggestions}>{[...new Set([...cards.values()].filter(card => card.index_subject)
        .sort(compareSubjects).map(card => card.title))].map(name => <option key={name} value={name} />)}</datalist>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={!title.trim() || busy}>{entry ? 'Add Card' : 'Create Subject'}</button>
      </footer>
    </form>
  </dialog>;
}
