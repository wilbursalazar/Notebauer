// Importing flashcards: what a file holds, shown before anything is written. Anki decks, Anki text exports and plain
// CSV all come here, and so do questions already written in a card (Make Flashcards from This Card).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { deckFolder, guessTable, planImport, tableNotes } from '@notebauer/core/anki-import.ts';
import { cleanDeckName } from '@notebauer/core/flashcards.ts';
import { invoke, listen } from './backend.js';

const KINDS = { basic: 'front and back', reverse: 'asked both ways', typed: 'type the answer', cloze: 'fill in the blank', picture: 'covered pictures' };
const REASONS = {
  occlusion: 'Image Occlusion with no shapes to hide',
  picture: 'Only a picture, and the file doesn’t include it',
  sound: 'Only a recording, and the file doesn’t include it',
  front: 'No question', back: 'No answer',
};
const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const plain = text => text.replace(/%%[^\n]*?%%/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, (_all, label) => label || '▨').replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '[$1]')
  .replace(/<[^>]+>|\*\*|==|~~/g, '').replace(/\s+/g, ' ').trim();

/** `source`: { name, notes } or { name, rows }, with { known, media, id } from open_anki_file. */
export default function ImportCards({ vaultKey, source, folders, cancel, done }) {
  const { rows, known } = source;
  const [map, setMap] = useState(() => rows ? guessTable(rows) : null);
  const [deck, setDeck] = useState(() => source.deck ?? deckFolder(source.name.replace(/\.[^.]+$/, '')));
  const [into, setInto] = useState('');
  const [progress, setProgress] = useState(null); // { done, total } while writing
  const running = useRef(false);
  const notes = useMemo(() => rows ? tableNotes(rows, map) : source.notes, [rows, map, source]);
  const named = useMemo(() => notes.some(note => note.deck), [notes]);
  const plan = useMemo(() => planImport(notes, known, { deck: cleanDeckName(deck) || 'Flashcards', into, media: source.media ?? [] }), [notes, known, deck, into, source]);
  const reasons = useMemo(() => Object.entries(Object.groupBy(plan.skipped, item => item.reason)), [plan]);
  const withProgress = useMemo(() => plan.cards.some(card => Object.keys(card.schedules).length), [plan]);

  // The deck file stays open for its pictures until the import ends or is given up.
  useEffect(() => () => { if (source.id && !running.current) void invoke('close_anki_file', { id: source.id }).catch(() => {}); }, [source.id]);
  useEffect(() => {
    let stop = null, gone = false;
    listen('flashcards-import-progress', ({ payload }) => { if (running.current) setProgress(payload); }).then(off => { if (gone) off(); else stop = off; }, () => {});
    return () => { gone = true; stop?.(); };
  }, []);
  useEffect(() => {
    const keys = event => { if (event.key === 'Escape' && !running.current) { event.preventDefault(); cancel(); } };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [cancel]);

  const run = async event => {
    event.preventDefault();
    if (running.current || !plan.cards.length) return;
    running.current = true;
    setProgress({ done: 0, total: plan.cards.length });
    try {
      const { created, error } = await invoke('import_flashcards', { vaultKey, id: source.id ?? null, cards: plan.cards });
      const where = plan.decks.length === 1 ? plan.decks[0] : count(plan.decks.length, 'deck');
      done(error ? `Stopped after ${count(created, 'card')} of ${plan.cards.length.toLocaleString()}: ${error} Import again to add the rest.` : `Added ${count(created, 'card')} to ${where}.`, Boolean(error));
    } catch (error) { done(`The import stopped: ${error?.message ?? error}`, true); }
    finally {
      running.current = false;
      if (source.id) void invoke('close_anki_file', { id: source.id }).catch(() => {});
    }
  };
  const columns = rows ? Array.from({ length: Math.max(...rows.slice(0, 50).map(row => row.length)) }, (_, i) => map.header && rows[0][i]?.trim() || `Column ${i + 1}`) : [];
  const column = (key, label, none) => <label>{label}
    <select value={map[key]} onChange={event => setMap({ ...map, [key]: Number(event.target.value) })}>
      {none && <option value={-1}>{none}</option>}
      {columns.map((name, i) => <option key={i} value={i}>{name}</option>)}
    </select></label>;

  return <form className="flash-import" onSubmit={run}>
    <h2>{source.title ?? `Import “${source.name}”`}</h2>
    {rows && <div className="flash-import-fields">
      {column('front', 'Question')}{column('back', 'Answer')}{column('tags', 'Tags', 'None')}
      <label className="flash-check"><input type="checkbox" checked={map.header} onChange={event => setMap({ ...map, header: event.target.checked })} />First row is a header</label>
    </div>}
    <div className="flash-import-fields">
      {!named && <label>Deck<input value={deck} onChange={event => setDeck(event.target.value)} list="flash-import-decks" />
        <datalist id="flash-import-decks">{folders.map(folder => <option key={folder} value={folder} />)}</datalist></label>}
      {named && <label>Put the decks in<select value={into} onChange={event => setInto(event.target.value)}>
        <option value="">Top of the vault</option>
        {folders.map(folder => <option key={folder} value={folder}>{folder.replaceAll('/', ' / ')}</option>)}
      </select></label>}
    </div>
    <p className="flash-import-sum"><b>{plan.cards.length ? count(plan.cards.length, 'new card') : 'Nothing new to add'}</b>
      {plan.cards.length > 0 && <> in {plan.decks.length === 1 ? plan.decks[0] : count(plan.decks.length, 'deck')}</>}
      {plan.cards.length > 0 && <small>{Object.entries(plan.counts).filter(([, n]) => n).map(([type, n]) => `${n.toLocaleString()} ${KINDS[type]}`).join(' · ')}</small>}</p>
    {plan.cards.length > 0 && <table className="flash-import-preview"><tbody>
      {plan.cards.slice(0, 5).map((card, i) => <tr key={i}><td>{plain(card.front)}</td><td>{plain(card.back)}</td></tr>)}
    </tbody></table>}
    <ul className="flash-import-notes">
      {plan.duplicates > 0 && <li>{count(plan.duplicates, 'card')} already in your vault, left as {plan.duplicates === 1 ? 'it is' : 'they are'}.</li>}
      {withProgress && <li>Your Anki progress comes along: cards come due when they would have in Anki.</li>}
      {plan.incomplete > 0 && <li>{count(plan.incomplete, 'card')} will be missing a picture or recording that isn’t in this file. To bring {plan.incomplete === 1 ? 'it' : 'them'}, export the deck from Anki as .apkg with “Include media” ticked.</li>}
      {plan.skipped.length > 0 && <li><details><summary>{count(plan.skipped.length, 'note')} left out</summary>
        {reasons.map(([reason, list]) => <div key={reason}><b>{REASONS[reason]}</b><ul>
          {list.slice(0, 20).map((item, i) => <li key={i}>{item.text}</li>)}{list.length > 20 && <li>and {(list.length - 20).toLocaleString()} more</li>}</ul></div>)}
      </details></li>}
    </ul>
    <div className="flash-actions">
      {progress ? <><progress value={progress.done} max={progress.total} /><span className="flash-note" role="status">{progress.done.toLocaleString()} of {progress.total.toLocaleString()}</span></>
        : <><button type="button" className="flash-quiet" onClick={cancel}>Cancel</button>
          <button type="submit" className="flash-primary" disabled={!plan.cards.length}>{plan.cards.length ? `Add ${count(plan.cards.length, 'Card')}` : 'Add Cards'}</button></>}
    </div>
  </form>;
}
