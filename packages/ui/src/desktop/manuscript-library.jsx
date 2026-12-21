import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { listen } from './backend.js';
import { Glyph } from './icons.jsx';
import { DRAG_TYPE, folderDrop, parentOf, readCardDrag, reorderedIds } from './library-file-ops.js';
import { isExposition, manuscriptName } from './card-library.js';

const relativePath = (path, root) => path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
const folderLabel = (path, root) => path === root ? 'Exposition' : relativePath(path, root).replaceAll('/', ' › ') || 'Vault';
const titleOrder = new Intl.Collator(undefined, { numeric: true });
export const entryName = path => path.split('/').at(-1);

export function arrangeManuscripts(ids, order) {
  const position = new Map();
  for (const name of order?.split(/[\r\n\u000b\u000c\u0085\u2028\u2029]+/) ?? []) {
    const key = name.normalize('NFC');
    if (key && !position.has(key)) position.set(key, position.size);
  }
  const rank = path => position.get(entryName(path).normalize('NFC')) ?? position.size;
  return [...ids].sort((a, b) => rank(a) - rank(b) || titleOrder.compare(entryName(a), entryName(b)));
}

export function useManuscriptOrder(vaultKey, folder, revision, onError) {
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (!vaultKey || !folder) return;
    let active = true;
    invoke('read_manuscript_order', { vaultKey, folder }).then(order => {
      if (active) setSnapshot({ vaultKey, folder, order });
    }).catch(error => {
      if (active) { setSnapshot(null); onError?.(String(error)); }
    });
    return () => { active = false; };
  }, [vaultKey, folder, revision, onError]);
  return snapshot?.vaultKey === vaultKey && snapshot?.folder === folder ? snapshot : null;
}

export function useManuscriptSwipe(results, active, zoom, openParent) {
  const action = useRef(openParent);
  const regionUpdate = useRef(Promise.resolve());
  useLayoutEffect(() => { action.current = openParent; }, [openParent]);
  useLayoutEffect(() => {
    if (!active || !/Mac/i.test(navigator.platform) || !results.current) return;
    const node = results.current;
    let disposed = false;
    let stop;
    function update(region) {
      regionUpdate.current = regionUpdate.current
        .then(() => invoke('set_manuscript_scroll_region', { region }))
        .catch(console.error);
    }
    function measure() {
      const { left, top, width, height } = node.getBoundingClientRect();
      update(width > 0 && height > 0 ? [left, top, width, height].map(value => value * zoom) : null);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener('resize', measure);
    measure();
    listen('notebauer-manuscript-parent-swipe', () => { if (!disposed) action.current(); })
      .then(remove => { if (disposed) remove(); else stop = remove; })
      .catch(console.error);
    return () => {
      disposed = true;
      stop?.();
      observer.disconnect();
      window.removeEventListener('resize', measure);
      update(null);
    };
  }, [results, active, zoom]);
}

function BookIcon({ path, active }) {
  const open = active?.startsWith(path + '/');
  return <Glyph name={open ? 'bookOpen' : 'bookClosed'} size={17} title={open ? 'Open manuscript' : 'Manuscript'} />;
}

export function ManuscriptFolderRows({ folder, root, subfolders, books, active, details, choose, move, moveFolder, convertCards, convertFolder, reorder, menu, busy }) {
  const relative = folder === root ? [] : folder.slice(root.length + 1).split('/');
  const crumbs = [root, ...relative.map((_, i) => `${root}/${relative.slice(0, i + 1).join('/')}`)];
  function siblingInsertion(event, path, source) {
    if (!reorder || !subfolders.includes(path) || !subfolders.includes(source) || source === path) return null;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const offset = event.clientY - top;
    if (offset < height * 0.3) return { before: path, side: 'before' };
    if (offset > height * 0.7) return { before: subfolders.slice(subfolders.indexOf(path) + 1).find(id => id !== source), side: 'after' };
    return null;
  }
  const dragged = useRef(null);
  function clearDrop(target) {
    target.classList.remove('library-drop-target');
    delete target.dataset.manuscriptInsert;
  }
  function dropProps(path) {
    return {
      onDragOver(event) {
        if (busy || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        clearDrop(event.currentTarget);
        const insertion = siblingInsertion(event, path, dragged.current);
        if (insertion) event.currentTarget.dataset.manuscriptInsert = insertion.side;
        else event.currentTarget.classList.add('library-drop-target');
      },
      onDragLeave(event) { clearDrop(event.currentTarget); },
      onDrop(event) {
        event.preventDefault();
        clearDrop(event.currentTarget);
        if (busy) return;
        const { ids, folder: source } = readCardDrag(event.dataTransfer);
        const insertion = siblingInsertion(event, path, source);
        if (insertion) { void reorder(reorderedIds(subfolders, [source], insertion.before)); return; }
        const plan = folderDrop({ folder: source, cards: ids }, path);
        if (!plan) return;
        if (plan.kind === 'move') {
          if (plan.ids.some(id => !isExposition(id))) void convertCards(plan.ids, path, true);
          else void move(plan.ids, path);
        } else if (isExposition(plan.path)) {
          void moveFolder(plan.path, path);
        } else {
          void convertFolder(plan.path, path, true);
        }
      },
    };
  }
  return <>
    {relative.length > 0 && <nav className="manuscript-crumbs" aria-label="Exposition path">
      <button type="button" aria-label="Parent exposition folder"
        title={/Mac/i.test(navigator.platform) ? 'Parent exposition folder (⌘↑)' : 'Parent exposition folder (Ctrl+↑)'}
        aria-keyshortcuts={/Mac/i.test(navigator.platform) ? 'Meta+ArrowUp' : 'Control+ArrowUp'}
        onClick={() => choose(parentOf(folder))}><Glyph name="back" size={12} /></button>
      {crumbs.map((path, i) => <React.Fragment key={path}>
        {i > 0 && <Glyph name="disclosure" size={10} />}
        <button type="button" aria-current={path === folder ? 'location' : undefined}
          onClick={() => choose(path)} onContextMenu={path === root ? undefined : event => menu(event, path)} {...dropProps(path)}>
          {books.has(path) && <Glyph name="bookOpen" title="Open book" size={16} />} {path.split('/').at(-1)}</button>
      </React.Fragment>)}
    </nav>}
    {subfolders.length > 0 && <ul className="manuscript-folder-rows" aria-label="Exposition folders">
      {subfolders.map(path => <li key={path}>
        <button type="button" title={path} disabled={busy} onClick={() => choose(path)} onContextMenu={event => menu(event, path)}
          draggable={!busy} onDragStart={event => {
            dragged.current = path;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ folder: path }));
          }} onDragEnd={() => { dragged.current = null; }}
          {...dropProps(path)}>
          <span className="manuscript-folder-title">{books.has(path) &&
            <BookIcon path={path} active={active} />} {entryName(path)}</span>
          <span className="manuscript-folder-meta">{!books.has(path) && <Glyph name="folder" size={11} />}<span>{details.get(path)}</span></span>
          <Glyph name="disclosure" size={12} className="manuscript-folder-chevron" />
        </button>
      </li>)}
    </ul>}
  </>;
}

