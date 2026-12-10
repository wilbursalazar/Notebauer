import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PinPaths } from './pin-keys.js';
import { invoke } from './backend.js';
import { initialPortrait, loadPdfLibrary } from './preview.jsx';
import BoardTree from './board-tree.jsx';
import { BoardConnections, BoardGroup, BoardZoomSurface, dragBoardItems, dragConnection } from './board-canvas.jsx';
import { groupFrame, groupMembers, offsetPosition, placedItems, readingOrder } from './board-layout.js';
import { cardPath, excludeFolderPin, linkFolder, syncBoardFolders, unlinkFolder } from './board-folders.js';
import { PopupMenu } from './card-library.jsx';
import { cardLink } from './card-links.js';
import { manuscriptSections } from './exposition-stacks.js';
import { Glyph } from './icons.jsx';

const uuid = () => crypto.randomUUID().toUpperCase();
const dragType = 'application/x-notebauer-board-pin';
const empty = [];
const emptyHistory = { undo: empty, redo: empty };
const zoomKey = 'board-zoom';
const clampZoom = zoom => Math.min(3, Math.max(0.3, zoom));
const nameLabels = {
  board: 'Board name',
  stack: 'Stack name',
  group: 'Group name',
  'group-edit': 'Group name',
  'link-edit': 'Line label',
};

let thumbnailQueue = Promise.resolve();

function BoardFace({ card, portrait, fontSize, color, layout }) {
  const sheet = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const surface = sheet.current;
    let disposed = false;
    let paint;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      thumbnailQueue = thumbnailQueue.then(async () => {
        if (disposed) return;
        let task;
        try {
          const raw = await invoke('read_card', { id: card.id });
          if (disposed) return;
          const [data, { getDocument, worker }] = await Promise.all([
            invoke('preview_pdf', { id: card.id, text: raw, portrait: initialPortrait({ raw }, portrait), fontSize, color, layout }),
            loadPdfLibrary(),
          ]);
          if (disposed) return;
          task = getDocument({ worker, data: new Uint8Array(data) });
          const pdf = await task.promise;
          const page = await pdf.getPage(1);
          if (disposed) return;
          const viewport = page.getViewport({ scale: window.devicePixelRatio || 1 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.setAttribute('aria-label', 'Printed card preview');
          canvas.style.setProperty('--face-width', page.getViewport({ scale: 1 }).width + 'px');
          paint = page.render({ canvas, viewport });
          await paint.promise;
          if (!disposed) {
            surface.replaceChildren(canvas);
            setError('');
          }
        } catch (error) {
          if (!disposed) setError(String(error));
        } finally {
          await task?.destroy().catch(() => {});
        }
      });
    });
    observer.observe(surface);
    return () => {
      disposed = true;
      observer.disconnect();
      paint?.cancel();
    };
  }, [card.id, card.modified_at, portrait, fontSize, color, layout]);
  return <div className="board-face">
    <div className="board-face-sheet" ref={sheet} />
    {error && <small role="status">{error}</small>}
  </div>;
}

