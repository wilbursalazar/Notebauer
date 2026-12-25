import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { displayCardTitle } from './app-layout.js';
import { excerpt, passagesIn } from './quote-card.js';

/** Quote a Card (⇧⌘K while writing an exposition): any words of a card find it, its passage shows, and Return
 * puts it in at the cursor with its footnote. Before a word is typed it offers cards that fit the sentence. */
export default function QuoteCard({ cards, near, writing, choose, close }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const outside = useRef(false);
  const early = useRef(null); // Return pressed before the results were in
  const [query, setQuery] = useState('');
  const [result, setResult] = useState({ query: null, words: '', cards: [] });
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');
  const text = query.trim();
  const ready = result.query === text;
  const place = useMemo(() => passagesIn(writing), [writing]);
  // The last results stay up while the next are found, so the list doesn't blink with every letter.
  const visible = useMemo(() => result.cards.filter(item => cards.has(item.id)).slice(0, 24).map(item => ({
    entry: cards.get(item.id), pieces: excerpt(item.text, result.words), used: place(item.text) >= 0 }))
    // Offered before a word is typed, cards already quoted come last; a search keeps its own order.
    .sort((a, b) => (result.query ? 0 : a.used - b.used)), [result, cards, place]);

  useLayoutEffect(() => { dialog.current.showModal(); input.current.focus(); }, []);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => invoke('quotable_cards', { query: text, near }).then(found => {
      if (live) { setResult({ query: text, ...found }); setSelected(0); setError(''); }
    }, failure => { if (live) { early.current = null; setError(String(failure)); } }), text ? 80 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [text, near]);
  useEffect(() => {
    if (!ready || early.current === null) return;
    const { cite } = early.current;
    early.current = null;
    if (visible[0]) choose(visible[0].entry, cite);
  }, [ready, visible]);
  useEffect(() => { dialog.current.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [selected, result]);

  function pick(cite) {
    if (!ready) early.current = { cite };
    else if (visible[selected]) choose(visible[selected].entry, cite);
  }

  return <dialog className="quick-open quote-card" aria-label="Quote a Card" ref={dialog}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); pick(event.altKey); }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSelected(index => Math.max(0, Math.min(visible.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
      }
    }}
    onPointerDown={event => { outside.current = event.target === dialog.current; }}
    onClick={event => { if (outside.current && event.target === dialog.current) close(); }}>
    <input ref={input} type="search" role="combobox" aria-label="Quote a Card" placeholder="Any words you remember"
      value={query} aria-controls="quote-card-results" aria-expanded={true} aria-autocomplete="list"
      aria-activedescendant={visible[selected] ? `quote-card-${selected}` : undefined}
      onChange={event => { early.current = null; setQuery(event.target.value); }} />
    {result.query === '' && visible.length > 0 && <p className="quote-card-heading">For what you’re writing</p>}
    <div id="quote-card-results" role="listbox" aria-label="Matching cards">
      {visible.map(({ entry, pieces, used }, index) => <button type="button" role="option" aria-selected={index === selected}
        tabIndex={-1} key={entry.id} id={`quote-card-${index}`} title={entry.id} onClick={event => choose(entry, event.altKey)}>
        <span className="quote-card-title">{displayCardTitle(entry.title)}{used && <em>in this writing</em>}</span>
        <small>{pieces.map((piece, at) => (piece.hit ? <mark key={at}>{piece.text}</mark> : piece.text))}</small>
      </button>)}
    </div>
    {(error || (ready && !visible.length)) && <p role="status">{error || (text ? 'No matching cards.' : 'Type any words from the card: its title, the passage, the author.')}</p>}
    {visible.length > 0 && <p className="quote-card-keys"><span>↩ Insert passage</span><span>⌥↩ Footnote only</span></p>}
  </dialog>;
}
