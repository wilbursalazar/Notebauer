import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { SMART_LISTS, ancestors, folderGroups, isExposition, isStackKey, stackCards, stacksByFolder, visibleFolders } from './card-library.js';
import { Icon } from './library-icons.jsx';
import { NameDialog, PopupMenu, REVEAL_LABEL } from './card-library.jsx';
import { DRAG_TYPE, folderDrop, parentOf, readCardDrag, writeStackDrag } from './library-file-ops.js';
import './card-library.css';

// The Library's folder tree, after Swift's NativeLibraryList: a "Folders" heading, rows that fold,
// and keyboard movement like an AppKit outline (arrows select, Right/Left open and close).

const EXPANDED_KEY = 'library-expanded-folders';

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
  smart = null, chooseSmart = null, counts = {}, actions = null, boards = null, lists = true, onExposition, manuscriptCount,
  expositionCards = null, expositionRoot, expositionSelected = false, colours = {}, layout = 'tree', searching = false }) {
  // lists={false}: the icon rail shows Unfiled, Recent, Favorites and Unprinted (Swift), so the tree starts at Folders.
  const groups = useMemo(() => folderGroups(folders, cards), [folders, cards]);
  const expandedKey = `${EXPANDED_KEY}:${storageKey}`;
  const [expanded, setExpanded] = useState(() => new Set(readStored(expandedKey, [])));
  const [focusPath, setFocusPath] = useState(null);
  const tree = useRef(null);
  const hoveringFolder = useRef(null);
  useEffect(() => () => clearTimeout(hoveringFolder.current?.timer), []);

  useEffect(() => { writeStored(expandedKey, [...expanded]); }, [expandedKey, expanded]);
  // A folder chosen elsewhere (or restored) is revealed, as Swift's outline does.
  useEffect(() => {
    if (!selected) return;
    const missing = ancestors(selected).filter(path => !expanded.has(path));
    if (missing.length) setExpanded(previous => new Set([...previous, ...missing]));
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // ...and scrolled into the tree's own view (the tree scrolls apart from the cards).
  useEffect(() => {
    const row = tree.current?.querySelector('[aria-selected="true"]');
    if (row && tree.current?.contains(document.activeElement)) setFocusPath(row.dataset.path);
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, smart, expositionSelected]);

  // Swift's rail lists (Recent, Favorites, Unprinted) come first, then the folder tree.
  const smartRows = useMemo(() => chooseSmart && lists ? SMART_LISTS.map(list => ({ path: ':' + list.key, name: list.title, depth: 0, parent: '',
    children: false, open: false, smart: list.key, icon: list.icon })) : [], [chooseSmart, lists]);
  // Board stacks are listed only when their rows can be chosen (they need chooseSmart).
  // Only stacks with cards, and not a manuscript's (those mirror its sections and live in its Research pane): empty
  // and manuscript stacks crowded the folders and could not be removed (Wilbur, 17 Dec).
  const stacks = useMemo(() => {
    if (!chooseSmart || !boards?.length) return null;
    const result = new Map();
    for (const [folder, list] of stacksByFolder(boards, cards)) {
      const kept = list.filter(stack => stack.count > 0 && !stack.manuscript);
      if (kept.length) result.set(folder, kept);
    }
    return result;
  }, [chooseSmart, boards, cards]);
  useEffect(() => {
    if (hidden || busy || !isStackKey(smart)) return;
    const boardId = smart.split(':')[1];
    const parent = boards?.find(board => board.id === boardId)?.sourceFolder;
    if (stacks?.get(parent)?.some(stack => stack.key === smart)) return;
    if (parent && focusPath === ':' + smart && document.activeElement === document.body) {
      tree.current?.querySelector(`[data-path="${CSS.escape(parent)}"]`)?.focus();
    }
    choose(parent && folders.includes(parent) ? parent : null);
  }, [hidden, busy, smart, boards, stacks, folders, choose, focusPath]);
  const rows = useMemo(() => {
    const root = new Map(groups);
    // Manuscripts is one plain row for the real Manuscripts folder (Wilbur, 12 Dec): no made-up children. Every
    // other folder, the Exposition cards folder included, is listed by its real name where it is in the vault.
    const exposition = onExposition ? [{ path: ':exposition', name: 'Exposition', icon: 'manuscript', depth: 0,
      smart: 'exposition', count: manuscriptCount }] : [];
    return [...smartRows, ...exposition, ...visibleFolders(root, expanded, '', 0, [], stacks)];
  }, [smartRows, groups, expanded, stacks, Boolean(onExposition), manuscriptCount]);
  // Unfiled is current when no list or folder is chosen.
  const isCurrent = row => row.smart === 'all' ? (smart === 'all' || (!smart && selected == null))
    : row.smart === 'exposition' ? expositionSelected || smart === 'exposition' : row.smart ? row.smart === smart : !smart && row.path === selected;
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
  function cancelFolderHover() {
    clearTimeout(hoveringFolder.current?.timer);
    hoveringFolder.current = null;
  }
  function dropOver(event, folder, expand) {
    if (!canDrop || busy || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
    const moving = draggedFolder.current;
    if (moving != null && !folderDrop({ folder: moving }, folder)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    event.currentTarget.classList.add('library-drop-target');
    if (hoveringFolder.current?.path === folder) return;
    cancelFolderHover();
    if (expand) hoveringFolder.current = { path: folder, timer: setTimeout(() => setOpen(folder, true), 550) };
  }
  async function dropOn(event, folder, exposition = false) {
    event.preventDefault();
    cancelFolderHover();
    event.currentTarget.classList.remove('library-drop-target');
    const { ids, folder: source } = readCardDrag(event.dataTransfer);
    const manuscripts = ids.length > 0 && ids.every(isExposition);
    if (exposition) {
      // The Manuscripts row takes manuscripts only. Cards are used in a manuscript from its Research pane, as
      // references; a drop here never moves a card file (Wilbur, 12 Dec).
      if (!expositionRoot || !(isExposition(source) || manuscripts)) return;
      folder = expositionRoot;
    }
    const plan = folderDrop({ folder: source, cards: ids }, folder);
    if (!plan || busy) return;
    if (isExposition(folder)) {
      if (plan.kind === 'move' && plan.ids.some(id => !isExposition(id))) {
        await actions.convertCards?.(plan.ids, folder, true);
        return;
      }
      if (plan.kind === 'moveFolder' && !isExposition(plan.path)) {
        await actions.convertFolder?.(plan.path, folder, true);
        return;
      }
    }
    const collection = folder === expositionCards;
    if (collection && !(await actions.ensureExpositionCards())) return;
    const moved = plan.kind === 'move' ? await actions.moveCards?.(plan.ids, plan.folder)
      : await actions.moveFolder?.(plan.path, plan.into);
    if (collection && moved) choose(folder);
  }
  const dropProps = (folder, expand = false, exposition = false) => canDrop ? {
    onDragOver: event => dropOver(event, folder, expand),
    onDragLeave: event => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      event.currentTarget.classList.remove('library-drop-target');
      if (hoveringFolder.current?.path === folder) cancelFolderHover();
    },
    onDrop: event => dropOn(event, folder, exposition),
  } : {};

  function folderMenu(row, x, y) {
    if (!actions) return;
    const items = [];
    if ((row?.smart === 'exposition' || row?.manuscriptShelf) && expositionRoot) {
      items.push({ label: 'New Manuscript…', disabled: busy, run: () => actions.newBook(expositionRoot) },
        { label: 'Browse Expositions', disabled: busy, run: onExposition },
        ...(actions.newManuscriptIn ? [{ label: 'New Exposition Here', disabled: busy, run: () => actions.newManuscriptIn(expositionRoot) }] : []),
        { label: 'New Folder Inside…', disabled: busy, run: () => newFolder(expositionRoot) });
      if (folders.includes(expositionRoot)) items.push({ label: REVEAL_LABEL, run: () => actions.reveal(expositionRoot) });
    } else if (row?.smart?.startsWith('stack:') && actions.removeStack) {
      items.push({ label: 'Show Cards', disabled: busy, run: () => select(row) },
        '-', { label: 'Remove Stack (keeps its cards)', disabled: busy, run: () => actions.removeStack(row.smart, row.name) });
    } else if (row && !row.smart) {
      const name = row.name, count = actions.countIn?.(row.path) ?? 0;
      if (actions.printFolder) items.push({ label: `Print All Cards in ${name} (${count})`, disabled: busy || !count, run: () => actions.printFolder(row.path) }, '-');
      if (actions.newCardIn) items.push({ label: 'New Card Here', disabled: busy, run: () => actions.newCardIn(row.path) });
      if (actions.newManuscriptIn && folders.includes(row.path)) items.push({ label: 'New Exposition Here', disabled: busy, run: () => actions.newManuscriptIn(row.path) });
      if (actions.openBoard && folders.includes(row.path)) items.push({ label: 'Open Folder in Maps', disabled: busy, run: () => actions.openBoard(row.path) });
      items.push({ label: 'New Folder Inside…', disabled: busy, run: () => newFolder(row.path) });
      if (actions.renameFolder && !row.collection) items.push({ label: 'Rename Folder…', disabled: busy, run: () => setNameRequest({
        kind: 'rename', path: row.path, title: 'Rename Folder', initial: row.name, confirm: 'Rename', placeholder: 'Folder name',
        message: 'Cards inside keep their names; links that use the folder path are updated.',
      }) });
      if (actions.labelFolder) items.push({ label: 'Colour Label…', disabled: busy, run: () => actions.labelFolder(row.path, name) });
      if (actions.reveal) items.push({ label: REVEAL_LABEL, run: () => actions.reveal(row.path) });
      if (actions.convertFolder && expositionRoot && !row.collection && folders.includes(row.path) &&
          !isExposition(row.path) && !expositionRoot.startsWith(row.path + '/')) {
        items.push({ label: 'Convert Folder to Expositions', disabled: busy, run: () => actions.convertFolder(row.path) });
      }
    } else {
      // Empty space or a smart row (Unfiled, Favorites…): a new top-level folder, as in Swift.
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

  async function select(row) {
    setFocusPath(row.path);
    if (busy || (isCurrent(row) && !row.manuscriptShelf)) return;
    if (row.smart === 'exposition' || row.manuscriptShelf) onExposition();
    else if (row.collection) {
      if (await actions.ensureExpositionCards()) choose(row.path);
    }
    else if (row.smart === 'all') choose(null);
    else if (row.smart) chooseSmart(row.smart);
    else choose(row.path);
  }

  function onKeyDown(event) {
    // The library handles the parent-folder shortcut.
    if (event.key === 'ArrowUp' && (event.metaKey || event.ctrlKey)) return;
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
        void select(row);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (target && target !== row) select(target);
  }

  // Finder-style (layout="list"): the open folder's path and its subfolders sit atop the card list, in the
  // same scroll. Unfiled is the top; a folder row opens like a folder in Finder, and the back button or ⌘↑ goes up.
  if (layout === 'list') {
    const location = searching || (smart && smart !== 'all') || isExposition(selected ?? '') ? null : selected ?? '';
    const crumbs = location ? location.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/')) : [];
    const children = location == null ? [] : [
      ...(location === '' && onExposition ? [{ path: ':exposition', name: 'Exposition', smart: 'exposition', count: manuscriptCount }] : []),
      ...(groups.get(location) ?? []),
    ];
    const meta = row => {
      if (row.smart) return `${row.count ?? 0} exposition${row.count === 1 ? '' : 's'}`;
      const count = actions?.countIn?.(row.path) ?? 0, inner = groups.get(row.path)?.length ?? 0;
      return [`${count} card${count === 1 ? '' : 's'}`, inner ? `${inner} folder${inner === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ');
    };
    const mac = /Mac/i.test(navigator.platform);
    return <>
      {location != null && !hidden && <div className="library-folder-list" onContextMenu={event => {
        if (!actions || event.target.closest?.('.library-folder-row')) return;
        event.preventDefault();
        event.stopPropagation();
        folderMenu(location ? { path: location, name: location.split('/').at(-1) } : null, event.clientX, event.clientY);
      }}>
        {location && <nav className="manuscript-crumbs library-crumbs" aria-label="Folder path">
          <button type="button" aria-label="Enclosing folder" title={mac ? 'Enclosing folder (⌘↑)' : 'Enclosing folder (Ctrl+↑)'}
            aria-keyshortcuts={mac ? 'Meta+ArrowUp' : 'Control+ArrowUp'} disabled={busy}
            onClick={() => choose(parentOf(location) || null)} {...dropProps(parentOf(location))}><Icon name="back" /></button>
          <button type="button" disabled={busy} onClick={() => choose(null)} {...dropProps('')}>Unfiled</button>
          {crumbs.map(path => <React.Fragment key={path}>
            <Icon name="disclosure" className="library-crumb-separator" />
            <button type="button" disabled={busy} aria-current={path === location ? 'location' : undefined}
              onClick={() => choose(path)} {...dropProps(path)}>{path.split('/').at(-1)}</button>
          </React.Fragment>)}
        </nav>}
        {children.length > 0 && <ul className="library-folder-rows" aria-label={location ? `Folders in ${location.split('/').at(-1)}` : 'Folders'}>
          {children.map(row => {
            const colour = !row.smart && Object.hasOwn(colours, row.path) ? colours[row.path] : null;
            const movable = !row.smart && !row.collection && Boolean(actions?.moveFolder);
            return <li key={row.path} data-path={row.path}>
              <button type="button" className="library-folder-row" title={row.smart ? 'Exposition' : row.path} disabled={busy}
                data-color={colour || undefined}
                onClick={() => row.smart ? onExposition() : choose(row.path)}
                onContextMenu={event => {
                  if (!actions) return;
                  event.preventDefault();
                  event.stopPropagation();
                  folderMenu(row, event.clientX, event.clientY);
                }}
                {...(row.smart && expositionCards ? dropProps(expositionCards, false, true) : row.smart ? {} : dropProps(row.path))}
                draggable={!busy && movable} onDragStart={movable ? event => {
                  draggedFolder.current = row.path;
                  event.dataTransfer.effectAllowed = 'copyMove';
                  event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ folder: row.path }));
                } : undefined} onDragEnd={() => { draggedFolder.current = null; }}>
                <Icon name={row.smart ? 'manuscript' : colour ? 'folderFill' : 'folder'} className="library-folder-icon"
                  title={colour ? `Colour label: ${colour}` : undefined} />
                <span className="library-folder-row-name">{row.name}</span>
                <span className="library-folder-row-meta">{meta(row)}</span>
                <Icon name="disclosure" className="library-folder-row-chevron" />
              </button>
            </li>;
          })}
        </ul>}
      </div>}
      {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={() => setMenu(null)} />}
      <NameDialog request={nameRequest} done={name => {
        const request = nameRequest;
        setNameRequest(null);
        if (!name || !request) return;
        if (request.kind === 'rename') { actions.renameFolder(request.path, name); return; }
        actions.createFolder(request.parent, name);
      }} />
    </>;
  }

  return <>
    <nav className="folder-browser library-folders" aria-label="Folders" hidden={hidden}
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
          const stack = row.smart?.startsWith('stack:') && row.count > 0;
          const movable = !row.smart && !row.manuscriptShelf && (!row.collection || folders.includes(row.path)) && actions?.moveFolder;
          const colour = !row.smart && Object.hasOwn(colours, row.path) ? colours[row.path] : null;
          const heading = smartRows.length > 0 && index === smartRows.length;
          return <React.Fragment key={row.path}>{heading && <li role="presentation" className="library-section-heading" {...dropProps('')}>Folders</li>}
          <li role="treeitem" data-path={row.path} aria-level={row.depth + 1}
            aria-expanded={row.children ? row.open : undefined} aria-selected={current}
            aria-disabled={busy || undefined} tabIndex={row === focused ? 0 : -1} title={row.path}
            className="library-folder" data-place={!row.smart || row.smart === 'exposition' || undefined} data-color={colour || undefined}
            style={{ '--depth': row.depth }}
            onFocus={() => setFocusPath(row.path)} onClick={() => select(row)}
            {...(row.smart === 'exposition' && expositionCards ? dropProps(expositionCards, false, true) :
              row.smart ? {} : dropProps(row.path, row.children && !row.open))}
            draggable={!busy && Boolean(stack || movable)}
            onDragStart={stack ? event => {
              const entries = stackCards(boards, row.smart, cards);
              if (!entries.length) { event.preventDefault(); return; }
              writeStackDrag(event.dataTransfer, entries.map(card => card.id));
            } : movable ? event => {
              draggedFolder.current = row.path;
              event.dataTransfer.effectAllowed = 'copyMove';
              event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ folder: row.path }));
            } : undefined}
            onDragEnd={() => { draggedFolder.current = null; }}>
            <span className={`library-disclosure${row.children ? '' : ' leaf'}`} aria-hidden="true"
              onClick={event => { if (!row.children) return; event.stopPropagation(); setOpen(row.path, !row.open); }}>
              {row.children && <Icon name="chevron" />}
            </span>
            <Icon name={row.smart ? row.icon : current || colour ? 'folderFill' : 'folder'} className="library-folder-icon"
              title={colour ? `Colour label: ${colour}` : undefined} />
            <span className="library-folder-name">{row.name}</span>
            {row.smart && (counts[row.smart] ?? row.count) != null && <span className="library-folder-count">{counts[row.smart] ?? row.count}</span>}
          </li></React.Fragment>;
        })}
      </ul>
    </nav>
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
