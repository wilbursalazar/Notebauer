import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { SORTS, cardKind, clampWidth, nextIndex, pickCards, pickedInOrder, pushRecent, rowMeta, toggleListed } from './card-library.js';
import { Icon } from './library-icons.jsx';
import './card-library.css';

// The card list, after Swift's NativeNoteList: tall rows with title, two lines of text and an
// ID · date line; the open card shows the soft accent selection; arrow keys move through the list,
// opening each card; Return goes to the card's text.


function readList(key) {
  try { const value = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []; } catch { return []; }
}
function writeList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

/**
 * Recent and Favorites for one vault, kept by vault-relative card id (Swift keeps them in
 * kasterRecents / kasterFavorites). Opening a card puts it at the top of Recent.
 */
export function useLibraryLists(storageKey, openId) {
  const recentKey = `library-recents:${storageKey}`, favoriteKey = `library-favorites:${storageKey}`;
  const [recents, setRecents] = useState(() => readList(recentKey));
  const [favorites, setFavorites] = useState(() => readList(favoriteKey));
  useEffect(() => { setRecents(readList(recentKey)); setFavorites(readList(favoriteKey)); }, [recentKey, favoriteKey]);
  useEffect(() => {
    if (!storageKey || !openId) return;
    setRecents(previous => {
      if (previous[0] === openId) return previous;
      const next = pushRecent(previous, openId);
      writeList(recentKey, next);
      return next;
    });
  }, [storageKey, openId, recentKey]);
  const toggleFavorite = useCallback(id => setFavorites(previous => {
    const next = toggleListed(previous, id);
    writeList(favoriteKey, next);
    return next;
  }), [favoriteKey]);
  return { recents, favorites, toggleFavorite };
}

/** The system file manager's name, for "Show in Finder" (Swift's label on the Mac). */
export const REVEAL_LABEL = typeof navigator === 'undefined' ? 'Show in Finder'
  : /Mac/i.test(navigator.platform) ? 'Show in Finder' : /Win/i.test(navigator.platform) ? 'Show in Explorer' : 'Show in File Manager';

/** A small name prompt (Swift's NSAlert with a text field): Return confirms, Escape cancels. */
export function NameDialog({ request, done }) {
  const dialog = useRef(null);
  const field = useRef(null);
  const [value, setValue] = useState('');
  // A layout effect resets the field before the prompt is painted, so fast typing never lands on the old name.
  useLayoutEffect(() => {
    if (!request) return;
    setValue(request.initial ?? '');
    if (!dialog.current.open) dialog.current.showModal();
    requestAnimationFrame(() => { field.current?.focus(); field.current?.select(); });
  }, [request]);
  if (!request) return null;
  const finish = answer => { dialog.current?.close(); setValue(''); done(answer); };
  return <dialog ref={dialog} className="library-name-dialog" aria-label={request.title}
    onCancel={event => { event.preventDefault(); finish(null); }}>
    <form method="dialog" onSubmit={event => { event.preventDefault(); if (value.trim()) finish(value.trim()); }}>
      <h2>{request.title}</h2>
      {request.message && <p>{request.message}</p>}
      <input ref={field} value={value} placeholder={request.placeholder ?? 'Name'} aria-label={request.placeholder ?? 'Name'}
        onChange={event => setValue(event.target.value)} />
      <div className="library-name-actions">
        <button type="button" onClick={() => finish(null)}>Cancel</button>
        <button type="submit" className="primary" disabled={!value.trim()}>{request.confirm ?? 'OK'}</button>
      </div>
    </form>
  </dialog>;
}

/**
 * The vault's boards, for the stacks in the folder tree. Re-read when the window regains focus and
 * when something dispatches `notebauer-boards-changed` (the Boards dialog can after saving).
 */
export function useBoardStacks(vaultKey, boardChanges) {
  const [boards, setBoards] = useState([]);
  useEffect(() => {
    if (!vaultKey) { setBoards([]); return undefined; }
    let current = true, latest = 0;
    const load = () => {
      const request = ++latest;
      invoke('read_boards', { vaultKey }).then(result => {
        if (current && request === latest) setBoards(Array.isArray(result?.boards) ? result.boards : []);
      }, () => { if (current && request === latest) setBoards([]); });
    };
    load();
    window.addEventListener('focus', load);
    window.addEventListener('notebauer-boards-changed', load);
    return () => {
      current = false;
      window.removeEventListener('focus', load);
      window.removeEventListener('notebauer-boards-changed', load);
    };
  }, [vaultKey, boardChanges]);
  return boards;
}

const KIND_TITLES = { zettel: 'Zettel', quick: 'Quick card', research: 'Research card', bibliography: 'Bibliography card', manuscript: 'Manuscript' };

