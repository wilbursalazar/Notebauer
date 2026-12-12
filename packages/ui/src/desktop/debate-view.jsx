// The Debate add-on's argument map (Swift: DebateView.swift, DebateHierarchyView.swift), shown in the
// writing area. Choose a resolution; its AFF and DEF points sit in two columns, with the objections,
// evidence, arguments and replies under each. Select a card to develop it: new connected cards are
// numbered and filed as Swift does (Debate/AFF-01-OB-02 Title.md), and open beside the map.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { DebateHierarchy, debateDisplayName, debateProjects, parseDebate } from '@notebauer/core/debate.ts';
import { ChromeIcon } from './app-layout.jsx';

const KIND = { project: 'Resolution', aff: 'AFF', def: 'DEF', evidence: 'Evidence', objection: 'Objection', argument: 'Argument', reply: 'Reply' };
const SHORT = { project: 'RES', aff: 'AFF', def: 'DEF', evidence: 'EV', objection: 'OB', argument: 'AR', reply: 'RE' };
const STANCE = { supports: 'Supports parent', challenges: 'Challenges parent' };
// Swift's "Develop this point" choices, the common ones first.
const DEVELOP = [
  { role: 'objection', stance: 'challenges', label: 'Objection', hint: 'Add objection or counterargument' },
  { role: 'evidence', stance: 'supports', label: 'Evidence', hint: 'Add supporting evidence' },
  { role: 'reply', stance: null, label: 'Response', hint: 'Add response' },
  { role: 'argument', stance: 'supports', label: 'Argument', hint: 'Add supporting argument' },
];
const MORE = [
  { role: 'evidence', stance: 'challenges', label: 'Challenging evidence' },
  { role: null, stance: null, label: 'Another kind of note' },
];
const UNASSIGNED = ':unassigned';
const fileOf = path => `${path}.md`;
const message = error => String(error?.message ?? error).replace(/^Error: /, '');

