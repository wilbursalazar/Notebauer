import { isZettelMap, mapCardResolver, updateZettelMap, zettelLayout } from './map-zettel.js';
import { isEditableMap, manuscriptSections } from './exposition-stacks.js';
import { mergeMapChanges, arrangeMap, arrangeTree, branchOutline, branchTree } from './map-actions.js';
import { REVEAL_LABEL } from './card-library.jsx';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { mapPrintSvg, fills } from './map-print.js';
import { invoke } from './backend.js';
import { cardPath } from './board-folders.js';
import { useUndoKeys } from './canvas-undo.js';
import { useMapTouch } from './map-touch.js';
import { Glyph } from './icons.jsx';
import { writeStackDrag, readResearchDrag, researchDragEffect } from './library-file-ops.js';

// Mind maps, in the main window. A map is a freeform board: cards (pins, in .kaster-boards.json, which
// Notebauer Swift also shows) and quick ideas (text typed straight onto the map, in .notebauer-maps.json),
// joined by connections that can carry a label. Everything is placed by hand on an open canvas.
//
//   double-click the canvas      a new idea, ready to type
//   drag a card from the list    puts it on the map
//   drag a node                  moves it (and the others chosen with it)
//   drag the dot on a node       connects it; drop on empty canvas for a new connected idea
//   double-click a card          opens it beside the map; double-click an idea or a label edits it
//   drag the canvas, or scroll   moves around; pinch or ⌘-scroll zooms
//   Delete                       takes the chosen things off the map (cards stay in the vault)

function pinTitle(node) {
  const title = node.card?.title || node.path.split('/').at(-1);
  return node.card?.zettel && node.card.number ? `${node.card.number} · ${title}` : title;
}

const uuid = () => crypto.randomUUID().toUpperCase();
const CARD_WIDTH = 220;
const IDEA_WIDTH = 200;
const MIN_ZOOM = 0.04;
const MAX_ZOOM = 2.5;
const emptyExtras = () => ({ ideas: [], links: [] });

export function newMapBoard(name) {
  return { id: uuid(), name, pins: [], piles: [], freeform: true, snap: false, groups: [], links: [] };
}

import { nearestSide, route } from './map-route.js';

// Keep the graph in memory. Other applications receive the readable text.
let copiedMap;
const mapMime = 'application/x-notebauer-map';
const isDivider = n => ['horizontal', 'vertical'].includes(n.shape);
const sides = ['right', 'bottom', 'left', 'top'];

