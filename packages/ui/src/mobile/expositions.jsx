// Exposition on iPhone and iPad: the Mac's list (Manuscripts, folders of chapters in order; Documents, one long file
// each), with a long press for a row's menu, and moving between a manuscript's chapters while writing.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ExpositionList, { chapterOrder, saveChapterOrder } from '../desktop/exposition-list.jsx';
import { manuscriptName } from '../desktop/card-library.js';
import { invoke } from '../desktop/backend.js';
import { CompileSheet } from './compile.jsx';
import { colorItems, readFolderLabels, writeFolderLabels } from '../shared/label-colors.js';
import { haptics } from './haptics.js';

const leaf = path => path.split('/').pop();
const parentOf = path => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const writingRoot = folders => (folders ?? []).find(path => path.toLowerCase() === 'manuscripts') ?? 'Manuscripts';
/** The manuscript a chapter belongs to (its folder just inside the writing folder), or null for a document. */
export function bookOf(id, root) {
  if (!id?.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return null;
  const parts = id.slice(root.length + 1).split('/');
  return parts.length > 1 ? `${root}/${parts[0]}` : null;
}

/** iOS sends no contextmenu event: a held finger sends one, and the tap that ends it is swallowed. */
export function useHeldMenu() {
  const held = useRef({ timer: null, fired: false });
  const stop = () => clearTimeout(held.current.timer);
  const lift = () => { stop(); setTimeout(() => { held.current.fired = false; }, 400); }; // when no tap follows
  return {
    onPointerDownCapture: event => {
      held.current.fired = false;
      if (event.pointerType === 'mouse') return;
      const { clientX, clientY, target } = event;
      held.current.at = [clientX, clientY];
      stop();
      held.current.timer = setTimeout(() => {
        held.current.fired = true;
        haptics.press();
        // A save can redraw the list under a resting finger: the row that is there now gets the menu.
        const row = target.isConnected ? target : document.elementFromPoint(clientX, clientY);
        row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }));
      }, 480);
    },
    onPointerMoveCapture: event => { const [x, y] = held.current.at ?? [0, 0]; if (Math.hypot(event.clientX - x, event.clientY - y) > 10) stop(); },
    onPointerUpCapture: lift, onPointerCancelCapture: lift,
    onClickCapture: event => { if (held.current.fired) { held.current.fired = false; event.preventDefault(); event.stopPropagation(); } },
  };
}