function BoardAnnotation({ card }) {
  const [body, setBody] = useState('');
  useEffect(() => {
    let active = true;
    invoke('read_card', { id: card.id }).then(raw => {
      if (active) setBody(raw.replace(/^\uFEFF?---[^\S\n]*\n[\s\S]*?^(?:---|\.\.\.)[^\S\n]*\n/m, '')
        .replace(/^# .*\r?\n/, '').trim());
    }, () => { if (active) setBody(card.preview); });
    return () => { active = false; };
  }, [card.id, card.modified_at, card.preview]);
  return <p className="board-annotation-text">{body}</p>;
}

function nextPosition(board) {
  const count = board.pins.filter(pin => !pin.pileID).length + board.piles.length;
  return [20 + count % 2 * 400, 20 + Math.floor(count / 2) * 325];
}

function raise(board, item) {
  item.layer = [...board.pins, ...board.piles].reduce((top, entry) => Math.max(top, entry.layer ?? 0), 0) + 1;
}

function ManuscriptDestination({ source, group, manuscripts, blocked, cancel, send }) {
  const [path, setPath] = useState('');
  const [outline, setOutline] = useState(null);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const target = manuscripts.find(manuscript => manuscript.id === path);
  useEffect(() => {
    if (!path || !target) return undefined;
    let current = true;
    invoke('read_card', { id: path }).then(raw => {
      if (current) setOutline(manuscriptSections(raw));
    }, error => { if (current) setError(String(error)); });
    return () => { current = false; };
  }, [path, target?.modified_at]);
  const section = outline?.find(section => section.key === key);
  return <form className="board-panel" aria-label={group ? 'Link Group to Manuscript' : 'Use Stack in Manuscript'} onSubmit={event => {
    event.preventDefault();
    if (!target || !section || blocked) return;
    const repeated = outline.some(item => item !== section && item.title === section.title && item.level === section.level);
    void send(target, { ...section, repeated });
  }}>
    <h3>{group ? 'Link' : 'Use'} “{source.title}” in Manuscript</h3>
    <label>Manuscript <select autoFocus required disabled={blocked} value={path} onChange={event => {
      setPath(event.target.value); setOutline(null); setKey(''); setError('');
    }}>
      <option value="">Choose a manuscript</option>
      {manuscripts.map(manuscript => <option key={manuscript.id} value={manuscript.id}>{manuscript.title}</option>)}
    </select></label>
    {target && <label>Section <select required disabled={blocked || !outline?.length} value={key}
      onChange={event => setKey(event.target.value)}>
      <option value="">{!outline ? 'Loading sections…' : outline.length ? 'Choose a section' : 'Add a heading to the manuscript first'}</option>
      {outline?.map(item => <option key={item.key} value={item.key}>{'　'.repeat(item.level - 1)}{item.key}</option>)}
    </select></label>}
    {error && <p role="status">{error}</p>}
    <div className="actions"><button type="button" disabled={blocked} onClick={cancel}>Cancel</button>
      <button className="primary" disabled={blocked || !section}>{group ? 'Link Group' : 'Add Cards to Section'}</button></div>
  </form>;
}

export default function Boards({ vaultKey, cards, boardChanges, busy, openCard, portrait, fontSize, color, layout,
  onAssignGroup, onCreatedCard, manuscripts, onSendResearch, closeWindow, target }) {
  const standalone = Boolean(closeWindow);
  const [annotation, setAnnotation] = useState('');
  const [menu, setMenu] = useState(null);
  const savedAnnotation = useRef(null);
  const dialog = useRef(null);
  const previousFocus = useRef(null);
  const restoreFocus = useRef(true);
  const canvas = useRef(null);
  const viewport = useRef(null);
  const pan = useRef(null);
  const inFlight = useRef(false);
  const refreshed = useRef(null);
  const handledRequest = useRef(null);
  const [dialogTarget, setDialogTarget] = useState(null);
  const [opened, setOpened] = useState(standalone);
  const [snapshot, setSnapshot] = useState(null);
  const [folders, setFolders] = useState(empty);
  const [folderChoice, setFolderChoice] = useState(null);
  const [active, setActive] = useState('');
  const [history, setHistory] = useState(emptyHistory);
  const [zoom, setZoom] = useState(() => clampZoom(Number(localStorage.getItem(zoomKey)) || 1));
  const [tree, setTree] = useState(false);
  const [selection, setSelection] = useState([]);
  const [mode, setMode] = useState(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(null);
  const [connectFrom, setConnectFrom] = useState(null);
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const library = useMemo(() => {
    const entries = cards.filter(card => !card.manuscript);
    return {
      entries,
      // NFC-insensitive (Swift may write NFD pin paths); ambiguous paths match nothing.
      paths: new PinPaths(entries.map(card => [cardPath(card), card])),
      uids: new Map(entries.filter(card => card.uid).reverse().map(card => [card.uid, card])),
    };
  }, [cards]);
  const resolve = pin => pin.uid ? library.uids.get(pin.uid) : library.paths.get(pin.path);
  const available = (snapshot?.boards ?? empty).filter(item => item.sourceFolder == null || folders.includes(item.sourceFolder));
  const board = available.find(item => item.id === active);
  const piles = board?.piles ?? empty;
  const blocked = busy || pending;
  const placed = useMemo(() => board ? placedItems(board) : empty, [board]);
  const groups = board?.groups ?? empty;
  const links = board?.links ?? empty;
  const researchSource = mode === 'send-stack' ? piles.find(pile => pile.id === editing)
    : mode === 'send-group' ? groups.find(group => group.id === editing) : null;
  const requestedTarget = standalone ? target : dialogTarget;

  useEffect(() => {
    if (!opened || pending || inFlight.current) return;
    const previous = refreshed.current;
    const request = requestedTarget !== handledRequest.current ? requestedTarget : null;
    if (!request && previous?.active === active && previous.cards === cards && previous.boardChanges === boardChanges) return;
    handledRequest.current = requestedTarget;
    void refresh(request);
  }, [opened, pending, active, cards, boardChanges, requestedTarget]);
  useEffect(() => {
    if (standalone) return;
    function showTarget(event) {
      if (!vaultKey) return;
      setDialogTarget(event.detail);
      refreshed.current = null;
      if (!dialog.current.open) showBoardDialog();
      setOpened(true);
    }
    window.addEventListener('notebauer-open-board', showTarget);
    return () => window.removeEventListener('notebauer-open-board', showTarget);
  }, [vaultKey, standalone]);

  async function run(operation) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setPending(true);
    setStatus('');
    try {
      await operation();
      return true;
    } catch (error) {
      setStatus(String(error));
      return false;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function choose(id) {
    setActive(id);
    setTree(false);
    setSelection([]);
    setConnectFrom(null);
    setMode(null);
  }

  async function openPinnedCard(card) {
    try {
      if (await openCard(card) && !standalone) closeBoard(false);
    } catch (error) { setStatus(String(error)); }
  }

  function showBoardDialog() {
    previousFocus.current = document.activeElement;
    restoreFocus.current = true;
    dialog.current.showModal();
  }

  function closeBoard(restore = true) {
    restoreFocus.current = restore;
    setMenu(null);
    setOpened(false);
    dialog.current.close();
  }

  function afterBoardClose(event) {
    if (event.currentTarget.open) return;
    setOpened(false);
    const target = previousFocus.current;
    previousFocus.current = null;
    if (restoreFocus.current && target instanceof HTMLElement) {
      requestAnimationFrame(() => {
        if (!dialog.current?.open && target.isConnected && target.getClientRects().length) target.focus({ preventScroll: true });
      });
    }
  }

  function acceptBoardRead(next, selected = active) {
    setFolders(next.folders);
    if (snapshot && snapshot.revision?.join() !== next.revision?.join()) setHistory(emptyHistory);
    setSnapshot(next);
    const shown = next.boards.filter(item => item.sourceFolder == null || next.folders.includes(item.sourceFolder));
    const current = shown.find(item => item.id === selected) ?? shown[0];
    if ((current?.id ?? '') !== active) choose(current?.id ?? '');
    return current;
  }

  function refresh(target) {
    return run(async () => {
      const request = { active, cards, boardChanges };
      refreshed.current = request;
      const next = await invoke('read_boards', { vaultKey });
      if (target?.type === 'folder') {
        const folder = target.value;
        if (!next.folders.includes(folder)) throw new Error('That folder is no longer in this vault.');
        const boards = structuredClone(next.boards);
        let item = boards.find(board => board.sourceFolder === folder);
        if (!item) {
          item = { id: uuid(), name: folder.split('/').at(-1), sourceFolder: folder, pins: [], piles: [], freeform: false, snap: false };
          boards.push(item);
        }
        syncBoardFolders(item, library, new Set(next.existing_pins));
        const snapshot = JSON.stringify(boards) === JSON.stringify(next.boards) ? next
          : { ...next, ...await invoke('write_boards', { vaultKey, boards, revision: next.revision }) };
        acceptBoardRead(snapshot, item.id);
        request.active = item.id;
        if (snapshot !== next) window.dispatchEvent(new Event('notebauer-boards-changed'));
        return;
      }
      const current = acceptBoardRead(next, target?.value);
      request.active = current?.id ?? '';
      if (target && current?.id !== target.value) throw new Error('That board is no longer available.');
      if (current && (current.sourceFolder != null || current.piles?.some(pile => pile.folders?.length))) {
        const boards = structuredClone(next.boards);
        const edited = boards.find(item => item.id === current.id);
        if (syncBoardFolders(edited, library, new Set(next.existing_pins))) {
          setSnapshot(await invoke('write_boards', { vaultKey, boards, revision: next.revision }));
          window.dispatchEvent(new Event('notebauer-boards-changed'));
          setHistory(emptyHistory);
        }
      }
    });
  }

  async function saveBoards(boards) {
    try {
      const saved = await invoke('write_boards', { vaultKey, boards, revision: snapshot.revision });
      setSnapshot({ boards, revision: saved.revision });
      window.dispatchEvent(new Event('notebauer-boards-changed'));
    } catch (error) {
      const latest = await invoke('read_boards', { vaultKey }).catch(() => null);
      if (latest) acceptBoardRead(latest);
      throw error;
    }
  }

  function edit(change, tracked = true) {
    return run(async () => {
      const boards = snapshot.boards.map(item => item.id === active ? structuredClone(item) : item);
      const edited = boards.find(item => item.id === active);
      if (edited) edited.piles ??= [];
      const nextActive = change(edited, boards);
      const previous = snapshot.boards;
      const unchanged = boards.length === previous.length && boards.every((item, index) =>
        item === previous[index] || JSON.stringify(item) === JSON.stringify(previous[index]));
      if (!unchanged) {
        await saveBoards(boards);
        setHistory(tracked ? { undo: [...history.undo.slice(-99), previous], redo: empty } : emptyHistory);
      }
      if (nextActive !== undefined) choose(nextActive);
    });
  }

  function undoChange(redo) {
    const source = redo ? 'redo' : 'undo';
    const destination = redo ? 'undo' : 'redo';
    if (blocked || !history[source].length) return;
    return run(async () => {
      await saveBoards(history[source].at(-1));
      setHistory({
        [source]: history[source].slice(0, -1),
        [destination]: [...history[destination], snapshot.boards],
      });
      setSelection([]);
      setConnectFrom(null);
    });
  }

  function changeZoom(direction) {
    saveZoom(clampZoom(direction === 0 ? 1 : zoom * (direction > 0 ? 1.2 : 1 / 1.2)));
  }

  function saveZoom(next) {
    setZoom(next);
    localStorage.setItem(zoomKey, String(next));
  }

  function fitBoard(onlySelected) {
    const surface = canvas.current;
    const scroller = viewport.current;
    if (!surface || !scroller) return;
    const nodes = [...surface.querySelectorAll(onlySelected ? '[data-board-item]' : '[data-board-item], .board-group')]
      .filter(node => !onlySelected || selection.includes(node.dataset.boardItem));
    if (!nodes.length) return;
    const left = Math.min(...nodes.map(node => node.offsetLeft));
    const right = Math.max(...nodes.map(node => node.offsetLeft + node.offsetWidth));
    const top = Math.min(...nodes.map(node => node.offsetTop));
    const bottom = Math.max(...nodes.map(node => node.offsetTop + node.offsetHeight));
    const scale = clampZoom(Math.min((scroller.clientWidth - 36) / (right - left), (scroller.clientHeight - 36) / (bottom - top)));
    saveZoom(scale);
    requestAnimationFrame(() => {
      if (canvas.current !== surface) return;
      const horizontal = (surface.offsetLeft + (left + right) / 2) * scale - scroller.clientWidth / 2;
      const vertical = (surface.offsetTop + (top + bottom) / 2) * scale - scroller.clientHeight / 2;
      scroller.scrollTo(horizontal, vertical);
    });
  }

  function boardShortcut(event) {
    if (event.metaKey === event.ctrlKey || event.altKey ||
      event.target.isContentEditable || event.target.matches('textarea, input:not([type="checkbox"]):not([type="radio"])')) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      void undoChange(event.shiftKey);
    } else if (board && !mode && ['=', '+', '-', '0'].includes(key)) {
      event.preventDefault();
      changeZoom(key === '0' ? 0 : key === '-' ? -1 : 1);
    }
  }

  function showLayout(freeform) {
    setTree(false);
    setConnectFrom(null);
    setMode(null);
    if (board.freeform !== freeform) void edit(item => { item.freeform = freeform; });
  }

  async function commitOrder() {
    if (await edit(item => { item.pins = readingOrder(item); })) setMode(null);
  }

  function removePin(edited, pin) {
    edited.pins = edited.pins.filter(item => item.id !== pin.id);
    if (edited.links) edited.links = edited.links.filter(link => link.from !== pin.id && link.to !== pin.id);
  }

  function toggleCard(card, pin) {
    return edit(edited => {
      if (pin) removePin(edited, pin);
      else {
        const entry = { id: uuid(), path: cardPath(card), position: nextPosition(edited) };
        if (card.uid) entry.uid = card.uid;
        raise(edited, entry);
        edited.pins.push(entry);
      }
    });
  }

  function folderPicker(kind, pile = null) {
    setEditing(pile?.id ?? null);
    setFolderChoice(null);
    setMode(kind);
  }

  async function selectFolder(event) {
    event.preventDefault();
    if (folderChoice == null) return;
    const done = await edit((edited, boards) => {
      if (mode === 'folder-board') {
        const existing = boards.find(item => item.sourceFolder === folderChoice);
        if (existing) return existing.id;
        const item = { id: uuid(), name: folderChoice, sourceFolder: folderChoice, pins: [], piles: [], freeform: false, snap: false };
        syncBoardFolders(item, library, new Set());
        boards.push(item);
        return item.id;
      }
      const pile = edited.piles.find(item => item.id === editing);
      linkFolder(edited, pile, folderChoice, library.entries);
    }, mode !== 'folder-board');
    if (done) setMode(null);
  }

  function move(item, position) {
    return edit(edited => {
      const placed = [...edited.pins, ...edited.piles].find(entry => entry.id === item.id);
      placed.position = edited.snap ? position.map(value => Math.round(value / 20) * 20) : position;
      raise(edited, placed);
    });
  }

  function startMove(event, item) {
    if (blocked) return;
    const element = event.currentTarget.closest('[data-board-item]');
    dragBoardItems(event, canvas.current, [[element, item.position]], zoom,
      delta => move(item, offsetPosition(item.position, delta)));
  }

  function showMenu(event, items) {
    event.preventDefault();
    event.stopPropagation();
    if (blocked) return;
    const trigger = event.currentTarget;
    const rect = trigger.getBoundingClientRect();
    setMenu({ trigger, items, x: Math.max(4, Math.min(event.clientX || rect.left, innerWidth - 220)),
      y: Math.max(4, Math.min(event.clientY || rect.top, innerHeight - items.length * 28 - 12)) });
  }

  function takeOut(edited, pin, pile, index = 0) {
    const moving = edited.pins.find(item => item.id === pin.id);
    const parent = edited.piles.find(item => item.id === moving.pileID);
    excludeFolderPin(parent, moving.path);
    moving.position = [pile.position[0] + 44 + index % 3 * 34, pile.position[1] + 48 + index * 38];
    delete moving.pileID;
    delete moving.fromFolder;
    delete moving.fromGroup;
    raise(edited, moving);
  }

  function stackMenu(event, pile) {
    showMenu(event, [
      ...(manuscripts.length ? [{ label: 'Use in Manuscript…', run: () => nameForm('send-stack', pile) }] : []),
      { label: 'Unstack', run: async () => {
        if (await edit(edited => {
          edited.pins.filter(pin => pin.pileID === pile.id).forEach((pin, index) => takeOut(edited, pin, pile, index));
          edited.piles = edited.piles.filter(item => item.id !== pile.id);
          edited.links = (edited.links ?? []).filter(link => link.from !== pile.id && link.to !== pile.id);
        })) setSelection(previous => previous.filter(id => id !== pile.id));
      } },
    ]);
  }

  function moveGroup(group, delta) {
    return edit(edited => {
      const target = edited.groups.find(item => item.id === group.id);
      for (const item of groupMembers(edited, target)) {
        item.position = offsetPosition(item.position, delta);
      }
      target.frame[0] = offsetPosition(target.frame[0], delta);
    });
  }

  function connect(from, to) {
    setConnectFrom(null);
    if (from === to || links.some(link => (link.from === from && link.to === to) ||
      (link.from === to && link.to === from))) return;
    void edit(edited => {
      edited.links ??= [];
      edited.links.push({ id: uuid(), from, to });
    });
  }

  function connectHandle(item, label) {
    return <button className="board-connect" aria-label={`Connect ${label}`}
      aria-pressed={connectFrom === item.id} disabled={blocked} title="Drag to a card or stack to connect"
      onPointerDown={event => { if (!blocked) dragConnection(event, canvas.current, item.id, zoom, to => connect(item.id, to)); }}
      onClick={event => {
        if (event.detail !== 0) return;
        if (connectFrom) connect(connectFrom, item.id);
        else setConnectFrom(item.id);
      }}>+</button>;
  }

  function selectionToggle(item, label) {
    return <input type="checkbox" disabled={blocked} aria-label={`Select ${label}`} checked={selection.includes(item.id)}
      onChange={event => {
        const checked = event.target.checked;
        setSelection(values => checked ? [...values, item.id] : values.filter(id => id !== item.id));
      }} />;
  }

  function drop(event, before, stack = null) {
    const id = event.dataTransfer.getData(dragType);
    if (!id) return;
    event.preventDefault();
    if (blocked || id === before || !board.pins.some(pin => pin.id === id && (!stack || pin.pileID === stack))) return;
    void edit(edited => {
      const index = edited.pins.findIndex(pin => pin.id === id);
      const [pin] = edited.pins.splice(index, 1);
      const target = edited.pins.findIndex(item => item.id === before && (!stack || item.pileID === stack));
      const last = stack ? edited.pins.findLastIndex(item => item.pileID === stack) : -1;
      edited.pins.splice(target >= 0 ? target : last >= 0 ? last + 1 : edited.pins.length, 0, pin);
    });
  }

  function nameForm(kind, item = null) {
    setEditing(item?.id ?? null);
    setName(kind === 'link-edit' ? item.label ?? '' : item?.title ?? '');
    setMode(kind);
  }

  function groupRectangles(edited) {
    return placedItems(edited).map(item => {
      if (Object.hasOwn(item, 'path')) {
        if (item.annotation) {
          const node = [...(canvas.current?.querySelectorAll('[data-board-item]') ?? [])].find(element => element.dataset.boardItem === item.id);
          return { ...item, size: [node?.offsetWidth ?? 270, node?.offsetHeight ?? 144] };
        }
        const card = resolve(item);
        const upright = card && (card.portrait ?? portrait);
        return { ...item, size: upright ? [216, 395] : [360, 250] };
      }
      const top = edited.pins.reduce((current, pin) => pin.pileID === item.id &&
        (!current || (pin.layer ?? 0) >= (current.layer ?? 0)) ? pin : current, null);
      const card = top && resolve(top);
      if (!card) return { ...item, size: [360, 100] };
      return { ...item, size: [360, (card.portrait ?? portrait) ? 440 : 300] };
    });
  }

  async function create(event) {
    event.preventDefault();
    const title = name.trim();
    if (!title && !editing) return;
    const done = await edit((edited, boards) => {
      if (mode === 'link-edit') {
        const link = edited.links.find(item => item.id === editing);
        if (title) link.label = title;
        else delete link.label;
        return;
      }
      if (mode === 'group-edit') {
        edited.groups.find(item => item.id === editing).title = title;
        return;
      }
      const id = uuid();
      if (mode === 'board') {
        boards.push({ id, name: title, pins: [], piles: [], freeform: false, snap: false, groups: [], links: [] });
        return id;
      }
      if (mode === 'group') {
        edited.groups ??= [];
        edited.groups.push({ id, title, frame: groupFrame(groupRectangles(edited), selection) });
        edited.freeform = true;
        return;
      }
      const members = edited.pins.filter(pin => selection.includes(pin.id));
      const first = members[0];
      const saved = edited.piles.find(pile => pile.id === first?.pileID);
      const previous = new Set(members.map(pin => pin.pileID).filter(Boolean));
      const pile = { id, title, position: saved?.position ?? first?.position ?? nextPosition(edited), layer: 0 };
      edited.piles.push(pile);
      for (const pin of members) pin.pileID = id;
      if (!edited.manuscript) edited.piles = edited.piles.filter(item =>
        !previous.has(item.id) || item.folders?.length || edited.pins.some(pin => pin.pileID === item.id));
      const present = new Set([...edited.pins, ...edited.piles].map(item => item.id));
      if (edited.links) edited.links = edited.links.filter(link => present.has(link.from) && present.has(link.to));
      raise(edited, pile);
      edited.freeform = true;
    }, mode !== 'board');
    if (done) {
      if (mode === 'stack' || mode === 'group') setTree(false);
      setSelection([]);
      setMode(null);
    }
  }

  async function createAnnotation(event) {
    event.preventDefault();
    if (!board || blocked || !name.trim() || !annotation.trim()) return;
    let entry = savedAnnotation.current;
    if (!entry) {
      const created = await run(async () => {
        const template = await invoke('begin_draft', { kind: 'quick', portrait });
        const text = template.replace(/# $/, `# ${name.trim()}\n\n${annotation.trim()}\n`);
        const result = await invoke('create_card', { kind: 'quick', text, vaultKey });
        if (!result) throw new Error('Give the annotation a title and some text.');
        entry = result.card;
        savedAnnotation.current = entry;
        onCreatedCard?.(entry);
      });
      if (!created) return;
    }
    if (await edit(edited => {
      if (edited.pins.some(pin => pin.path === cardPath(entry))) return;
      edited.pins.push({ id: uuid(), uid: entry.uid ?? undefined, path: cardPath(entry),
        position: nextPosition(edited), annotation: true });
      edited.freeform = true;
    })) {
      savedAnnotation.current = null;
      setMode(null);
      setTree(false);
    }
  }

  async function deleteNamedItem() {
    const field = mode === 'group-edit' ? 'groups' : 'links';
    if (await edit(edited => { edited[field] = edited[field].filter(item => item.id !== editing); })) {
      setMode(null);
    }
  }

  function itemStyle(item) {
    if (!board.freeform) return undefined;
    return { left: item.position[0], top: item.position[1], zIndex: (item.layer ?? 0) + 1 };
  }

  function pinView(pin, insideStack = false) {
    const card = resolve(pin);
    const pile = piles.find(item => item.id === pin.pileID);
    const label = card?.title ?? 'Missing card · ' + pin.path;
    return <article key={pin.id} className={insideStack ? 'stack-card' : `board-card${pin.annotation ? ' board-annotation' : ''}`}
      data-board-item={!insideStack && board.freeform ? pin.id : undefined}
      style={insideStack ? undefined : itemStyle(pin)} draggable={(insideStack || !board.freeform) && !blocked}
      onDragStart={event => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData(dragType, pin.id);
      }}
      onDragOver={event => { if ((insideStack || !board.freeform) && event.dataTransfer.types.includes(dragType)) event.preventDefault(); }}
      onDrop={event => { if (insideStack || !board.freeform) drop(event, pin.id, insideStack ? pile?.id : null); }}
      onContextMenu={event => showMenu(event, [
        ...(card ? [
          { label: 'Open Card', run: () => openPinnedCard(card) },
          { label: 'Copy Card Link', run: () => navigator.clipboard?.writeText(cardLink(card.id, cards)) },
        ] : []),
        { label: selection.length > 1 ? 'Stack Selected Cards…' : 'New Stack with This Card…', run: () => {
          if (selection.length <= 1) setSelection([pin.id]);
          nameForm('stack');
        } },
        ...(board.freeform && selection.length > 1 ? [{ label: 'Group Selected Items…', run: () => nameForm('group') }] : []),
        ...piles.filter(item => item.id !== pin.pileID).map(item => ({
          label: `Move to ${item.title}`,
          run: () => edit(edited => {
            const moving = edited.pins.find(value => value.id === pin.id);
            const previous = edited.piles.find(value => value.id === moving.pileID);
            if (previous) excludeFolderPin(previous, moving.path);
            moving.pileID = item.id;
            delete moving.fromFolder;
            delete moving.fromGroup;
            edited.freeform = true;
          }),
        })),
        ...(pile ? [{ label: 'Take Out of Stack', run: () => edit(edited => takeOut(edited, pin, pile)) }] : []),
        ...(board.sourceFolder == null ? [{ label: 'Remove from Board', run: () => edit(edited => removePin(edited, pin)) }] : []),
      ])}>
      {!insideStack && !board.freeform && pile && <strong className="board-pile-label">{pile.title}</strong>}
      {!insideStack && board.freeform && <span className="board-grip"
        onPointerDown={event => startMove(event, pin)}
        aria-label="Drag to move"><Glyph name="grip" size={14} /></span>}
      {selectionToggle(pin, label)}
      <button className="board-card-title" disabled={!card || blocked} aria-pressed={selection.includes(pin.id)}
        title={card ? 'Double-click to open the card (⌘- or Shift-click to choose several)' : undefined}
        onClick={event => {
          // As Swift's BoardView: a click chooses the card (Swift also raises it; not here, since saving the board
          // mid-click would disable the button and lose the double-click),
          // ⌘- or Shift-click adds it to the cards chosen together, a double-click opens it. A tap on a
          // touch screen, or Enter / Space (a click with no pointer), opens it, since there's no double-tap here.
          if (event.detail === 0 || event.nativeEvent?.pointerType === 'touch') { openPinnedCard(card); return; }
          if (event.metaKey || event.ctrlKey || event.shiftKey) {
            setSelection(values => values.includes(pin.id) ? values.filter(id => id !== pin.id) : [...values, pin.id]);
            return;
          }
          if (event.detail > 1) return;
          setSelection([pin.id]);
        }}
        onDoubleClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey) openPinnedCard(card); }}>{label}</button>
      {!insideStack && board.freeform && connectHandle(pin, label)}
      {card && !insideStack && (pin.annotation ? <BoardAnnotation card={card} />
        : <BoardFace card={card} portrait={portrait} fontSize={fontSize} color={color} layout={layout} />)}
      {insideStack && <button disabled={blocked} onClick={() => edit(edited => takeOut(edited, pin, pile))}>Take Out</button>}
    </article>;
  }

  const freeformSize = board?.freeform ? {
    minWidth: Math.max(0, ...placed.map(item => item.position[0] + 365), ...groups.map(group => group.frame[0][0] + group.frame[1][0])),
    minHeight: Math.max(0, ...placed.map(item => item.position[1] + 305), ...groups.map(group => group.frame[0][1] + group.frame[1][1])),
  } : undefined;

  const Container = standalone ? 'section' : 'dialog';
  return <Container ref={dialog} className={standalone ? 'boards-dialog boards-window' : 'boards-dialog'}
    aria-labelledby="boards-heading" onClose={standalone ? undefined : afterBoardClose} onKeyDown={boardShortcut}>
      {/* Swift's BoardView toolbar: the board picker and its actions menu; the view; the source and the canvas tools. */}
      <h2 id="boards-heading" className="chrome-visually-hidden">Boards</h2>
      <div className="board-controls board-picker-row">
        <select aria-label="Choose board" value={board?.id ?? ''} disabled={!available.length || blocked}
          onChange={event => choose(event.target.value)}>
          {!available.length && <option value="">Boards</option>}
          {available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button type="button" className="board-actions-button" aria-label="Board actions" title="Board actions" disabled={blocked}
          onClick={event => showMenu(event, [
            { label: 'New Board…', disabled: !snapshot, run: () => nameForm('board') },
            { label: 'Open Folder as Board…', disabled: !folders.length, run: () => folderPicker('folder-board') },
            { label: 'Delete Board…', disabled: !board, run: () => setMode('delete') },
            ...(board ? ['-',
              { label: 'New Stack…', run: () => nameForm('stack') },
              { label: 'New Group…', run: () => nameForm('group') },
              { label: 'New Annotation…', disabled: board.sourceFolder != null, run: () => {
                savedAnnotation.current = null; setName(''); setAnnotation(''); setMode('annotation');
              } },
              ...(board.freeform ? [{ label: board.snap ? '✓ Snap to Grid' : 'Snap to Grid', run: () => edit(item => { item.snap = !item.snap; }) }] : []),
              { label: 'Commit Reading Order…', disabled: !board.freeform || !board.pins.length, run: () => setMode('order') },
            ] : []),
            '-',
            { label: 'Undo', disabled: !history.undo.length, run: () => undoChange(false) },
            { label: 'Redo', disabled: !history.redo.length, run: () => undoChange(true) },
            ...(closeWindow ? [] : ['-', { label: 'Close', run: () => closeBoard() }]),
          ])}><Glyph name="more" size={15} /><Glyph name="chevron" size={10} /></button>
      </div>
      {board && <div className="segments board-view-segments" aria-label="Board view">
        <button aria-pressed={!tree && !board.freeform} disabled={blocked} onClick={() => showLayout(false)}>Ordered</button>
        <button aria-pressed={!tree && board.freeform} disabled={blocked} onClick={() => showLayout(true)}>Freeform</button>
        <button aria-pressed={tree} disabled={blocked} onClick={() => { setTree(true); setMode(null); }}>Tree</button>
      </div>}
      {board && <div className="board-controls board-tools-row">
        {board.sourceFolder != null
          ? <span className="board-source" title="Cards in this folder and its subfolders appear automatically"><Glyph name="folder" size={12} />{board.sourceFolder}</span>
          : <button disabled={blocked} onClick={() => { setQuery(''); setMode('add'); }}>Add / Remove…</button>}
        <span className="board-tools-spacer" />
        <button className="board-tool" disabled={blocked} onClick={refresh} title="Redraw changed cards (⌘R)"><Glyph name="refresh" size={12} />Refresh</button>
        {board.freeform && !tree && <>
          <button type="button" className="board-tool" aria-label="Fit board" title="Fit the whole board on screen" disabled={blocked || (!placed.length && !groups.length)}
            onClick={() => fitBoard(false)}><Glyph name="fullscreen" size={13} /></button>
          <button type="button" className="board-tool" aria-label="Focus selection" title="Focus on the chosen cards"
            disabled={blocked || !selection.some(id => placed.some(item => item.id === id))}
            onClick={() => fitBoard(true)}><Glyph name="focus" size={13} /></button>
        </>}
        <div className="board-zoom" aria-label="Board zoom">
          <button className="board-tool" aria-label="Zoom out" title="Zoom out (⌘−)" disabled={zoom <= 0.3} onClick={() => changeZoom(-1)}><Glyph name="minus" size={12} /></button>
          <button className="board-zoom-level" title="Actual size (⌘0)" onClick={() => changeZoom(0)}>{Math.round(zoom * 100)}%</button>
          <button className="board-tool" aria-label="Zoom in" title="Zoom in (⌘+)" disabled={zoom >= 3} onClick={() => changeZoom(1)}><Glyph name="plus" size={12} /></button>
        </div>
      </div>}
      <div className="board-scroller" ref={viewport} data-pan-canvas={Boolean(board?.freeform && !tree && !mode) || undefined}
        onPointerDown={event => {
          if (blocked || !board?.freeform || tree || mode || event.pointerType === 'touch' ||
              (event.button !== 1 && (event.button !== 0 || event.target !== canvas.current))) return;
          event.preventDefault();
          const node = event.currentTarget;
          pan.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: node.scrollLeft, top: node.scrollTop };
          node.dataset.panning = 'true';
          node.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const start = pan.current;
          if (start?.pointer === event.pointerId) {
            event.currentTarget.scrollTo(start.left + start.x - event.clientX, start.top + start.y - event.clientY);
          }
        }}
        onLostPointerCapture={event => {
          if (pan.current?.pointer !== event.pointerId) return;
          pan.current = null;
          delete event.currentTarget.dataset.panning;
        }}>
        {researchSource ? <ManuscriptDestination key={editing}
          source={researchSource} group={mode === 'send-group'} manuscripts={manuscripts} blocked={blocked} cancel={() => setMode(null)}
          send={(destination, section) => run(async () => {
            const notice = await onSendResearch(board.id, editing, mode === 'send-group', destination, section);
            setMode(null);
            setStatus(notice);
          })} /> : mode === 'annotation' ? <form className="board-panel board-annotation-form" onSubmit={createAnnotation}>
          <label>Title <input autoFocus required value={name} disabled={Boolean(savedAnnotation.current)} onChange={event => setName(event.target.value)} /></label>
          <label>Annotation <textarea required value={annotation} disabled={Boolean(savedAnnotation.current)} onChange={event => setAnnotation(event.target.value)} /></label>
          <div className="actions"><button type="button" onClick={() => setMode(null)}>Cancel</button>
            <button disabled={blocked} className="primary">{savedAnnotation.current ? 'Retry Adding to Board' : 'Add Annotation'}</button></div>
        </form> : mode === 'folder-board' || mode === 'folder-link' ? <form className="board-panel" onSubmit={selectFolder}>
          <label>Folder <select autoFocus required value={folderChoice ?? '.'}
            onChange={event => setFolderChoice(event.target.value === '.' ? null : event.target.value)}>
            <option value="." disabled>Choose a folder</option>
            {mode === 'folder-link' && <option value="">Notes</option>}
            {folders.map(folder => <option key={folder} value={folder}>{folder}</option>)}
          </select></label>
          <div className="actions">
            <button type="button" onClick={() => setMode(null)}>Cancel</button>
            <button disabled={blocked || folderChoice == null}>{mode === 'folder-board' ? 'Open Board' : 'Link Folder'}</button>
          </div>
        </form> : mode && nameLabels[mode] ? <form key={mode} className="board-panel" onSubmit={create}>
          <label>{nameLabels[mode]} <input autoFocus required={!editing} value={name} onChange={event => setName(event.target.value)} /></label>
          <div className="actions">
            <button type="button" onClick={() => setMode(null)}>Cancel</button>
            {editing && <button type="button" disabled={blocked} onClick={deleteNamedItem}>
              {mode === 'group-edit' ? 'Delete Group (Cards Stay)' : 'Delete Line'}
            </button>}
            {mode === 'group-edit' && (onAssignGroup || manuscripts.length > 0) && !board?.manuscript && <button type="button" disabled={blocked}
              onClick={() => onAssignGroup ? onAssignGroup(board.id, editing) : setMode('send-group')}>Link to Exposition Section…</button>}
            <button disabled={blocked || (!editing && !name.trim())}>{editing ? 'Save' : 'Create'}</button>
          </div>
        </form> : mode === 'delete' && board ? <div className="board-panel">
          <p>Delete “{board.name}”?</p><p>The cards stay in your library.</p>
          <div className="actions"><button onClick={() => setMode(null)}>Cancel</button>
            <button disabled={blocked} onClick={() => edit((_, boards) => {
              boards.splice(boards.findIndex(item => item.id === active), 1);
              return boards.find(item => item.sourceFolder == null || folders.includes(item.sourceFolder))?.id ?? '';
            }, false)}>Delete Board</button></div>
        </div> : mode === 'order' && board ? <div className="board-panel board-order">
          <h3>Commit reading order</h3>
          <p>Rows read left to right, from top to bottom. Cards in a stack stay together.</p>
          <ol>{readingOrder(board).map(pin => <li key={pin.id}>{resolve(pin)?.title ?? pin.path}</li>)}</ol>
          <div className="actions">
            <button onClick={() => setMode(null)}>Cancel</button>
            <button className="primary" disabled={blocked || !board.freeform} onClick={commitOrder}>Commit Order</button>
          </div>
        </div> : mode === 'add' && board ? <div className="board-panel">
          <input type="search" aria-label="Find a card" placeholder="Find a card" autoFocus value={query} onChange={event => setQuery(event.target.value)} />
          <button onClick={() => setMode(null)}>Done</button>
          <ul className="board-picker">{library.entries.filter(card => [card.title, card.number, card.id].some(value =>
            value?.toLowerCase().includes(query.trim().toLowerCase()))).map(card => {
            const pin = board.pins.find(item => resolve(item)?.id === card.id);
            return <li key={card.id}><button disabled={blocked} aria-pressed={Boolean(pin)} onClick={() => toggleCard(card, pin)}>
              {pin ? '✓ ' : ''}{card.title}
            </button></li>;
          })}</ul>
        </div> : board && tree ? <BoardZoomSurface zoom={zoom}>
          <BoardTree key={board.id} cards={board.pins.map(resolve)} disabled={blocked} open={openPinnedCard} />
        </BoardZoomSurface> : board ? <BoardZoomSurface zoom={zoom}>
          <div ref={canvas} id="board-canvas" className={board.freeform ? 'freeform' : ''} data-snap={(board.freeform && board.snap) || undefined} style={freeformSize}>
          {board.freeform && <>
            {groups.map(group => <BoardGroup group={group} key={group.id} canvas={canvas} zoom={zoom}
              members={() => groupMembers(board, group)} blocked={blocked}
              move={delta => moveGroup(group, delta)}
              resize={size => edit(edited => { edited.groups.find(item => item.id === group.id).frame[1] = size; })}
              edit={() => nameForm('group-edit', group)} />)}
            <BoardConnections links={links} canvas={canvas} items={placed}
              blocked={blocked} edit={link => nameForm('link-edit', link)} />
          </>}
          {(board.freeform ? board.pins.filter(pin => !piles.some(pile => pile.id === pin.pileID)) : board.pins).map(pin => pinView(pin))}
          {board.freeform ? piles.map(pile => <section className="board-card stack" key={pile.id} style={itemStyle(pile)} data-board-item={pile.id}>
            <h3 className="board-grip" onContextMenu={board.manuscript ? undefined : event => stackMenu(event, pile)} onPointerDown={event => {
              if (event.target === event.currentTarget) startMove(event, pile);
            }}>
              {selectionToggle(pile, pile.title)} {pile.title}
              {!board.manuscript && <button type="button" className="board-stack-menu" disabled={blocked}
                aria-label={`Actions for ${pile.title}`} aria-haspopup="menu" onClick={event => stackMenu(event, pile)}><Glyph name="more" size={15} /></button>}
            </h3>
            {connectHandle(pile, pile.title)}
            <div className="board-stack-folders">
              <button disabled={blocked || board.sourceFolder != null} onClick={() => folderPicker('folder-link', pile)}>Link Folder…</button>
              {pile.folders?.map(folder => <button key={folder} title="Unlink this folder"
                aria-label={`Unlink ${folder || 'Notes'} from ${pile.title}`}
                disabled={blocked} onClick={() => edit(edited => unlinkFolder(edited,
                  edited.piles.find(item => item.id === pile.id), folder))}>{folder || 'Notes'} <Glyph name="close" size={9} /></button>)}
            </div>
            {board.pins.filter(pin => pin.pileID === pile.id).map(pin => pinView(pin, true))}
            <div className="board-drop board-stack-drop"
              onDragOver={event => { if (event.dataTransfer.types.includes(dragType)) event.preventDefault(); }}
              onDrop={event => drop(event, null, pile.id)}>Drop at end</div>
          </section>) : board.pins.length > 0 && <div className="board-drop"
            onDragOver={event => { if (event.dataTransfer.types.includes(dragType)) event.preventDefault(); }}
            onDrop={event => drop(event, null)}>Drop at end</div>}
        </div></BoardZoomSurface> : snapshot && <div className="board-panel">
          <button onClick={() => nameForm('board')} disabled={blocked}>Create a Board…</button>
        </div>}
      </div>
      <p id="board-status" role="status">{pending ? 'Working…' : status}</p>
      {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={focus => {
        setMenu(null);
      if (focus) (menu.trigger.matches('button') ? menu.trigger : menu.trigger.querySelector('button'))?.focus();
      }} />}
  </Container>;
}