export default function MapView({ saveMap, manuscripts, sendResearch, createSection, dropResearch, showMenu, copyDeepLink, reveal, vaultKey, cards, boardId, chooseBoard, openCard, onCreatedCard, close, portrait, busy, touch = null }) {
  const [boards, setBoards] = useState(null);
  const [extras, setExtras] = useState(null);
  const mapRevision = useRef(null);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(timer); }, [notice]);
  const [view, setView] = useState({ x: 40, y: 40, zoom: 1 });
  const [selection, setSelection] = useState([]);
  const [editing, setEditing] = useState(null); // { kind: 'idea' | 'link', id }
  const editingRef = useRef(null);
  editingRef.current = editing;
  const [sizes, setSizes] = useState({});
  const [drag, setDrag] = useState(null); // live drag state: move, pan, connect, box
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(null);
  const [naming, setNaming] = useState(null);
  const [subset, setSubset] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [picking, setPicking] = useState(false); // touch: taps add to what is chosen, as ⇧ does
  const savedBoards = useRef([]);
  const queue = useRef(Promise.resolve());
  const history = useRef({ undo: [], redo: [] });
  const canvas = useRef(null);
  const saveTimer = useRef(null);
  const pending = useRef(null);

  // ---- loading and saving ----
  const load = useCallback(async () => {
    try {
      const [library, maps] = await Promise.all([invoke('read_boards', { vaultKey }), invoke('read_maps', { vaultKey })]);
      // A reloaded revision must never be paired with old undo steps or queued writes.
      history.current = { undo: [], redo: [] };
      pending.current = null;
      clearTimeout(saveTimer.current);
      setSelection([]);
      setSubset(null);
      mapRevision.current = maps.revision;
      savedBoards.current = library.boards;
      setBoards(library.boards);
      setExtras(maps.data);
      setProblem('');
      return library.boards;
    } catch (error) { setProblem(String(error?.message ?? error)); return null; }
  }, [vaultKey]);
  useEffect(() => { void load(); }, [load]);

  const maps = useMemo(() => (boards ?? []).filter(isEditableMap), [boards]);
  const board = maps.find(item => item.id === boardId) ?? null;
  useEffect(() => { if (boards && !board && maps.length) chooseBoard(maps[0].id); }, [boards, board, maps, chooseBoard]);
  const mine = (board && extras?.maps[board.id]) ?? emptyExtras();

  function flush() {
    queue.current = queue.current.then(savePending);
    return queue.current;
  }
  async function savePending() {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    try {
      if (next.boards) {
        const disk = await invoke('read_boards', { vaultKey });
        const merged = mergeMapChanges(savedBoards.current, next.boards, disk.boards);
        await invoke('write_boards', { vaultKey, boards: merged, revision: disk.revision });
        savedBoards.current = next.boards;
        window.dispatchEvent(new Event('notebauer-boards-changed'));
      }
      if (next.extras) {
        const saved = await invoke('write_maps', { vaultKey, data: next.extras, revision: mapRevision.current });
        mapRevision.current = saved.revision;
      }
      setProblem('');
    } catch (error) {
      if (/\b(?:ENOSPC|EDQUOT|EACCES|EPERM|EROFS|EIO)\b/.test(String(error?.code ?? error))) {
        pending.current = {
          boards: pending.current?.boards ?? (savedBoards.current === next.boards ? null : next.boards),
          extras: pending.current?.extras ?? next.extras,
        };
        setProblem(`Map not saved. Your edits are still open. Resolve the storage or permission issue and click Done to retry. ${error?.message ?? error}`);
        return false;
      }
      await load();
      setProblem(`${error?.message ?? error} The map was reloaded.`);
      return false;
    }
  }
  const ownSave = useRef(null);
  React.useImperativeHandle(saveMap ?? ownSave, () => async () => {
    // A window close does not necessarily blur the field before the page goes away.
    const field = canvas.current?.querySelector('.map-idea-input, .map-link-label.editing');
    const edit = editingRef.current;
    if (field && edit?.kind === 'idea') setIdeaText(edit.id, field.value);
    if (field && edit?.kind === 'link') setLinkLabel(edit.id, field.value);
    const name = canvas.current?.parentElement.querySelector('.map-name-input');
    if (name) rename(name.value);
    clearTimeout(saveTimer.current);
    const saving = pending.current ? flush() : queue.current;
    const result = await saving;
    if (result === false && queue.current === saving) queue.current = Promise.resolve();
    return result;
  });
  useEffect(() => () => { clearTimeout(saveTimer.current); void flush(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The latest boards and extras, updated as soon as a change is made, so changes made in quick
  // succession (commit an idea, then branch from it) each start from the one before.
  const latest = useRef({ boards: null, extras: null });
  latest.current = { boards, extras };
  const current = () => {
    const { boards: allBoards, extras: allExtras } = latest.current;
    const item = allBoards?.find(entry => entry.id === boardId) ?? null;
    return { board: item, mine: (item && allExtras?.maps[item.id]) ?? emptyExtras(), allBoards, allExtras };
  };

  /** Applies a change to this map's board and extras, keeps it for undo, and saves shortly after. */
  function change(update, { track = true } = {}) {
    const { board, mine } = current();
    if (!board) return;
    const nextBoard = structuredClone(board);
    const nextMine = structuredClone(mine);
    update(nextBoard, nextMine);
    const boardChanged = JSON.stringify(nextBoard) !== JSON.stringify(board);
    const mineChanged = JSON.stringify(nextMine) !== JSON.stringify(mine);
    if (!boardChanged && !mineChanged) return;
    if (track) history.current = { undo: [...history.current.undo.slice(-99), { board, mine }], redo: [] };
    commit(nextBoard, nextMine, boardChanged, mineChanged);
  }
  function commit(nextBoard, nextMine, boardChanged = true, mineChanged = true) {
    const { allBoards, allExtras } = current();
    const nextBoards = allBoards.map(item => item.id === nextBoard.id ? nextBoard : item);
    const nextExtras = { version: 1, maps: { ...allExtras.maps, [nextBoard.id]: nextMine } };
    latest.current = { boards: nextBoards, extras: nextExtras };
    setBoards(nextBoards);
    setExtras(nextExtras);
    pending.current = {
      boards: boardChanged || pending.current?.boards ? nextBoards : null,
      extras: mineChanged || pending.current?.extras ? nextExtras : null,
    };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flush(), 350);
  }
  function undo(redo = false) {
    const { undo: back, redo: forward } = history.current;
    const from = redo ? forward : back;
    const step = from.at(-1);
    const { board, mine } = current();
    if (!step || !board) return;
    const here = { board, mine };
    history.current = redo ? { undo: [...back, here], redo: forward.slice(0, -1) } : { undo: back.slice(0, -1), redo: [...forward, here] };
    commit(step.board, step.mine);
    setSelection([]);
  }

  async function generateZettel() {
    setGenerating(true);
    try {
      const ids = cards.filter(c => !c.manuscript && (c.zettel || c.kind === 'zettel')).map(c => c.id);
      if (!ids.length) { setProblem('No Zettel cards in this vault.'); return; }
      const outgoing = await invoke('zettel_links', { vaultKey, ids });
      // One Zettelkasten map, kept up to date: the button opens it and adds what is new (Wilbur, 18 Dec: the
      // map missed new cards, and each click made another copy).
      const target = isZettelMap(board) ? board : maps.find(isZettelMap);
      if (!target) { await createMap({ ...zettelLayout(cards, outgoing), zettelkasten: true }); return; }
      // Edits made while the links were loading must survive the refresh.
      const source = latest.current.boards.find(item => item.id === target.id);
      if (!source) return;
      const { board: updated, added } = updateZettelMap(source, cards, outgoing);
      if (source.id === boardId) {
        if (added || subset) fitted.current = null;
        setSubset(null);
        change(next => Object.assign(next, updated));
      } else {
        const nextBoards = latest.current.boards.map(item => item.id === source.id ? updated : item);
        latest.current = { ...latest.current, boards: nextBoards };
        setBoards(nextBoards);
        pending.current = { boards: nextBoards, extras: pending.current?.extras ?? null };
      }
      if (await flush() === false) return;
      if (source.id !== boardId) chooseBoard(source.id);
      setNotice(added ? `Added ${added === 1 ? '1 new card' : `${added} new cards`} to the map.` : 'The map has every Zettel card.');
    } catch (error) { setProblem(String(error)); }
    finally { setGenerating(false); }
  }
  async function createMap(graph) {
    const name = uniqueName(graph ? 'Zettelkasten' : 'Untitled Map');
    const item = { ...newMapBoard(name), ...graph };
    const nextBoards = [...(latest.current.boards ?? []), item];
    latest.current = { ...latest.current, boards: nextBoards };
    setBoards(nextBoards);
    pending.current = { boards: nextBoards, extras: pending.current?.extras ?? null };
    if (await flush() === false) return;
    chooseBoard(item.id);
    setView({ x: 40, y: 40, zoom: 1 });
    setRenaming(!graph);
  }
  function uniqueName(base) {
    const names = new Set((boards ?? []).map(item => item.name));
    let name = base, n = 2;
    while (names.has(name)) name = `${base} ${n++}`;
    return name;
  }
  const [renaming, setRenaming] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const renamingRef = useRef(false);
  renamingRef.current = renaming;
  function rename(name) {
    if (!renamingRef.current) return;
    renamingRef.current = false;
    setRenaming(false);
    const trimmed = name.trim();
    if (trimmed && trimmed !== board.name) change(next => { next.name = trimmed; });
  }
  async function deleteMap() {
    if (!board || !window.confirm(`Delete the map "${board.name}"? Its cards stay in the vault.`)) return;
    const nextBoards = boards.filter(item => item.id !== board.id);
    const { [board.id]: _gone, ...rest } = extras.maps;
    setBoards(nextBoards);
    setExtras({ version: 1, maps: rest });
    pending.current = { boards: nextBoards, extras: { version: 1, maps: rest } };
    await flush();
    history.current = { undo: [], redo: [] };
    const next = nextBoards.find(isEditableMap);
    chooseBoard(next?.id ?? null);
  }

  // ---- nodes ----
  const resolveCard = useMemo(() => mapCardResolver(cards ?? []), [cards]);
  const nodes = useMemo(() => {
    if (!board) return [];
    const list = board.pins.filter(pin => !pin.pileID).map(pin => {
      const card = resolveCard(pin);
      return { ...pin.mapStyle, kind: 'card', id: pin.id, x: pin.position[0], y: pin.position[1],
        card, path: card ? cardPath(card) : pin.path, layer: pin.layer ?? 0 };
    });
    for (const idea of mine.ideas) if (idea.text.trim() || editing?.id === idea.id) list.push({ ...idea, kind: 'idea', id: idea.id, x: idea.position[0], y: idea.position[1], text: idea.text, color: idea.color, layer: 0 });
    return list;
  }, [board, mine, resolveCard, editing]);
  useEffect(() => {
    setSubset(null); setSelection([]); setSending(null); setNaming(null);
    history.current = { undo: [], redo: [] };
  }, [boardId]);
  const visible = subset ? nodes.filter(n => subset.has(n.id)) : nodes;
  const nodeById = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
  const box = node => {
    const size = sizes[node.id] ?? { w: node.kind === 'card' ? CARD_WIDTH : IDEA_WIDTH, h: node.kind === 'card' ? 96 : 44 };
    const moved = drag?.kind === 'move' && drag.ids.includes(node.id) ? drag.delta : [0, 0];
    return { x: node.x + moved[0], y: node.y + moved[1], ...size };
  };
  const links = useMemo(() => board ? [
    ...(board.links ?? []).map(link => ({ ...link, shared: true })),
    ...mine.links.map(link => ({ ...link, shared: false })),
  ].filter(link => nodeById.has(link.from) && nodeById.has(link.to)) : [], [board, mine, nodeById]);

  const shownLinks = subset ? links.filter(l => subset.has(l.from) && subset.has(l.to)) : links;
  const measured = useRef(new Map());
  const observer = useMemo(() => typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
    setSizes(previous => {
      let next = previous;
      for (const entry of entries) {
        const id = entry.target.dataset.node;
        const w = entry.target.offsetWidth, h = entry.target.offsetHeight;
        if (previous[id]?.w !== w || previous[id]?.h !== h) { if (next === previous) next = { ...previous }; next[id] = { w, h }; }
      }
      return next;
    });
  }), []);
  const nodeRef = id => element => {
    const old = measured.current.get(id);
    if (old === element) return;
    if (old) observer?.unobserve(old);
    if (element) { measured.current.set(id, element); observer?.observe(element); } else measured.current.delete(id);
  };

  // ---- coordinates ----
  const toWorld = (clientX, clientY) => {
    const rect = canvas.current.getBoundingClientRect();
    return [(clientX - rect.left - view.x) / view.zoom, (clientY - rect.top - view.y) / view.zoom];
  };
  function zoomAt(factor, clientX, clientY) {
    const rect = canvas.current.getBoundingClientRect();
    setView(current => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current.zoom * factor));
      const px = (clientX ?? rect.left + rect.width / 2) - rect.left, py = (clientY ?? rect.top + rect.height / 2) - rect.top;
      return { zoom, x: px - (px - current.x) * (zoom / current.zoom), y: py - (py - current.y) * (zoom / current.zoom) };
    });
  }
  function fit(group = visible) {
    if (!group.length || !canvas.current) { setView({ x: 40, y: 40, zoom: 1 }); return; }
    const boxes = group.map(box);
    const left = Math.min(...boxes.map(b => b.x)), top = Math.min(...boxes.map(b => b.y));
    const right = Math.max(...boxes.map(b => b.x + b.w)), bottom = Math.max(...boxes.map(b => b.y + b.h));
    const rect = canvas.current.getBoundingClientRect();
    const zoom = Math.min(1.2, Math.max(MIN_ZOOM, Math.min((rect.width - 80) / (right - left || 1), (rect.height - 80) / (bottom - top || 1))));
    setView({ zoom, x: (rect.width - (right - left) * zoom) / 2 - left * zoom, y: (rect.height - (bottom - top) * zoom) / 2 - top * zoom });
  }
  const fitted = useRef(null);
  useLayoutEffect(() => {
    if (board && fitted.current !== board.id && nodes.length && nodes.every(n => sizes[n.id])) { fitted.current = board.id; fit(); }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const wheel = event => {
      if (event.target.closest?.('textarea, input')) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) zoomAt(Math.exp(-event.deltaY * 0.0045), event.clientX, event.clientY);
      else setView(current => ({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  });

  // iPad and iPhone (`touch`: { leading }): fingers, and the map kept in step with the Mac around leaving the app.
  const fingers = useRef(null);
  fingers.current = {
    cancel: () => { highlightSection(null); setDrag(null); },
    zoom: zoomAt,
    pinch(factor, from, to) {
      const rect = canvas.current.getBoundingClientRect();
      setView(now => {
        const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, now.zoom * factor));
        return { zoom, x: to[0] - rect.left - (from[0] - rect.left - now.x) * (zoom / now.zoom), y: to[1] - rect.top - (from[1] - rect.top - now.y) * (zoom / now.zoom) };
      });
    },
    // What is being typed, over the edge or behind the keyboard: the map comes along.
    edited() {
      const field = canvas.current?.querySelector('.map-idea-input, .map-link-label.editing');
      if (!field) return;
      const at = (field.closest('.map-node') ?? field).getBoundingClientRect(), room = canvas.current.getBoundingClientRect();
      const into = (low, high, from, to) => (low < from + 16 || high - low > to - from - 32 ? from + 16 - low : high > to - 16 ? to - 16 - high : 0);
      const x = into(at.left, at.right, room.left, room.right), y = into(at.top, at.bottom, room.top, room.bottom);
      if (x || y) setView(now => ({ ...now, x: now.x + x, y: now.y + y }));
    },
  };
  useMapTouch(canvas, Boolean(touch), fingers);
  useEffect(() => {
    if (!touch || !editing) return undefined;
    const timer = setTimeout(() => fingers.current.edited(), 60); // once it has its size
    return () => clearTimeout(timer);
  }, [Boolean(touch), editing?.id]);
  const around = useRef(null);
  around.current = async () => {
    if (document.visibilityState === 'hidden') { void (saveMap ?? ownSave).current?.(); return; }
    if (pending.current || editingRef.current) return;
    try {
      const [library, notes] = await Promise.all([invoke('read_boards', { vaultKey }), invoke('read_maps', { vaultKey })]);
      if (JSON.stringify(library.boards) !== JSON.stringify(savedBoards.current) || JSON.stringify(notes.revision) !== JSON.stringify(mapRevision.current)) void load();
    } catch { /* the next save says what is wrong */ }
  };
  useEffect(() => {
    if (!touch) return undefined;
    const run = () => void around.current();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [Boolean(touch)]);

  // Pressing anywhere else keeps what was being typed, before the press itself closes the field. A button waits for
  // its click: iOS drops the click of a tap that changed the page on its way.
  useEffect(() => {
    const keep = event => {
      const field = document.activeElement;
      if (event.type === 'pointerdown' && !canvas.current?.contains(event.target)) return;
      if (field !== event.target && field?.matches('.map-idea-input, .map-link-label.editing, .map-name-input')) field.blur();
    };
    for (const type of ['pointerdown', 'click']) window.addEventListener(type, keep, true);
    return () => { for (const type of ['pointerdown', 'click']) window.removeEventListener(type, keep, true); };
  }, []);

  // ---- editing actions ----
  function addIdea(position, text = '', linkFrom = null, fromSide, style = {}) {
    setSubset(null);
    const id = uuid();
    change((_next, extra) => {
      extra.ideas.push({ id, text, position, ...style });
      if (linkFrom) extra.links.push({ id: uuid(), from: linkFrom, to: id, fromSide });
    });
    setSelection([id]);
    setEditing({ kind: 'idea', id });
  }
  function addCards(entries, at, from) {
    setSubset(null);
    const present = new Set(board.pins.map(pin => resolveCard(pin)?.id));
    const fresh = entries.filter(entry => !present.has(entry.id));
    if (!fresh.length) {
      // Branch ▸ Card from Vault… with a card already on the map: connect to that pin instead.
      const pinned = from && entries.length === 1 && board.pins.find(pin => resolveCard(pin)?.id === entries[0].id && !pin.pileID);
      if (pinned) { connect(from, pinned.id); setSelection([pinned.id]); return; }
      setProblem(entries.length ? 'Already on this map.' : '');
      return;
    }
    const ids = [];
    change((next, extra) => {
      fresh.forEach((entry, index) => {
        const id = uuid();
        ids.push(id);
        if (from) {
          const edges = nodeById.get(from)?.kind === 'card' ? (next.links ??= []) : extra.links;
          edges.push({ id: uuid(), from, to: id });
        }
        next.pins.push({ id, path: cardPath(entry), ...(entry.uid ? { uid: entry.uid } : {}),
          position: [Math.round(at[0] + index * 24), Math.round(at[1] + index * 24)] });
      });
    });
    setSelection(ids);
  }
  function connect(from, to, fromSide, toSide) {
    if (from === to || links.some(link => (link.from === from && link.to === to) || (link.from === to && link.to === from))) return;
    const shared = nodeById.get(from)?.kind === 'card' && nodeById.get(to)?.kind === 'card';
    const id = uuid();
    change((next, extra) => { (shared ? (next.links ??= []) : extra.links).push({ id, from, to, fromSide, toSide }); });
    setSelection([id]);
  }
  function removeSelected(ids = selection) {
    if (!ids.length) return;
    const gone = new Set(ids);
    change((next, extra) => {
      next.pins = next.pins.filter(pin => !gone.has(pin.id));
      for (const g of next.groups ?? []) if (g.members) g.members = g.members.filter(id => !gone.has(id));
      next.groups = (next.groups ?? []).filter(g => !g.members || g.members.length);
      extra.ideas = extra.ideas.filter(idea => !gone.has(idea.id));
      const keep = link => !gone.has(link.id) && !gone.has(link.from) && !gone.has(link.to);
      next.links = (next.links ?? []).filter(keep);
      extra.links = extra.links.filter(keep);
    });
    setSelection([]);
  }
  function setIdeaText(id, text) {
    if (editingRef.current?.id !== id) return; // already committed (Enter or Tab, then the blur)
    editingRef.current = null;
    setEditing(null);
    const trimmed = text.trim();
    if (!trimmed) {
      change((_next, extra) => {
        extra.ideas = extra.ideas.filter(idea => idea.id !== id);
        extra.links = extra.links.filter(link => link.from !== id && link.to !== id);
      });
      return;
    }
    // Typing a new idea belongs to the step that made it, so one undo takes the whole idea away.
    const fresh = !current().mine.ideas.find(item => item.id === id)?.text;
    change((_next, extra) => { const idea = extra.ideas.find(item => item.id === id); if (idea) idea.text = trimmed; }, { track: !fresh });
  }
  function setLinkLabel(id, label) {
    if (editingRef.current?.id !== id) return;
    editingRef.current = null;
    setEditing(null);
    change((next, extra) => {
      const link = [...(next.links ?? []), ...extra.links].find(item => item.id === id);
      if (!link) return;
      if (label.trim()) link.label = label.trim(); else delete link.label;
    });
  }
  async function ideaToCard(id) {
    const idea = mine.ideas.find(item => item.id === id);
    if (!idea || busy) return;
    try {
      const [first, ...rest] = idea.text.split('\n');
      const template = await invoke('begin_draft', { kind: 'quick', portrait });
      const text = template.replace(/# $/, `# ${first.trim()}\n\n${rest.join('\n').trim()}\n`);
      const result = await invoke('create_card', { kind: 'quick', text, vaultKey });
      if (!result?.card) throw new Error('The card could not be made.');
      onCreatedCard?.(result.card);
      const entry = result.card;
      // The idea becomes the card in the same place; its connections follow it (card-to-card ones move to the shared file).
      change((next, extra) => {
        const { color, shape, width, height, fontSize, autoFont, centered } = idea;
        next.pins.push({ id, path: cardPath(entry), ...(entry.uid ? { uid: entry.uid } : {}), position: idea.position,
          mapStyle: { color, shape, width, height, fontSize, autoFont, centered } });
        extra.ideas = extra.ideas.filter(item => item.id !== id);
        const kinds = new Map([...next.pins.map(pin => [pin.id, 'card']), ...extra.ideas.map(item => [item.id, 'idea'])]);
        const moving = extra.links.filter(link => kinds.get(link.from) === 'card' && kinds.get(link.to) === 'card');
        extra.links = extra.links.filter(link => !moving.includes(link));
        (next.links ??= []).push(...moving);
      });
    } catch (error) { setProblem(String(error?.message ?? error)); }
  }

  // An idea left empty (editing moved elsewhere before anything was typed) doesn't stay on the map.
  const lastEditing = useRef(null);
  useEffect(() => {
    const previous = lastEditing.current;
    lastEditing.current = editing?.kind === 'idea' ? editing.id : null;
    if (!previous || previous === lastEditing.current) return;
    const { mine: now } = current();
    if (now.ideas.some(idea => idea.id === previous && !idea.text.trim())) {
      change((_next, extra) => {
        extra.ideas = extra.ideas.filter(idea => idea.id !== previous);
        extra.links = extra.links.filter(link => link.from !== previous && link.to !== previous);
      }, { track: false });
    }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  function formatNodes(ids, props) {
    change((next, extra) => {
      for (const idea of extra.ideas) if (ids.includes(idea.id)) Object.assign(idea, props);
      for (const pin of next.pins) if (ids.includes(pin.id)) pin.mapStyle = { ...pin.mapStyle, ...props };
    });
  }
  function editLine(id, props) {
    change((next, extra) => Object.assign([...(next.links ?? []), ...extra.links].find(l => l.id === id), props));
  }
  function drawingFor(link) {
    return route(box(nodeById.get(link.from)), box(nodeById.get(link.to)),
      drag?.kind === 'bend' && drag.id === link.id && drag.bend ? { ...link, bend: drag.bend } : link);
  }
  function mapMenu(event) {
    if (!board || event.target.closest('input, textarea')) return;
    event.preventDefault();
    event.stopPropagation();
    const node = nodeById.get(event.target.closest('[data-node]')?.dataset.node);
    const edge = links.find(link => link.id === event.target.closest('[data-link]')?.dataset.link);
    const item = (label, run, disabled = false) => ({ label, run, disabled });
    const pick = ids => setSelection(ids);
    const remove = ids => item('Remove from Map', () => removeSelected(ids));
    const viewMenu = { label: 'View', children: [
      item('Fit Map', () => fit()), item('Actual Size', () => zoomAt(1 / view.zoom)),
      item('Zoom In', () => zoomAt(1.2)), item('Zoom Out', () => zoomAt(1 / 1.2)),
    ] };
    const show = items => showMenu(event, items, canvas.current);
    if (edge) {
      pick([edge.id]);
      return show([
        item(edge.label ? 'Edit Label…' : 'Add Label…', () => setEditing({ kind: 'link', id: edge.id })),
        { label: 'Line', children: ['Straight','Curve','Elbow'].map(name =>
          item(name, () => editLine(edge.id, { route: name.toLowerCase(), bend: null }))) },
        item(edge.dotted ? 'Solid Line' : 'Dotted Line', () => editLine(edge.id, { dotted: !edge.dotted })),
        item(edge.arrow ? 'Remove Arrow' : 'Add Arrow', () => editLine(edge.id, { arrow: !edge.arrow })),
        ...['fromSide','toSide'].map((key,i) => ({ label: i ? 'End Side' : 'Start Side', children:
          ['auto', ...sides].map(side => item(side[0].toUpperCase()+side.slice(1), () => editLine(edge.id, { [key]: side === 'auto' ? null : side }))) })),
        item('Select Both Ends', () => pick([edge.from, edge.to])),
        item('Reverse Connection', () => editLine(edge.id, { from: edge.to, to: edge.from, fromSide: edge.toSide, toSide: edge.fromSide })),
        '-', item('Remove Connection', () => removeSelected([edge.id])),
      ]);
    }
    if (!node) {
      const point = toWorld(event.clientX, event.clientY).map(Math.round);
      return show([
        item('New Idea', () => addIdea(point)), item('Add Card Here…', () => setAdding({ point })),
        item('New Title', () => addIdea(point, '', null, undefined, { shape: 'title', fontSize: 28 })),
        ...['Horizontal','Vertical'].map(name => item(name+' Line', () => {
          const id = uuid();
          change((_, extra) => extra.ideas.push({ id, position: point, text: '—', shape: name.toLowerCase(),
            width: name === 'Horizontal' ? 260 : 16, height: name === 'Vertical' ? 260 : 16 }));
          pick([id]);
        })),
        '-', item('Select All', () => pick(visible.map(n => n.id)), !nodes.length), viewMenu,
        { label: 'Map', children: [item('Rename Map…', () => setRenaming(true)),
          item('Print Map…', () => printMap(), !nodes.length), item('Export PDF…', () => printMap(true), !nodes.length),
          item('New Map', createMap)] },
        '-', item('Undo', () => undo(), !history.current.undo.length),
        item('Redo', () => undo(true), !history.current.redo.length),
      ]);
    }
    const ids = selected.has(node.id) ? selection.filter(id => nodeById.has(id)) : [node.id];
    pick(ids);
    const group = ids.map(id => nodeById.get(id));
    const chosen = group.filter(n => n.card);
    const transfer = chosen.length ? [item('Send to Exposition…', () => setSending(chosen.map(n => n.card)), !manuscripts.length)] : [];
    const focusOnly = item('Isolate Selection', () => { setSubset(new Set(ids)); fit(group); });
    const ideas = group.filter(n => n.kind === 'idea');
    const format = [
      { label: ideas.length === ids.length ? 'Idea Color' : 'Map Color', children: ['Default', ...Object.keys(fills)].map(key =>
        item(key[0].toUpperCase()+key.slice(1), () => formatNodes(ids, { color: key === 'Default' ? null : key }))) },
      { label: 'Font Size', children: [
        item('Auto', () => formatNodes(ids, { fontSize: null, autoFont: null })),
        ...[12,14,18,22,28,36,48].map(fontSize => item(String(fontSize), () => formatNodes(ids, { fontSize, autoFont: null }))),
      ] },
      { label: 'Text Alignment', children: [
        item('Center', () => formatNodes(ids, { centered: true })),
        item('Left', () => formatNodes(ids, { centered: false })),
      ] },
      { label: 'Shape', children: ['Rounded','Rectangle','Pill','Title'].map(name =>
        item(name, () => formatNodes(group.filter(n => !isDivider(n)).map(n => n.id), { shape: name.toLowerCase() }))) },
      item('Auto Size', () => formatNodes(group.filter(n => !isDivider(n)).map(n => n.id), { width: null, height: null, autoFont: null })),
    ];
    if (group.every(isDivider)) return show([format[0], '-', remove(ids)]);
    const focus = item('Fit Selection', () => fit(group));
    const place = positions => change((next, extra) => {
      for (const n of [...next.pins, ...extra.ideas]) if (positions.has(n.id)) n.position = positions.get(n.id);
    });
    if (ids.length > 1) {
      const arrange = mode => place(arrangeMap(group.map(n => ({ id: n.id, ...box(n) })), mode));
      const pair = ids.length === 2 && !links.some(l => ids.includes(l.from) && ids.includes(l.to));
      return show([
        ...transfer,
        ...(chosen.length > 1 ? [item('Group Cards…', () => setNaming(chosen.map(n => n.id)))] : []),
        focusOnly,
        ...(pair ? [item('Connect Pair', () => connect(ids[0], ids[1]))] : []),
        { label: 'Arrange', children: ['Row', 'Column', 'Grid'].map(mode => item(mode, () => arrange(mode))) },
        ...format, focus, '-', remove(ids),
      ]);
    }
    const b = box(node);
    const branch = [Math.round(b.x + b.w + 70), Math.round(b.y + links.filter(l => l.from === node.id).length * 100)];
    const adjacent = shownLinks.filter(l => l.from === node.id || l.to === node.id);
    const tree = branchTree(node.id, shownLinks);
    const branchIds = tree.map(n => n.id);
    const branchTools = { label: 'Branch', children: [
      item('New Idea', () => addIdea(branch, '', node.id)),
      item('Card from Vault…', () => setAdding({ point: branch, from: node.id })),
      item('Isolate Branch', () => { setSubset(new Set(branchIds)); fit(branchIds.map(id => nodeById.get(id))); }),
      item('Arrange as Tree', () => {
        place(arrangeTree(tree, new Map(branchIds.map(id => [id, box(nodeById.get(id))]))));
        pick(branchIds);
      }, tree.length === 1),
      item('Copy as Markdown Outline', async () => {
        try { await navigator.clipboard.writeText(branchOutline(tree, nodeById)); }
        catch { setProblem('Could not copy the branch.'); }
      }),
    ] };
    const select = { label: 'Select', children: [
      item('Branch', () => pick(branchIds)),
      item('Immediate Neighbors', () => pick(adjacent.map(l => l.from === node.id ? l.to : l.from)), !adjacent.length),
      item('Connections', () => pick(adjacent.map(l => l.id)), !adjacent.length),
    ] };
    const actions = node.kind === 'idea' ? [
      item('Edit Idea…', () => setEditing({ kind: 'idea', id: node.id })),
      item('Make Card', () => ideaToCard(node.id)),
    ] : [item('Open Card', () => openCard(node.card), !node.card),
      item('Copy Deep Link', () => copyDeepLink(node.card), !node.card),
      item(touch ? 'Show in Folder' : REVEAL_LABEL, () => reveal(node.card.id), !node.card)];
    show([...transfer, ...actions, focusOnly, '-', ...format, '-',
      branchTools, select, focus, '-', remove(ids)]);
  }

  // ---- pointer handling ----
  function startNodeDrag(event, node) {
    if (event.button !== 0 || editing?.id === node.id) return;
    event.stopPropagation();
    const additive = event.shiftKey || event.metaKey;
    let ids = selection.includes(node.id) ? selection : [node.id];
    if (picking) ids = [...new Set([...selection, node.id])]; // all that is chosen moves; a tap on one chosen lets it go
    if (additive) ids = selection.includes(node.id) ? selection.filter(id => id !== node.id) : [...selection, node.id];
    setSelection(ids);
    if (additive) return;
    const start = [event.clientX, event.clientY];
    setDrag({ kind: 'move', ids: ids.filter(id => nodeById.has(id)), start, delta: [0, 0], moved: false, letGo: picking && selection.includes(node.id) ? node.id : null });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function startConnect(event, node, fromSide) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const [x, y] = toWorld(event.clientX, event.clientY);
    setDrag({ kind: 'connect', fromSide, from: node.id, to: [x, y], over: null });
    canvas.current.setPointerCapture?.(event.pointerId);
  }
  function startCanvas(event) {
    if (event.button !== 0 || event.target !== event.currentTarget && !event.target.classList?.contains('map-world')) return;
    setEditing(null);
    if (event.shiftKey || picking) {
      const at = toWorld(event.clientX, event.clientY);
      setDrag({ kind: 'box', from: at, to: at, base: selection });
    } else {
      setSelection([]);
      setDrag({ kind: 'pan', start: [event.clientX, event.clientY], origin: [view.x, view.y] });
    }
    canvas.current.setPointerCapture?.(event.pointerId);
  }
  const dropTarget = useRef(null);
  function highlightSection(section) {
    if (dropTarget.current === section) return;
    dropTarget.current?.classList.remove('map-drop-target');
    dropTarget.current = section;
    section?.classList.add('map-drop-target');
  }
  useEffect(() => () => highlightSection(null), []);
  function sectionAt(event) {
    return document.elementFromPoint(event.clientX, event.clientY)?.closest('#exposition-research .chrome-stack[data-section]');
  }
  function move(event) {
    if (!drag) return;
    if (drag.kind === 'resize') {
      const [x,y] = toWorld(event.clientX,event.clientY);
      const width = Math.max(16, Math.round(x-drag.x)), height = Math.max(16, Math.round(y-drag.y));
      const node = nodeById.get(drag.id);
      const autoFont = node.fontSize || isDivider(node) ? null : Math.min(96, Math.max(10,
        Math.round((node.autoFont ?? 14) * Math.sqrt(width * height / (drag.w * drag.h)))));
      setDrag({ ...drag, width, height, autoFont });
    } else if (drag.kind === 'bend') {
      const point = toWorld(event.clientX,event.clientY);
      if (Math.hypot(point[0]-drag.start[0],point[1]-drag.start[1]) > 3)
        setDrag({ ...drag, bend: point.map((n,i) => n-drag.mid[i]) });
    } else if (drag.kind === 'pan') {
      setView(current => ({ ...current, x: drag.origin[0] + event.clientX - drag.start[0], y: drag.origin[1] + event.clientY - drag.start[1] }));
    } else if (drag.kind === 'move') {
      if (dropResearch && drag.ids.some(id => nodeById.get(id)?.card)) highlightSection(sectionAt(event));
      const delta = [(event.clientX - drag.start[0]) / view.zoom, (event.clientY - drag.start[1]) / view.zoom];
      setDrag({ ...drag, delta, moved: drag.moved || Math.hypot(...delta) > 2 });
    } else if (drag.kind === 'connect') {
      const to = toWorld(event.clientX, event.clientY);
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-node]')?.dataset.node ?? null;
      setDrag({ ...drag, to, over: target, toSide: target ? nearestSide(box(nodeById.get(target)), to) : undefined });
    } else if (drag.kind === 'box') {
      const to = toWorld(event.clientX, event.clientY);
      const [x1, x2] = [Math.min(drag.from[0], to[0]), Math.max(drag.from[0], to[0])];
      const [y1, y2] = [Math.min(drag.from[1], to[1]), Math.max(drag.from[1], to[1])];
      const inside = visible.filter(node => { const b = box(node); return b.x < x2 && b.x + b.w > x1 && b.y < y2 && b.y + b.h > y1; }).map(node => node.id);
      setDrag({ ...drag, to });
      setSelection([...new Set([...drag.base, ...inside])]);
    }
  }
  async function up(event) {
    if (!drag) return;
    const finished = drag;
    highlightSection(null);
    setDrag(null);
    if (finished.letGo && !finished.moved) setSelection(now => now.filter(id => id !== finished.letGo));
    if (finished.kind === 'resize' && finished.width) formatNodes([finished.id], { width: finished.width, height: finished.height, autoFont: finished.autoFont });
    else if (finished.kind === 'bend' && finished.bend) editLine(finished.id, { bend: finished.bend });
    else if (finished.kind === 'move' && finished.moved) {
      const section = dropResearch && sectionAt(event)?.dataset.section;
      if (section) {
        const ids = finished.ids.map(id => nodeById.get(id)?.card?.id).filter(Boolean);
        if (ids.length && await flush() !== false) dropResearch(section, ids);
        return;
      }
      const [dx, dy] = finished.delta.map(Math.round);
      change((next, extra) => {
        for (const pin of next.pins) if (finished.ids.includes(pin.id)) { pin.position = [pin.position[0] + dx, pin.position[1] + dy]; pin.layer = undefined; }
        for (const idea of extra.ideas) if (finished.ids.includes(idea.id)) idea.position = [idea.position[0] + dx, idea.position[1] + dy];
      });
    } else if (finished.kind === 'connect') {
      if (finished.over) connect(finished.from, finished.over, finished.fromSide, finished.toSide);
      else {
        const [x, y] = toWorld(event.clientX, event.clientY);
        addIdea([Math.round(x - IDEA_WIDTH / 2), Math.round(y - 20)], '', finished.from, finished.fromSide);
      }
    }
  }

  // ---- keyboard ----
  useUndoKeys(redo => { if (board && !editing) undo(redo); });
  useEffect(() => {
    const active = event => canvas.current?.isConnected && board && !editing && !event.defaultPrevented
      && !event.target.closest?.('input, textarea, [contenteditable=true], .cm-editor, dialog')
      && (canvas.current.closest('.map-view')?.contains(document.activeElement) || document.activeElement === document.body);
    const copy = event => {
      if (!active(event)) return;
      const group = nodes.filter(n => selected.has(n.id));
      if (!group.length) return;
      const keep = l => selected.has(l.from) && selected.has(l.to);
      const part = (nodes, links) => ({ nodes: nodes.filter(n => selected.has(n.id)), links: (links ?? []).filter(keep) });
      copiedMap = { token: uuid(), vaultKey, count: 0, cards: part(board.pins,board.links), ideas: part(mine.ideas,mine.links) };
      event.clipboardData.setData('text/plain', group.map(n => n.text ?? [n.card?.title ?? n.path,n.card?.preview].filter(Boolean).join('\n')).join('\n\n'));
      event.clipboardData.setData(mapMime, copiedMap.token);
      event.preventDefault();
    };
    const paste = event => {
      if (!active(event) || !copiedMap || copiedMap.vaultKey !== vaultKey || event.clipboardData.getData(mapMime) !== copiedMap.token) return;
      event.preventDefault();
      setSubset(null);
      const { cards, ideas } = copiedMap;
      const offset = 28 * ++copiedMap.count;
      const ids = new Map([...cards.nodes, ...ideas.nodes].map(n => [n.id, uuid()]));
      function append(part, nodes, links) {
        for (const n of part.nodes) nodes.push({ ...n, id: ids.get(n.id), position: n.position.map(x => x + offset) });
        for (const l of part.links) links.push({ ...l, id: uuid(), from: ids.get(l.from), to: ids.get(l.to) });
      }
      change((next,extra) => {
        if (cards.nodes.length) append(cards, next.pins, next.links ??= []);
        append(ideas, extra.ideas, extra.links);
      });
      setSelection([...ids.values()]);
    };
    const key = event => {
      if (!active(event)) return;
      const command = event.metaKey || event.ctrlKey;
      if ((event.key === 'Backspace' || event.key === 'Delete') && selection.length) { event.preventDefault(); removeSelected(); }
      else if (command && event.key.toLowerCase() === 'a') { event.preventDefault(); setSelection(visible.map(node => node.id)); }
      else if (event.key === 'Escape') setSelection([]);
      else if (event.key === 'Enter' && selection.length === 1 && mine.ideas.some(idea => idea.id === selection[0] && !isDivider(idea))) {
        event.preventDefault(); setEditing({ kind: 'idea', id: selection[0] });
      } else if (event.key === 'Tab' && selection.length === 1 && nodeById.has(selection[0])) {
        // Tab: a new idea branching off the chosen node, to its right.
        event.preventDefault();
        const b = box(nodeById.get(selection[0]));
        const below = links.filter(link => link.from === selection[0]).length;
        addIdea([Math.round(b.x + b.w + 70), Math.round(b.y + below * 64)], '', selection[0]);
      }
    };
    window.addEventListener('keydown', key);
    window.addEventListener('copy', copy);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('copy', copy);
      window.removeEventListener('paste', paste);
    };
  });

  // ---- drop cards from the library ----
  function dragOver(event) {
    if (!board || !researchDragEffect(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
  function drop(event) {
    if (!board || !researchDragEffect(event.dataTransfer)) return;
    event.preventDefault();
    canvas.current.focus({ preventScroll: true }); // the next key is the map's, not the list's the card came from
    const ids = new Set(readResearchDrag(event.dataTransfer).ids);
    const entries = (cards ?? []).filter(card => ids.has(card.id) && !card.manuscript);
    const [x, y] = toWorld(event.clientX, event.clientY);
    addCards(entries, [x - CARD_WIDTH / 2, y - 30]);
  }

  // ---- rendering ----
  const selected = new Set(selection);
  const chosenCards = nodes.filter(n => selected.has(n.id) && n.card).map(n => n.card);
  function isolate(ids) {
    setSubset(ids);
    setSelection(current => current.filter(id => !ids || ids.has(id)));
    fit(ids ? nodes.filter(n => ids.has(n.id)) : nodes);
  }
  const single = selection.length === 1 ? selection[0] : null;
  const singleIdea = single && mine.ideas.some(idea => idea.id === single && !isDivider(idea)) ? single : null;
  const singleCard = single && nodeById.get(single)?.kind === 'card' ? nodeById.get(single) : null;
  // Print Map…: the whole map, not just what is in view, as a vector drawing on one page.
  const printMap = async (exportPdf = false) => {
    const context = document.createElement('canvas').getContext('2d');
    const measure = (text, size, weight = 400) => { context.font = `${weight} ${size}px Helvetica, Arial, sans-serif`; return context.measureText(text).width; };
    const drawing = mapPrintSvg({ measure,
      nodes: visible.map(node => { const b = box(node);
        return { kind: node.kind, x: b.x, y: b.y, w: b.w, h: b.h, color: node.card?.color ?? null, fill: node.color, shape: node.shape, fontSize: node.fontSize ?? node.autoFont, centered: node.centered ?? node.shape === 'title',
          title: node.kind === 'card' ? pinTitle(node) : undefined,
          text: node.kind === 'card' ? node.card?.preview ?? (node.card ? '' : 'Not in the vault') : node.text }; }),
      links: shownLinks.map(link => ({ ...drawingFor(link), dotted: link.dotted, label: link.label })) });
    if (!drawing) return;
    try { await invoke('print_map', { drawing, exportPdf, name: board?.name ?? 'Map' }); }
    catch (error) { setProblem(`Couldn’t ${exportPdf ? 'export' : 'print'} the map: ${error?.message ?? error}`); }
  };

  const touchBar = () => {
    const tool = (glyph, label, run, disabled = false, pressed = undefined) => <button key={label} type="button" className="m-icon" aria-label={label} title={label}
      aria-pressed={pressed} disabled={disabled} onClick={run}><Glyph name={glyph} size={22} /></button>;
    return <header className="m-bar map-touch-bar">
      {touch.leading}
      {renaming && board ? <input className="map-name-input" ref={element => { if (element && !element.dataset.ready) { element.dataset.ready = '1'; element.focus(); element.select(); } }}
        defaultValue={board.name} aria-label="Map name" onBlur={event => rename(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') rename(event.currentTarget.value); if (event.key === 'Escape') setRenaming(false); }} />
        : maps.length ? <select className="map-picker" aria-label="Map" value={board?.id ?? ''} onChange={event => chooseBoard(event.target.value)}>
          {maps.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select> : <h1>Maps</h1>}
      <span className="map-spacer" />
      {subset && <button type="button" className="m-text-button" onClick={() => isolate(null)}>Show All</button>}
      {board && <>
        {tool('undo', 'Undo', () => undo(), !history.current.undo.length)}
        {!touch.compact && tool('redo', 'Redo', () => undo(true), !history.current.redo.length)}
        <button type="button" className="m-text-button" aria-pressed={picking} onClick={() => { setPicking(on => !on); setSelection([]); }}>{picking ? 'Done' : 'Select'}</button>
        {tool('plus', 'Add Card', () => setAdding({}))}
      </>}
      {boards && <button type="button" className="m-icon" aria-label="More" onClick={event => showMenu(event, [
        ...(touch.compact && history.current.redo.length ? [{ label: 'Redo', run: () => undo(true) }] : []),
        ...(board && nodes.length ? [{ label: 'Fit Map', run: () => fit() }] : []),
        { label: 'New Map', run: () => createMap() },
        { label: 'Zettelkasten Map', run: () => generateZettel(), disabled: generating },
        ...(board ? [{ label: 'Rename Map…', run: () => setRenaming(true) },
          ...(nodes.length ? [{ label: 'Print Map…', run: () => printMap() }, { label: 'Export PDF…', run: () => printMap(true) }] : []),
          { label: 'Delete Map…', run: () => deleteMap(), destructive: true }] : []),
      ], event.currentTarget)}><Glyph name="more" size={22} /></button>}
    </header>;
  };
  // What is chosen, and what can be done with it, at the foot of the map.
  const touchTools = () => {
    const at = single && nodeById.get(single);
    const b = at && box(at);
    const menu = () => {
      const target = canvas.current.querySelector(`[data-node="${selection[0]}"], [data-link="${selection[0]}"]`);
      const rect = target?.getBoundingClientRect();
      const inside = canvas.current.getBoundingClientRect();
      if (rect) target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
        clientX: Math.min(inside.right - 20, Math.max(inside.left + 20, rect.left + rect.width / 2)), clientY: Math.min(inside.bottom - 20, Math.max(inside.top + 20, rect.top + rect.height / 2)) }));
    };
    return <div className="map-touch-tools" role="toolbar" aria-label="Chosen">
      {selection.length > 1 && <span className="map-touch-count">{selection.length} chosen</span>}
      {singleCard?.card && <button type="button" onClick={() => openCard(singleCard.card)}>Open</button>}
      {singleIdea && <button type="button" onClick={() => setEditing({ kind: 'idea', id: singleIdea })}>Edit</button>}
      {singleIdea && <button type="button" onClick={() => void ideaToCard(singleIdea)} disabled={busy}>Make Card</button>}
      {at && !isDivider(at) && <button type="button" onClick={() => addIdea([Math.round(b.x + b.w + 70), Math.round(b.y + links.filter(link => link.from === single).length * 64)], '', single)}>Branch</button>}
      {single && !at && <button type="button" onClick={() => setEditing({ kind: 'link', id: single })}>Label</button>}
      {chosenCards.length > 1 && <button type="button" onClick={() => setNaming(selection.filter(id => nodeById.get(id)?.card))}>Group…</button>}
      <button type="button" className="map-touch-remove" onClick={() => removeSelected()}>Remove</button>
      <button type="button" aria-label="More for this" onClick={menu}><Glyph name="more" size={20} /></button>
    </div>;
  };

  return (
    <div className={`map-view${touch ? ' map-touch' : ''}`} tabIndex={-1}>
      {touch ? touchBar() : <header className="map-bar">
        {renaming && board
          ? <input className="map-name-input" ref={element => { if (element && !element.dataset.ready) { element.dataset.ready = '1'; element.focus(); element.select(); } }}
              defaultValue={board.name} aria-label="Map name"
              onBlur={event => rename(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') rename(event.currentTarget.value); if (event.key === 'Escape') setRenaming(false); }} />
          : !maps.length ? null : <select className="map-picker" aria-label="Map" value={board?.id ?? ''}
              onChange={event => { chooseBoard(event.target.value); setSelection([]); history.current = { undo: [], redo: [] }; }}>
              {maps.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>}
        {/* With no maps yet the empty state's own New Map button is the one way in; no empty picker above it. */}
        {maps.length > 0 && <button type="button" className="map-quiet" onClick={() => void createMap()} disabled={busy || !boards} title="New map">New Map</button>}
        {board && !renaming && <div className="map-more">
          <button type="button" className="map-quiet" aria-label="More map actions" aria-expanded={moreOpen} onClick={() => setMoreOpen(open => !open)}>⋯</button>
          {moreOpen && <div className="map-menu" role="menu" onPointerLeave={() => setMoreOpen(false)}>
            <button type="button" role="menuitem" disabled={!nodes.length} onClick={() => { setMoreOpen(false); void printMap(); }}>Print Map…</button>
            <button type="button" role="menuitem" disabled={!nodes.length} onClick={() => { setMoreOpen(false); void printMap(true); }}>Export PDF…</button>
            <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setRenaming(true); }}>Rename Map…</button>
            <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); void deleteMap(); }}>Delete Map…</button>
          </div>}
        </div>}
        <button className="map-quiet" disabled={!boards || busy || generating} title="The map of numbered branches and linked Zettel cards, with any new cards added" onClick={generateZettel}>{generating ? 'Mapping…' : 'Zettelkasten'}</button>
        {subset && <>
          <button onClick={() => {
            const more = new Set(subset);
            for (const l of links) if (subset.has(l.from) || subset.has(l.to)) { more.add(l.from); more.add(l.to); }
            isolate(more);
          }}>Expand</button>
          <button onClick={() => isolate(null)}>Show All</button>
        </>}
        {chosenCards.length > 1 && <button onClick={() => setNaming(selection.filter(id => nodeById.get(id)?.card))}>Group…</button>}
        {!!chosenCards.length && <button className="map-send" draggable={Boolean(dropResearch)} onDragStart={event => writeStackDrag(event.dataTransfer, chosenCards.map(c => c.id))}
          title="Send to an exposition or drag to a Research section" onClick={() => setSending(chosenCards)}>Send to Exposition…</button>}
        <span className="map-spacer" />
        {singleIdea && <button type="button" className="map-quiet" onClick={() => void ideaToCard(singleIdea)} disabled={busy}>Make Card</button>}
        {singleCard?.card && <button type="button" className="map-quiet" onClick={() => openCard(singleCard.card)}>Open Card</button>}
        {selection.length > 0 && <button type="button" className="map-quiet" onClick={() => removeSelected()} title="Take off the map (cards stay in the vault)">Remove</button>}
        {board && <button type="button" className="map-quiet" onClick={() => setAdding({})}>Add Card…</button>}
        <div className="map-zoom" role="group" aria-label="Zoom">
          <button type="button" onClick={() => zoomAt(1 / 1.2)} aria-label="Zoom out">−</button>
          <button type="button" onClick={() => fit()} title="Fit the map in view">{Math.round(view.zoom * 100)}%</button>
          <button type="button" onClick={() => zoomAt(1.2)} aria-label="Zoom in">+</button>
        </div>
        <button type="button" className="map-close" onClick={close} aria-label="Close the map" title="Back to writing">Done</button>
      </header>}
      {notice && !problem && <div className="map-problem map-notice" role="status">{notice}</div>}
      {problem && <div className="map-problem" role="status">{problem}<button type="button" onClick={() => setProblem('')} aria-label="Dismiss">×</button></div>}
      <div ref={canvas} className={`map-canvas${drag?.kind === 'pan' ? ' panning' : ''}${drag?.kind === 'connect' ? ' connecting' : ''}`}
        style={{ '--map-zoom': view.zoom, '--grid-x': `${view.x}px`, '--grid-y': `${view.y}px`, '--grid-size': `${24 * view.zoom}px` }}
        tabIndex={-1} onContextMenu={mapMenu} onPointerDown={startCanvas} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { highlightSection(null); setDrag(null); }}
        onDoubleClick={event => {
          if (!board || (event.target !== event.currentTarget && !event.target.classList?.contains('map-world'))) return;
          const [x, y] = toWorld(event.clientX, event.clientY);
          addIdea([Math.round(x - IDEA_WIDTH / 2), Math.round(y - 20)]);
        }}
        onDragOver={dragOver} onDrop={drop}>
        {!boards && !problem && <div className="map-empty">Loading…</div>}
        {boards && !board && <div className="map-empty">
          <h2>Maps</h2><p>Lay cards and ideas out freely and connect them.</p>
          <button type="button" className="primary" onClick={() => void createMap()} disabled={busy}>New Map</button>
        </div>}
        {board && !nodes.length && <div className="map-hint">{touch ? 'Double-tap anywhere for an idea, or tap + for a card.' : 'Double-click anywhere for an idea, or drag cards here from the list.'}</div>}
        {board && <div className="map-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          {board.groups?.map(g => {
            const members = g.members?.map(id => nodeById.get(id)).filter(n => n && (!subset || subset.has(n.id)));
            if (!members?.length) return null;
            const bounds = members.map(box);
            const left = Math.min(...bounds.map(b => b.x))-14, top = Math.min(...bounds.map(b => b.y))-38;
            const width = Math.max(...bounds.map(b => b.x+b.w))-left+14;
            const height = Math.max(...bounds.map(b => b.y+b.h))-top+14;
            const ids = members.map(n => n.id);
            return <div key={g.id} className="map-cluster" style={{ left, top, width, height }}>
              <button onPointerDown={event => {
                if (event.button !== 0) return;
                event.stopPropagation(); setSelection(ids);
                setDrag({ kind:'move', ids, start:[event.clientX,event.clientY], delta:[0,0], moved:false });
                canvas.current.setPointerCapture(event.pointerId);
              }} onContextMenu={event => {
                event.preventDefault(); event.stopPropagation();
                showMenu(event, [
                  ...(sendResearch ? [{ label:'Send to Exposition…', run:() => setSending(members.map(n => n.card).filter(Boolean)) }] : []),
                  ...(createSection ? ['New Chapter from Group', 'New Section from Group'].map((label, index) => ({
                    label, run:async () => {
                      if (await flush() !== false) await createSection(board.id, g, index + 1);
                    },
                  })) : []),
                  { label:'Isolate Group', run:() => isolate(new Set(ids)) },
                  { label:'Ungroup', run:() => change(next => { next.groups = next.groups.filter(item => item.id !== g.id); }) },
                ], canvas.current);
              }}>{g.title}</button>
            </div>;
          })}
          <svg className="map-links" aria-hidden="true">
            {shownLinks.map(link => {
              const { d, arrowPath, mid } = drawingFor(link);
              return <g key={link.id} className={`map-link${selected.has(link.id) ? ' selected' : ''}`}>
                <path d={d} fill="none" strokeDasharray={link.dotted ? '1 5' : undefined} />
                {arrowPath && <path d={arrowPath} fill="var(--ink)" />}
                <path data-link={link.id} className="map-link-hit" d={d} fill="none"
                  onPointerDown={event => {
                    event.stopPropagation();
                    if (event.button !== 0) return;
                    setSelection(event.shiftKey ? [...selection, link.id] : [link.id]);
                    setDrag({ kind: 'bend', id: link.id, mid, start: toWorld(event.clientX,event.clientY) });
                    canvas.current.setPointerCapture(event.pointerId);
                  }}
                  onDoubleClick={event => { event.stopPropagation(); setEditing({ kind: 'link', id: link.id }); }} />
              </g>;
            })}
            {drag?.kind === 'connect' && (() => {
              const a = box(nodeById.get(drag.from));
              const target = drag.over ? box(nodeById.get(drag.over)) : { x: drag.to[0], y: drag.to[1], w: 0, h: 0 };
              return <path className="map-link-draft" fill="none" d={route(a,target,drag).d} />;
            })()}
          </svg>
          {shownLinks.map(link => {
            const [left, top] = drawingFor(link).center;
            const at = { left, top };
            if (editing?.kind === 'link' && editing.id === link.id) {
              return <input key={link.id} className="map-link-label editing" style={at} autoFocus defaultValue={link.label ?? ''}
                placeholder="Label" aria-label="Connection label" onPointerDown={event => event.stopPropagation()}
                onBlur={event => setLinkLabel(link.id, event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') setLinkLabel(link.id, event.currentTarget.value); if (event.key === 'Escape') setEditing(null); }} />;
            }
            return link.label ? <button key={link.id} data-link={link.id} type="button" className={`map-link-label${selected.has(link.id) ? ' selected' : ''}`} style={at}
              onPointerDown={event => { event.stopPropagation(); setSelection([link.id]); }}
              onDoubleClick={event => { event.stopPropagation(); setEditing({ kind: 'link', id: link.id }); }}>{link.label}</button> : null;
          })}
          {visible.map(node => {
            const b = box(node);
            const size = drag?.kind === 'resize' && drag.id === node.id ? drag : node;
            const divider = isDivider(node);
            const fill = Object.hasOwn(fills,node.color) ? fills[node.color] : undefined;
            const classes = `map-node map-${node.kind}${selected.has(node.id) ? ' selected' : ''}${drag?.kind === 'connect' && drag.over === node.id ? ' target' : ''}${drag?.kind === 'move' && drag.ids.includes(node.id) && drag.moved ? ' moving' : ''}`;
            return <div key={node.id} ref={nodeRef(node.id)} data-node={node.id} className={classes}
              data-shape={node.shape} data-color={node.color ?? node.card?.color ?? undefined}
              style={{ left: b.x, top: b.y, width: size.width, minHeight: size.height, maxWidth: size.width ? 'none' : undefined,
                textAlign: node.centered == null ? undefined : node.centered ? 'center' : 'left',
                '--map-font': (node.fontSize ?? size.autoFont) ? (node.fontSize ?? size.autoFont)+'px' : undefined, '--map-fill': fill,
                background: fill, color: fill ? node.color === 'charcoal' ? 'white' : '#202126' : undefined }}
              onPointerDown={event => startNodeDrag(event, node)}
              onDoubleClick={event => {
                event.stopPropagation();
                if (node.kind === 'card' && node.card) openCard(node.card);
                else if (!divider && node.kind === 'idea') setEditing({ kind: 'idea', id: node.id });
              }}>
              {divider ? null : node.kind === 'card'
                ? <><div className="map-card-title">{pinTitle(node)}</div>
                    {node.card?.preview ? <div className="map-card-text">{node.card.preview}</div>
                      : !node.card && <div className="map-card-text missing">Not in the vault</div>}</>
                : editing?.kind === 'idea' && editing.id === node.id
                  ? <textarea className="map-idea-input" autoFocus defaultValue={node.text} placeholder="Type an idea"
                      aria-label="Idea" rows={Math.max(1, node.text.split('\n').length)}
                      onPointerDown={event => event.stopPropagation()}
                      onInput={event => { event.currentTarget.style.height = 'auto'; event.currentTarget.style.height = `${event.currentTarget.scrollHeight}px`; }}
                      onBlur={event => setIdeaText(node.id, event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); setIdeaText(node.id, event.currentTarget.value); }
                        if (event.key === 'Escape') { event.preventDefault(); if (!node.text) setIdeaText(node.id, ''); else setEditing(null); }
                        if (event.key === 'Tab') { event.preventDefault(); setIdeaText(node.id, event.currentTarget.value); setTimeout(() => {
                          const below = links.filter(link => link.from === node.id).length;
                          addIdea([Math.round(b.x + b.w + 70), Math.round(b.y + below * 64)], '', node.id);
                        }, 0); }
                      }} />
                  : <div className="map-idea-text">{node.text}</div>}
              {selected.has(node.id) && <span className="map-resize" title="Drag to resize" onPointerDown={event => {
                event.stopPropagation();
                if (event.button !== 0) return;
                setDrag({ kind: 'resize', id: node.id, ...b, width: b.w, height: b.h, autoFont: node.autoFont });
                canvas.current.setPointerCapture(event.pointerId);
              }} />}
              {sides.map(side => <span key={side} data-side={side} className="map-connector" title="Drag to connect" onPointerDown={event => startConnect(event, node, side)} />)}
            </div>;
          })}
          {drag?.kind === 'box' && <div className="map-box" style={{
            left: Math.min(drag.from[0], drag.to[0]), top: Math.min(drag.from[1], drag.to[1]),
            width: Math.abs(drag.to[0] - drag.from[0]), height: Math.abs(drag.to[1] - drag.from[1]) }} />}
        </div>}
      </div>
      {touch && board && selection.some(id => nodeById.has(id) || links.some(link => link.id === id)) && !editing && !drag?.moved && touchTools()}
      {naming && <div className="map-picker-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) setNaming(null); }}>
        <form className="map-card-picker" onSubmit={e => {
          e.preventDefault();
          const title = e.currentTarget.elements.groupName.value.trim();
          if (!title) return;
          change(next => {
            for (const g of next.groups ?? []) if (g.members) g.members = g.members.filter(id => !naming.includes(id));
            next.groups = (next.groups ?? []).filter(g => !g.members || g.members.length);
            next.groups.push({ id:uuid(), title, members:naming });
          });
          setNaming(null);
        }}>
          <input name="groupName" autoFocus required placeholder="Group name" aria-label="Group name" onKeyDown={e => { if (e.key === 'Escape') setNaming(null); }} />
          <button type="submit">Group Cards</button>
        </form>
      </div>}
      {sending && <div className="map-picker-backdrop" onPointerDown={e => { if (!busy && e.target === e.currentTarget) setSending(null); }}>
        <MapDestination manuscripts={manuscripts} blocked={busy} cancel={() => setSending(null)} send={async (target, section) => {
          if (await flush() === false) return;
          const message = await sendResearch(sending,target,section);
          setSending(null); setProblem(message);
        }}/>
      </div>}
      {adding && <CardPicker cards={cards} close={() => setAdding(false)} choose={entry => {
        setAdding(false);
        const rect = canvas.current.getBoundingClientRect();
        addCards([entry], adding.point ?? toWorld(rect.left + rect.width / 2 - CARD_WIDTH / 2 * view.zoom, rect.top + rect.height / 2 - 40), adding.from);
      }} />}
    </div>
  );
}

