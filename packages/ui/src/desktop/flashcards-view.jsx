// Flashcards add-on: decks, a study session (Anki's: show the question, reveal, rate Again/Hard/Good/
// Easy, scheduled with FSRS), adding cards, stats and printing. Cards are ordinary vault cards; see
// core/flashcards.ts for the format. Answers are saved to .notebauer/flashcards.json as you go.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  answer as recordAnswer, compareTyped, deckCounts, flashcardStats, itemSides, newSchedule, previewIntervals, reviewItems,
  studyQueue, typedAnswer,
} from '@notebauer/core/flashcards.ts';
import { invoke } from './backend.js';

const RATINGS = [[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']];
const TYPES = [['basic', 'Basic'], ['reverse', 'Basic and reversed'], ['typed', 'Type the answer'], ['cloze', 'Cloze']];
const LEARN_AHEAD = 20 * 60_000;

// ---- a small, safe Markdown renderer for card faces ----
function inlineParts(text, key = 'i') {
  const out = [];
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|==[^=]+==|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\))/g;
  let last = 0, n = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    const k = `${key}-${n++}`;
    if (token.startsWith('**') || token.startsWith('__')) out.push(<strong key={k}>{inlineParts(token.slice(2, -2), k)}</strong>);
    else if (token.startsWith('`')) out.push(<code key={k}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('==')) out.push(<mark key={k}>{inlineParts(token.slice(2, -2), k)}</mark>);
    else if (token.startsWith('[[')) out.push(<span key={k} className="flash-wiki">{token.slice(2, -2).split('|').at(-1)}</span>);
    else if (token.startsWith('[')) out.push(<span key={k} className="flash-wiki">{token.slice(1, token.indexOf(']'))}</span>);
    else out.push(<em key={k}>{inlineParts(token.slice(1, -1), k)}</em>);
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function CardFace({ text }) {
  const blocks = String(text ?? '').trim().split(/\n{2,}/);
  return <div className="flash-face">{blocks.map((block, index) => {
    const heading = /^(#{1,6})\s+(.*)$/s.exec(block);
    if (heading) return React.createElement(`h${Math.min(4, heading[1].length + 1)}`, { key: index }, inlineParts(heading[2]));
    const lines = block.split('\n');
    if (lines.every(line => /^\s*([-*+]|\d+\.)\s+/.test(line))) {
      return <ul key={index}>{lines.map((line, i) => <li key={i}>{inlineParts(line.replace(/^\s*([-*+]|\d+\.)\s+/, ''))}</li>)}</ul>;
    }
    if (lines.every(line => line.startsWith('>'))) return <blockquote key={index}>{inlineParts(lines.map(line => line.replace(/^>\s?/, '')).join(' '))}</blockquote>;
    return <p key={index}>{lines.map((line, i) => <React.Fragment key={i}>{i > 0 && <br />}{inlineParts(line)}</React.Fragment>)}</p>;
  })}</div>;
}

export default function FlashcardsView({ vaultKey, close, openCard, onCreatedCard, busy, portrait }) {
  const [snapshot, setSnapshot] = useState(null);
  const [problem, setProblem] = useState('');
  const [mode, setMode] = useState('decks'); // decks | study | add | stats
  const [deck, setDeck] = useState(null); // the deck being studied (null: all)
  const [now, setNow] = useState(() => Date.now());
  const saving = useRef(Promise.resolve());
  const latest = useRef(null);
  latest.current = snapshot;

  const load = useCallback(async () => {
    try { setSnapshot(await invoke('flashcards_snapshot', { vaultKey })); setProblem(''); }
    catch (error) { setProblem(`Couldn’t read the flashcards: ${error?.message ?? error}`); }
  }, [vaultKey]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);

  const cardsByPath = useMemo(() => new Map((snapshot?.cards ?? []).map(card => [card.path, card])), [snapshot]);
  const items = useMemo(() => (snapshot?.cards ?? []).flatMap(reviewItems), [snapshot]);
  const counts = useMemo(() => snapshot ? deckCounts(items, snapshot.data, now) : [], [items, snapshot, now]);

  // Saves after each change, one write at a time; if the file changed elsewhere, the answer is re-applied on the fresh copy.
  const persist = useCallback((change) => {
    saving.current = saving.current.then(async () => {
      const current = latest.current;
      try {
        const revision = await invoke('write_flashcards', { vaultKey, revision: current.revision, data: current.data });
        setSnapshot(previous => previous && ({ ...previous, revision }));
        latest.current = { ...latest.current, revision };
      } catch {
        try {
          const fresh = await invoke('flashcards_snapshot', { vaultKey });
          const data = change(fresh.data);
          const revision = await invoke('write_flashcards', { vaultKey, revision: fresh.revision, data });
          setSnapshot({ ...fresh, data, revision });
        } catch (error) { setProblem(`Couldn’t save your answer: ${error?.message ?? error}`); }
      }
    });
  }, [vaultKey]);

  const update = useCallback((change) => {
    setSnapshot(previous => {
      const next = { ...previous, data: change(previous.data) };
      latest.current = next;
      return next;
    });
    persist(change);
  }, [persist]);

  const study = which => { setDeck(which); setNow(Date.now()); setMode('study'); };

  return <section className="flash-view" aria-label="Flashcards">
    <header className="flash-bar">
      <span className="flash-title">Flashcards</span>
      {mode !== 'decks' && <button type="button" className="flash-quiet" onClick={() => { setMode('decks'); setNow(Date.now()); }}>Decks</button>}
      <span className="flash-spacer" />
      <button type="button" className="flash-quiet" onClick={() => setMode('add')} disabled={!snapshot || busy} aria-pressed={mode === 'add'}>Add Card</button>
      <button type="button" className="flash-quiet" onClick={() => setMode('stats')} disabled={!snapshot} aria-pressed={mode === 'stats'}>Stats</button>
      <button type="button" className="flash-done" onClick={close} title="Back to writing">Done</button>
    </header>
    {problem && <p className="flash-problem" role="status">{problem}<button type="button" onClick={() => setProblem('')} aria-label="Dismiss">×</button></p>}
    {!snapshot ? <div className="flash-empty">{problem ? '' : 'Loading…'}</div>
      : mode === 'study' ? <Study key={deck ?? ':all'} deck={deck} items={items} cardsByPath={cardsByPath} data={snapshot.data}
          update={update} openCard={path => openCard(path)} finish={() => { setMode('decks'); setNow(Date.now()); }} />
      : mode === 'add' ? <AddCard snapshot={snapshot} counts={counts} busy={busy} portrait={portrait} preferred={deck}
          created={async created => { onCreatedCard?.(created.card); await load(); }} setProblem={setProblem} vaultKey={vaultKey} />
      : mode === 'stats' ? <Stats items={items} data={snapshot.data} now={now}
          setNewPerDay={value => update(data => ({ ...data, newPerDay: value }))} />
      : <Decks counts={counts} study={study} add={() => setMode('add')} vaultKey={vaultKey} setProblem={setProblem}
          cards={snapshot.cards} />}
  </section>;
}

function Decks({ counts, study, add, vaultKey, cards, setProblem }) {
  const [printing, setPrinting] = useState(null);
  const total = counts.reduce((sum, row) => ({ fresh: sum.fresh + row.fresh, learning: sum.learning + row.learning, due: sum.due + row.due }), { fresh: 0, learning: 0, due: 0 });
  const print = async row => {
    setPrinting(row.deck);
    try { await invoke('print_flashcards', { vaultKey, paths: cards.filter(card => card.deck === row.deck).map(card => card.path) }); }
    catch (error) { setProblem(`Couldn’t print the deck: ${error?.message ?? error}`); }
    finally { setPrinting(null); }
  };
  if (!counts.length) return <div className="flash-start">
    <h2>Your first flashcard</h2>
    <p>Any card becomes a flashcard when it has a back. Write the question, a line with <code>%% back %%</code>, then the answer;
      or hide words for a cloze card like <code>{'{{c1::325}}'}</code>. Its folder is its deck, or set <code>deck:</code> in its frontmatter.</p>
    <button type="button" className="flash-primary" onClick={add}>Add a Card</button>
  </div>;
  return <div className="flash-decks">
    <table>
      <thead><tr><th>Deck</th><th title="New cards waiting">New</th><th title="Being learned today">Learning</th><th title="Reviews due today">Due</th><th /></tr></thead>
      <tbody>
        {counts.map(row => <tr key={row.deck}>
          <td><button type="button" className="flash-deck-name" onClick={() => study(row.deck)}>{row.deck}</button><small>{row.total} {row.total === 1 ? 'card' : 'cards'}</small></td>
          <td className="flash-new">{row.fresh}</td><td className="flash-learning">{row.learning}</td><td className="flash-due">{row.due}</td>
          <td className="flash-row-actions">
            <button type="button" className="flash-quiet" onClick={() => void print(row)} disabled={printing !== null} title="Print questions and answers double-sided (flip on the short edge)">{printing === row.deck ? 'Printing…' : 'Print'}</button>
            <button type="button" className="flash-primary small" onClick={() => study(row.deck)}>Study</button>
          </td>
        </tr>)}
      </tbody>
    </table>
    {counts.length > 1 && <div className="flash-all">
      <span><b className="flash-new">{total.fresh}</b> new · <b className="flash-learning">{total.learning}</b> learning · <b className="flash-due">{total.due}</b> due</span>
      <button type="button" className="flash-primary" onClick={() => study(null)}>Study All</button>
    </div>}
  </div>;
}

function Study({ deck, items, cardsByPath, data, update, openCard, finish }) {
  const [shownId, setShownId] = useState(null);
  const [typedFor, setTypedFor] = useState({ id: null, text: '' });
  const [history, setHistory] = useState([]); // [{ id, before }] for Undo
  const [clock, setClock] = useState(() => Date.now());
  const input = useRef(null);
  const queue = useMemo(() => studyQueue(items, data, clock, deck), [items, data, clock, deck]);
  // The next card: learning cards wait until due (up to 20 minutes ahead when nothing else is left).
  // Another side of the card just answered waits, when there is anything else to show (Anki's sibling burying, lite).
  const lastPath = useRef(null);
  const current = useMemo(() => {
    const ready = queue.filter(item => (data.items[item.id]?.due ?? 0) <= clock);
    const pick = list => list.find(item => item.path !== lastPath.current) ?? list[0];
    return pick(ready) ?? pick(queue.filter(item => (data.items[item.id]?.due ?? 0) <= clock + LEARN_AHEAD)) ?? null;
  }, [queue, data, clock]);
  const shown = Boolean(current) && shownId === current.id;
  const typed = current && typedFor.id === current.id ? typedFor.text : '';
  const setShown = value => setShownId(value && current ? current.id : null);
  const setTyped = text => setTypedFor({ id: current?.id ?? null, text });
  const waiting = !current && queue.length ? Math.min(...queue.map(item => data.items[item.id]?.due ?? clock)) : null;
  useEffect(() => { if (!waiting) return undefined; const t = setTimeout(() => setClock(Date.now()), Math.max(1000, waiting - LEARN_AHEAD - Date.now())); return () => clearTimeout(t); }, [waiting]);
  const card = current ? cardsByPath.get(current.path) : null;
  const sides = card ? itemSides(card, current) : null;
  const schedule = current ? data.items[current.id] ?? newSchedule(clock) : null;
  const waits = schedule ? previewIntervals(schedule, Date.now()) : null;
  const expected = card && current.kind === 'typed' ? typedAnswer(card) : '';
  const verdict = shown && expected ? compareTyped(typed, expected) : null;

  useEffect(() => { if (current?.kind === 'typed') setTimeout(() => input.current?.focus(), 0); }, [current?.id]);

  const rate = rating => {
    if (!current) return;
    const before = data.items[current.id];
    lastPath.current = current.path;
    setHistory(list => [...list.slice(-49), { id: current.id, before }]);
    update(d => recordAnswer(d, current.id, rating, Date.now()));
    setClock(Date.now());
  };
  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(list => list.slice(0, -1));
    update(d => {
      const items = { ...d.items };
      if (last.before) items[last.id] = last.before; else delete items[last.id];
      const index = d.log.findLastIndex(entry => entry.id === last.id);
      return { ...d, items, log: index < 0 ? d.log : [...d.log.slice(0, index), ...d.log.slice(index + 1)] };
    });
    setClock(Date.now());
  };

  useEffect(() => {
    const keys = event => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        if ((event.metaKey || event.ctrlKey) && event.key === 'z' && history.length) { event.preventDefault(); undo(); }
        return;
      }
      const typing = event.target?.closest?.('input, textarea, select, [contenteditable="true"]');
      if (!shown && (event.key === ' ' || event.key === 'Enter') && (!typing || event.target === input.current)) { event.preventDefault(); setShown(true); return; }
      if (typing) return;
      if (shown && ['1', '2', '3', '4'].includes(event.key)) { event.preventDefault(); rate(Number(event.key)); }
      else if (shown && event.key === ' ') { event.preventDefault(); rate(3); }
      else if (event.key === 'u' && history.length) { event.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  if (!current) {
    return <div className="flash-finished">
      <h2>{waiting ? 'Waiting for the next card' : 'Done for today'}</h2>
      <p>{waiting ? `Cards you are learning come back in ${Math.max(1, Math.round((waiting - Date.now()) / 60_000))} min.` : `You’ve reviewed everything due in ${deck ?? 'every deck'}.`}</p>
      <div className="flash-actions">
        {history.length > 0 && <button type="button" className="flash-quiet" onClick={undo}>Undo Last</button>}
        <button type="button" className="flash-primary" onClick={finish}>Back to Decks</button>
      </div>
    </div>;
  }
  const left = queue.length;
  return <div className="flash-study" data-kind={current.kind}>
    <div className="flash-progress"><span>{deck ?? 'All decks'}</span><span>{left} left</span></div>
    <article className="flash-card" aria-live="polite">
      <div className="flash-question"><CardFace text={sides.question} /></div>
      {current.kind === 'typed' && <input ref={input} className="flash-typed" value={typed} readOnly={shown} placeholder="Type the answer, then press Return"
        onChange={event => setTyped(event.target.value)} aria-label="Your answer" />}
      {shown && <>
        <hr />
        {verdict && <p className={`flash-verdict ${verdict}`}>{verdict === 'exact' ? '✓ Correct' : verdict === 'close' ? `Almost: ${expected}` : `The answer: ${expected}`}</p>}
        <div className="flash-answer"><CardFace text={current.kind === 'cloze' ? sides.answer : sides.answer} /></div>
      </>}
    </article>
    <footer className="flash-controls">
      {!shown ? <button type="button" className="flash-primary wide" onClick={() => setShown(true)}>Show Answer <kbd>Space</kbd></button>
        : <div className="flash-ratings" role="group" aria-label="How well did you remember?">
            {RATINGS.map(([rating, name]) => <button key={rating} type="button" className="flash-rate" data-rating={rating} onClick={() => rate(rating)}>
              <small>{waits[rating]}</small><span>{name}</span><kbd>{rating}</kbd>
            </button>)}
          </div>}
      <div className="flash-minor">
        <button type="button" className="flash-quiet" onClick={() => openCard(card.path)} title="Edit this card beside">Edit Card</button>
        {history.length > 0 && <button type="button" className="flash-quiet" onClick={undo}>Undo</button>}
      </div>
    </footer>
  </div>;
}

function AddCard({ snapshot, counts, busy, portrait, preferred, created, setProblem, vaultKey }) {
  const decks = useMemo(() => [...new Set([...counts.map(row => row.deck), ...snapshot.folders])].sort((a, b) => a.localeCompare(b)), [counts, snapshot]);
  const [deck, setDeck] = useState(preferred ?? counts[0]?.deck ?? 'Flashcards');
  const [newDeck, setNewDeck] = useState(!decks.length);
  const [type, setType] = useState('basic');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(0);
  const frontRef = useRef(null);
  const add = async event => {
    event?.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const result = await invoke('create_flashcard', { vaultKey, deck: deck.trim() || 'Flashcards', type, front, back, portrait });
      setFront(''); setBack(''); setAdded(n => n + 1);
      await created(result);
      frontRef.current?.focus();
    } catch (error) { setProblem(String(error?.message ?? error)); }
    finally { setSaving(false); }
  };
  const clozeMark = () => {
    const field = frontRef.current;
    if (!field) return;
    const used = [...front.matchAll(/\{\{c(\d+)::/g)].map(match => Number(match[1]));
    const n = (used.length ? Math.max(...used) : 0) + 1;
    const { selectionStart: a, selectionEnd: b } = field;
    const text = `${front.slice(0, a)}{{c${n}::${front.slice(a, b) || '…'}}}${front.slice(b)}`;
    setFront(text);
    setTimeout(() => { field.focus(); field.setSelectionRange(a + 6 + String(n).length, a + 6 + String(n).length + (b - a || 1)); }, 0);
  };
  return <form className="flash-add" onSubmit={add} onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void add(event); }}>
    <div className="flash-add-row">
      <label>Deck
        {newDeck ? <input value={deck} onChange={event => setDeck(event.target.value)} placeholder="Deck name (a folder)" autoFocus />
          : <select value={deck} onChange={event => event.target.value === ':new' ? (setNewDeck(true), setDeck('')) : setDeck(event.target.value)}>
              {!decks.includes(deck) && <option value={deck}>{deck}</option>}
              {decks.map(name => <option key={name} value={name}>{name}</option>)}
              <option value=":new">New Deck…</option>
            </select>}
      </label>
      <label>Type
        <select value={type} onChange={event => setType(event.target.value)}>{TYPES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>
      </label>
    </div>
    <label className="flash-field">{type === 'cloze' ? 'Text' : 'Front'}
      <textarea ref={frontRef} value={front} onChange={event => setFront(event.target.value)} rows={type === 'cloze' ? 5 : 3}
        placeholder={type === 'cloze' ? 'Nicaea met in {{c1::325}}.' : 'Question'} />
    </label>
    {type === 'cloze' && <button type="button" className="flash-quiet" onClick={clozeMark} title="Hide the selected words">Hide Selection {'{{c::}}'}</button>}
    {type !== 'cloze' && <label className="flash-field">Back
      <textarea value={back} onChange={event => setBack(event.target.value)} rows={3} placeholder={type === 'typed' ? 'The answer to type (first line)' : 'Answer'} />
    </label>}
    <div className="flash-actions">
      {added > 0 && <span className="flash-note">Added {added} {added === 1 ? 'card' : 'cards'}.</span>}
      <button type="submit" className="flash-primary" disabled={busy || saving || !front.trim()}>{saving ? 'Adding…' : 'Add'} <kbd>⌘↩</kbd></button>
    </div>
  </form>;
}

function Stats({ items, data, now, setNewPerDay }) {
  const stats = useMemo(() => flashcardStats(items, data, now), [items, data, now]);
  const peak = Math.max(1, ...stats.byDay.map(day => day.count));
  const ahead = Math.max(1, ...stats.forecast);
  const percent = value => value == null ? '—' : `${Math.round(value * 100)}%`;
  return <div className="flash-stats">
    <div className="flash-tiles">
      <div><b>{stats.reviewedToday}</b><span>reviewed today</span></div>
      <div><b>{stats.streak}</b><span>{stats.streak === 1 ? 'day' : 'days'} in a row</span></div>
      <div><b>{percent(stats.retention30)}</b><span>remembered (30 days)</span></div>
      <div><b>{stats.mature}</b><span>mature · {stats.young} young · {stats.fresh} new</span></div>
    </div>
    <h3>The last 30 days</h3>
    <div className="flash-bars" role="img" aria-label="Reviews each day for the last 30 days">
      {stats.byDay.map(day => <span key={day.day} style={{ height: `${(day.count / peak) * 100}%` }} title={`${day.count} on ${new Date(now + day.day * 86_400_000).toLocaleDateString()}`} />)}
    </div>
    <h3>Due this week</h3>
    <div className="flash-forecast">
      {stats.forecast.map((count, day) => <div key={day}><span style={{ height: `${(count / ahead) * 100}%` }} /><small>{day === 0 ? 'Today' : new Date(now + day * 86_400_000).toLocaleDateString(undefined, { weekday: 'short' })}</small><b>{count}</b></div>)}
    </div>
    <label className="flash-setting">New cards a day
      <input type="number" min="0" max="9999" value={data.newPerDay} onChange={event => { const value = Math.round(Number(event.target.value)); if (Number.isFinite(value) && value >= 0 && value <= 9999) setNewPerDay(value); }} />
    </label>
    <p className="flash-note">Scheduled with FSRS-5 for 90% recall. History is kept in the vault’s .notebauer/flashcards.json.</p>
  </div>;
}
