// Quote a Card on iPhone and iPad: the Mac's ⇧⌘K box as a sheet over the writing. Any words of a card find it, its passage
// shows, and a tap puts it at the caret with its footnote; Cite puts the footnote alone.
import React, { useEffect, useMemo, useState } from 'react';
import { invoke } from '../desktop/backend.js';
import { displayCardTitle } from '../desktop/app-layout.js';
import { cardLink } from '../desktop/card-links.js';
import { excerpt, passagesIn } from '../desktop/quote-card.js';
import { researchCitations } from '../desktop/zotero-citations.js';
import { Sheet } from './parts.jsx';

/** What a card can be cited by: its sources, or a link to the card itself when it names none. */
export const citationsOf = (raw, id, cards) => {
  const sources = researchCitations(raw).map(source => source.text);
  return sources.length ? sources : [cardLink(id, cards)];
};

/** A card with several sources: which one the footnote names. */
export function CitationSheet({ title, sources, choose, close }) {
  return <Sheet title={title} close={close} done="Cancel">
    <h2 className="m-section">Cite which source?</h2>
    <ul className="m-list m-inset">{sources.map(text => <li key={text}><button onClick={() => choose(text)}>
      {text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '')}</button></li>)}</ul>
  </Sheet>;
}

/** `insert(card)` and `cite(card)` are given { id, title, raw }; `near` is the sentence being written, `writing` all of it. */
export function QuoteSheet({ cards, near, writing, insert, cite, close }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState({ query: null, words: '', cards: [] });
  const [problem, setProblem] = useState('');
  const text = query.trim();
  const byId = useMemo(() => new Map(cards.map(card => [card.id, card])), [cards]);
  const place = useMemo(() => passagesIn(writing), [writing]);
  useEffect(() => {
    let live = true;
    // The last results stay up while the next are found, so the list doesn't blink with every letter.
    const timer = setTimeout(() => invoke('quotable_cards', { query: text, near }).then(found => {
      if (live) { setResult({ query: text, ...found }); setProblem(''); }
    }, error => { if (live) setProblem(String(error?.message ?? error)); }), text ? 80 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [text, near]);
  const shown = useMemo(() => result.cards.filter(item => byId.has(item.id)).slice(0, 24).map(item => ({
    id: item.id, raw: item.text, title: displayCardTitle(byId.get(item.id).title), pieces: excerpt(item.text, result.words), used: place(item.text) >= 0 }))
    .sort((a, b) => (result.query ? 0 : a.used - b.used)), [result, byId, place]);
  return <Sheet title="Quote a Card" close={close} done="Cancel">
    <div className="m-search"><input autoFocus type="search" enterKeyHint="done" placeholder="Any words you remember" aria-label="Quote a Card" value={query}
      onChange={event => setQuery(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && result.query === text && shown[0]) { event.preventDefault(); (event.altKey ? cite : insert)(shown[0]); } }} /></div>
    {result.query === '' && shown.length > 0 && <h2 className="m-section">For what you’re writing</h2>}
    <ul className="m-list m-inset m-quote-cards">{shown.map(card => <li key={card.id}>
      <button className="m-quote-card" onClick={() => insert(card)}>
        <span className="m-quote-title">{card.title}{card.used && <em>in this writing</em>}</span>
        <small>{card.pieces.map((piece, at) => (piece.hit ? <mark key={at}>{piece.text}</mark> : piece.text))}</small></button>
      <button className="m-text-button" aria-label={`Cite ${card.title}`} onClick={() => cite(card)}>Cite</button></li>)}</ul>
    {(problem || (result.query === text && !shown.length)) && <p className="m-footnote" role="status">{problem
      || (text ? 'No matching cards.' : 'Type any words from the card: its title, the passage, the author.')}</p>}
    {shown.length > 0 && <p className="m-footnote">Tap a card to put its passage in, or Cite for the footnote alone.</p>}
  </Sheet>;
}