export default function DebateView({ vaultKey, cards, openCard, onCreatedCard, close, portrait, busy }) {
  const [snapshot, setSnapshot] = useState(null);
  const [problem, setProblem] = useState('');
  const [project, setProject] = useState(() => localStorage.getItem('debate-resolution'));
  const [selected, setSelected] = useState(null);
  const [focus, setFocus] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(null); // { role, stance, parent?, project?, label }
  const [linking, setLinking] = useState(false);
  const loads = useRef(0);

  const load = useCallback(async () => {
    const run = ++loads.current;
    try {
      const found = await invoke('debate_snapshot', { vaultKey });
      if (run === loads.current) { setSnapshot(found); setProblem(''); }
    } catch (error) { if (run === loads.current) setProblem(message(error)); }
  }, [vaultKey]);
  // The vault is watched: when its cards change, the map follows.
  useEffect(() => { const timer = setTimeout(() => void load(), snapshot ? 250 : 0); return () => clearTimeout(timer); }, [cards, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const projects = useMemo(() => snapshot ? debateProjects(snapshot) : [], [snapshot]);
  const projectPath = project === UNASSIGNED ? null : projects.some(item => item.path === project) ? project : projects[0]?.path ?? null;
  const unassigned = project === UNASSIGNED || !projects.length;
  const map = useMemo(() => snapshot && DebateHierarchy.build(snapshot, unassigned ? null : projectPath), [snapshot, unassigned, projectPath]);
  const byPath = useMemo(() => new Map((snapshot?.cards ?? []).map(card => [card.path, card])), [snapshot]);
  const entries = useMemo(() => new Map((cards ?? []).map(card => [card.id, card])), [cards]);
  const current = selected && byPath.get(selected) || (map?.project ?? null);
  const info = current ? parseDebate(current.content) : null;
  const startState = Boolean(map) && !projects.length && !map.aff.length && !map.def.length;
  const chooseProject = value => { setProject(value); setSelected(null); setFocus(false); localStorage.setItem('debate-resolution', value); };

  const searchHits = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term || !map) return [];
    return map.visibleCards.filter(card => debateDisplayName(card).toLowerCase().includes(term) || card.content.toLowerCase().includes(term)).slice(0, 50);
  }, [map, query]);

  async function create({ role, stance, parent, project: inResolution, title }) {
    try {
      const { card } = await invoke('create_debate_card', { vaultKey, role, title, stance: stance ?? null, portrait,
        parent: parent ? fileOf(parent) : null, project: inResolution ? fileOf(inResolution) : null });
      setCreating(null);
      onCreatedCard?.(card);
      if (role === 'project') chooseProject(card.id.replace(/\.md$/i, ''));
      await load();
      setSelected(card.id.replace(/\.md$/i, ''));
      openCard(card);
    } catch (error) { setProblem(message(error)); }
  }
  async function edit(path, change) {
    try { await invoke('edit_debate_card', { vaultKey, id: fileOf(path), edit: change }); await load(); }
    catch (error) { setProblem(message(error)); }
  }
  const open = path => { const entry = entries.get(fileOf(path)); if (entry && !busy) openCard(entry); };

  if (!snapshot) return <section className="debate-view" aria-label="Debate"><DebateBar close={close} />
    <div className="debate-empty">{problem || 'Reading the vault…'}</div></section>;

  return (
    <section className="debate-view" aria-label="Debate">
      <DebateBar close={close}>
        {projects.length > 0 && <select className="debate-resolution" aria-label="Resolution" value={unassigned ? UNASSIGNED : projectPath ?? ''}
          onChange={event => chooseProject(event.target.value)}>
          {projects.map(item => <option key={item.path} value={item.path}>{debateDisplayName(item)}</option>)}
          <option value={UNASSIGNED}>Points without a resolution</option>
        </select>}
        <button type="button" className="debate-quiet" onClick={() => setCreating({ role: 'project', label: 'New resolution' })} disabled={busy}>New Resolution</button>
        <span className="debate-spacer" />
        {projects.length > 0 && <>
          <div className="debate-search">
            <input type="search" placeholder="Search this map" aria-label="Search this map" value={query} onChange={event => setQuery(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter' && searchHits[0]) { setSelected(searchHits[0].path); setQuery(''); } if (event.key === 'Escape') setQuery(''); }} />
            {query.trim() && <ul className="debate-hits" role="listbox">
              {searchHits.map(card => <li key={card.path} role="option" aria-selected="false" onPointerDown={event => { event.preventDefault(); setSelected(card.path); setQuery(''); }}>{debateDisplayName(card)}</li>)}
              {!searchHits.length && <li className="empty">No cards match.</li>}
            </ul>}
          </div>
          <div className="debate-segment" role="group" aria-label="Map view">
            <button type="button" aria-pressed={!focus} onClick={() => setFocus(false)}>Full Map</button>
            <button type="button" aria-pressed={focus} disabled={!current} onClick={() => setFocus(true)}>Focus</button>
          </div>
        </>}
      </DebateBar>
      {problem && <p className="debate-problem" role="alert">{problem}<button type="button" aria-label="Dismiss" onClick={() => setProblem('')}>×</button></p>}
      {startState
        ? <div className="debate-start">
            <h2>Start with a resolution</h2>
            <p>The claim being debated, such as “Cities should close their centres to cars.” Then add AFF and DEF points, and develop each with objections, evidence and replies.</p>
            {creating?.role === 'project'
              ? <TitlePrompt label="Resolution" placeholder="The claim being debated" cancel={() => setCreating(null)} create={title => create({ role: 'project', title })} />
              : <button type="button" className="debate-primary" onClick={() => setCreating({ role: 'project', label: 'New resolution' })}>New Resolution</button>}
          </div>
        : <div className="debate-body">
            <div className="debate-map" onPointerDown={event => { if (event.target === event.currentTarget) setSelected(null); }}>
              {focus && current
                ? <FocusView map={map} selected={current.path} select={setSelected} open={open} />
                : <>
                    {map.project && <div className="debate-resolution-card">
                      <Node card={map.project} selected={current?.path === map.project.path} select={setSelected} open={open} />
                    </div>}
                    <div className="debate-columns">
                      <Column side="aff" label="AFF" branches={map.aff} selected={current?.path} select={setSelected} open={open}
                        add={map.project || unassigned ? () => setCreating({ role: 'aff', project: map.project?.path, label: 'New AFF point' }) : null} />
                      <Column side="def" label="DEF" branches={map.def} selected={current?.path} select={setSelected} open={open}
                        add={map.project || unassigned ? () => setCreating({ role: 'def', project: map.project?.path, label: 'New DEF point' }) : null} />
                    </div>
                    {map.unresolved > 0 && <p className="debate-note">{map.unresolved} connection{map.unresolved === 1 ? '' : 's'} in the vault can’t be followed (a missing card, a name two cards share, or a loop).</p>}
                  </>}
            </div>
            <Inspector card={current} info={info} map={map} byPath={byPath} creating={creating} setCreating={setCreating}
              create={create} edit={edit} open={open} focus={focus} setFocus={setFocus} busy={busy} startLink={() => setLinking(true)}
              projects={projects} />
          </div>}
      {creating && !creating.inline && !(startState && creating.role === 'project') && <div className="debate-sheet-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) setCreating(null); }}>
        <div className="debate-sheet" role="dialog" aria-label={creating.label}>
          <h3>{creating.label}</h3>
          <TitlePrompt label="Title" placeholder={creating.role === 'project' ? 'The claim being debated' : 'The point, in a line'}
            cancel={() => setCreating(null)} create={title => create({ ...creating, title })} />
        </div>
      </div>}
      {linking && current && <LinkPicker cards={snapshot.cards} exclude={current.path} close={() => setLinking(false)}
        choose={async picked => {
          setLinking(false);
          const pickedInfo = parseDebate(picked.content);
          // A card without a home becomes a child; one that already has a parent gets a related link.
          await edit(picked.path, pickedInfo.primary ? { kind: 'related', parent: fileOf(current.path) } : { kind: 'primary', parent: fileOf(current.path) });
        }} />}
    </section>
  );
}

function DebateBar({ close, children }) {
  return <div className="debate-bar">
    <span className="debate-title"><ChromeIcon name="debate" size={15} /> Debate</span>
    {children}
    <button type="button" className="debate-done" onClick={close}>Done</button>
  </div>;
}

function TitlePrompt({ label, placeholder, create, cancel }) {
  const [title, setTitle] = useState('');
  return <form className="debate-prompt" onSubmit={event => { event.preventDefault(); if (title.trim()) create(title.trim()); }}>
    <input autoFocus aria-label={label} placeholder={placeholder} value={title} onChange={event => setTitle(event.target.value)}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancel(); } if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); if (title.trim()) create(title.trim()); } }} />
    <button type="button" className="debate-quiet" onClick={cancel}>Cancel</button>
    <button type="submit" className="debate-primary" disabled={!title.trim()}>Create</button>
  </form>;
}

