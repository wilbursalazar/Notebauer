import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { SMART_LISTS, ancestors, folderGroups, stacksByFolder, visibleFolders } from './card-library.js';
import { Icon } from './library-icons.jsx';
import { NameDialog, PopupMenu, REVEAL_LABEL } from './card-library.jsx';
import { DRAG_TYPE, folderDrop } from './library-file-ops.js';
import './card-library.css';

// The Library's folder tree, after Swift's NativeLibraryList: a "Folders" heading, rows that fold,
// and keyboard movement like an AppKit outline (arrows select, Right/Left open and close).

const HEIGHT_KEY = 'library-folder-height';
const EXPANDED_KEY = 'library-expanded-folders';
const clampHeight = value => Math.min(600, Math.max(80, Number.isFinite(value) ? value : 230));

function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

export default memo(function FolderBrowser({ folders, cards, selected, choose, busy, hidden, storageKey = '',
  smart = null, chooseSmart = null, counts = {}, actions = null, boards = null, lists = true }) {
  // lists={false}: the icon rail shows All Cards, Recent, Favorites and Unprinted (Swift), so the tree starts at Folders.
  const groups = useMemo(() => folderGroups(folders, cards), [folders, cards]);
  const expandedKey = `${EXPANDED_KEY}:${storageKey}`;
  const [expanded, setExpanded] = useState(() => new Set(readStored(expandedKey, [])));
  const [height, setHeight] = useState(() => clampHeight(readStored(HEIGHT_KEY, 230)));
  const [focusPath, setFocusPath] = useState(null);
  const tree = useRef(null);

  useEffect(() => { writeStored(expandedKey, [...expanded]); }, [expandedKey, expanded]);
  // A folder chosen elsewhere (or restored) is revealed, as Swift's outline does.
  useEffect(() => {
    if (!selected) return;
    const missing = ancestors(selected).filter(path => !expanded.has(path));
    if (missing.length) setExpanded(previous => new Set([...previous, ...missing]));
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  // Swift's rail lists (Recent, Favorites, Unprinted) come first, then the folder tree.
  const smartRows = useMemo(() => chooseSmart && lists ? SMART_LISTS.map(list => ({ path: ':' + list.key, name: list.title, depth: 0, parent: '',
    children: false, open: false, smart: list.key, icon: list.icon })) : [], [chooseSmart, lists]);
  // Board stacks are listed only when their rows can be chosen (they need chooseSmart).
  const stacks = useMemo(() => chooseSmart && boards?.length ? stacksByFolder(boards) : null, [chooseSmart, boards]);
  const rows = useMemo(() => [...smartRows, ...visibleFolders(groups, expanded, '', 0, [], stacks)], [smartRows, groups, expanded, stacks]);
  // All Cards is the unfiltered library: current when no list or folder is chosen.
  const isCurrent = row => row.smart === 'all' ? (smart === 'all' || (!smart && selected == null))
    : row.smart ? row.smart === smart : !smart && row.path === selected;
  const focused = rows.find(row => row.path === focusPath) ?? rows.find(isCurrent) ?? rows[0];

  useEffect(() => {
    if (!focusPath || !tree.current?.contains(document.activeElement)) return;
    tree.current.querySelector(`[data-path="${CSS.escape(focusPath)}"]`)?.focus();
  }, [focusPath, rows]);

  // Right-click menus and the New Folder prompt (Swift's libraryMenu and createFolder).
  const [menu, setMenu] = useState(null);
  const [nameRequest, setNameRequest] = useState(null);
  const latest = useRef({});
  const draggedFolder = useRef(null);
  latest.current = { selected, hidden, busy };
  function newFolder(parent) {
    if (!actions?.createFolder || latest.current.busy) return;
    setNameRequest({ kind: 'new', title: 'New Folder', parent, confirm: 'Create', placeholder: 'Folder name',
      message: parent ? `Create a folder inside ${parent}.` : 'Create a folder in your notes folder.' });
  }
  // ⇧⌘N: a new folder in the folder shown, as in Swift.
  useEffect(() => {
    const listener = event => {
      if (latest.current.hidden || !actions?.createFolder) return;
      event.preventDefault();
      newFolder(latest.current.selected ?? '');
    };
    window.addEventListener('notebauer-new-folder', listener);
    return () => window.removeEventListener('notebauer-new-folder', listener);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows.length) return null;

  // Drag cards or folders onto a folder (or the Folders heading, the vault's top) to move them.
  const canDrop = Boolean(actions?.moveCards || actions?.moveFolder);
  function dropOver(event, folder) {
    if (!canDrop || busy || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
    const moving = draggedFolder.current;
    if (moving != null && !folderDrop({ folder: moving }, folder)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    event.currentTarget.classList.add('library-drop-target');
  }
  function dropOn(event, folder) {
    event.preventDefault();
    event.currentTarget.classList.remove('library-drop-target');
    let payload = null;
    try { payload = JSON.parse(event.dataTransfer.getData(DRAG_TYPE) || 'null'); } catch { payload = null; }
    const plan = folderDrop(payload, folder);
    if (!plan || busy) return;
    if (plan.kind === 'move') actions.moveCards?.(plan.ids, plan.folder);
    else actions.moveFolder?.(plan.path, plan.into);
  }
  const dropProps = folder => canDrop ? {
    onDragOver: event => dropOver(event, folder),
    onDragLeave: event => event.currentTarget.classList.remove('library-drop-target'),
    onDrop: event => dropOn(event, folder),
  } : {};

  function folderMenu(row, x, y) {
    if (!actions) return;
    const items = [];
    if (row && !row.smart) {
      const name = row.name, count = actions.countIn?.(row.path) ?? 0;
      if (actions.printFolder) items.push({ label: `Print All Cards in ${name} (${count})`, disabled: busy || !count, run: () => actions.printFolder(row.path) }, '-');
      if (actions.newCardIn) items.push({ label: 'New Card Here', disabled: busy, run: () => actions.newCardIn(row.path) });
      items.push({ label: 'New Folder Inside…', disabled: busy, run: () => newFolder(row.path) });
      if (actions.renameFolder) items.push({ label: 'Rename Folder…', disabled: busy, run: () => setNameRequest({
        kind: 'rename', path: row.path, title: 'Rename Folder', initial: row.name, confirm: 'Rename', placeholder: 'Folder name',
        message: 'Cards inside keep their names; links that use the folder path are updated.',
      }) });
      if (actions.reveal) items.push({ label: REVEAL_LABEL, run: () => actions.reveal(row.path) });
    } else if (!row) {
      items.push({ label: 'New Folder…', disabled: busy, run: () => newFolder('') });
      if (selected) items.push({ label: `New Folder Inside ${selected.split('/').at(-1)}…`, disabled: busy, run: () => newFolder(selected) });
      if (actions.reveal) items.push('-', { label: REVEAL_LABEL, run: () => actions.reveal(selected ?? '') });
    }
    if (items.length) setMenu({ x, y, items, path: row?.path ?? null });
  }

  function setOpen(path, open) {
    setExpanded(previous => {
      if (previous.has(path) === open) return previous;
      const next = new Set(previous);
      if (open) next.add(path);
      else next.delete(path);
      return next;
    });
  }

  function select(row) {
    setFocusPath(row.path);
    if (busy || isCurrent(row)) return;
    if (row.smart === 'all') choose(null);
    else if (row.smart) chooseSmart(row.smart);
    else choose(row.path);
  }

  function onKeyDown(event) {
    const index = rows.findIndex(row => row.path === focused?.path);
    if (index < 0) return;
    const row = rows[index];
    let target = null;
    switch (event.key) {
      case 'ArrowDown': target = rows[Math.min(index + 1, rows.length - 1)]; break;
      case 'ArrowUp': target = rows[Math.max(index - 1, 0)]; break;
      case 'Home': target = rows[0]; break;
      case 'End': target = rows.at(-1); break;
      case 'ArrowRight':
        if (row.children && !row.open) setOpen(row.path, true);
        else if (row.open) target = rows[index + 1];
        break;
      case 'ArrowLeft':
        if (row.open) setOpen(row.path, false);
        else if (row.parent) target = rows.find(item => item.path === row.parent);
        break;
      case 'ContextMenu':
      case 'F10': {
        if (event.key === 'F10' && !event.shiftKey) return;
        const box = event.target.getBoundingClientRect?.();
        if (box) folderMenu(row, box.left + 24, box.top + 20);
        break;
      }
      case 'Enter':
      case ' ':
        if (!busy) { if (row.smart === 'all') choose(null); else if (row.smart) chooseSmart(row.smart); else choose(row.path); }
        break;
      default:
        return;
    }
    event.preventDefault();
    if (target && target !== row) select(target);
  }

  function startResize(event) {
    event.preventDefault();
    const start = event.clientY, from = height;
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    let latest = from;
    const move = moveEvent => { latest = clampHeight(from + moveEvent.clientY - start); setHeight(latest); };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      writeStored(HEIGHT_KEY, latest);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  function resizeWithKeys(event) {
    const step = event.shiftKey ? 40 : 10;
    const delta = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
    if (!delta) return;
    event.preventDefault();
    const next = clampHeight(height + delta);
    setHeight(next);
    writeStored(HEIGHT_KEY, next);
  }

  return <>
    <nav className="folder-browser library-folders" aria-label="Folders" hidden={hidden} style={{ height }}
      onContextMenu={event => {
        if (!actions) return;
        event.preventDefault();
        const item = event.target.closest?.('[data-path]');
        folderMenu(item ? rows.find(row => row.path === item.dataset.path) : null, event.clientX, event.clientY);
      }}>
      <h3>{smartRows.length ? 'Library' : 'Folders'}</h3>
      <ul role="tree" aria-label="Library and folders" ref={tree} onKeyDown={onKeyDown}>
        {rows.map((row, index) => {
          const current = isCurrent(row);
          const heading = smartRows.length > 0 && index === smartRows.length;
          return <React.Fragment key={row.path}>{heading && <li role="presentation" className="library-section-heading" {...dropProps('')}>Folders</li>}
          <li role="treeitem" data-path={row.path} aria-level={row.depth + 1}
            aria-expanded={row.children ? row.open : undefined} aria-selected={current}
            aria-disabled={busy || undefined} tabIndex={row === focused ? 0 : -1} title={row.path}
            className="library-folder" style={{ '--depth': row.depth }}
            onFocus={() => setFocusPath(row.path)} onClick={() => select(row)}
            {...(row.smart ? {} : dropProps(row.path))}
            draggable={!row.smart && actions?.moveFolder && !busy ? 'true' : undefined}
            onDragStart={!row.smart && actions?.moveFolder ? event => {
              draggedFolder.current = row.path;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ folder: row.path }));
            } : undefined}
            onDragEnd={() => { draggedFolder.current = null; }}>
            <span className={`library-disclosure${row.children ? '' : ' leaf'}`} aria-hidden="true"
              onClick={event => { if (!row.children) return; event.stopPropagation(); setOpen(row.path, !row.open); }}>
              {row.children && <Icon name="chevron" />}
            </span>
            <Icon name={row.smart ? row.icon : current ? 'folderFill' : 'folder'} className="library-folder-icon" />
            <span className="library-folder-name">{row.name}</span>
            {row.smart && (counts[row.smart] ?? row.count) != null && <span className="library-folder-count">{counts[row.smart] ?? row.count}</span>}
          </li></React.Fragment>;
        })}
      </ul>
    </nav>
    <div className="library-folder-resize" role="separator" aria-orientation="horizontal" aria-label="Resize folders"
      aria-valuemin={80} aria-valuemax={600} aria-valuenow={Math.round(height)} tabIndex={0} hidden={hidden}
      onPointerDown={startResize} onKeyDown={resizeWithKeys} />
    {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={focusRow => {
      const path = menu.path;
      setMenu(null);
      if (focusRow && path) tree.current?.querySelector(`[data-path="${CSS.escape(path)}"]`)?.focus();
    }} />}
    <NameDialog request={nameRequest} done={name => {
      const request = nameRequest;
      setNameRequest(null);
      if (!name || !request) return;
      if (request.kind === 'rename') { actions.renameFolder(request.path, name); return; }
      Promise.resolve(actions.createFolder(request.parent, name)).then(made => {
        if (made && request.parent) setOpen(request.parent, true);
      });
    }} />
  </>;
});
