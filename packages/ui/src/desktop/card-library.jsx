import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { SORTS, cardKind, clampWidth, isExposition, manuscriptName, nextIndex, pickCards, pickedInOrder, pushRecent, rowMeta, toggleListed } from './card-library.js';
import { Icon } from './library-icons.jsx';
import { displayCardTitle } from './app-layout.js';
import { cardLink } from './card-links.js';
import { shouldCollapse, startPaneDrag } from './pane-drag.js';
import { cardDrop, manuscriptDrop, MANUSCRIPT_DRAG_TYPE, parentOf, readCardDrag, reorderedIds, trashPrompt, writeCardDrag, writeManuscriptDrag } from './library-file-ops.js';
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
  const remapLibraryLists = useCallback((moved, removed) => {
    const remap = (key, previous) => {
      const next = [...new Set(previous.filter(id => !removed.has(id)).map(id => moved.get(id) ?? id))];
      writeList(key, next);
      return next;
    };
    setRecents(previous => remap(recentKey, previous));
    setFavorites(previous => remap(favoriteKey, previous));
  }, [recentKey, favoriteKey]);
  return { recents, favorites, toggleFavorite, remapLibraryLists };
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

/** A yes/no question (Swift's NSAlert): Return or the button confirms, Escape cancels. */
export function ConfirmDialog({ request, done }) {
  const dialog = useRef(null);
  const confirm = useRef(null);
  const suppress = useRef(null);
  useLayoutEffect(() => {
    if (!request) return;
    if (suppress.current) suppress.current.checked = false;
    if (!dialog.current.open) dialog.current.showModal();
    requestAnimationFrame(() => confirm.current?.focus());
  }, [request]);
  if (!request) return null;
  const finish = answer => {
    const remember = answer && Boolean(suppress.current?.checked);
    dialog.current?.close();
    done(answer, remember);
  };
  return <dialog ref={dialog} className="library-name-dialog" aria-label={request.title} onCancel={event => { event.preventDefault(); finish(false); }}>
    <h2>{request.title}</h2>
    {request.message && <p>{request.message}</p>}
    {request.suppression && <label className="library-confirm-suppression">
      <input type="checkbox" ref={suppress} />{request.suppression}
    </label>}
    <div className="library-name-actions">
      <button type="button" onClick={() => finish(false)}>Cancel</button>
      <button type="button" className="primary" onClick={() => finish(true)}
        ref={node => { confirm.current = node; node?.setAttribute('autofocus', ''); }}>{request.confirm ?? 'OK'}</button>
    </div>
  </dialog>;
}