function Node({ card, stance, selected, select, open, related }) {
  const info = parseDebate(card.content);
  const role = info.role;
  const shown = stance === undefined ? info.primaryStance : stance;
  return <button type="button" className="debate-node" data-role={role ?? 'note'} data-stance={shown ?? undefined} data-related={related || undefined}
    aria-pressed={selected} title={`${card.path}\nDouble-click to open`}
    onClick={() => select(card.path)} onDoubleClick={() => open(card.path)}>
    <span className="debate-chip">{role ? SHORT[role] : 'NOTE'}</span>
    <span className="debate-node-title">{debateDisplayName(card)}</span>
    {shown && <span className="debate-stance" aria-label={STANCE[shown]}>{shown === 'supports' ? '+' : '−'}</span>}
    {related && <span className="debate-related-mark">related</span>}
  </button>;
}

function Branch({ branch, selected, select, open }) {
  return <li>
    <Node card={branch.parent} selected={selected === branch.parent.path} select={select} open={open} />
    {(branch.primaryBranches.length > 0 || branch.related.length > 0) && <ul>
      {branch.primaryBranches.map(child => <Branch key={child.parent.path} branch={child} selected={selected} select={select} open={open} />)}
      {branch.related.map(card => <li key={`related-${card.path}`}><Node card={card} related selected={selected === card.path} select={select} open={open} /></li>)}
    </ul>}
  </li>;
}

