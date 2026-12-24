// New Flashcard: one small box over whatever is being read or written. A passage goes on the back (Flashcard) or into the
// text (Cloze, ⇧⌘C); ⌘↩ saves it as its own file, linked to where it came from, and the page underneath never moves.
// Each window mounts one FlashcardBoxHost; everything else calls newFlashcard().
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cleanDeckName, parseFlashcard } from '@notebauer/core/flashcards.ts';
import { invoke } from './backend.js';
import { flowing } from './flashcard-text.js';
import { FlashcardField } from './flashcard-field.jsx';
import './flashcard-box.css';

let host = null;
const watchers = new Set();
const setHost = next => { host = next; for (const tell of watchers) tell(); };
export { flowing };
export const canMakeFlashcards = () => host !== null;
/** Whether this window can make flashcards (a vault is open). */
export const useCanMakeFlashcards = () => useSyncExternalStore(tell => { watchers.add(tell); return () => watchers.delete(tell); }, canMakeFlashcards);

/** Opens the box. `type` 'basic' or 'cloze'; `front`, `back`; `source` { card, title } or { href, label }, or a function read
 *  on saving; `place` remembers the deck for that source; `anchor` a rectangle to sit beside; `again` keeps the box for the next card; `returnTo` puts the cursor back. */
export function newFlashcard(request) { host?.open(request); return host !== null; }

/** Words from a note: a quoted passage without its > marks. */
const unquoted = text => text.trim().split('\n').every(line => !line.trim() || /^\s*>/.test(line)) ? text.replace(/^\s*> ?/gm, '').trim() : text.trim();

/** The passage chosen in an editor. ⇧⌘C in a card that is already a flashcard hides words there instead: returns false. */
export function flashcardFromEditor(view, type, entry) {
  if (!host) return false;
  const { from, to, empty } = view.state.selection.main;
  const now = entry();
  if (type === 'cloze' && parseFlashcard(now?.id ?? 'Draft.md', view.state.doc.toString())) return false;
  if (empty) { host.say(type === 'cloze' ? 'Select the passage first, then ⇧⌘C.' : 'Select the passage first.'); return true; }
  const start = view.coordsAtPos(from), end = view.coordsAtPos(to);
  const words = unquoted(view.state.sliceDoc(from, to));
  host.open({ type, front: type === 'cloze' ? words : '', back: type === 'cloze' ? '' : words, place: now?.id,
    // A new note may only get its file while the box is open.
    source: () => { const card = entry(); return card?.id && !card.external ? { card: card.id, title: card.title ?? '' } : null; },
    label: now?.title,
    anchor: start && end ? { left: Math.min(start.left, end.left), right: Math.max(start.right, end.right), top: start.top, bottom: end.bottom } : null,
    returnTo: () => view.focus() });
  return true;
}

const deckKey = (vaultKey, place) => `flash-deck:${JSON.stringify([vaultKey, place ?? ''])}`;
const showBlanks = text => text.replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '$1');

