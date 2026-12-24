// New Flashcard: one small box over whatever is being read or written. A passage goes on the back (Flashcard) or into the
// text (Cloze, ⇧⌘C); ⌘↩ saves it as its own file, linked to where it came from, and the page underneath never moves.
// Each window mounts one FlashcardBoxHost; everything else calls newFlashcard().
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cleanDeckName, parseFlashcard, PICTURE_LINE, pictureParts } from '@notebauer/core/flashcards.ts';
import { invoke } from './backend.js';
import { flowing } from './flashcard-text.js';
import { FlashcardField } from './flashcard-field.jsx';
import { CoverStage, usePicture } from './picture-covers.jsx';
import './flashcard-box.css';

let host = null;
const watchers = new Set();
const setHost = next => { host = next; for (const tell of watchers) tell(); };
export { flowing };
export const canMakeFlashcards = () => host !== null;
/** Whether this window can make flashcards (a vault is open). */
export const useCanMakeFlashcards = () => useSyncExternalStore(tell => { watchers.add(tell); return () => watchers.delete(tell); }, canMakeFlashcards);

/** Opens the box. `type` 'basic', 'cloze' or 'picture' (with `picture` { card, location } or { name, bytes }, and `covers`); `edit` a picture card's path to change it; `front`, `back`; `source` { card, title } or { href, label }, or a function read
 *  on saving; `place` remembers the deck for that source; `anchor` a rectangle to sit beside; `again` keeps the box for the next card; `returnTo` puts the cursor back. */
export function newFlashcard(request) { host?.open(request); return host !== null; }

/** Opens a picture flashcard again, to change its covers. */
export function editPictureCard(card, returnTo) {
  const { question, location } = pictureParts(card);
  return newFlashcard({ type: 'picture', edit: card.path, front: question, back: card.back, covers: card.covers, picture: { card: card.path, location }, deck: card.deck, ...(returnTo ? { returnTo } : {}) });
}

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
  if (PICTURE_LINE.exec(words)?.[0] === words) return pictureFromCard(words, entry, () => view.focus());
  host.open({ type, front: type === 'cloze' ? words : '', back: type === 'cloze' ? '' : words, place: now?.id,
    // A new note may only get its file while the box is open.
    source: () => { const card = entry(); return card?.id && !card.external ? { card: card.id, title: card.title ?? '' } : null; },
    label: now?.title,
    anchor: start && end ? { left: Math.min(start.left, end.left), right: Math.max(start.right, end.right), top: start.top, bottom: end.bottom } : null,
    returnTo: () => view.focus() });
  return true;
}

/** A picture shown in a card, given as its Markdown. */
export function pictureFromCard(markdown, entry, returnTo) {
  const match = PICTURE_LINE.exec(markdown), now = entry();
  if (!host || !match) return false;
  host.open({ type: 'picture', picture: { card: now?.id ?? 'Draft.md', location: match[1] ?? match[2] }, place: now?.id, label: now?.title, returnTo,
    source: () => { const card = entry(); return card?.id && !card.external ? { card: card.id, title: card.title ?? '' } : null; } });
  return true;
}