export default function ManuscriptLibrary({ books, active, initial, root, folders, manuscripts, vaultKey, orderRevision, open, create, rename, move,
  newFolder, newBook, renameFolder, reveal, close }) {
  const dialog = useRef(null);
  const [folder, setFolder] = useState(initial.id ? parentOf(initial.id) : initial.folder ?? root);
  const [edit, setEdit] = useState(initial.mode ? initial : null);
  const [name, setName] = useState(initial.mode === 'rename' ? manuscriptName(initial.id) : initial.mode === 'renameFolder' ? initial.id.split('/').at(-1) : '');
  const [destination, setDestination] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(Boolean(initial.picker));
  const [query, setQuery] = useState('');
  const terms = query.normalize('NFC').toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = picking ? manuscripts.filter(({ id }) => {
    const path = relativePath(id, root).normalize('NFC').toLocaleLowerCase();
    return terms.every(word => path.includes(word));
  }).sort((a, b) => Number(b.id === initial.id) - Number(a.id === initial.id)
    || titleOrder.compare(manuscriptName(a.id), manuscriptName(b.id))
    || titleOrder.compare(a.id, b.id)) : [];
  const options = [root, ...folders.filter(path => path.startsWith(root + '/')).sort(titleOrder.compare)];
  const selectedFolder = options.includes(folder) ? folder : root;
  const snapshot = useManuscriptOrder(vaultKey, selectedFolder, orderRevision);
  const byId = new Map(manuscripts.filter(entry => parentOf(entry.id) === selectedFolder).map(entry => [entry.id, entry]));
  const entries = arrangeManuscripts([...byId.keys()], snapshot?.order).map(id => byId.get(id));
  const children = arrangeManuscripts(options.filter(path => parentOf(path) === selectedFolder), snapshot?.order);
  const targets = options.filter(path => path !== parentOf(edit?.id ?? ''));
  const inBook = edit?.id && [...books].some(book => edit.id.startsWith(book + '/'));
  const editTitle = edit && ({ rename: inBook ? 'Rename Chapter' : 'Rename Document', move: inBook ? 'Move Chapter' : 'Move Document',
    newBook: 'New Manuscript', newFolder: 'New Folder', renameFolder: 'Rename Manuscript' })[edit.mode];

  useLayoutEffect(() => { dialog.current.showModal(); }, []);

  function begin(mode, id) {
    setError('');
    setDestination('');
    setName(mode === 'rename' ? manuscriptName(id) : mode === 'renameFolder' ? id.split('/').at(-1) : '');
    setEdit({ mode, id });
  }

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    setError('');
    setPending(true);
    try {
      if (edit.mode === 'newBook') {
        await newBook(selectedFolder, name);
        return;
      }
      if (edit.mode === 'newFolder') {
        const path = await newFolder(selectedFolder, name);
        setFolder(path);
      } else if (edit.mode === 'renameFolder') {
        const path = await renameFolder(edit.id, name);
        setFolder(path);
      } else if (edit.mode === 'move') {
        await move(edit.id, destination);
        setFolder(destination);
      } else {
        await rename(edit.id, name);
      }
      setEdit(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally { setPending(false); }
  }

  function finish(action) {
    close();
    void action();
  }

  return <dialog ref={dialog} className="manuscript-library" closedby={picking && !pending ? "any" : "closerequest"} aria-label={picking ? 'Open Exposition' : 'Organize Expositions'} onClose={close}
    onCancel={event => {
      event.preventDefault();
      if (pending) return;
      if (edit) { setEdit(null); setError(''); }
      else close();
    }}>
    <h2>{picking ? 'Open Exposition' : editTitle ?? 'Exposition'}</h2>
    {picking ? <>
      <input type="search" aria-label="Search expositions" placeholder="Search by title or folder" autoFocus value={query}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => {
          if (event.nativeEvent.isComposing || !matches.length) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            finish(() => open(matches[0]));
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            dialog.current.querySelector('.manuscript-picker-item')?.focus();
          }
        }} />
      <ul className="manuscript-library-list">
        {matches.map(entry => <li key={entry.id}>
          <button type="button" className="manuscript-library-item manuscript-picker-item" onClick={() => finish(() => open(entry))}>
            <Glyph name="exposition" size={16} />
            <span><strong>{manuscriptName(entry.id)}</strong><small>{folderLabel(parentOf(entry.id), root)}</small></span>
            {entry.id === initial.id && <Glyph name="check" size={12} />}
          </button>
        </li>)}
        {!matches.length && <li className="manuscript-library-empty">{terms.length ? 'No expositions match.' : 'No expositions yet.'}</li>}
      </ul>
      <footer>
        <button type="button" onClick={() => setPicking(false)}>Browse Folders</button>
        <button type="button" className="primary" onClick={() => finish(() => create(selectedFolder))}>New Exposition</button>
      </footer>
    </> : edit ? <form key={edit.mode} onSubmit={submit}>
      {edit.mode === 'move' ? <label>Destination for {manuscriptName(edit.id)}
        <select aria-label="Destination folder" autoFocus value={destination} disabled={pending} required
          onChange={event => setDestination(event.target.value)}>
          <option value="" disabled>Choose a folder</option>
          {targets.map(path => <option key={path} value={path}>{folderLabel(path, root)}</option>)}
        </select>
      </label> : <label>{edit.mode === 'rename' ? (inBook ? 'Chapter title' : 'Document title') : edit.mode === 'newBook' || edit.mode === 'renameFolder' ? 'Manuscript title' : 'Folder name'}
        <input value={name} onChange={event => setName(event.target.value)} disabled={pending} autoFocus required />
      </label>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" disabled={pending} onClick={() => { if (initial.mode) close(); else { setEdit(null); setError(''); } }}>Cancel</button>
        <button type="submit" className="primary" disabled={pending || !(edit.mode === 'move' ? destination : name.trim())}>
          {pending ? 'Saving…' : edit.mode === 'move' ? 'Move' : edit.mode === 'newBook' ? 'Create Manuscript' : edit.mode === 'newFolder' ? 'Create Folder' : 'Rename'}
        </button>
      </footer>
    </form> : <>
      <label>{books.has(selectedFolder) ? <><Glyph name="bookOpen" size={16} /> Book</> : 'Folder'}
        <select aria-label="Exposition folder" value={selectedFolder} onChange={event => setFolder(event.target.value)} autoFocus>
          {options.map(path => <option key={path} value={path}>{folderLabel(path, root)}</option>)}
        </select>
      </label>
      <ul className="manuscript-library-list">
        {children.map(path => <li key={path}>
          <button type="button" className="manuscript-library-item" onClick={() => setFolder(path)}>
            {books.has(path) ? <BookIcon path={path} active={active} /> : <Glyph name="folder" size={16} />}{path.split('/').at(-1)}
          </button>
        </li>)}
        {entries.map(entry => <li key={entry.id}>
          <button type="button" className="manuscript-library-item" onClick={() => finish(() => open(entry))}>
            <Glyph name="exposition" size={16} /><span>{manuscriptName(entry.id)}</span>
          </button>
          <button type="button" aria-label={`Rename ${manuscriptName(entry.id)}`} onClick={() => begin('rename', entry.id)}>Rename</button>
          <button type="button" aria-label={`Move ${manuscriptName(entry.id)}`} disabled={options.length < 2} onClick={() => begin('move', entry.id)}>Move</button>
        </li>)}
        {!entries.length && !children.length && <li className="manuscript-library-empty">This folder is empty.</li>}
      </ul>
      <footer>
        <button type="button" onClick={() => begin('newFolder')}>New Folder</button>
        {selectedFolder !== root && <button type="button" onClick={() => begin('renameFolder', selectedFolder)}>Rename Folder</button>}
        {folders.includes(selectedFolder) && <button type="button" onClick={() => reveal(selectedFolder)}>Show Folder</button>}
        <button type="button" onClick={close}>Done</button>
        <button type="button" className="primary" onClick={() => finish(() => create(selectedFolder))}>New Exposition</button>
      </footer>
    </>}
  </dialog>;
}