function Column({ side, label, branches, selected, select, open, add }) {
  return <section className="debate-column" data-side={side} aria-label={`${label} points`}>
    <header><h3>{label}</h3><span>{branches.length}</span>
      {add && <button type="button" className="debate-add" onClick={add} aria-label={`New ${label} point`} title={`New ${label} point`}><ChromeIcon name="plus" size={13} /></button>}</header>
    {branches.length
      ? <ul className="debate-tree">{branches.map(branch => <Branch key={branch.parent.path} branch={branch} selected={selected} select={select} open={open} />)}</ul>
      : <p className="debate-note">No {label} points yet.</p>}
  </section>;
}

function FocusView({ map, selected, select, open }) {
  const focus = map.focus(selected);
  if (!focus) return <p className="debate-note">This card isn’t on this resolution’s map.</p>;
  return <div className="debate-focus">
    {focus.ancestors.length > 0 && <ol className="debate-trail">{focus.ancestors.map(card => <li key={card.path}><Node card={card} select={select} open={open} /></li>)}</ol>}
    <div className="debate-focus-card"><Node card={focus.selected} selected select={select} open={open} /></div>
    {focus.relatedOnly && <p className="debate-note">This card lives elsewhere; it is linked here as a related card.</p>}
    {focus.children.length > 0 && <><h4>Under it</h4><ul className="debate-tree flat">{focus.children.map(card => <li key={card.path}><Node card={card} select={select} open={open} /></li>)}</ul></>}
    {focus.related.length > 0 && <><h4>Related</h4><ul className="debate-tree flat">{focus.related.map(card => <li key={card.path}><Node card={card} related select={select} open={open} /></li>)}</ul></>}
  </div>;
}