function CardPicker({ cards, choose, close }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (cards ?? []).filter(card => !card.manuscript && !card.flashcard && (!q || card.title.toLowerCase().includes(q) || card.id.toLowerCase().includes(q))).slice(0, 40);
  }, [cards, query]);
  return (
    <div className="map-picker-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="map-card-picker" role="dialog" aria-label="Add a card to the map">
        <input autoFocus placeholder="Find a card" value={query} aria-label="Find a card"
          onChange={event => { setQuery(event.target.value); setIndex(0); }}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(i => Math.min(i + 1, found.length - 1)); }
            else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(i => Math.max(i - 1, 0)); }
            else if (event.key === 'Enter' && found[index]) choose(found[index]);
            else if (event.key === 'Escape') close();
          }} />
        <ul>
          {found.map((card, i) => {
            const path = card.id.replace(/\.md$/i, '');
            return <li key={card.id} aria-selected={i === index} onPointerEnter={() => setIndex(i)} onClick={() => choose(card)}>
              <span>{card.title || path.split('/').at(-1)}</span><small>{path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''}</small>
            </li>;
          })}
          {!found.length && <li className="empty">No cards match.</li>}
        </ul>
      </div>
    </div>
  );
}

function MapDestination({ manuscripts, blocked, cancel, send }) {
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
  return <form className="map-destination" aria-label="Send to Exposition" onSubmit={event => {
    event.preventDefault();
    if (!target || !section || blocked) return;
    const repeated = outline.some(item => item !== section && item.title === section.title && item.level === section.level);
    void send(target, { ...section, repeated }).catch(e => setError(String(e)));
  }}>
    <h3>Send to Exposition</h3>
    {!manuscripts.length && <p>Save an exposition with a heading first.</p>}
    <label>Manuscript <select autoFocus required disabled={blocked} value={path} onChange={event => {
      setPath(event.target.value); setOutline(null); setKey(''); setError('');
    }}>
      <option value="">Choose an exposition</option>
      {manuscripts.map(manuscript => <option key={manuscript.id} value={manuscript.id}>{manuscript.title}</option>)}
    </select></label>
    {target && <label>Section <select required disabled={blocked || !outline?.length} value={key}
      onChange={event => setKey(event.target.value)}>
      <option value="">{!outline ? 'Loading sections…' : outline.length ? 'Choose a section' : 'Add a heading to the exposition first'}</option>
      {outline?.map(item => <option key={item.key} value={item.key}>{'　'.repeat(item.level - 1)}{item.key}</option>)}
    </select></label>}
    {error && <p role="status">{error}</p>}
    <div className="actions"><button type="button" disabled={blocked} onClick={cancel}>Cancel</button>
      <button className="primary" disabled={blocked || !section}>Add Cards to Section</button></div>
  </form>;
}