export function FlashcardBoxHost({ vaultKey, openCard }) {
  const [request, setRequest] = useState(null);
  const [notice, setNotice] = useState(null);
  const serial = useRef(0);
  useEffect(() => {
    if (!vaultKey) return undefined;
    const mine = { open: next => {
      // Without a cursor to go back to, the page being read takes the keyboard again, so its keys go on working.
      const page = document.activeElement?.closest('.reader')?.querySelector('.reader-stage, article[tabindex], iframe') ?? document.activeElement;
      setNotice(null);
      setRequest({ returnTo: () => page?.focus?.({ preventScroll: true }), ...next, key: ++serial.current });
    }, say: text => setNotice({ text }) };
    setHost(mine);
    return () => { if (host === mine) setHost(null); setRequest(null); setNotice(null); };
  }, [vaultKey]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), notice.made || notice.reopen ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  const undo = async ({ card, text }) => {
    try { setNotice({ text: await invoke('undo_flashcard', { vaultKey, id: card.id, text }) ? 'Flashcard removed' : 'The flashcard was changed since, so it stays.' }); }
    catch (error) { setNotice({ text: String(error?.message ?? error) }); }
  };
  return <>
    {request && <Box key={request.key} request={request} vaultKey={vaultKey}
      close={words => { setRequest(null); request.returnTo?.(); if (words) setNotice({ text: 'Flashcard not saved', reopen: { ...request, ...words } }); }}
      saved={(made, text, kept) => {
        if (request.again) setRequest({ ...request, ...kept, front: '', back: '', key: ++serial.current });
        else { setRequest(null); request.returnTo?.(); }
        setNotice({ text, made });
      }} />}
    {notice && <div className="flash-toast" role="status">{notice.text}
      {notice.made && <><button type="button" onClick={() => void undo(notice.made)}>Undo</button>
        <button type="button" onClick={() => { setNotice(null); openCard(notice.made.card); }}>Edit</button></>}
      {notice.reopen && <button type="button" onClick={() => { setNotice(null); setRequest({ ...notice.reopen, key: ++serial.current }); }}>Reopen</button>}
    </div>}
  </>;
}

