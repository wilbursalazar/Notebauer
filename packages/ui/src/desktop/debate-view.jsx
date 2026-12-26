// The Debate add-on: an argument read from the top down, on Maps' canvas. The resolution, its affirmative and negative
// points in a row, and what's said about each stacked beneath it. A card's colour is who is speaking, not whose point it is under.
//
//   the + under a card      a new card about it; + Affirmative and + Negative add points
//   drag a card             onto another, to put it under that one
//   double-click            opens the card beside the map
//   right-click             everything else
// On iPhone and iPad (`touch`) two taps open, a held finger is the right-click, and a card is carried only once it is
// chosen, so moving the map never moves a card.
//
// Every card is an ordinary note, numbered and filed as before (Debate/AFF-01-OB-02 Title.md).
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { DebateHierarchy, debateDisplayName, debateProjects, parseDebate } from '@notebauer/core/debate.ts';
import { useUndoKeys } from './canvas-undo.js';
import { Glyph } from './icons.jsx';
import { useMapTouch } from './map-touch.js';
import { belowBranch, debateBoxes, debateNodes, debateStack, NODE_WIDTH, ROOT_WIDTH, saidBy, STACK_WIDTH, step, trunk } from './debate-layout.js';

const KIND = { project: 'Resolution', aff: 'Affirmative', def: 'Negative', objection: 'Objection', evidence: 'Evidence', reply: 'Response', argument: 'Argument' };
const STANCE = { objection: 'challenges', evidence: 'supports', argument: 'supports', reply: null };
const NEW = ':new', UNASSIGNED = ':unassigned';
const fileOf = path => `${path}.md`;
const message = error => String(error?.message ?? error).replace(/^Error: /, '');
const isPoint = info => info.role === 'aff' || info.role === 'def';

