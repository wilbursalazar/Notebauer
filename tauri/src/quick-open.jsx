import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

const titleOrder = new Intl.Collator(undefined, { numeric: true });
const folded = text => text.normalize('NFC').toLowerCase();

function rank(card, words, phrase) {
  const title = folded(card.title);
  const id = folded(card.number ?? '');
  if (title === phrase || id === phrase) return 0;
  if (title.startsWith(phrase)) return 1;
  if (title.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(phrase))) return 2;
  if (title.includes(phrase)) return 3;
  if (id.startsWith(phrase)) return 4;
  if (words.every(word => title.includes(word))) return 5;
  if (folded(card.id).includes(phrase)) return 6;
  return 7;
}

export async function searchEntries(cards, text, cardsOnly, limit = 40) {
  const queries = [invoke('search_cards', { query: text, manuscripts: false })];
  if (!cardsOnly) queries.push(invoke('search_cards', { query: text, manuscripts: true }));
  const groups = await Promise.all(queries);
  const words = folded(text).split(/\s+/);
  const phrase = words.join(' ');
  return groups.flat().map(id => cards.get(id)).filter(Boolean).map(card => ({ card, score: rank(card, words, phrase) }))
    .sort((a, b) => a.score - b.score || titleOrder.compare(a.card.title, b.card.title)).slice(0, limit).map(item => item.card);
}

export default function QuickOpen({ cards, choose, close, label = 'Go to Card', cardsOnly = false }) {
  const dialog = useRef(null);
  const latest = useRef('');
  const current = useRef(null);
  const [query, setQuery] = useState('');
  const input = useRef(null);
  const backdropDown = useRef(false);
  const [results, setResults] = useState({ query: '', entries: [] });
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');
  const text = query.trim();
  const visible = text ? results.query === text ? results.entries : []
    : [...cards.values()].filter(card => !cardsOnly || !card.manuscript).sort((a, b) => titleOrder.compare(a.title, b.title)).slice(0, 12);

  useLayoutEffect(() => {
    dialog.current.showModal();
    input.current.focus();
  }, []);

  function search(text) {
    if (current.current?.query === text && current.current.cards === cards) return current.current.result;
    const result = searchEntries(cards, text, cardsOnly);
    current.current = { query: text, cards, result };
    return result;
  }

  useEffect(() => {
    if (!text) return;
    let live = true;
    const timer = setTimeout(() => search(text).then(entries => {
      if (live) setResults({ query: text, entries });
    }, error => { if (live) setError(String(error)); }), 100);
    return () => { live = false; clearTimeout(timer); };
  }, [text, cards]);

  useEffect(() => {
    if (visible.length) dialog.current.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, visible.length]);

  function open(entry) {
    choose(entry);
  }

  async function openSelection() {
    if (!text) {
      if (visible[selected]) open(visible[selected]);
      return;
    }
    try {
      const entry = results.query === text ? visible[selected] : (await search(text))[0];
      if (dialog.current?.open && latest.current === text && entry) open(entry);
    } catch (error) {
      if (dialog.current?.open && latest.current === text) setError(String(error));
    }
  }

  return <dialog className="quick-open" aria-label={label} ref={dialog} onClose={close}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}
    onPointerDown={event => { backdropDown.current = event.target === dialog.current; }}
    onClick={event => { if (backdropDown.current && event.target === dialog.current) close(); }}>
    <form onSubmit={event => { event.preventDefault(); void openSelection(); }}>
      <input ref={input} type="search" role="combobox" aria-label={label} placeholder="Search by title, ID or words"
        autoFocus value={query} aria-controls="quick-open-results" aria-expanded={true} aria-autocomplete="list"
        aria-activedescendant={visible[selected] ? `quick-open-${selected}` : undefined}
        onChange={event => {
          latest.current = event.target.value.trim();
          setQuery(event.target.value);
          setSelected(0);
          setError('');
        }}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          setSelected(index => Math.max(0, Math.min(visible.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
        }} />
      <div id="quick-open-results" role="listbox" aria-label="Matching cards">
        {visible.map((entry, index) => <button type="button" role="option" aria-selected={index === selected}
          tabIndex={-1} key={entry.id} id={`quick-open-${index}`} onClick={() => open(entry)}>
          <span>{entry.title}</span><small>{entry.id}</small>
        </button>)}
      </div>
      {(error || (text && results.query === text && !visible.length)) && <p role="status">{error || 'No matching cards.'}</p>}
      <div className="actions"><button type="button" onClick={close}>Cancel</button></div>
    </form>
  </dialog>;
}
