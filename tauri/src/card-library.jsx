import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { SORTS, cardKind, nextIndex, rowMeta } from './card-library.js';
import { Icon } from './library-icons.jsx';
import './card-library.css';

// The card list, after Swift's NativeNoteList: tall rows with title, two lines of text and an
// ID · date line; the open card shows the soft accent selection; arrow keys move through the list,
// opening each card; Return goes to the card's text.

const KIND_TITLES = { zettel: 'Zettel', quick: 'Quick card', research: 'Research card', bibliography: 'Bibliography card', manuscript: 'Manuscript' };

const CardRow = memo(function CardRow({ entry, index, current, primary, busy, now, actions, rowRefs }) {
  const kind = cardKind(entry);
  const meta = rowMeta(entry, now);
  return <li className="library-card-row" data-color={entry.color ?? undefined}>
    <button type="button" className="library-card" data-index={index} title={entry.id}
      ref={node => { if (node) rowRefs.current[index] = node; else delete rowRefs.current[index]; }}
      aria-current={current ? 'true' : undefined} aria-disabled={busy || undefined}
      onClick={() => { if (!busy) actions.current.openFromLibrary(entry); }}>
      <span className="library-card-title">{entry.title}</span>
      <span className="library-card-preview">{entry.preview || 'No additional text'}</span>
      <span className="library-card-meta">
        {kind && <Icon name={kind} title={KIND_TITLES[kind]} className="library-card-kind" />}
        <span>{meta}</span>
      </span>
    </button>
    {!entry.manuscript && entry.id !== primary && <button type="button" className="library-open-beside"
      aria-disabled={busy || undefined} aria-label={`Open ${entry.title} beside`} title="Open Beside"
      onClick={() => { if (!busy) actions.current.openBeside(entry); }}>▥</button>}
  </li>;
});

export const CardList = memo(function CardList({ entries, draft, selected, primary, busy, actions, onEnter, emptyMessage }) {
  const rowRefs = useRef({});
  const list = useRef(null);
  // The date line changes at midnight; once a minute is enough.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // The open card is scrolled into view when it changes, as Swift's list does.
  const selectedIndex = useMemo(() => entries.findIndex(entry => entry.id === selected), [entries, selected]);
  useEffect(() => {
    if (selectedIndex >= 0) rowRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  function onKeyDown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const row = event.target.closest?.('.library-card');
    if (!row) return;
    const index = Number(row.dataset.index);
    if (event.key === 'Enter') {
      event.preventDefault();
      if (busy) return;
      if (entries[index]?.id !== selected) actions.current.openFromLibrary(entries[index]);
      onEnter?.();
      return;
    }
    const viewport = list.current?.closest('.library-results') ?? list.current;
    const page = Math.max(1, Math.floor((viewport?.clientHeight ?? 900) / (row.offsetHeight || 90)));
    const next = nextIndex(event.key, index, entries.length, page);
    if (next == null) return;
    event.preventDefault();
    if (next === index || busy) return;
    rowRefs.current[next]?.focus();
    rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
    actions.current.openFromLibrary(entries[next]);
  }

  return <ul id="cards" className="library-cards" ref={list} onKeyDown={onKeyDown} aria-label="Cards">
    {draft && <li className="library-card-row library-draft-row">
      <div className="library-card" aria-current="true">
        <span className="library-card-title">{draft.title}</span>
        <span className="library-card-meta">
          <Icon name="draft" className="library-card-kind" />
          <span>{draft.draftFolder ? `Unsaved draft · ${draft.draftFolder}` : 'Unsaved draft'}</span>
        </span>
      </div>
    </li>}
    {entries.map((entry, index) => <CardRow key={entry.id} entry={entry} index={index} current={selected === entry.id}
      primary={primary} busy={busy} now={now} actions={actions} rowRefs={rowRefs} />)}
    {!entries.length && !draft && emptyMessage && <li className="library-empty">{emptyMessage}</li>}
  </ul>;
});

/** The list header's sort menu: Swift's arrow.up.arrow.down menu with an inline picker. */
export function SortMenu({ sort, onSort, disabled }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const items = useRef([]);
  const label = SORTS.find(([key]) => key === sort)?.[1] ?? SORTS[0][1];

  useEffect(() => {
    if (!open) return;
    const close = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    const chosen = Math.max(0, SORTS.findIndex(([key]) => key === sort));
    items.current[chosen]?.focus();
    return () => document.removeEventListener('pointerdown', close);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function onMenuKey(event) {
    const index = items.current.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      items.current[(index + step + SORTS.length) % SORTS.length]?.focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      setOpen(false);
      root.current?.querySelector('.library-sort-button')?.focus();
    }
  }

  return <div className="library-sort" ref={root}>
    <button type="button" className="library-sort-button" aria-haspopup="menu" aria-expanded={open}
      aria-label={`Sort cards: ${label}`} title="Sort cards" disabled={disabled} onClick={() => setOpen(value => !value)}>
      <Icon name="sort" />
    </button>
    {open && <div className="library-sort-menu" role="menu" aria-label="Sort By" onKeyDown={onMenuKey}>
      <div className="library-sort-heading" aria-hidden="true">Sort By</div>
      {SORTS.map(([key, title], index) => <button key={key} type="button" role="menuitemradio"
        aria-checked={key === sort} ref={node => { items.current[index] = node; }}
        onClick={() => { onSort(key); setOpen(false); root.current?.querySelector('.library-sort-button')?.focus(); }}>
        <span className="library-sort-check">{key === sort && <Icon name="check" />}</span>{title}
      </button>)}
    </div>}
  </div>;
}