const PICTURES = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml';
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
  const undo = async ({ card, text, picture }) => {
    try { setNotice({ text: await invoke('undo_flashcard', { vaultKey, id: card.id, text, picture }) ? 'Flashcard removed' : 'The flashcard was changed since, so it stays.' }); }
    catch (error) { setNotice({ text: String(error?.message ?? error) }); }
  };
  return <>
    {request && <Box key={request.key} request={request} vaultKey={vaultKey}
      close={words => { setRequest(null); request.returnTo?.(); if (words) setNotice({ text: 'Flashcard not saved', reopen: { ...request, ...words } }); }}
      saved={(made, text, kept) => {
        if (request.again) setRequest({ ...request, ...kept, front: '', back: '', picture: null, covers: [], key: ++serial.current });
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
  const [picture, setPicture] = useState(request.picture ?? null);
  const [covers, setCovers] = useState(request.covers ?? []);
  const [picked, setPicked] = useState(null); // the cover being named
  const url = usePicture(picture);
  const under = useRef(null), chooser = useRef(null);
  const [, redraw] = useState(0);
  const [turned, setTurned] = useState(0); // the fields start again when the type changes
  const [extra, setExtra] = useState(Boolean(request.type !== 'basic' && request.back));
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
    // The passage goes along: a basic card's answer is a cloze card's text, and back again. A picture keeps both sides.
    if (next === 'picture') words.current = type === 'cloze' ? { front: '', back: showBlanks(front) } : { front, back };
    else if (type === 'picture' && next === 'basic') words.current = { front, back };
    else words.current = next === 'cloze' ? { front: back || front, back: '' } : { front: '', back: showBlanks(front) };
    setType(next); setExtra(next === 'picture' && Boolean(words.current.back)); setTurned(n => n + 1); setProblem('');
  };
  const hasBlank = /\{\{c\d+::[\s\S]+?\}\}/.test(words.current.front);
  const take = async file => {
    if (!file || request.edit) return;
    if (!PICTURES.includes(file.type || '-')) { setProblem('Choose a PNG, JPEG, GIF, WebP or SVG picture.'); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (type !== 'picture') turn('picture');
    setPicture({ name: file.name || `Picture.${file.type.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg')}`, bytes });
    setCovers([]); setPicked(null); setProblem('');
  };
  const pictureIn = data => [...data?.files ?? []].find(file => file.type.startsWith('image/'));
  const ready = type === 'picture' ? Boolean(picture && covers.length) : type === 'cloze' ? hasBlank : Boolean(words.current.front.trim() || words.current.back.trim());
  const save = async () => {
    if (saving) return;
    if (!ready) { setProblem(type === 'picture' ? picture ? 'Drag over what you want to hide first.' : 'Choose a picture first.' : type === 'cloze' ? 'Select a word and press ⇧⌘C to hide it.' : 'Write something first.'); text.current?.focus(); return; }
    const target = cleanDeckName(naming ?? deck) || 'Flashcards';
    setSaving(true);
    try {
      if (request.edit) {
        await invoke('edit_picture', { vaultKey, path: request.edit, front: words.current.front, back: words.current.back, covers });
        saved(null, 'Flashcard saved', {});
        return;
      }
      const source = typeof request.source === 'function' ? request.source() : request.source;
      const made = await invoke('create_flashcard', { vaultKey, card: { type: type === 'basic' && both ? 'reverse' : type, deck: target, front: words.current.front, back: words.current.back, source: source ?? null, ...(type === 'picture' ? { picture, covers } : {}) } });
      for (const place of new Set([request.place, undefined])) localStorage.setItem(deckKey(vaultKey, place), target);
      saved(made, type === 'basic' && !words.current.front.trim() ? 'Saved. It waits for a question in Flashcards' : 'Flashcard added', { type, both, deck: target });
    } catch (error) { setProblem(String(error?.message ?? error)); setSaving(false); }
  };
  // Closed by accident, what was written can be had back.
  const leave = () => {
    const { front, back } = words.current;
    const written = type === 'picture' ? covers !== (request.covers ?? covers) || !request.covers && covers.length > 0 || Boolean(picture?.bytes) || front !== (request.front ?? '') || back !== (request.back ?? '')
      : (front.trim() || back.trim()) && (front !== (request.front ?? '') || back !== (request.back ?? ''));
    close(written ? { type, both, front, back, deck, picture, covers } : null);
  };
  const label = request.label ?? request.source?.label;
  const choices = [...new Set([...decks, deck])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return <div className={`flash-box${type === 'picture' ? ' picture' : ''}`} role="dialog" aria-label={request.edit ? 'Edit Flashcard' : 'New Flashcard'} ref={box}
    onPasteCapture={event => { const file = pictureIn(event.clipboardData); if (file) { event.preventDefault(); event.stopPropagation(); void take(file); } }}
    onDragOver={event => { if ([...event.dataTransfer.types].includes('Files')) event.preventDefault(); }}
    onDrop={event => { event.stopPropagation(); if (!event.dataTransfer.files.length) return; event.preventDefault(); void take(pictureIn(event.dataTransfer) ?? event.dataTransfer.files[0]); }}
    onKeyDown={event => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
      else if (event.key === 'Escape') { event.preventDefault(); if (naming != null) setNaming(null); else leave(); }
      else if (event.key.toLowerCase() === 's' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
      event.stopPropagation(); // the page underneath keeps its own shortcuts to itself
    }}>
    <div className="flash-box-top">
      {!request.edit && <div className="segments" role="group" aria-label="Kind of flashcard">
        <button type="button" aria-pressed={type === 'basic'} onClick={() => turn('basic')}>Basic</button>
        <button type="button" aria-pressed={type === 'cloze'} onClick={() => turn('cloze')}>Cloze</button>
        <button type="button" aria-pressed={type === 'picture'} onClick={() => turn('picture')}>Picture</button>
      </div>}
      <span className="flash-spacer" />
      {request.edit ? null : naming == null ? <select aria-label="Deck" title="Deck" value={deck} onChange={event => event.target.value === '\u0000new' ? setNaming('') : setDeck(event.target.value)}>
        {choices.map(name => <option key={name} value={name}>{name.replaceAll('/', ' / ')}</option>)}
        <option value={'\u0000new'}>New Deck…</option>
      </select> : <input autoFocus aria-label="New deck name" placeholder="New deck name" value={naming} onChange={event => setNaming(event.target.value)} />}
      <button type="button" className="flash-box-close" aria-label="Close" title="Close (Esc)" onClick={leave}>×</button>
    </div>
    {type === 'picture' ? <React.Fragment key={`picture${turned}`}>
      {!picture ? <button type="button" className="flash-choose" autoFocus onClick={() => chooser.current.click()}>Choose a picture{box.current?.closest('.m-app') ? '' : ', or paste or drop one'}</button>
        : url === null ? <p className="flash-box-problem">The picture isn’t in the vault any more.</p>
        : url && <>
          <CoverStage url={url} covers={covers} change={next => { setCovers(next); setProblem(''); }} picked={picked} pick={setPicked}
            drawn={pointer => { if (pointer !== 'touch') setTimeout(() => under.current?.focus({ preventScroll: true }), 0); }} />
          <div className="flash-under">
            {picked == null || !covers[picked] ? <span>{covers.length ? `${covers.length} hidden. Click one to name or move it.` : 'Drag over each thing you want to remember.'}</span> : <>
              <input ref={under} aria-label="What is under it" placeholder="What is it? (optional)" value={covers[picked].label}
                onChange={event => setCovers(covers.map((cover, i) => i === picked ? { ...cover, label: event.target.value } : cover))}
                onKeyDown={event => { if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) { event.preventDefault(); setPicked(null); } }} />
              <button type="button" onClick={() => { setCovers(covers.filter((_cover, i) => i !== picked)); setPicked(null); }}>Remove</button></>}
          </div>
        </>}
      <input ref={chooser} type="file" accept={PICTURES} hidden onChange={event => { void take(event.target.files[0]); event.target.value = ''; }} />
      {picture && <FlashcardField ref={text} label="Question" hint="Question (optional)" initial={words.current.front} change={write('front')} />}
      {picture && extra && <FlashcardField label="Back extra" hint="Shown under the answer" initial={words.current.back} change={write('back')} />}
    </React.Fragment> : type === 'basic' ? <React.Fragment key={`basic${turned}`}>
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
      {type === 'picture' && picture && !extra && <button type="button" onClick={() => setExtra(true)}>+ Back extra</button>}
      <span className="flash-box-source" title={label}>{label ? `↗ ${label}` : ''}</span>
      <button type="button" className="flash-box-save" disabled={saving} aria-disabled={!ready} onClick={() => void save()}>Save <kbd>⌘↩</kbd></button>
    </div>
  </div>;
}