export function Expositions({ library, active, draft, open, create, relocate, refresh, trash, colorCard, setStatus, showMenu, ask }) {
  const root = writingRoot(library.folders);
  const manuscripts = useMemo(() => library.cards.filter(card => card.manuscript), [library.cards]);
  const books = (library.folders ?? []).filter(path => parentOf(path) === root);
  const [revision, setRevision] = useState(0);
  const hold = useHeldMenu();
  const [colours, setColours] = useState(() => readFolderLabels(library.key));
  useEffect(() => setColours(readFolderLabels(library.key)), [library.key, library.folders]); // a renamed manuscript's colour follows it
  const saveColours = labels => { writeFolderLabels(library.key, labels); setColours(labels); };
  const [compiling, setCompiling] = useState(null);
  const run = action => Promise.resolve().then(action).catch(error => setStatus(String(error?.message ?? error)));
  const newManuscript = () => ask({ title: 'New Manuscript', label: 'Name', hint: 'A book or thesis', action: 'Create', done: async name => {
    const path = await invoke('create_manuscript_folder', { parent: root, name });
    await refresh();
    create(path); // it starts with its first chapter open
  } });
  const saveOrder = (book, ids, expected) => run(async () => {
    try { await saveChapterOrder(library.key, book, ids, expected); } finally { setRevision(value => value + 1); }
  });
  function menu(event, kind, id, extra) {
    event.preventDefault();
    event.stopPropagation();
    const colourMenu = (current, choose) => ['Colour…', () => showMenu(at, colorItems(current, choose).filter(item => !item.disabled)
      .map(item => [item.label, item.run, false, item]))];
    const at = { x: event.clientX, y: event.clientY };
    if (kind === 'manuscript') {
      showMenu(at, [
        ['New Chapter', () => create(id)],
        ...(manuscripts.some(card => card.id.startsWith(`${id}/`)) ? [['Compile Manuscript…', () => setCompiling(id)]] : []),
        ['Rename…', () => ask({ title: 'Rename Manuscript', label: 'Name', initial: leaf(id), action: 'Rename', done: name => relocate({ kind: 'renameFolder', path: id, name }) })],
        colourMenu(colours[id] ?? null, value => { const { [id]: was, ...rest } = colours; saveColours(value ? { ...rest, [id]: value } : rest); }),
      ]);
      return;
    }
    const others = books.filter(book => book !== bookOf(id, root));
    showMenu(at, [
      ['Rename…', () => ask({ title: kind === 'chapter' ? 'Rename Chapter' : 'Rename Document', label: 'Name', initial: manuscriptName(id), action: 'Rename', done: title => relocate({ kind: 'renameCard', id, title }) })],
      colourMenu(manuscripts.find(card => card.id === id)?.color ?? null, value => run(() => colorCard(id, value))),
      ...(kind === 'chapter' && !extra.first ? [['Move Up', extra.earlier]] : []),
      ...(kind === 'chapter' && !extra.last ? [['Move Down', extra.later]] : []),
      ...(kind === 'chapter' ? [['Make It a Separate Document', () => run(() => relocate({ kind: 'moveCards', ids: [id], folder: root, preserveKind: true }))]] : []),
      ...(others.length ? [[kind === 'chapter' ? 'Move to Another Manuscript…' : 'Add to a Manuscript…', () => showMenu(at, others.map(book =>
        [leaf(book), () => run(() => relocate({ kind: 'moveCards', ids: [id], folder: book, preserveKind: true }))]))]] : []),
      ['Move to Trash', () => trash({ id, title: manuscriptName(id) }), true],
    ]);
  }
  return <div className="m-scroll m-expositions" {...hold}>
    <ExpositionList root={root} folders={library.folders} manuscripts={manuscripts} colours={colours} draft={draft} active={active} vaultKey={library.key} revision={revision}
      busy={false} open={entry => entry && open(entry.id)} newDocument={() => create(root)} newManuscript={newManuscript} newChapter={create} menu={menu} saveOrder={saveOrder}
      openBook={book => run(async () => { const { ids } = await chapterOrder(library.key, book, manuscripts); if (ids.length) open(ids[0]); })} />
    {compiling && <CompileSheet library={library} book={compiling} close={() => setCompiling(null)} />}
  </div>;
}

/** Below a chapter: which one it is, and the way to the next. */
export function ChapterSteps({ library, id, open }) {
  const book = bookOf(id, writingRoot(library.folders));
  const [ids, setIds] = useState([]);
  const names = library.cards.filter(card => card.manuscript && book && card.id.startsWith(`${book}/`)).map(card => card.id).join('\n');
  useEffect(() => {
    if (!book) { setIds([]); return undefined; }
    let live = true;
    chapterOrder(library.key, book, library.cards.filter(card => card.manuscript)).then(result => { if (live) setIds(result.ids); }, () => {});
    return () => { live = false; };
  }, [book, names, library.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = ids.indexOf(id);
  if (at < 0 || ids.length < 2) return null;
  return <span className="m-chapters">
    <button type="button" aria-label="Previous Chapter" disabled={at === 0} onClick={() => open(ids[at - 1])}>‹</button>
    <span>{at + 1} of {ids.length}</span>
    <button type="button" aria-label="Next Chapter" disabled={at === ids.length - 1} onClick={() => open(ids[at + 1])}>›</button>
  </span>;
}