const CardRow = memo(function CardRow({ entry, index, current, picked, favorite, primary, busy, now, actions, rowRefs, onRowClick, onRowMenu }) {
  const kind = cardKind(entry);
  const meta = rowMeta(entry, now);
  return <li className="library-card-row" data-color={entry.color ?? undefined}>
    <button type="button" className="library-card" data-index={index} title={entry.id}
      ref={node => { if (node) rowRefs.current[index] = node; else delete rowRefs.current[index]; }}
      aria-current={current ? 'true' : undefined} aria-pressed={picked || undefined} aria-disabled={busy || undefined}
      onClick={event => onRowClick(event, entry, index)} onContextMenu={event => onRowMenu(event, entry, index)}>
      <span className="library-card-heading"><span className="library-card-title">{entry.title}</span>
        {favorite && <Icon name="starFill" title="Favorite" className="library-card-star" />}</span>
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

/** A small popup menu at a point: arrow keys, Return, Escape, click outside to close. */
export function PopupMenu({ x, y, items, close }) {
  const root = useRef(null);
  const buttons = useRef([]);
  useLayoutEffect(() => {
    const menu = root.current;
    if (!menu) return;
    const box = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - box.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - box.height - 4))}px`;
    (buttons.current.find(button => button && !button.disabled) ?? menu).focus();
  }, [x, y]);
  useEffect(() => {
    const outside = event => { if (!root.current?.contains(event.target)) close(false); };
    const away = () => close(false);
    // Escape closes the menu wherever focus is (it may stay on the row when every item is unavailable).
    const escape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); } };
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', away);
    window.addEventListener('resize', away);
    return () => {
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', away);
      window.removeEventListener('resize', away);
    };
  }, [close]);
  function onKeyDown(event) {
    const live = buttons.current.filter(Boolean);
    const index = live.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step) { event.preventDefault(); live[(index + step + live.length) % live.length]?.focus(); }
    else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); (event.key === 'Home' ? live[0] : live.at(-1))?.focus(); }
    else if (event.key === 'Tab') { event.preventDefault(); close(true); }
  }
  return <div className="library-menu library-context-menu" role="menu" tabIndex={-1} ref={root} style={{ left: x, top: y }} onKeyDown={onKeyDown}
    onContextMenu={event => event.preventDefault()}>
    {items.map((item, index) => item === '-' ? <div key={index} className="library-menu-separator" role="separator" /> :
      <button key={index} type="button" role="menuitem" disabled={item.disabled} ref={node => { buttons.current[index] = node; }}
        onClick={() => { close(true); item.run(); }}>{item.label}</button>)}
  </div>;
}

export const CardList = memo(function CardList({ entries, draft, selected, primary, busy, actions, emptyMessage,
  scope = '', onPrint = null, favorites = null, onToggleFavorite = null, onReveal = null }) {
  const favoriteSet = useMemo(() => new Set(favorites ?? []), [favorites]);
  const rowRefs = useRef({});
  const list = useRef(null);
  const anchor = useRef(null);
  const [picked, setPicked] = useState(() => new Set());
  const [menu, setMenu] = useState(null);
  // The date line changes at midnight; once a minute is enough.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  // A new list (folder, search, workspace) starts with nothing chosen, as Swift's does.
  useEffect(() => { setPicked(new Set()); anchor.current = null; setMenu(null); }, [scope]);
  // Cards that left the list (removed, renamed, filtered out) leave the choice.
  const chosen = useMemo(() => pickedInOrder(picked, entries), [picked, entries]);
  const choosing = chosen.length > 1;

  // The open card is scrolled into view when it changes, as Swift's list does.
  const selectedIndex = useMemo(() => entries.findIndex(entry => entry.id === selected), [entries, selected]);
  useEffect(() => {
    if (selectedIndex >= 0) rowRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const printable = entry => Boolean(onPrint) && !entry.manuscript;

  function onRowClick(event, entry, index) {
    const toggle = event.metaKey || event.ctrlKey, range = event.shiftKey;
    if ((toggle || range) && printable(entry)) {
      const next = pickCards(picked, entries.filter(printable), entries.filter(printable).indexOf(entry),
        { toggle, range, anchor: anchor.current == null ? null : entries.filter(printable).findIndex(item => item.id === anchor.current), current: selected });
      if (!range) anchor.current = entry.id;
      if (next.size > 1) { setPicked(next); return; }
      setPicked(new Set());
      const only = entries.find(item => next.has(item.id));
      if (only && only.id !== selected && !busy) actions.current.openFromLibrary(only);
      return;
    }
    anchor.current = entry.id;
    setPicked(new Set());
    if (!busy) actions.current.openFromLibrary(entry);
  }

  function openMenu(entry, index, x, y) {
    const items = [];
    if (entry.id !== selected) items.push({ label: 'Open', run: () => { if (!busy) actions.current.openFromLibrary(entry); }, disabled: busy });
    if (!entry.manuscript && entry.id !== primary) {
      items.push({ label: 'Open Beside', run: () => actions.current.openBeside(entry), disabled: busy });
      if (actions.current.openInNewPane) {
        items.push({ label: 'Open in New Pane', run: () => actions.current.openInNewPane?.(entry), disabled: busy });
      }
    }
    if (printable(entry)) {
      items.push('-');
      if (choosing && picked.has(entry.id)) items.push({ label: `Print ${chosen.length} Selected Cards`, run: () => onPrint(chosen), disabled: busy });
      items.push({ label: 'Print Card', run: () => onPrint([entry]), disabled: busy });
      items.push(picked.has(entry.id) && choosing
        ? { label: 'Deselect for Printing', run: () => setPicked(previous => { const next = new Set(previous); next.delete(entry.id); return next; }) }
        : { label: 'Select for Printing', run: () => setPicked(previous => pickCards(previous, entries.filter(printable), entries.filter(printable).indexOf(entry), { toggle: true, current: selected })) });
    }
    items.push('-');
    if (onToggleFavorite && !entry.manuscript) {
      const favorite = favoriteSet.has(entry.id);
      items.push({ label: favorite ? 'Remove from Favorites' : 'Add to Favorites', run: () => onToggleFavorite(entry.id) });
    }
    if (onReveal && !entry.external) items.push({ label: REVEAL_LABEL, run: () => onReveal(entry.id) });
    items.push({ label: 'Copy Link', run: () => navigator.clipboard?.writeText(`[[${entry.id.replace(/\.md$/i, '')}]]`) });
    setMenu({ x, y, items, index });
  }

  function onRowMenu(event, entry, index) {
    event.preventDefault();
    openMenu(entry, index, event.clientX, event.clientY);
  }

  function onKeyDown(event) {
    const row = event.target.closest?.('.library-card[data-index]');
    if (!row) return;
    const index = Number(row.dataset.index);
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      const box = row.getBoundingClientRect();
      openMenu(entries[index], index, box.left + 24, box.top + 24);
      return;
    }
    if (event.key === 'Escape' && choosing) { event.preventDefault(); setPicked(new Set()); return; }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (busy) return;
      if (entries[index].id === selected) actions.current.focusLibraryEditor();
      else Promise.resolve(actions.current.openFromLibrary(entries[index], true)).then(opened => {
        if (opened) requestAnimationFrame(() => actions.current.focusLibraryEditor());
      });
      return;
    }
    const viewport = list.current?.closest('.library-results') ?? list.current;
    const page = Math.max(1, Math.floor((viewport?.clientHeight ?? 900) / (row.offsetHeight || 90)));
    const next = nextIndex(event.key, index, entries.length, page);
    if (next == null) return;
    event.preventDefault();
    if (next === index || busy) return;
    setPicked(new Set());
    anchor.current = entries[next].id;
    rowRefs.current[next]?.focus();
    rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
    actions.current.openFromLibrary(entries[next], true);
  }

  return <>
    <ul id="cards" className={`library-cards${choosing ? ' library-choosing' : ''}`} ref={list} onKeyDown={onKeyDown} aria-label="Cards"
      aria-multiselectable={onPrint ? 'true' : undefined}>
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
        picked={choosing && picked.has(entry.id)} favorite={favoriteSet.has(entry.id)} primary={primary} busy={busy} now={now} actions={actions} rowRefs={rowRefs}
        onRowClick={onRowClick} onRowMenu={onRowMenu} />)}
      {!entries.length && !draft && emptyMessage && <li className="library-empty">{emptyMessage}</li>}
    </ul>
    {choosing && <div className="library-selection-bar" role="status">
      <span>{chosen.length} selected</span>
      <button type="button" className="library-selection-print" disabled={busy} onClick={() => onPrint(chosen)}>
        <Icon name="printer" /> Print
      </button>
      <button type="button" className="library-selection-clear" aria-label="Clear selection" title="Clear selection"
        onClick={() => setPicked(new Set())}><Icon name="clear" /></button>
    </div>}
    {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={focusRow => {
      const index = menu.index;
      setMenu(null);
      if (focusRow) rowRefs.current[index]?.focus();
    }} />}
  </>;
});

/** Drag the sidebar's right edge (or use the arrow keys on it) to change its width, 180–460 pt as in Swift. */
export function LibraryWidthHandle() {
  const handle = useRef(null);
  const [width, setWidth] = useState(() => {
    try { return clampWidth(Number(localStorage.getItem('library-width')) || 238); } catch { return 238; }
  });
  useLayoutEffect(() => {
    handle.current?.closest('.workspace')?.style.setProperty('--library-width', `${width}px`);
  }, [width]);
  const save = value => { try { localStorage.setItem('library-width', String(value)); } catch { /* storage unavailable */ } };
  function onPointerDown(event) {
    event.preventDefault();
    const start = event.clientX, from = width, target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    let latest = from;
    const move = next => { latest = clampWidth(from + next.clientX - start); setWidth(latest); };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      save(latest);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }
  function onKeyDown(event) {
    const step = event.shiftKey ? 40 : 10;
    const delta = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
    if (!delta) return;
    event.preventDefault();
    const next = clampWidth(width + delta);
    setWidth(next);
    save(next);
  }
  return <div ref={handle} className="library-width-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar"
    aria-valuemin={180} aria-valuemax={460} aria-valuenow={Math.round(width)} tabIndex={0}
    onPointerDown={onPointerDown} onKeyDown={onKeyDown} onDoubleClick={() => { setWidth(238); save(238); }} />;
}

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