function Box({ request, vaultKey, close, saved }) {
  const [type, setType] = useState(request.type ?? 'basic');
  const [both, setBoth] = useState(Boolean(request.both)); // asked from the back too
  const words = useRef({ front: request.front ?? '', back: request.back ?? '' });
  const [, redraw] = useState(0);
  const [turned, setTurned] = useState(0); // the fields start again when the type changes
  const [extra, setExtra] = useState(Boolean(request.type === 'cloze' && request.back));
  const [decks, setDecks] = useState([]);
  const [deck, setDeck] = useState(() => request.deck ?? localStorage.getItem(deckKey(vaultKey, request.place)) ?? localStorage.getItem(deckKey(vaultKey)) ?? 'Flashcards');
  const [naming, setNaming] = useState(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const box = useRef(null), text = useRef(null);
  useEffect(() => { invoke('flashcard_decks', { vaultKey }).then(setDecks, () => {}); }, [vaultKey]);
  useLayoutEffect(() => {
    const element = box.current;
    const place = () => {
      const { offsetWidth: width, offsetHeight: height } = element;
      // iPad: the docked keyboard's height, set by the native side.
      const floor = innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nb-keyboard')) || 0);
      const at = request.anchor ?? { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 3, bottom: innerHeight / 3 };
      const below = at.bottom + 10, above = at.top - height - 10;
      const top = below + height <= floor - 12 ? below : above >= 12 ? above : Math.max(12, floor - height - 12);
      element.style.left = `${Math.max(12, Math.min((at.left + at.right - width) / 2, innerWidth - width - 12))}px`;
      element.style.top = `${top}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('resize', place);
    window.addEventListener('notebauer-keyboard', place);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('notebauer-keyboard', place); };
  }, [request]);

  const write = side => value => { words.current[side] = value; setProblem(''); redraw(n => n + 1); };
  const turn = next => {
    if (next === type) return;
    const { front, back } = words.current;
    // The passage goes along: a basic card's answer is a cloze card's text, and back again.
    words.current = next === 'cloze' ? { front: back || front, back: '' } : { front: '', back: showBlanks(front) };
    setType(next); setExtra(false); setTurned(n => n + 1); setProblem('');
  };
  const hasBlank = /\{\{c\d+::[\s\S]+?\}\}/.test(words.current.front);
  const ready = type === 'cloze' ? hasBlank : Boolean(words.current.front.trim() || words.current.back.trim());
  const save = async () => {
    if (saving) return;
    if (!ready) { setProblem(type === 'cloze' ? 'Select a word and press ⇧⌘C to hide it.' : 'Write something first.'); text.current?.focus(); return; }
    const target = cleanDeckName(naming ?? deck) || 'Flashcards';
    setSaving(true);
    try {
      const source = typeof request.source === 'function' ? request.source() : request.source;
      const made = await invoke('create_flashcard', { vaultKey, card: { type: type === 'basic' && both ? 'reverse' : type, deck: target, front: words.current.front, back: words.current.back, source: source ?? null } });
      for (const place of new Set([request.place, undefined])) localStorage.setItem(deckKey(vaultKey, place), target);
      saved(made, type === 'basic' && !words.current.front.trim() ? 'Saved. It waits for a question in Flashcards' : 'Flashcard added', { type, both, deck: target });
    } catch (error) { setProblem(String(error?.message ?? error)); setSaving(false); }
  };
  // Closed by accident, what was written can be had back.
  const leave = () => {
    const { front, back } = words.current;
    const written = (front.trim() || back.trim()) && (front !== (request.front ?? '') || back !== (request.back ?? ''));
    close(written ? { type, both, front, back, deck } : null);
  };
  const label = request.label ?? request.source?.label;
  const choices = [...new Set([...decks, deck])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return <div className="flash-box" role="dialog" aria-label="New Flashcard" ref={box}
    onKeyDown={event => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
      else if (event.key === 'Escape') { event.preventDefault(); if (naming != null) setNaming(null); else leave(); }
      else if (event.key.toLowerCase() === 's' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
      event.stopPropagation(); // the page underneath keeps its own shortcuts to itself
    }}>
    <div className="flash-box-top">
      <div className="segments" role="group" aria-label="Kind of flashcard">
        <button type="button" aria-pressed={type === 'basic'} onClick={() => turn('basic')}>Basic</button>
        <button type="button" aria-pressed={type === 'cloze'} onClick={() => turn('cloze')}>Cloze</button>
      </div>
      <span className="flash-spacer" />
      {naming == null ? <select aria-label="Deck" title="Deck" value={deck} onChange={event => event.target.value === '\u0000new' ? setNaming('') : setDeck(event.target.value)}>
        {choices.map(name => <option key={name} value={name}>{name.replaceAll('/', ' / ')}</option>)}
        <option value={'\u0000new'}>New Deck…</option>
      </select> : <input autoFocus aria-label="New deck name" placeholder="New deck name" value={naming} onChange={event => setNaming(event.target.value)} />}
      <button type="button" className="flash-box-close" aria-label="Close" title="Close (Esc)" onClick={leave}>×</button>
    </div>
    {type === 'basic' ? <React.Fragment key={`basic${turned}`}>
      <FlashcardField ref={text} label="Front" hint="Question" initial={words.current.front} change={write('front')} focus select={Boolean(words.current.front)} />
      <FlashcardField label="Back" hint="Answer" initial={words.current.back} change={write('back')} />
    </React.Fragment> : <React.Fragment key={`cloze${turned}`}>
      <FlashcardField ref={text} label="Text" hint="A sentence with something to remember" initial={words.current.front} change={write('front')} cloze focus />
      {extra ? <FlashcardField label="Back extra" hint="Shown under the answer" initial={words.current.back} change={write('back')} focus /> : null}
      <div className="flash-box-tools">
          <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => text.current.hide()} title="Hide the selected words, or show them again (⇧⌘C)">Hide Word <kbd>⇧⌘C</kbd></button>
          {!extra && <button type="button" onClick={() => setExtra(true)}>+ Back extra</button>}
        </div>
    </React.Fragment>}
    {problem && <p className="flash-box-problem" role="alert">{problem}</p>}
    <div className="flash-box-end flash-box-tools">
      {type === 'basic' && <button type="button" aria-pressed={both} onClick={() => setBoth(!both)} title="Also show the back and ask for the front">Ask Both Ways</button>}
      <span className="flash-box-source" title={label}>{label ? `↗ ${label}` : ''}</span>
      <button type="button" className="flash-box-save" disabled={saving} aria-disabled={!ready} onClick={() => void save()}>Save <kbd>⌘↩</kbd></button>
    </div>
  </div>;
}