function Inspector({ card, info, map, byPath, creating, setCreating, create, edit, open, focus, setFocus, busy, startLink, projects }) {
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(false); }, [card?.path]);
  if (!card || !info) return <aside className="debate-inspector"><p className="debate-note">Select a card on the map to open it or add to its argument.</p></aside>;
  const isPoint = info.role === 'aff' || info.role === 'def';
  const parentName = path => { const found = byPath.get(path); return found ? debateDisplayName(found) : path.split('/').at(-1); };
  const inline = creating && creating.parent === card.path;
  const startChild = option => setCreating({ ...option, parent: card.path, inline: true, label: option.hint ?? option.label });
  const body = card.content.replace(/^﻿?---[\s\S]*?\n(?:---|\.\.\.)[ \t]*\r?\n/, '').split(/\r?\n/)
    .filter(line => line.trim() && !/^#{1,6}\s/.test(line) && !/^<!-- cardify:/.test(line) && !/^(Debate project|Primary parent|Related parent): /.test(line)
      && !/^(Argument|Defense|Reasons|Source|Evidence|Objection|Response|Reasoning|Reply):\s*$/.test(line))
    .join(' ').slice(0, 260);
  return <aside className="debate-inspector" aria-label="Selected card">
    <div className="debate-kind"><span>{KIND[info.role] ?? (info.primary ? 'Connected card' : 'Card')}</span>{card.cardId && <code>{card.cardId}</code>}</div>
    <h3 className="debate-card-title">{card.title}</h3>
    {body && <p className="debate-excerpt">{body}</p>}
    <div className="debate-actions">
      <button type="button" className="debate-primary" onClick={() => open(card.path)} disabled={busy}>Open Card</button>
      {info.role !== 'project' && <button type="button" className="debate-quiet" onClick={() => setFocus(!focus)}>{focus ? 'Show Full Map' : 'Focus on Branch'}</button>}
    </div>
    {!info.valid && <p className="debate-note">This card’s debate lines need fixing by hand before they can be changed here.</p>}
    {info.valid && info.role === 'project' && <section>
      <h4>Add a major point</h4>
      <div className="debate-develop">
        <button type="button" onClick={() => setCreating({ role: 'aff', project: card.path, label: 'New AFF point' })}>New AFF</button>
        <button type="button" onClick={() => setCreating({ role: 'def', project: card.path, label: 'New DEF point' })}>New DEF</button>
      </div>
    </section>}
    {info.valid && info.role !== 'project' && <>
      {info.primary && <section className="debate-links">
        <div className="debate-link-row"><span>Parent</span><button type="button" className="link-button" onClick={() => open(info.primary.path)}>{parentName(info.primary.path)}</button></div>
        <label className="debate-link-row"><span>Relationship</span>
          <select value={info.primaryStance ?? ''} onChange={event => void edit(card.path, { kind: 'stance', stance: event.target.value || null })}>
            <option value="supports">Supports parent</option><option value="challenges">Challenges parent</option><option value="">Not specified</option>
          </select></label>
        {info.related.map(relation => <div className="debate-link-row" key={relation.path}><span>Related</span>
          <button type="button" className="link-button" onClick={() => open(relation.path)}>{parentName(relation.path)}</button>
          <button type="button" className="debate-remove" aria-label={`Remove related link to ${parentName(relation.path)}`} onClick={() => void edit(card.path, { kind: 'removeRelated', parent: fileOf(relation.path) })}>×</button></div>)}
      </section>}
      {isPoint && !info.primary && <section className="debate-links">
        {info.projects.map(relation => <div className="debate-link-row" key={relation.path}><span>Resolution</span>
          <button type="button" className="link-button" onClick={() => open(relation.path)}>{parentName(relation.path)}</button>
          <button type="button" className="debate-remove" aria-label={`Remove from ${parentName(relation.path)}`} onClick={() => void edit(card.path, { kind: 'removeProject', project: fileOf(relation.path) })}>×</button></div>)}
        {projects.filter(item => !info.projects.some(relation => relation.path.toLowerCase() === item.path.toLowerCase())).length > 0 &&
          <label className="debate-link-row"><span>Add to</span>
            <select value="" onChange={event => { if (event.target.value) void edit(card.path, { kind: 'project', project: fileOf(event.target.value) }); }}>
              <option value="">A resolution…</option>
              {projects.filter(item => !info.projects.some(relation => relation.path.toLowerCase() === item.path.toLowerCase()))
                .map(item => <option key={item.path} value={item.path}>{debateDisplayName(item)}</option>)}
            </select></label>}
      </section>}
      <section>
        <h4>Develop this point</h4>
        {inline
          ? <><p className="debate-note">{creating.label}</p>
              <TitlePrompt label="Title" placeholder="The point, in a line" cancel={() => setCreating(null)} create={title => create({ ...creating, title })} /></>
          : <>
              <div className="debate-develop">
                {DEVELOP.map(option => <button type="button" key={option.label} title={option.hint} onClick={() => startChild(option)} disabled={busy}>
                  <span className="debate-chip" data-role={option.role}>{SHORT[option.role]}</span>{option.label}</button>)}
              </div>
              <button type="button" className="debate-more" aria-expanded={more} onClick={() => setMore(!more)}>More options</button>
              {more && <div className="debate-develop">
                {MORE.map(option => <button type="button" key={option.label} onClick={() => startChild(option)} disabled={busy}>{option.label}</button>)}
                <button type="button" onClick={startLink} disabled={busy}>Link an existing card…</button>
                <label className="debate-link-row"><span>Kind</span>
                  <select value={info.role ?? ''} onChange={event => { if (event.target.value) void edit(card.path, { kind: 'role', role: event.target.value }); }}>
                    {!info.role && <option value="">Not marked</option>}
                    {Object.entries(KIND).filter(([role]) => role !== 'project').map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                  </select></label>
              </div>}
            </>}
      </section>
    </>}
    {map.unreadable > 0 && <p className="debate-note">Some notes couldn’t be read.</p>}
  </aside>;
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