/** Choose a vault folder ("" is the top of the vault), for Move to…. */
export function FolderPickerDialog({ request, done }) {
  const dialog = useRef(null);
  const field = useRef(null);
  const [value, setValue] = useState('');
  useLayoutEffect(() => {
    if (!request) return;
    setValue(request.folders.find(path => path !== request.exclude) ?? '');
    if (!dialog.current.open) dialog.current.showModal();
    requestAnimationFrame(() => field.current?.focus());
  }, [request]);
  if (!request) return null;
  const finish = answer => { dialog.current?.close(); done(answer); };
  return <dialog ref={dialog} className="library-name-dialog" aria-label={request.title} onCancel={event => { event.preventDefault(); finish(null); }}>
    <form method="dialog" onSubmit={event => { event.preventDefault(); finish(value); }}>
      <h2>{request.title}</h2>
      {request.message && <p>{request.message}</p>}
      <select ref={field} value={value} aria-label="Folder" onChange={event => setValue(event.target.value)}>
        <option value="">Top of the vault</option>
        {request.folders.map(path => <option key={path} value={path} disabled={path === request.exclude}>{path}</option>)}
      </select>
      <div className="library-name-actions">
        <button type="button" onClick={() => finish(null)}>Cancel</button>
        <button type="submit" className="primary" disabled={value === request.exclude}>Move</button>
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

/** Rows drawn at first and added per step; extra rows drawn past the open card; a row's usual height. */
const LIST_PAGE = 200, LIST_MARGIN = 40, LIST_ROW = 94;

const CardRow = memo(function CardRow({ entry, index, current, tabStop, picked, favorite, primary, busy, now, actions, rowRefs, onRowClick, onRowMenu, drag, showColors, showTheme }) {
  const kind = cardKind(entry);
  const meta = rowMeta(entry, now);
  const theme = entry.tags?.[0] ?? entry.theme;
  return <li className="library-card-row"
    onDragOver={drag ? event => drag.over(event, entry) : undefined} onDragLeave={drag ? event => drag.leave(event) : undefined}
    onDrop={drag ? event => drag.drop(event, entry) : undefined}>
    <button type="button" className="library-card" data-index={index} title={entry.id} tabIndex={tabStop ? 0 : -1}
      draggable={drag && !busy ? 'true' : undefined} onDragStart={drag ? event => drag.start(event, entry) : undefined}
      onDragEnd={drag ? () => drag.end() : undefined}
      ref={node => { if (node) rowRefs.current[index] = node; else delete rowRefs.current[index]; }}
      aria-current={current ? 'true' : undefined} aria-pressed={picked || undefined} aria-disabled={busy || undefined}
      onClick={event => onRowClick(event, entry, index)} onContextMenu={event => onRowMenu(event, entry, index)}>
      <span className="library-card-heading">
        {showColors && entry.color && <span className="card-label-mark" data-color={entry.color} role="img" aria-label={`Colour label: ${entry.color}`} />}
        <span className="library-card-title">{entry.manuscript ? manuscriptName(entry.id) : displayCardTitle(entry.title)}</span>
        {showTheme && theme && <span className="library-card-theme" title={`Theme: #${theme}`}>#{theme}</span>}
        {favorite && <Icon name="starFill" title="Favorite" className="library-card-star" />}</span>
      <span className="library-card-preview">{entry.preview || 'No additional text'}</span>
      <span className="library-card-meta">
        {kind && <Icon name={kind} title={KIND_TITLES[kind]} className="library-card-kind" />}
        <span>{meta}</span>
      </span>
    </button>
    {!entry.manuscript && entry.id !== primary && <button type="button" className="library-open-beside"
      aria-disabled={busy || undefined} aria-label={`Open ${displayCardTitle(entry.title)} beside`} title="Open Beside" tabIndex={-1}
      onClick={() => { if (!busy) actions.current.openBeside(entry); }}><Icon name="openBeside" /></button>}
  </li>;
});

/** A small popup menu at a point: arrow keys, Return, Escape, click outside to close. */
export function PopupMenu({ x, y, items, close }) {
  const menus = useRef(null);
  const root = useRef(null);
  const buttons = useRef([]);
  const childMenu = useRef(null);
  const childButtons = useRef([]);
  const [submenu, setSubmenu] = useState(null);
  const parentItem = submenu && items[submenu.index];
  useLayoutEffect(() => {
    const menu = root.current;
    if (!menu) return;
    const box = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - box.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - box.height - 4))}px`;
    (buttons.current.find(button => button && !button.disabled) ?? menu).focus();
  }, [x, y]);
  useLayoutEffect(() => {
    const menu = childMenu.current;
    const parent = submenu && buttons.current[submenu.index];
    if (!menu || !parent) return;
    const { width, height } = menu.getBoundingClientRect();
    const { left, right, top } = parent.getBoundingClientRect();
    const openLeft = right + width + 2 > window.innerWidth;
    menu.style.left = `${Math.max(2, openLeft ? left - width + 2 : right - 2)}px`;
    menu.style.top = `${Math.max(4, Math.min(top, window.innerHeight - height - 4))}px`;
    if (submenu.focus) childButtons.current.find(button => button && !button.disabled)?.focus();
  }, [submenu]);

  function closeSubmenu() {
    if (!submenu) return;
    buttons.current[submenu.index]?.focus();
    setSubmenu(null);
  }
  function openSubmenu(index, focus) {
    setSubmenu(previous => previous?.index === index && (!focus || previous.focus) ? previous : { index, focus });
  }
  useEffect(() => {
    const outside = event => { if (!menus.current?.contains(event.target)) close(false); };
    const away = () => close(false);
    // Escape closes the menu wherever focus is (it may stay on the row when every item is unavailable).
    const escape = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (submenu) closeSubmenu();
      else close(true);
    };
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
  }, [close, submenu]);
  function onKeyDown(event, nested = false) {
    const live = (nested ? childButtons : buttons).current.filter(button => button && !button.disabled);
    const index = live.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step) { event.preventDefault(); live[(index + step + live.length) % live.length]?.focus(); }
    else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); (event.key === 'Home' ? live[0] : live.at(-1))?.focus(); }
    else if (event.key === 'Tab') { event.preventDefault(); close(true); }
    else if (event.key === 'ArrowLeft' && nested) { event.preventDefault(); closeSubmenu(); }
    else if (event.key === 'ArrowRight' && !nested) {
      const anchor = buttons.current.indexOf(document.activeElement);
      if (items[anchor]?.children?.length) {
        event.preventDefault();
        openSubmenu(anchor, true);
      }
    }
  }
  return <div className="library-popup-menus" ref={menus} onContextMenu={event => event.preventDefault()}>
  <div className="library-menu library-context-menu" role="menu" tabIndex={-1} ref={root} style={{ left: x, top: y }}
    onKeyDown={event => onKeyDown(event)}>
    {items.map((item, index) => item === '-' ? <div key={index} className="library-menu-separator" role="separator" /> :
      <button key={index} type="button" role="menuitem" disabled={item.disabled} ref={node => { buttons.current[index] = node; }}
        aria-haspopup={item.children?.length ? 'menu' : undefined}
        aria-expanded={item.children?.length ? submenu?.index === index : undefined}
        onPointerEnter={event => {
          if (event.pointerType === 'touch') return;
          if (item.children?.length && !item.disabled) openSubmenu(index, false);
          else setSubmenu(null);
        }}
        onClick={() => {
          if (item.children?.length) openSubmenu(index, true);
          else { close(true); item.run(); }
        }}>{item.label}{item.children?.length ? <Icon name="chevron" /> : null}</button>)}
  </div>
  {parentItem?.children?.length ? <div className="library-menu library-context-submenu" role="menu"
    aria-label={parentItem.label} ref={childMenu} onKeyDown={event => onKeyDown(event, true)}>
    {parentItem.children.map((item, index) => <button key={index} type="button" role="menuitem" disabled={item.disabled}
      style={{ paddingInlineStart: 12 + (item.depth ?? 0) * 12 }} ref={node => { childButtons.current[index] = node; }}
      onClick={() => { close(true); item.run(); }}>{item.label}</button>)}
  </div> : null}
  </div>;
}

export const CardList = memo(function CardList({ entries, allCards = entries, draft, selected, primary, busy, actions, emptyMessage, manuscriptFolder, showColors = true, showTheme = false,
  scope = '', onPrint = null, favorites = null, onToggleFavorite = null, onReveal = null, onCopyDeepLink = null, fileActions = null, folders = [], here = '' }) {
  const favoriteSet = useMemo(() => new Set(favorites ?? []), [favorites]);
  const rowRefs = useRef({});
  const list = useRef(null);
  const anchor = useRef(null);
  const [picked, setPicked] = useState(() => new Set());
  const [menu, setMenu] = useState(null);
  // File actions (Swift's card menu and drops); each appears only when the app supplies it.
  const [namePrompt, setNamePrompt] = useState(null);
  const [confirmPrompt, setConfirmPrompt] = useState(null);
  const [folderPrompt, setFolderPrompt] = useState(null);
  const dragged = useRef(null);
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

  // Large lists are drawn a page at a time: the first rows, more as the list scrolls near its end or the
  // keyboard moves past them, and always through the open card. Every drawn row costs the browser work
  // on each frame (5,000 rows added about 20 ms to every preview, 17 Dec), so rows far below are left out;
  // a spacer keeps the scroll bar the length of the whole list.
  const [shown, setShown] = useState(LIST_PAGE);
  const [rowHeight, setRowHeight] = useState(LIST_ROW);
  const want = useRef(null); // { index, focus } to scroll to (and focus) once that row is drawn
  const [reveal, setReveal] = useState(null);
  // A new list starts at its top with one page drawn (before the scroll check below, which would otherwise
  // see the old list's scroll position and draw every row).
  useLayoutEffect(() => {
    const viewport = list.current?.closest('.library-results') ?? list.current?.parentElement;
    if (viewport) viewport.scrollTop = 0;
    setShown(LIST_PAGE);
  }, [scope]);
  const revealIndex = reveal ? entries.findIndex(entry => entry.id === reveal) : -1;
  const limit = Math.min(entries.length, Math.max(shown, selectedIndex + 1 + LIST_MARGIN, revealIndex + 1 + LIST_MARGIN));
  const drawn = useMemo(() => limit < entries.length ? entries.slice(0, limit) : entries, [entries, limit]);
  useLayoutEffect(() => {
    if (limit >= entries.length) return;
    const row = list.current?.querySelector('.library-card-row:not(.library-draft-row)');
    if (!row) return;
    const measure = () => { if (row.offsetHeight) setRowHeight(row.offsetHeight); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [drawn, limit, entries.length]);
  useEffect(() => {
    const viewport = list.current?.closest('.library-results') ?? list.current?.parentElement;
    if (!viewport || limit >= entries.length) return;
    const more = () => {
      const bottom = viewport.scrollTop + viewport.clientHeight;
      const end = list.current?.querySelector(':scope > .library-list-spacer')?.offsetTop ?? Infinity;
      if (bottom + 1200 < end) return;
      setShown(count => Math.max(count, limit + LIST_PAGE, Math.ceil(bottom / rowHeight) + LIST_PAGE));
    };
    more();
    viewport.addEventListener('scroll', more, { passive: true });
    return () => viewport.removeEventListener('scroll', more);
  }, [limit, entries.length, rowHeight]);
  useLayoutEffect(() => {
    const target = want.current;
    if (!target || !rowRefs.current[target.index]) return;
    want.current = null;
    if (target.focus) rowRefs.current[target.index].focus({ preventScroll: true });
    rowRefs.current[target.index].scrollIntoView({ block: 'nearest' });
  });
  // Show in Library (main.jsx) asks for a card that may be past the drawn rows.
  useEffect(() => {
    const onReveal = event => setReveal(event.detail?.id ?? null);
    window.addEventListener('notebauer-reveal-card', onReveal);
    return () => window.removeEventListener('notebauer-reveal-card', onReveal);
  }, []);
  useEffect(() => {
    if (revealIndex < 0) return;
    want.current = { index: revealIndex, focus: true };
    setReveal(null);
  }, [revealIndex]);
  useEffect(() => {
    if (selectedIndex < 0) return;
    if (rowRefs.current[selectedIndex]) rowRefs.current[selectedIndex].scrollIntoView({ block: 'nearest' });
    else want.current = { index: selectedIndex, focus: false };
  }, [selectedIndex]);

  const printable = entry => Boolean(onPrint) && !entry.manuscript;
  const selectable = entry => !entry.manuscript && Boolean(onPrint || fileActions?.convertCards);

  function onRowClick(event, entry, index) {
    const toggle = event.metaKey || event.ctrlKey, range = event.shiftKey;
    if ((toggle || range) && selectable(entry)) {
      const available = entries.filter(selectable);
      const next = pickCards(picked, available, available.indexOf(entry),
        { toggle, range, anchor: anchor.current == null ? null : available.findIndex(item => item.id === anchor.current), current: selected });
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
    if (fileActions?.createFolder && !entry.external) {
      const inFolder = parentOf(entry.id);
      items.push('-');
      if (fileActions.newCardIn && !entry.manuscript) items.push({ label: 'New Card Here', disabled: busy, run: () => fileActions.newCardIn(inFolder) });
      if (fileActions.newManuscriptIn && entry.manuscript) items.push({ label: 'New Manuscript Here', disabled: busy, run: () => fileActions.newManuscriptIn(inFolder) });
      items.push({ label: 'New Folder Here…', disabled: busy, run: () => askNewFolder(inFolder) });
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
    items.push({ label: 'Copy Link', run: () => navigator.clipboard?.writeText(cardLink(entry.id, allCards)) });
    if (onCopyDeepLink && !entry.external) items.push({ label: 'Copy Deep Link', run: () => onCopyDeepLink(entry) });
    if (entry.manuscript && fileActions?.organizeManuscript) {
      items.push({ label: 'Rename File…', disabled: busy, run: () => fileActions.organizeManuscript('rename', entry.id) },
        { label: 'Move to Manuscript Folder…', disabled: busy, run: () => fileActions.organizeManuscript('move', entry.id) },
        { label: 'Move to Project Folder…', disabled: busy, run: () => setFolderPrompt({
          title: `Move “${manuscriptName(entry.id)}” to a Folder`,
          message: 'The file stays a manuscript.', exclude: parentOf(entry.id),
          ids: [entry.id], folders: folders.filter(path => !isExposition(path)),
        }) },
        { label: 'Move to Library as Card…', disabled: busy, run: () => setFolderPrompt({
          title: `Convert “${manuscriptName(entry.id)}” to a card`,
          message: 'This moves the manuscript and changes it into a card.', asCard: true, exclude: parentOf(entry.id),
          ids: [entry.id], folders: folders.filter(path => !isExposition(path)),
        }) });
      if (fileActions.reorderManuscripts) {
        const ids = entries.map(item => item.id);
        items.push({ label: 'Move Earlier', disabled: busy || index === 0,
          run: () => fileActions.reorderManuscripts(reorderedIds(ids, [entry.id], ids[index - 1])) },
        { label: 'Move Later', disabled: busy || index === ids.length - 1,
          run: () => fileActions.reorderManuscripts(reorderedIds(ids, [entry.id], ids[index + 2])) });
      }
    }
    // A manuscript goes to the Trash like a card (Finder can put it back); its research references stay in
    // .kaster-boards.json, as Swift leaves them.
    if (fileActions?.trashCard && entry.manuscript && !entry.external) items.push('-', { label: 'Move to Trash', disabled: busy,
      run: () => setConfirmPrompt({ ...trashPrompt(entry.id, entry.id === primary || entry.id === selected), id: entry.id,
        title: 'Move this manuscript to Trash?',
        message: `${entry.id.split('/').pop()} will move to the Trash, where Finder can put it back. Its research cards stay where they are.` }) });
    if (fileActions?.addToIndex && !entry.manuscript && !entry.external) {
      items.push({ label: 'Add to Index…', disabled: busy, run: () => fileActions.addToIndex(entry) });
    }
    if (fileActions?.makeSection && !entry.manuscript && !entry.external) {
      items.push({ label: 'Make Chapter from Card', disabled: busy, run: () => fileActions.makeSection(entry, 1) },
        { label: 'Make Section from Card', disabled: busy, run: () => fileActions.makeSection(entry, 2) });
    }
    if (fileActions && !entry.manuscript && !entry.external) {
      const group = choosing && picked.has(entry.id) ? chosen.filter(card => !card.manuscript).map(card => card.id) : [entry.id];
      const many = group.length > 1;
      items.push('-');
      if (fileActions.convertCards) items.push({
        label: many ? `Convert ${group.length} Cards to Manuscripts` : 'Convert to Manuscript', disabled: busy,
        run: () => { setPicked(new Set()); void fileActions.convertCards(group); },
      });
      if (fileActions.moveCards) {
        items.push({ label: many ? `Move ${group.length} Cards to…` : 'Move to…', disabled: busy, run: () => setFolderPrompt({
          title: many ? `Move ${group.length} Cards to` : `Move “${entry.title}” to`, folders: folders.filter(path => !isExposition(path)), ids: group,
          exclude: group.every(id => parentOf(id) === parentOf(group[0])) ? parentOf(group[0]) : null,
        }) });
        if (fileActions.createFolder) items.push({ label: 'Move to New Folder…', disabled: busy, run: () => setNamePrompt({
          kind: 'newFolder', ids: group, title: many ? `Move ${group.length} Cards to a New Folder` : `Move “${entry.title}” to a New Folder`,
          placeholder: 'Folder name', confirm: 'Move',
        }) });
      }
      if (!many) {
        if (fileActions.labelCard) items.push({ label: 'Colour Label…', disabled: busy, run: () => fileActions.labelCard(entry) });
        if (fileActions.renameCard) items.push({ label: 'Rename File…', disabled: busy, run: () => setNamePrompt({
          kind: 'rename', ids: [entry.id], title: 'Rename card', initial: entry.title, confirm: 'Rename', placeholder: 'Title',
          message: "Changes the card's title and filename together and updates links to it. Links with their own label keep the label.",
        }) });
        if (fileActions.trashCard) items.push({ label: 'Move to Trash', disabled: busy, run: () => setConfirmPrompt({
          ...trashPrompt(entry.id, entry.id === primary || entry.id === selected), id: entry.id,
        }) });
      }
    }
    setMenu({ x, y, items, index });
  }

  // Drag a card onto a card (Swift): same folder reorders (Manual), another folder moves it there.
  const drag = useMemo(() => !fileActions?.moveCards ? null : {
    start(event, entry) {
      const ids = choosing && picked.has(entry.id) ? chosen.filter(card => !card.manuscript).map(card => card.id) : [entry.id];
      dragged.current = ids;
      if (entry.manuscript) writeManuscriptDrag(event.dataTransfer, ids, allCards);
      else writeCardDrag(event.dataTransfer, ids, allCards);
    },
    end() {
      dragged.current = null;
      list.current?.querySelectorAll('.library-drop-target, [data-manuscript-insert]').forEach(node => {
        node.classList.remove('library-drop-target');
        delete node.dataset.manuscriptInsert;
      });
    },
    over(event, entry) {
      const manuscript = !entry || entry.manuscript;
      const canDrop = manuscript
        ? fileActions.moveManuscripts && event.dataTransfer.types.includes(MANUSCRIPT_DRAG_TYPE) : dragged.current;
      if (busy || !canDrop || dragged.current?.includes(entry?.id)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      if (manuscript) {
        const row = event.currentTarget.getBoundingClientRect();
        event.currentTarget.dataset.manuscriptInsert = !entry || event.clientY < row.top + row.height / 2 ? 'before' : 'after';
      } else event.currentTarget.classList.add('library-drop-target');
    },
    leave(event) {
      event.currentTarget.classList.remove('library-drop-target');
      delete event.currentTarget.dataset.manuscriptInsert;
    },
    drop(event, entry) {
      event.preventDefault();
      event.currentTarget.classList.remove('library-drop-target');
      delete event.currentTarget.dataset.manuscriptInsert;
      const manuscript = !entry || entry.manuscript;
      const ids = manuscript
        ? event.dataTransfer.types.includes(MANUSCRIPT_DRAG_TYPE) && readCardDrag(event.dataTransfer).ids
        : dragged.current;
      dragged.current = null;
      if (busy || !ids || ids.includes(entry?.id)) return;
      if (manuscript) {
        if (!ids.every(id => allCards.some(card => card.id === id && card.manuscript))) return;
        const row = event.currentTarget.getBoundingClientRect();
        const plan = manuscriptDrop(entries.map(item => item.id), ids, entry?.id, event.clientY >= row.top + row.height / 2, manuscriptFolder);
        if (!plan) return;
        if (plan.moved.length) fileActions.moveManuscripts?.(plan);
        else fileActions.reorderManuscripts?.(plan.order);
        return;
      }
      const plan = ids && cardDrop(entries.filter(card => !card.manuscript).map(card => card.id), ids, entry.id);
      if (!plan) return;
      if (plan.kind === 'move') fileActions.moveCards(plan.ids, plan.folder);
      else fileActions.reorderCards?.(plan.ids);
    },
  }, [fileActions, choosing, picked, chosen, entries, allCards, busy, manuscriptFolder]);

  function askNewFolder(parent) {
    setNamePrompt({ kind: 'createFolder', parent, title: parent ? `New Folder in ${parent.split('/').at(-1)}` : 'New Folder',
      placeholder: 'Folder name', confirm: 'Create' });
  }

  // Right-click the list's empty space (Swift): new card or folder in the folder shown.
  function onListMenu(event) {
    if (event.target.closest?.('.library-card, .library-popup-menus') || !fileActions?.createFolder) return;
    event.preventDefault();
    const items = [];
    if (fileActions.newCardIn && !manuscriptFolder) items.push({ label: 'New Card Here', disabled: busy, run: () => fileActions.newCardIn(here) });
    if (fileActions.newManuscriptIn && (manuscriptFolder || here)) items.push({ label: 'New Manuscript Here', disabled: busy, run: () => fileActions.newManuscriptIn(manuscriptFolder || here) });
    items.push({ label: 'New Folder Here…', disabled: busy, run: () => askNewFolder(here) });
    setMenu({ x: event.clientX, y: event.clientY, items, index: -1 });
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
    if (rowRefs.current[next]) {
      rowRefs.current[next].focus();
      rowRefs.current[next].scrollIntoView({ block: 'nearest' });
    } else {
      want.current = { index: next, focus: true };
      setShown(count => Math.max(count, next + 1 + LIST_MARGIN));
    }
    actions.current.openFromLibrary(entries[next], true);
  }

  const endLabel = !entries.length && !draft ? emptyMessage : null;
  // One Tab stop for the whole list, as in Swift: the open card, else the first. Arrow keys move inside;
  // Open Beside stays on the mouse and in the card menu (Shift-F10).
  const tabStop = Math.max(0, entries.findIndex(entry => entry.id === selected));
  return <>
    <ul id="cards" className={`library-cards${choosing ? ' library-choosing' : ''}`} ref={list} onKeyDown={onKeyDown} onContextMenu={onListMenu} aria-label="Cards"
      aria-multiselectable={onPrint || fileActions?.convertCards ? 'true' : undefined}>
      {draft && <li className="library-card-row library-draft-row">
        <div className="library-card" aria-current="true">
          <span className="library-card-title">{draft.title}</span>
          <span className="library-card-meta">
            <Icon name="draft" className="library-card-kind" />
            <span>{draft.draftFolder ? `Unsaved draft · ${draft.draftFolder}` : 'Unsaved draft'}</span>
          </span>
        </div>
      </li>}
      {drawn.map((entry, index) => <CardRow key={entry.id} entry={entry} index={index} current={selected === entry.id} tabStop={index === tabStop}
        picked={choosing && picked.has(entry.id)} favorite={favoriteSet.has(entry.id)} primary={primary} busy={busy} now={now} actions={actions} rowRefs={rowRefs} showColors={showColors}
        onRowClick={onRowClick} onRowMenu={onRowMenu} drag={drag} showTheme={showTheme} />)}
      {limit < entries.length && <li className="library-list-spacer" role="presentation" aria-hidden="true"
        style={{ height: (entries.length - limit) * rowHeight }} />}
      {manuscriptFolder && fileActions?.moveManuscripts && drag ? <li className={endLabel ? 'library-empty library-manuscript-end' : 'library-manuscript-end'}
        role={endLabel ? undefined : 'presentation'} onDragOver={event => drag.over(event, null)}
        onDragLeave={drag.leave} onDrop={event => drag.drop(event, null)}>{endLabel}</li>
        : endLabel && <li className="library-empty">{endLabel}</li>}
    </ul>
    {choosing && <div className="library-selection-bar" role="status">
      <span>{chosen.length} selected</span>
      {onPrint && <button type="button" className="library-selection-print" disabled={busy} onClick={() => onPrint(chosen)}>
        <Icon name="printer" /> Print
      </button>}
      <button type="button" className="library-selection-clear" aria-label="Clear selection" title="Clear selection"
        onClick={() => setPicked(new Set())}><Icon name="clear" /></button>
    </div>}
    {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={focusRow => {
      const index = menu.index;
      setMenu(null);
      if (focusRow) rowRefs.current[index]?.focus();
    }} />}
    <NameDialog request={namePrompt} done={answer => {
      const request = namePrompt;
      setNamePrompt(null);
      if (!answer || !request) return;
      if (request.kind === 'rename') fileActions.renameCard(request.ids[0], answer);
      else if (request.kind === 'createFolder') fileActions.createFolder(request.parent, answer);
      else Promise.resolve(fileActions.createFolder('', answer)).then(folder => { if (folder) fileActions.moveCards(request.ids, folder); });
    }} />
    <ConfirmDialog request={confirmPrompt} done={yes => {
      const request = confirmPrompt;
      setConfirmPrompt(null);
      if (yes && request) fileActions.trashCard(request.id);
    }} />
    <FolderPickerDialog request={folderPrompt} done={folder => {
      const request = folderPrompt;
      setFolderPrompt(null);
      if (folder != null && request) fileActions.moveCards(request.ids.filter(id => parentOf(id) !== folder), folder, request.asCard);
    }} />
  </>;
});

/** Drag the sidebar's right edge (or use the arrow keys on it) to change its width, 180–460 pt as in Swift. */
export function LibraryWidthHandle({ onCollapse = null }) {
  const handle = useRef(null);
  const [width, setWidth] = useState(() => {
    try { return clampWidth(Number(localStorage.getItem('library-width')) || 238); } catch { return 238; }
  });
  useLayoutEffect(() => {
    handle.current?.closest('.workspace')?.style.setProperty('--library-width', `${width}px`);
  }, [width]);
  const save = value => { try { localStorage.setItem('library-width', String(value)); } catch { /* storage unavailable */ } };
  function onPointerDown(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    const from = width;
    const library = handle.current?.closest('#card-library');
    let closing = false;
    startPaneDrag(event, {
      onMove: delta => {
        setWidth(clampWidth(from + delta));
        closing = Boolean(onCollapse) && shouldCollapse(from + delta, 180);
        library?.toggleAttribute('data-collapsing', closing);
      },
      onEnd: (delta, canceled) => {
        library?.removeAttribute('data-collapsing');
        if (closing && !canceled) {
          // Close the sidebar and keep the width it had, for when it comes back.
          setWidth(from);
          onCollapse();
        } else save(clampWidth(from + delta));
      },
    });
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
    onPointerDown={onPointerDown} onKeyDown={onKeyDown} onDoubleClick={() => { setWidth(238); save(238); }}
    title={onCollapse ? 'Drag to resize · drag far left to hide the sidebar' : undefined} />;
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