export default function DebateView({ vaultKey, cards, openCard, onCreatedCard, close, portrait, busy, showMenu, touch = null }) {
  const [snapshot, setSnapshot] = useState(null);
  const [problem, setProblem] = useState('');
  const [project, setProject] = useState(() => localStorage.getItem('debate-resolution'));
  const [selected, setSelected] = useState(null);
  const [focus, setFocus] = useState(null); // one card's branch alone
  const [naming, setNaming] = useState(false); // a new resolution
  const [linking, setLinking] = useState(null); // the card an existing one goes under
  const loads = useRef(0);
  const [history, setHistory] = useState({ undo: [], redo: [] }); // steps: each card changed, { id, from, to } (null: no card)
  const doing = useRef(Promise.resolve()); // one step at a time, however fast the keys
  const serial = run => (doing.current = doing.current.then(run, run));
  const did = step => setHistory(now => ({ undo: [...now.undo.slice(-99), step], redo: [] }));

  const load = useCallback(async () => {
    const run = ++loads.current;
    try {
      const found = await invoke('debate_snapshot', { vaultKey });
      if (run === loads.current) setSnapshot(found);
    } catch (error) { if (run === loads.current) setProblem(message(error)); }
  }, [vaultKey]);
  // The vault is watched: when its cards change, the map follows.
  useEffect(() => { const timer = setTimeout(() => void load(), snapshot ? 250 : 0); return () => clearTimeout(timer); }, [cards, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const projects = useMemo(() => snapshot ? debateProjects(snapshot) : [], [snapshot]);
  const loose = useMemo(() => snapshot ? DebateHierarchy.build(snapshot, null) : null, [snapshot]);
  const hasLoose = Boolean(loose && (loose.aff.length || loose.def.length));
  const unassigned = !projects.length || (project === UNASSIGNED && hasLoose);
  const projectPath = unassigned ? null : projects.some(item => item.path === project) ? project : projects[0].path;
  const map = useMemo(() => !snapshot ? null : unassigned ? loose : DebateHierarchy.build(snapshot, projectPath), [snapshot, unassigned, loose, projectPath]);
  const byPath = useMemo(() => new Map((snapshot?.cards ?? []).map(card => [card.path, card])), [snapshot]);
  const entries = useMemo(() => new Map((cards ?? []).map(card => [card.id, card])), [cards]);
  const choose = value => { setProject(value); setSelected(null); setFocus(null); localStorage.setItem('debate-resolution', value); };

  // iPhone and iPad: a card open beside the map is saved first, and nothing watches the vault, so it is read again after.
  const settled = async () => (await touch?.settle()) ?? (id => id);

  const create = request => serial(async () => {
    const { role, stance, parent, title } = request;
    try {
      setProblem('');
      const now = await settled();
      const { card, text } = await invoke('create_debate_card', { vaultKey, role, title, stance: stance ?? null, portrait,
        parent: parent ? now(fileOf(parent)) : null, project: isPoint({ role }) && projectPath ? fileOf(projectPath) : null });
      setNaming(false);
      onCreatedCard?.(card);
      did({ id: card.id, from: null, to: text });
      const path = card.id.replace(/\.md$/i, '');
      if (role === 'project') choose(path);
      await load();
      setSelected(path);
      return true;
    } catch (error) { setProblem(message(error)); return false; }
  });
  const edit = (path, ...changes) => serial(async () => {
    try {
      setProblem('');
      const now = await settled(), id = now(fileOf(path));
      const from = (await invoke('read_research_texts', { vaultKey, ids: [id] }))[id];
      let to = from;
      try { for (const change of changes) to = await invoke('edit_debate_card', { vaultKey, id, edit: change.parent ? { ...change, parent: now(change.parent) } : change }); }
      finally { if (to !== from) did({ id, from, to }); }
    } catch (error) { setProblem(message(error)); }
    await touch?.changed();
    await load();
  });
  /** Takes the last step back, or does it again. A step whose card has changed since is dropped, and said so. */
  const latest = useRef(history);
  latest.current = history;
  const undo = (redo = false) => serial(async () => {
    const step = latest.current[redo ? 'redo' : 'undo'].at(-1);
    if (!step || busy) return;
    let done = true;
    try {
      setProblem('');
      await settled();
      await invoke('step_debate_card', { vaultKey, id: step.id, from: redo ? step.from : step.to, to: redo ? step.to : step.from });
    } catch (error) { done = false; setProblem(message(error)); }
    const next = { undo: [...latest.current.undo], redo: [...latest.current.redo] };
    next[redo ? 'redo' : 'undo'].pop();
    if (done) next[redo ? 'undo' : 'redo'].push(step);
    latest.current = next;
    setHistory(next);
    await touch?.changed();
    await load();
    if (done) setSelected((redo ? step.to : step.from) === null ? null : step.id.replace(/\.md$/i, ''));
  });
  useUndoKeys(redo => void undo(redo));
  const open = path => { const entry = entries.get(fileOf(path)); if (entry && !busy) openCard(entry); };
  // Moving a card keeps whether it supports or challenges: a new parent alone would clear that.
  const putUnder = (path, parent) => {
    const { primaryStance } = parseDebate(byPath.get(path).content);
    return edit(path, { kind: 'primary', parent: fileOf(parent) }, ...(primaryStance ? [{ kind: 'stance', stance: primaryStance }] : []));
  };
  const name = path => byPath.has(path) ? debateDisplayName(byPath.get(path)) : path.split('/').at(-1);

  function menu(event, path) {
    const info = parseDebate(byPath.get(path).content), items = [['Open Card', () => open(path)]];
    setSelected(path);
    if (info.role !== 'project') items.push([focus === path ? 'Show Whole Map' : 'Show Only This Branch', () => setFocus(focus === path ? null : path)]);
    if (info.valid && info.role !== 'project') {
      items.push(['Put an Existing Card Under This…', () => setLinking(path)]);
      if (info.primary) {
        items.push(info.primaryStance === 'supports' ? ['Mark as Challenging', () => edit(path, { kind: 'stance', stance: 'challenges' })]
          : ['Mark as Supporting', () => edit(path, { kind: 'stance', stance: 'supports' })]);
        for (const role of ['objection', 'evidence', 'reply', 'argument']) if (role !== info.role) items.push([`Change to ${KIND[role]}`, () => edit(path, { kind: 'role', role })]);
        for (const { path: other } of info.related) items.push([`Unlink from ${name(other)}`, () => edit(path, { kind: 'removeRelated', parent: fileOf(other) })]);
      } else if (isPoint(info)) {
        const on = new Set(info.projects.map(item => item.path.toLowerCase()));
        for (const item of projects) if (!on.has(item.path.toLowerCase())) items.push([`Add to ${debateDisplayName(item)}`, () => edit(path, { kind: 'project', project: fileOf(item.path) })]);
        if (projectPath) items.push(['Take Off This Map', () => edit(path, { kind: 'removeProject', project: fileOf(projectPath) })]);
      }
    }
    showMenu?.(event, items);
  }

  const empty = Boolean(map) && !projects.length && !hasLoose;
  return <section className={`debate-view${touch ? ' map-touch' : ''}`} aria-label="Debate">
    <header className={touch ? 'm-bar map-touch-bar' : 'map-bar'}>
      {touch?.leading}{touch && (!map || empty) && <h1>Debate</h1>}
      {map && !empty && <select className="map-picker" aria-label="Resolution" value={unassigned ? UNASSIGNED : projectPath} disabled={busy}
        onChange={event => event.target.value === NEW ? setNaming(true) : choose(event.target.value)}>
        {projects.map(item => <option key={item.path} value={item.path}>{debateDisplayName(item)}</option>)}
        {hasLoose && <option value={UNASSIGNED}>Points without a resolution</option>}
        <option value={NEW}>New Resolution…</option>
      </select>}
      {focus && <button type="button" className="map-quiet" onClick={() => setFocus(null)}>Show Whole Map</button>}
      {!(touch && (!map || empty)) && <span className="map-spacer" />}
      {touch && map && !empty && <button type="button" className="m-icon" aria-label="Undo" disabled={!history.undo.length || busy} onClick={() => void undo()}><Glyph name="undo" size={22} /></button>}
      {!touch && <button type="button" className="map-close debate-done" onClick={close}>Done</button>}
    </header>
    {problem && <p className="debate-problem" role="alert">{problem}<button type="button" aria-label="Dismiss" onClick={() => setProblem('')}>×</button></p>}
    {!map ? <div className="debate-empty">{problem ? '' : 'Reading the vault…'}</div>
      : empty || naming ? <div className="debate-start">
        <h2>What’s being debated?</h2>
        <TitlePrompt create={title => create({ role: 'project', title })} cancel={empty ? null : () => setNaming(false)} busy={busy} />
      </div>
      : <DebateCanvas key={`${vaultKey}|${projectPath}|${focus}|${Boolean(touch?.compact)}`} map={map} focus={focus} selected={selected} select={setSelected}
        open={open} menu={menu} create={create} putUnder={putUnder} busy={busy} touch={touch} />}
    {map?.unresolved > 0 && !empty && !naming && <p className="debate-note">{map.unresolved} link{map.unresolved === 1 ? '' : 's'} can’t be followed: a missing card, a name two cards share, or a loop.</p>}
    {linking && <LinkPicker cards={snapshot.cards} exclude={linking} close={() => setLinking(null)} choose={picked => {
      const parent = linking, info = parseDebate(picked.content);
      setLinking(null);
      void edit(picked.path, info.primary ? { kind: 'related', parent: fileOf(parent) } : { kind: 'primary', parent: fileOf(parent) });
    }} />}
  </section>;
}

function TitlePrompt({ create, cancel, busy }) {
  const [title, setTitle] = useState('');
  return <form className="debate-prompt" onSubmit={event => { event.preventDefault(); if (title.trim()) create(title.trim()); }}>
    <input autoFocus aria-label="Resolution" placeholder="Rome should have moved its capital" value={title} disabled={busy} onChange={event => setTitle(event.target.value)}
      onKeyDown={event => { if (event.key === 'Escape' && cancel) { event.preventDefault(); cancel(); } if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form.requestSubmit(); } }} />
    {cancel && <button type="button" className="map-quiet" onClick={cancel}>Cancel</button>}
    <button type="submit" className="map-close" disabled={!title.trim() || busy}>Start</button>
  </form>;
}

function DebateCanvas({ map, focus, selected, select, open, menu, create, putUnder, busy, touch }) {
  const canvas = useRef(null), elements = useRef(new Map()), fitted = useRef(false);
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
  const [heights, setHeights] = useState({});
  const [drag, setDrag] = useState(null); // the canvas, or a card on its way to another
  const [draft, setDraft] = useState(null); // the card being written: { parent, side, role, stance }
  const finish = useRef(null); // keeps or drops the card being written
  const nodes = useMemo(() => debateNodes(map, focus), [map, focus]);
  const stacked = Boolean(touch?.compact), cardWidth = stacked ? STACK_WIDTH : NODE_WIDTH; // a phone reads it down one column
  const lay = gap => stacked ? debateStack(nodes, heights, gap) : debateBoxes(nodes, heights);
  const placeIn = ({ boxes, next }, { parent, side }) => parent ? belowBranch(nodes, boxes, parent) : side === 'aff' && !stacked ? { x: next.aff.x - NODE_WIDTH, y: next.aff.y } : next[side];
  const placeOf = draft => placeIn(lay(null), draft);
  const { boxes, next } = lay(stacked && draft ? { y: placeOf(draft).y, h: 72 } : null);
  const root = nodes.find(node => !node.side);

  useLayoutEffect(() => {
    const found = {};
    for (const node of nodes) { const element = elements.current.get(node.id); if (element) found[node.id] = element.offsetHeight; }
    if (Object.keys(found).length !== Object.keys(heights).length || Object.entries(found).some(([id, h]) => heights[id] !== h)) setHeights(found);
    else if (!fitted.current) { fitted.current = true; fit(); }
  });

  /** The whole width in view with the resolution at the top; a long debate runs on below. */
  function fit() {
    const rect = canvas.current.getBoundingClientRect(), all = Object.values(boxes);
    if (stacked) {
      const wide = Math.max(...all.map(b => b.x + b.w)), zoom = Math.min(1, Math.max(.8, (rect.width - 32) / wide));
      setView({ zoom, x: Math.max(16, (rect.width - wide * zoom) / 2), y: 20 });
      return;
    }
    const left = Math.min(next.aff.x - 64, ...all.map(b => b.x)), right = Math.max(next.def.x + 64, ...all.map(b => b.x + b.w));
    const zoom = Math.min(1, Math.max(.5, (rect.width - 48) / (right - left)));
    setView({ zoom, x: rect.width / 2 - (left + right) / 2 * zoom, y: 36 });
  }
  function reveal(box) {
    const rect = canvas.current.getBoundingClientRect(), nudge = (low, high, size) => low < 16 ? 16 - low : high > size - 16 ? Math.max(size - 16 - high, 16 - low) : 0;
    setView(now => ({ ...now, x: now.x + nudge(box.x * now.zoom + now.x, (box.x + box.w) * now.zoom + now.x, rect.width),
      y: now.y + nudge(box.y * now.zoom + now.y, (box.y + box.h) * now.zoom + now.y, rect.height) }));
  }
  useEffect(() => { if (selected && boxes[selected]) reveal(boxes[selected]); }, [selected, nodes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const element = canvas.current;
    const wheel = event => {
      event.preventDefault();
      const rect = element.getBoundingClientRect(), px = event.clientX - rect.left, py = event.clientY - rect.top;
      setView(now => {
        if (!event.ctrlKey && !event.metaKey) return { ...now, x: now.x - event.deltaX, y: now.y - event.deltaY };
        const zoom = Math.min(2, Math.max(.2, now.zoom * Math.exp(-event.deltaY * .0045)));
        return { zoom, x: px - (px - now.x) * (zoom / now.zoom), y: py - (py - now.y) * (zoom / now.zoom) };
      });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const fingers = useRef(null);
  fingers.current = {
    cancel: () => setDrag(null),
    zoom: (factor, x, y) => fingers.current.pinch(factor, [x, y], [x, y]),
    pinch(factor, from, to) {
      const rect = canvas.current.getBoundingClientRect();
      setView(now => {
        const zoom = Math.min(2, Math.max(.2, now.zoom * factor));
        return { zoom, x: to[0] - rect.left - (from[0] - rect.left - now.x) * (zoom / now.zoom), y: to[1] - rect.top - (from[1] - rect.top - now.y) * (zoom / now.zoom) };
      });
    },
    edited() { if (draft) reveal({ ...placeOf(draft), w: cardWidth, h: 72 }); }, // the keyboard has come up
  };
  useMapTouch(canvas, Boolean(touch), fingers);

  function write(next) {
    if (busy) return;
    setDraft(next);
    reveal({ ...placeOf(next), w: cardWidth, h: 72 });
  }
  const under = event => document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.debate-node')?.dataset.node ?? null;
  const branchOf = id => { const found = new Set([id]); for (const node of nodes) if (found.has(node.parent)) found.add(node.id); return found; };

  function down(event) {
    if (event.button !== 0 || event.target.closest('button, .debate-draft')) return;
    const id = under(event), node = nodes.find(item => item.id === id);
    canvas.current.setPointerCapture(event.pointerId);
    // Points belong to the resolution, so only what's beneath them is carried.
    setDrag({ id, carry: Boolean(node && node.depth > 1 && !busy && (!touch || id === selected)), start: [event.clientX, event.clientY], view, by: [0, 0], moved: false });
  }
  function move(event) {
    if (!drag) return;
    const by = [event.clientX - drag.start[0], event.clientY - drag.start[1]];
    if (!drag.moved && Math.hypot(...by) < 5) return;
    if (!drag.carry) setView({ ...drag.view, x: drag.view.x + by[0], y: drag.view.y + by[1] });
    const over = drag.carry ? under(event) : null;
    setDrag({ ...drag, by, moved: true, over: over && over !== root?.id && !branchOf(drag.id).has(over) && over !== nodes.find(node => node.id === drag.id).parent ? over : null });
  }
  function up() {
    if (!drag) return;
    setDrag(null);
    if (!drag.moved) { select(drag.id); if (touch) finish.current?.(); else if (!drag.id) setDraft(null); }
    else if (drag.over) void putUnder(drag.id, drag.over);
  }
  const respond = id => {
    const node = nodes.find(item => item.id === id), role = parseDebate(node.card.content).role === 'objection' ? 'reply' : 'objection';
    write({ parent: id, side: node.side, role, stance: STANCE[role] });
  };
  const chosen = touch && !draft && !drag?.moved && nodes.find(node => node.id === selected);
  const carried = drag?.carry && drag.moved ? branchOf(drag.id) : null;
  const at = id => carried?.has(id) ? { ...boxes[id], x: boxes[id].x + drag.by[0] / view.zoom, y: boxes[id].y + drag.by[1] / view.zoom } : boxes[id];
  const place = draft && placeOf(draft);
  const line = (parent, box) => parent === null || parent === root?.id ? root && (stacked ? step : trunk)(boxes[root.id], box) : step(at(parent), box);

  return <div ref={canvas} className={`map-canvas debate-map${drag?.moved && !drag.carry ? ' panning' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up}
    onPointerCancel={() => setDrag(null)} onScroll={event => { event.currentTarget.scrollTop = 0; event.currentTarget.scrollLeft = 0; }}
    onDoubleClick={event => { const id = under(event); if (id && !event.target.closest('button, .debate-draft')) open(id); }}
    onContextMenu={event => { const id = under(event); if (id) menu(event, id); }}
    style={{ '--grid-x': `${view.x}px`, '--grid-y': `${view.y}px`, '--grid-size': `${24 * view.zoom}px`, '--map-zoom': view.zoom }}>
    <div className="map-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
      <svg className="map-links" aria-hidden="true">
        {nodes.filter(node => node.side && !(carried && node.id === drag.id)).map(node => <g key={node.id} className="map-link"><path fill="none" d={line(node.parent, at(node.id)) || ''} /></g>)}
        {draft && <path className="map-link-draft" fill="none" d={line(draft.parent, place) || ''} />}
      </svg>
      {nodes.map(node => {
        const info = parseDebate(node.card.content), box = at(node.id), kind = KIND[info.role] ?? 'Note';
        return <div key={node.id} ref={element => { if (element) elements.current.set(node.id, element); else elements.current.delete(node.id); }}
          data-node={node.id} data-voice={node.voice}
          data-side={node.side ?? undefined} className={`map-node map-card debate-node${node.side ? '' : ' debate-resolution-card'}${selected === node.id ? ' selected' : ''}${drag?.over === node.id ? ' target' : ''}${carried?.has(node.id) ? ' moving' : ''}`}
          style={{ left: box.x, top: box.y, width: node.side ? cardWidth : ROOT_WIDTH, pointerEvents: carried?.has(node.id) ? 'none' : undefined }}
          role="button" tabIndex={0} aria-pressed={selected === node.id} aria-label={`${kind}${node.voice && !isPoint(info) ? `, ${node.voice === 'aff' ? 'affirmative' : 'negative'}` : ''}: ${node.card.title}`}
          onKeyDown={event => {
            if (event.target !== event.currentTarget) return;
            if (event.key === 'Enter') { event.preventDefault(); open(node.id); }
            else if (event.key === ' ') { event.preventDefault(); select(node.id); }
            else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) { event.preventDefault(); menu(event, node.id); }
          }}>
          {node.side && <div className="debate-node-kind">{kind}</div>}
          <div className="map-card-title">{node.card.title}</div>
          {node.side && info.valid && <button type="button" className="debate-add" aria-label={`Add to ${node.card.title}`} title="Add a card under this one" disabled={busy}
            onClick={() => respond(node.id)}>+</button>}
        </div>;
      })}
      {!focus && ['aff', 'def'].filter(side => !(draft && !draft.parent && draft.side === side)).map(side => <button key={side} type="button" className="debate-point" data-voice={side === 'aff' ? 'aff' : 'neg'}
        aria-label={`New ${KIND[side].toLowerCase()} point`} style={side === 'aff' && !stacked ? { right: -next.aff.x, top: next.aff.y } : { left: next[side].x, top: next[side].y }} disabled={busy}
        onClick={() => write({ parent: null, side, role: side, stance: null })}>+ {KIND[side]}</button>)}
      {draft && <Draft key={`${draft.parent}|${draft.side}`} draft={draft} voice={draft.parent ? saidBy(nodes.find(node => node.id === draft.parent)?.voice, draft.role, draft.stance) : draft.side === 'aff' ? 'aff' : 'neg'} place={place} width={cardWidth} change={role => setDraft({ ...draft, role, stance: STANCE[role] })}
        save={async title => { if (await create({ ...draft, title })) setDraft(null); }} cancel={() => setDraft(null)} finish={touch ? finish : null} />}
    </div>
    {chosen && <div className="map-touch-tools" role="toolbar" aria-label="Chosen" onPointerDown={event => event.stopPropagation()}>
      <button type="button" onClick={() => open(chosen.id)}>Open</button>
      {chosen.side && parseDebate(chosen.card.content).valid && <button type="button" disabled={busy} onClick={() => respond(chosen.id)}>Respond</button>}
      <button type="button" onClick={event => menu(event, chosen.id)}>More…</button>
    </div>}
  </div>;
}

/** The card being written, in the place it will take. */
function Draft({ draft, voice, place, width, change, save, cancel, finish }) {
  const [title, setTitle] = useState(''), [saving, setSaving] = useState(false), field = useRef(null), sending = useRef(false), inside = useRef(0);
  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  const submit = async () => { if (!title.trim() || sending.current) return; sending.current = true; setSaving(true); await save(title.trim()); sending.current = false; setSaving(false); };
  // Under a finger, tapping elsewhere, putting the keyboard away or leaving the app keeps what was typed.
  const done = () => { if (title.trim()) void submit(); else if (!sending.current) cancel(); };
  useEffect(() => { if (!finish) return undefined; finish.current = done; return () => { finish.current = null; }; });
  useEffect(() => {
    if (!finish) return undefined;
    const left = () => { if (document.visibilityState === 'hidden') finish.current?.(); };
    document.addEventListener('visibilitychange', left);
    return () => document.removeEventListener('visibilitychange', left);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <form className="map-node map-card debate-draft debate-prompt" data-voice={voice} style={{ left: place.x, top: place.y, width }} onSubmit={event => { event.preventDefault(); void submit(); }}
    onPointerDown={() => { inside.current = performance.now(); }}
    onBlur={event => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      if (finish) { if (performance.now() - inside.current > 700) done(); } // not when Kind was tapped
      else if (!title.trim()) cancel();
    }}>
    {draft.parent ? <select aria-label="Kind" value={draft.role} onChange={event => { change(event.target.value); field.current.focus({ preventScroll: true }); }}>
      {Object.keys(STANCE).map(role => <option key={role} value={role}>{KIND[role]}</option>)}</select>
      : <div className="debate-node-kind">{KIND[draft.role]}</div>}
    <input ref={field} aria-label="Title" placeholder="In a line" value={title} disabled={saving} onChange={event => setTitle(event.target.value)}
      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); cancel(); } if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} />
  </form>;
}

function LinkPicker({ cards, exclude, choose, close }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const found = useMemo(() => {
    const term = query.trim().toLowerCase();
    return cards.filter(card => card.path !== exclude && parseDebate(card.content).role !== 'project'
      && (!term || debateDisplayName(card).toLowerCase().includes(term) || card.path.toLowerCase().includes(term))).slice(0, 40);
  }, [cards, exclude, query]);
  return <div className="debate-sheet-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="debate-sheet debate-picker" role="dialog" aria-label="Link an existing card">
      <h3>Link an existing card</h3>
      <p className="debate-note">A card without a parent goes under this one; a card that already has one gets a related link.</p>
      <input autoFocus placeholder="Find a card" aria-label="Find a card" value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={event => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(i => Math.min(i + 1, found.length - 1)); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(i => Math.max(i - 1, 0)); }
          else if (event.key === 'Enter' && found[index]) choose(found[index]);
          else if (event.key === 'Escape') close();
        }} />
      <ul>
        {found.map((card, i) => <li key={card.path} aria-selected={i === index} onPointerEnter={() => setIndex(i)} onClick={() => choose(card)}>
          <span>{debateDisplayName(card)}</span><small>{card.path.includes('/') ? card.path.slice(0, card.path.lastIndexOf('/')) : ''}</small></li>)}
        {!found.length && <li className="empty">No cards match.</li>}
      </ul>
    </div>
  </div>;
}
