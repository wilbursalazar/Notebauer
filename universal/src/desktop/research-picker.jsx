import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sortCards, nextIndex } from './card-library.js';
import { researchSources } from './exposition-stacks.js';
import { Glyph } from './icons.jsx';
import { searchEntries } from './quick-open.jsx';

const categories = [['cards', 'Cards'], ['folders', 'Folders'], ['stacks', 'Stacks'], ['boards', 'Boards']];
const pageSize = 60;

export default function ResearchPicker({ title, cards, byId, boards, destination, members, colourMark, save, close }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const list = useRef(null);
  const outside = useRef(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('cards');
  const [sourceId, setSourceId] = useState('');
  const [result, setResult] = useState(null);
  const [changes, setChanges] = useState(new Map());
  const [active, setActive] = useState(-1);
  const [limit, setLimit] = useState(pageSize);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const all = useMemo(() => sortCards(cards, 'title'), [cards]);
  const sources = useMemo(() => researchSources(cards, boards, destination), [cards, boards, destination?.boardId, destination?.pileId]);
  const listSources = sources[category] ?? [];
  const source = listSources.find(item => item.id === sourceId) ?? listSources[0];
  const term = query.trim();
  const found = result?.term === term ? result : null;
  const entries = term ? found?.entries ?? [] : category === 'cards' ? all : source?.cards ?? [];
  const visible = entries.slice(0, limit);
  const selected = new Set(members.map(card => card.id));
  const picked = id => changes.get(id) ?? selected.has(id);
  const available = category !== 'cards' && !term ? entries.filter(card => !picked(card.id)).length : 0;
  const changesToApply = [...changes].filter(([id, value]) => selected.has(id) !== value);
  const adds = changesToApply.filter(([, value]) => value).map(([id]) => id);
  const removes = changesToApply.filter(([, value]) => !value).map(([id]) => id);
  const changeCount = adds.length + removes.length;
  const current = visible[active];
  const emptyMessage = term ? found ? 'No matching cards.' : 'Searching…'
    : category === 'cards' ? 'No cards in this vault.' : `No ${category} with cards.`;

  useLayoutEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    input.current.focus();
    return () => { requestAnimationFrame(() => { if (previous?.isConnected) previous.focus({ preventScroll: true }); }); };
  }, []);

  useEffect(() => {
    if (!term) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      searchEntries(byId, term, true, 150).then(entries => {
        if (active) setResult({ term, entries });
      }, error => {
        if (active) setResult({ term, entries: [], error: String(error) });
      });
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [term, byId]);

  function changeView() {
    setActive(-1);
    setLimit(pageSize);
    if (list.current) list.current.scrollTop = 0;
  }

  function stage(entries, choose) {
    setError('');
    setChanges(previous => {
      const next = new Map(previous);
      for (const card of entries) {
        const value = choose ?? !(next.get(card.id) ?? selected.has(card.id));
        if (value === selected.has(card.id)) next.delete(card.id);
        else next.set(card.id, value);
      }
      return next;
    });
  }

  function keyDown(event) {
    const inSearch = event.target === input.current;
    const inResults = event.target.matches('[role="option"]');
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      if (!pending) close();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void submit();
    } else if (inResults || inSearch && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      const index = nextIndex(event.key, active, visible.length);
      if (index == null) return;
      event.preventDefault();
      setActive(index);
      const option = list.current.querySelectorAll('[role="option"]')[index];
      if (inSearch) option?.scrollIntoView({ block: 'nearest' });
      else option?.focus();
    } else if (inSearch && event.key === 'Enter' && !pending) {
      event.preventDefault();
      if (current ?? visible[0]) stage([current ?? visible[0]]);
    }
  }

  async function submit() {
    if (pending) return;
    if (!changeCount) { close(); return; }
    setPending(true);
    setError('');
    try {
      await save(adds, removes);
      close();
    } catch (failure) {
      setError(String(failure));
      setPending(false);
    }
  }

  return <dialog ref={dialog} className="research-picker" data-colour-mark={colourMark} aria-label="Add Card to Stack" onClose={close}
    onCancel={event => { event.preventDefault(); if (!pending) close(); }} onKeyDown={keyDown}
    onPointerDown={event => {
      const box = event.currentTarget.getBoundingClientRect();
      outside.current = event.target === dialog.current && (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom);
    }}
    onClick={event => { if (!pending && outside.current && event.target === dialog.current) close(); }}>
    <header>
      <h2>Add to {title}</h2><span>{members.length} in stack</span>
    </header>
    <input ref={input} type="search" value={query} placeholder="Search by title, ID, or text"
      role="combobox" aria-label="Search cards" aria-controls="research-picker-results"
      aria-expanded="true" aria-autocomplete="list" aria-activedescendant={current ? `research-picker-${active}` : undefined}
      onChange={event => { setQuery(event.target.value); changeView(); }} disabled={pending} />
    {!term && <div className="research-picker-sources">
      <div role="group" aria-label="Browse sources">{categories.map(([value, label]) =>
        <button key={value} type="button" aria-pressed={category === value} disabled={pending}
          onClick={() => { setCategory(value); setSourceId(''); changeView(); }}>{label}</button>)}</div>
      {category !== 'cards' && source && <div className="research-picker-source">
        <select aria-label={`Choose a ${category.slice(0, -1)}`} value={source.id} disabled={pending}
          onChange={event => { setSourceId(event.target.value); changeView(); }}>
          {listSources.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <button type="button" disabled={pending || !available} onClick={() => stage(source.cards, true)}>Add All ({available})</button>
      </div>}
    </div>}
    <div ref={list} className="research-picker-list">
      <div id="research-picker-results" role="listbox" aria-label="Matching cards" aria-multiselectable="true">
        {visible.map((card, index) => <button key={card.id} id={`research-picker-${index}`} type="button"
          role="option" aria-selected={picked(card.id)} data-active={index === active || undefined}
          tabIndex={index === Math.max(0, active) ? 0 : -1} onFocus={() => setActive(index)}
          disabled={pending} title={card.id} onClick={() => { setActive(index); stage([card]); }}>
          <Glyph name={picked(card.id) ? 'check' : 'plus'} size={15} />
          {card.color && <span className="card-label-mark" data-color={card.color} aria-label={`Colour label: ${card.color}`} role="img" />}
          <span><strong>{card.title}</strong><small>{card.id}</small></span>
        </button>)}
      </div>
      {visible.length === 0 && <p role="status">{found?.error || emptyMessage}</p>}
      {entries.length > visible.length && <button type="button" className="research-picker-more"
        disabled={pending} onClick={() => setLimit(previous => previous + pageSize)}>Show More</button>}
    </div>
    {error && <p className="research-picker-error" role="alert">{error}</p>}
    <footer>
      <span aria-live="polite">{changeCount ? [adds.length && `${adds.length} to add`, removes.length && `${removes.length} to remove`].filter(Boolean).join(' · ') : ''}</span>
      <button type="button" disabled={pending} onClick={close}>Cancel</button>
      <button type="button" disabled={pending} className="primary" onClick={() => void submit()}>{pending ? 'Saving…' : 'Done'}</button>
    </footer>
  </dialog>;
}
