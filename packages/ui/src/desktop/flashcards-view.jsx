// Flashcards: decks, a study session (Anki's: show the question, reveal, rate Again/Hard/Good/
// Easy, scheduled with FSRS), a home page with the stats, importing and printing. Cards are ordinary vault cards, written in the editor; see
// core/flashcards.ts for the format. Answers are saved to .notebauer/flashcards.json as you go.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Glyph } from './icons.jsx';
import {
  addDeck, allowMoreToday, answer as recordAnswer, cleanDeckName, compareTyped, deckCounts, deckInside, deckRenameProblem, deckTree, DRAWN_BLANKS, drawnCovers, flashcardStats, folderDeck, hardest,
  isPaused, isStuck, itemSides, keyOf, needsQuestion, newLeftToday, newSchedule, paramsOf, pauseCards, planDeckRename, previewIntervals, removeEmptyDeck, renamedDeck, reviewItems, startOfTomorrow, startOver, studyQueue, typedAnswer,
} from '@notebauer/core/flashcards.ts';
import { MIN_REVIEWS } from '@notebauer/core/fsrs-optimizer.ts';
import { invoke, listen } from './backend.js';
import { readAnkiText } from '@notebauer/core/anki-import.ts';
import { CardFace, OpenLink } from './card-face.jsx';
import { editPictureCard, newFlashcard } from './flashcard-box.jsx';
import ImportCards from './flashcard-import.jsx';
import { BUTTON, rumble, useController, useGamepadButtons } from './gamepad.js';

const RATINGS = [[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']];
const TYPES = [['basic', 'Basic'], ['reverse', 'Basic and reversed'], ['typed', 'Type the answer'], ['cloze', 'Cloze'], ['picture', 'Picture']];
const LEARN_AHEAD = 20 * 60_000;
const GLYPHS = { 1: '□', 2: '△', 3: '✕', 4: '○' }; // Sony face buttons for Again, Hard, Good, Easy
const RETRAIN_AFTER = 400; // reviews since the last training before it trains again by itself
const inDeck = (cardDeck, deck) => deck == null || cardDeck === deck || cardDeck.startsWith(`${deck}/`);

/** Trains FSRS on the review log in a worker; resolves with { data, report }. */
function trainInWorker(data) {
  return new Promise((resolve, reject) => {
    let worker;
    try { worker = new Worker(new URL('./fsrs-worker.js', import.meta.url), { type: 'module' }); }
    catch (error) { reject(error); return; }
    worker.onmessage = event => { worker.terminate(); event.data.ok ? resolve(event.data) : reject(new Error(event.data.error)); };
    worker.onerror = event => { worker.terminate(); reject(new Error(event.message || 'Training failed.')); };
    worker.postMessage({ data: { log: data.log, trained: data.trained }, now: Date.now() });
  });
}

// Where each vault's Flashcards was left: going to a card and back returns to the same screen, session and question.
const places = new Map();

/** A ⋯ menu; `up` opens it above the button. */
function MoreMenu({ items, disabled, up, title = 'More' }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = event => { if (!box.current?.contains(event.target)) setOpen(false); };
    const key = event => { if (event.key === 'Escape') { event.preventDefault(); setOpen(false); } };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  return <span className="flash-anki" ref={box}>
    <button type="button" className="flash-quiet flash-deck-more" aria-label="More" aria-haspopup="menu" aria-expanded={open} disabled={disabled}
      onClick={() => setOpen(value => !value)} title={title}>⋯</button>
    {open && <div className={`flash-deck-menu${up ? ' up' : ''}`} role="menu">
      {items.map(([name, run]) => <button key={name} type="button" role="menuitem" onClick={() => { setOpen(false); run(); }}>{name}</button>)}
    </div>}
  </span>;
}

/** `side` is the side pane's element: the decks go there, and this area is for studying. Without one (closed, or on a phone) the decks have a screen here. `files` moves and renames through the library, so links and open cards follow; `offer` is an import another part of the app has ready (Make Flashcards from This Card). */
export default function FlashcardsView({ vaultKey, close, openCard, openLink, busy, ankiTools, runTool, files, offer, tookOffer, leading, side = null }) {
  const place = places.get(vaultKey);
  const [snapshot, setSnapshot] = useState(null);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState(place?.mode ?? (leading === undefined ? 'home' : 'decks')); // home | decks | browse | waiting | study | import (phones start at the decks)
  const [source, setSource] = useState(null); // the file being imported
  const [pairing, setPairing] = useState(false);
  const [training, setTraining] = useState(null); // null | 'running' | { report } | { error }
  const controller = useController();
  const [deck, setDeck] = useState(place?.deck ?? null); // the deck being studied (null: all)
  const [only, setOnly] = useState(place?.only ?? null); // { name, paths }: just the cards a search found
  const [now, setNow] = useState(() => Date.now());
  const saving = useRef(Promise.resolve());
  const pending = useRef([]); // changes not yet in the review file
  const latest = useRef(null);
  const put = useCallback(next => { latest.current = next; setSnapshot(next); }, []);

  const session = useRef(place?.session.current ?? {}); // the study session: its question, what was typed, what Undo can undo
  useEffect(() => { places.set(vaultKey, { mode: mode === 'import' ? 'decks' : mode, deck, only, session }); }, [vaultKey, mode, deck, only]);

  const load = useCallback(async () => {
    await saving.current;
    const before = latest.current;
    try {
      const fresh = await invoke('flashcards_snapshot', { vaultKey });
      // An answer given while this was being read is newer than what was read: keep it, and take only the cards.
      const current = latest.current;
      const next = current && before && current.data !== before.data ? { ...current, cards: fresh.cards, folders: fresh.folders }
        : { ...fresh, data: pending.current.reduce((data, change) => change(data), fresh.data) };
      put(next);
      setProblem('');
    } catch (error) { setProblem(`Couldn’t read the flashcards: ${error?.message ?? error}`); }
  }, [vaultKey, put]);
  useEffect(() => { void load(); }, [load]);
  // Cards written elsewhere (the editor beside, another window or device) show up at once, also while studying:
  // the question on screen stays, with its new words.
  useEffect(() => {
    let timer = null;
    let stop = null;
    let disposed = false;
    listen('vault-changed', () => { clearTimeout(timer); timer = setTimeout(() => void load(), 400); })
      .then(off => { if (disposed) off(); else stop = off; }, () => {});
    return () => { disposed = true; clearTimeout(timer); stop?.(); };
  }, [load]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);

  const cardsByPath = useMemo(() => new Map((snapshot?.cards ?? []).map(card => [card.path, card])), [snapshot]);
  const items = useMemo(() => (snapshot?.cards ?? []).flatMap(reviewItems), [snapshot]);
  const waiting = useMemo(() => (snapshot?.cards ?? []).filter(needsQuestion), [snapshot]);
  const counts = useMemo(() => snapshot ? deckCounts(items, snapshot.data, now) : [], [items, snapshot, now]);

  // One write at a time, each with every answer given so far. If the file changed elsewhere, those answers are given again
  // on the fresh copy; if it can't be written at all they wait, and go with the next one.
  const save = useCallback(() => {
    saving.current = saving.current.then(async () => {
      const batch = pending.current.splice(0);
      if (!batch.length) return;
      try {
        const { revision, data } = latest.current;
        const written = await invoke('write_flashcards', { vaultKey, revision, data }).catch(() => null);
        if (written !== null) { put({ ...latest.current, revision: written }); setProblem(''); return; }
        for (let attempt = 0; ; attempt++) {
          const fresh = await invoke('flashcards_snapshot', { vaultKey });
          const merged = batch.reduce((value, change) => change(value), fresh.data);
          try {
            const again = await invoke('write_flashcards', { vaultKey, revision: fresh.revision, data: merged });
            put({ ...fresh, data: pending.current.reduce((value, change) => change(value), merged), revision: again });
            setProblem('');
            return;
          } catch (error) { if (attempt >= 3) throw error; }
        }
      } catch (error) {
        pending.current.unshift(...batch);
        setProblem(`Your answers aren’t saved yet; the next one tries again. ${error?.message ?? error}`);
      }
    });
  }, [vaultKey, put]);

  // The new data is worked out now, not in a state updater: React may run updaters after the save starts,
  // which once saved the data from before the change.
  const update = useCallback((change) => {
    const base = latest.current;
    if (!base) return;
    put({ ...base, data: change(base.data) });
    pending.current.push(change);
    save();
  }, [save, put]);

  const study = (which, chosen = null) => { setNotice(''); setOnly(chosen); session.current = {}; setDeck(which); setNow(Date.now()); setMode('study'); };
  const finish = () => { session.current = {}; setMode('decks'); setNow(Date.now()); };
  const browse = which => { setDeck(which); setMode('browse'); };
  // With the decks at the side there is always a deck here: the one chosen, or all of them.
  const here = deck !== null && counts.some(row => inDeck(row.deck, deck)) ? deck : null;
  const showing = side && mode === 'decks' ? 'study' : mode === 'home' && snapshot && !counts.length ? 'decks' : mode;
  const pickDeck = which => {
    if (showing === 'browse') browse(which);
    else if (showing !== 'study' || which !== here || only) study(which);
    view.current?.focus({ preventScroll: true });
  };

  const newLeft = snapshot ? newLeftToday(snapshot.data, now) : 0;
  /** A controller's Options button: on to the next deck with something to study. */
  const nextDeck = () => {
    const waitingDecks = [null, ...deckTree(counts, newLeft).filter(row => row.fresh + row.learning + row.due).map(row => row.deck)];
    study(waitingDecks[(waitingDecks.indexOf(here) + 1) % waitingDecks.length]);
  };

  /** Puts cards in decks: one filed by its folder moves there; one filed by a `deck:` line has that line changed. */
  const refile = useCallback(async moves => {
    const named = moves.filter(({ card }) => card.named), byFolder = new Map();
    for (const { card, deck: target } of moves) if (!card.named && folderDeck(card.path) !== target) byFolder.set(target, [...(byFolder.get(target) ?? []), card.path]);
    let ok = true;
    if (named.length) {
      const { skipped } = await invoke('move_flashcards', { vaultKey, moves: named.map(({ card, deck: target }) => ({ path: card.path, deck: target })) });
      if (skipped?.length) { ok = false; setProblem(`${skipped.length} ${skipped.length === 1 ? 'card' : 'cards'} changed on disk and stayed put: ${skipped.join(', ')}`); }
    }
    for (const [target, paths] of byFolder) {
      await invoke('make_deck', { vaultKey, deck: target });
      if (!(await files.moveCards(paths, target === 'Default' ? '' : target))) { ok = false; break; }
    }
    return ok;
  }, [vaultKey, files]);

  // A deck is a folder: renaming, nesting and merging decks renames and moves folders, with links following.
  const renameDeck = useCallback(async (from, to) => {
    const problem = deckRenameProblem(from, to);
    if (problem) { setProblem(problem); return false; }
    const target = cleanDeckName(to);
    const current = latest.current;
    if (!current || target === from) return true;
    const inside = path => path.startsWith(`${from}/`);
    const known = new Set([...current.folders, ...deckTree(deckCounts(current.cards.flatMap(reviewItems), current.data, Date.now())).map(row => row.deck)]);
    const merging = known.has(target);
    if (merging && !window.confirm(`“${target}” already exists. Put the cards of “${from}” into it?`)) return false;
    const folder = current.folders.includes(from);
    const others = folder && !merging ? files.cardsIn(from).length - current.cards.filter(card => inside(card.path)).length : 0;
    if (others > 0 && !window.confirm(`The folder “${from}” also holds ${others} other ${others === 1 ? 'card' : 'cards'}. Rename the folder for all of them? Links are updated.`)) return false;
    const { moves } = planDeckRename(current.cards, current.data, from, target);
    const cards = new Map(current.cards.map(card => [card.path, card]));
    const plan = moves.map(move => ({ card: cards.get(move.path), deck: move.deck }));
    try {
      // Moving the folder takes the cards in it along; only the ones filed by name are left to edit.
      let ok = await refile(merging || !folder ? plan : plan.filter(({ card }) => card.named));
      if (ok && folder && !merging) {
        const parent = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        const leaf = path => path.slice(path.lastIndexOf('/') + 1);
        let at = from;
        if (parent(target) !== parent(from)) {
          if (parent(target)) await invoke('make_deck', { vaultKey, deck: parent(target) });
          ok = Boolean(await files.moveFolder(from, parent(target)));
          at = parent(target) ? `${parent(target)}/${leaf(from)}` : leaf(from);
        }
        if (ok && leaf(at) !== leaf(target)) ok = Boolean(await files.renameFolder(at, leaf(target)));
      }
      if (ok) {
        update(data => planDeckRename([], data, from, target).data);
        if (merging && folder) await invoke('trash_deck', { vaultKey, deck: from });
        if (deck === from || deck?.startsWith(`${from}/`)) setDeck(renamedDeck(deck, from, target));
      }
      await saving.current;
      await load();
      return ok;
    } catch (error) { setProblem(`Couldn’t rename the deck: ${error?.message ?? error}`); await load(); return false; }
  }, [vaultKey, update, load, deck, files, refile]);
  const moveCards = useCallback(async (paths, to) => {
    const target = cleanDeckName(to);
    if (!target || !paths.length) return;
    const chosen = new Set(paths);
    try { await refile(latest.current.cards.filter(card => chosen.has(card.path)).map(card => ({ card, deck: target }))); }
    catch (error) { setProblem(`Couldn’t move the cards: ${error?.message ?? error}`); }
    await load();
  }, [refile, load]);
  const newDeck = async name => {
    try { await invoke('make_deck', { vaultKey, deck: name }); update(data => addDeck(data, name)); await saving.current; await load(); }
    catch (error) { setProblem(`Couldn’t make the deck: ${error?.message ?? error}`); }
  };
  const deleteDeck = async name => {
    const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
    try {
      const { going, staying } = await invoke('deck_contents', { vaultKey, deck: name });
      if (going.length || staying) {
        const stay = staying ? ` ${many(staying, 'note')} with questions in ${staying === 1 ? 'it stays' : 'them stay'} where ${staying === 1 ? 'it is' : 'they are'}, so the deck stays too.` : '';
        if (!going.length) { setProblem(`“${name}” only holds your own notes, and deleting a deck never deletes those. Move them to another folder first.`); return; }
        if (!window.confirm(`Move ${staying ? `the ${many(going.length, 'flashcard')} in “${name}”` : `“${name}” and its ${many(going.length, 'flashcard')}`} to the Trash?${stay} You can put them back from the Trash.`)) return;
        const gone = new Set((await invoke('delete_deck', { vaultKey, deck: name, cards: going })).trashed);
        // Off the screen at once; reading a large vault again takes a moment.
        put({ ...latest.current, cards: latest.current.cards.filter(card => !gone.has(card.path)) });
      } else await invoke('trash_deck', { vaultKey, deck: name });
      if (!staying) update(data => removeEmptyDeck(data, name));
      if (deck === name || deck?.startsWith(`${name}/`)) setDeck(null);
      await saving.current;
      await load();
    } catch (error) { await load(); setProblem(`Couldn’t delete the deck: ${error?.message ?? error}`); }
  };
  // A picture card opens in the box it was made in; the rest open as cards.
  const openFlashcard = path => {
    const card = cardsByPath.get(path);
    if (card?.type === 'picture') editPictureCard(card, () => view.current?.focus({ preventScroll: true })); else openCard(path);
  };
  // The same small box as everywhere else, over the decks; it stays for the next card until it is closed.
  const add = which => { setNotice(''); newFlashcard({ type: 'basic', deck: which ?? undefined, again: true, returnTo: () => view.current?.focus({ preventScroll: true }) }); };
  // ⇧⌘N: a new flashcard in the deck on show. A card already being written is left alone.
  useEffect(() => {
    const listener = event => { event.preventDefault(); if (!document.querySelector('.flash-box')) add(here); };
    window.addEventListener('notebauer-new-flashcard', listener);
    return () => window.removeEventListener('notebauer-new-flashcard', listener);
  });
  const deleteCards = async paths => {
    const one = paths.length === 1;
    if (!window.confirm(`Move ${one ? 'this flashcard' : `these ${paths.length} flashcards`} to the Trash? You can put ${one ? 'it' : 'them'} back from the Trash.`)) return false;
    try {
      const { trashed, staying } = await invoke('trash_flashcards', { vaultKey, paths });
      const gone = new Set(trashed);
      put({ ...latest.current, cards: latest.current.cards.filter(card => !gone.has(card.path)) });
      if (staying) setNotice(`${staying === 1 ? 'One is a note' : `${staying} are notes`} with questions in ${staying === 1 ? 'it, so it stays' : 'them, so they stay'}. Set ${staying === 1 ? 'it' : 'them'} aside to stop being asked.`);
      return trashed.length > 0;
    } catch (error) { setProblem(`Couldn’t delete: ${error?.message ?? error}`); await load(); return false; }
  };

  const importFile = async () => {
    setNotice(''); setProblem('');
    try {
      const file = await invoke('open_anki_file', { vaultKey });
      if (!file) return;
      const { notes, rows } = file.text === undefined ? file : readAnkiText(file.text, file.name);
      setSource({ ...file, text: undefined, notes, rows: notes ? null : rows });
      setMode('import');
    } catch (error) { setProblem(String(error?.message ?? error)); }
  };
  useEffect(() => {
    if (!offer) return;
    void invoke('known_flashcards', { vaultKey }).then(known => { setSource({ ...offer, known }); setMode('import'); }, error => setProblem(String(error?.message ?? error)));
    tookOffer();
  }, [offer]); // eslint-disable-line react-hooks/exhaustive-deps
  const [canImport, setCanImport] = useState(false);
  useEffect(() => { void Promise.resolve(invoke('anki_available')).then(setCanImport, () => {}); }, []);

  const train = useCallback(async () => {
    const data = latest.current?.data;
    if (!data) return;
    setTraining('running');
    try {
      const result = await trainInWorker(data);
      update(current => ({ ...current, trained: result.data.trained }));
      localStorage.setItem(`fsrs-checked:${vaultKey}`, JSON.stringify({ at: Date.now(), log: data.log.length }));
      setTraining({ report: result.report });
    } catch (error) { setTraining({ error: String(error?.message ?? error) }); }
  }, [update, vaultKey]);
  // Trains again by itself once enough new reviews have come in (Anki asks you to; this just does it).
  useEffect(() => {
    const data = snapshot?.data;
    if (!data || training === 'running' || data.log.length < MIN_REVIEWS) return;
    let checked = { log: 0 };
    try { checked = JSON.parse(localStorage.getItem(`fsrs-checked:${vaultKey}`) ?? '{"log":0}'); } catch { /* retrain */ }
    if (data.log.length - (checked.log ?? 0) >= RETRAIN_AFTER || (data.log.length < checked.log)) void train();
  }, [snapshot?.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  // The keyboard belongs to the screen on show: Space answers and the arrows choose, whatever button opened it.
  const view = useRef(null);
  useEffect(() => { if (snapshot && !view.current?.contains(document.activeElement)) view.current?.focus({ preventScroll: true }); }, [mode, Boolean(snapshot)]); // eslint-disable-line react-hooks/exhaustive-deps
  const tab = (key, name, open) => <button type="button" className="flash-quiet" onClick={open} disabled={!snapshot} aria-pressed={showing === key}>{name}</button>;
  const decks = where => <Decks side={where} active={showing === 'home' ? undefined : here} pick={pickDeck} waiting={waiting.length} showWaiting={() => { setDeck(null); setMode('waiting'); }} counts={counts} newLeft={newLeft} study={study} browse={browse} add={add} vaultKey={vaultKey} setProblem={setProblem}
    importFile={canImport ? () => void importFile() : null} blocked={pairing}
    cards={snapshot.cards} newDeck={name => void newDeck(name)} renameDeck={renameDeck} deleteDeck={name => void deleteDeck(name)} />;
  return <OpenLink.Provider value={openLink ?? null}><section className="flash-view" aria-label="Flashcards" ref={view} tabIndex={-1}>
    <header className="flash-bar">
      {leading}
      {tab('home', 'Home', () => { setNow(Date.now()); setMode('home'); })}
      {side ? tab('study', 'Study', () => setMode('study')) : tab('decks', 'Decks', finish)}
      {tab('browse', 'Browse', () => browse(side ? here : null))}
      <span className="flash-spacer" />
      <button type="button" className={`flash-quiet flash-pad${controller ? ' on' : ''}`} onClick={() => setPairing(true)}
        title={controller ? `${controller} connected` : 'Connect a controller'} aria-label={controller ? `${controller} connected` : 'Connect a controller'}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 3.6l.9 4.6a2.6 2.6 0 0 1-4.5 2.2L15.2 15H8.8l-2.1 2.4a2.6 2.6 0 0 1-4.5-2.2l.9-4.6A4.5 4.5 0 0 1 7.5 7Z" />
          <path d="M8 9.8v3M6.5 11.3h3" /><circle cx="15.6" cy="10.6" r=".5" fill="currentColor" /><circle cx="17.2" cy="12.2" r=".5" fill="currentColor" />
        </svg></button>
      <MoreMenu title="Import, export and more" disabled={busy || !snapshot || mode === 'import'} items={[
        ...(canImport ? [['Import from Anki or CSV…', () => void importFile()]] : []),
        ...(ankiTools ?? []).map(tool => [tool.name, () => runTool(tool.id)]),
      ]} />
      {leading === undefined && <button type="button" className="flash-done" onClick={close} title="Back to writing">Done</button>}
    </header>
    {(problem || notice) && <p className={`flash-problem${problem ? '' : ' good'}`} role="status">{problem || notice}<button type="button" onClick={() => { setProblem(''); setNotice(''); }} aria-label="Dismiss">×</button></p>}
    {!snapshot ? <div className="flash-empty">{problem ? '' : 'Loading…'}</div>
      : showing === 'study' && !(side && !counts.length) ? <Study key={`${(side ? here : deck) ?? ':all'}${only?.name ?? ''}`} deck={side ? here : deck} only={only} whole={side ? () => study(here) : null} next={side ? nextDeck : null} items={items} deleteCard={path => deleteCards([path])} cardsByPath={cardsByPath} data={snapshot.data} session={session}
          update={update} openCard={openFlashcard} finish={finish} add={add} />
      : mode === 'import' && source ? <ImportCards key={source.id ?? source.name} vaultKey={vaultKey} source={source} folders={snapshot.folders}
          cancel={() => { setSource(null); setMode('decks'); }}
          done={(message, failed) => { setSource(null); setMode('decks'); void load().then(() => (failed ? setProblem : setNotice)(message)); }} />
      : showing === 'home' ? <Home items={items} data={snapshot.data} now={now} cardsByPath={cardsByPath} study={study} openCard={openFlashcard} blocked={pairing} training={training} train={() => void train()}
          setNewPerDay={value => update(data => ({ ...data, newPerDay: value }))}
          setRetention={value => update(data => ({ ...data, retention: value }))} />
      : mode === 'waiting' ? <Questions cards={waiting} openCard={openCard} back={() => setMode('decks')} beside={Boolean(side)}
          write={async (path, question) => { await invoke('write_question', { vaultKey, path, question }); await load(); }} remove={path => void deleteCards([path])} />
      : mode === 'browse' ? <Browse deck={deck} cards={snapshot.cards} data={snapshot.data} now={now} openCard={openFlashcard}
          decks={deckTree(counts).map(row => row.deck)} moveCards={moveCards} deleteCards={deleteCards}
          pause={(keys, until) => update(data => pauseCards(data, keys, until))} startOver={keys => update(data => startOver(data, keys))}
          study={found => study(deck, found)} add={() => add(deck)} back={() => setMode('decks')} beside={Boolean(side)} />
      : decks(null)}
    {side && snapshot && createPortal(decks(side), side)}
    {pairing && <Pairing name={controller} close={() => setPairing(false)} />}
  </section></OpenLink.Provider>;
}

function Decks({ side, active, pick, waiting, showWaiting, counts, newLeft, study, browse, add, importFile, blocked, vaultKey, cards, setProblem, newDeck, renameDeck, deleteDeck }) {
  const [printing, setPrinting] = useState(null);
  const [naming, setNaming] = useState(null); // { parent, text }: a new deck being named (parent null: top level)
  const [renaming, setRenaming] = useState(null); // { deck, text }
  const [menu, setMenu] = useState(null); // the deck whose ⋯ menu is open
  const [menuAt, setMenuAt] = useState(null); // in the side pane the menu floats over what is beside it
  const openMenu = (deck, x, y) => { setMenuAt({ position: 'fixed', right: 'auto', left: Math.min(x, innerWidth - 230), top: Math.max(8, Math.min(y, innerHeight - 280)) }); setMenu(deck); };
  const [dragging, setDragging] = useState(null);
  const [dropOn, setDropOn] = useState(null); // a deck, or '' for the top level
  const [collapsed, setCollapsed] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('flash-collapsed') ?? '[]')); } catch { return new Set(); } });
  const tree = useMemo(() => deckTree(counts, newLeft), [counts, newLeft]);
  const hidden = deck => { for (let parent = deck.includes('/') ? deck.slice(0, deck.lastIndexOf('/')) : null; parent; parent = parent.includes('/') ? parent.slice(0, parent.lastIndexOf('/')) : null) if (collapsed.has(parent)) return true; return false; };
  const rows = tree.filter(row => !hidden(row.deck));
  const [selected, setSelected] = useState(0);
  const editing = naming != null || renaming != null;
  const toggle = deck => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(deck)) next.delete(deck); else next.add(deck);
    localStorage.setItem('flash-collapsed', JSON.stringify([...next]));
    return next;
  });
  useGamepadButtons(button => {
    if (!rows.length) { return; }
    if (button === BUTTON.down) setSelected(i => Math.min(rows.length - 1, i + 1));
    else if (button === BUTTON.up) setSelected(i => Math.max(0, i - 1));
    else if (button === BUTTON.cross) study(rows[Math.min(selected, rows.length - 1)].deck);
    else if (button === BUTTON.triangle) browse(rows[Math.min(selected, rows.length - 1)].deck);
    else if (button === BUTTON.options && rows.length > 1) study(null);
  }, !editing && !side);
  // The arrow keys choose a deck, Return studies it, → and ← open and close one that has others inside.
  useEffect(() => {
    const keys = event => {
      if (side || event.defaultPrevented || editing || menu || blocked || event.metaKey || event.ctrlKey || event.altKey || !rows.length) return;
      if (event.target !== document.body && !event.target?.closest?.('.flash-view') || event.target?.closest?.('input, textarea, select, [role="menu"]')) return;
      const row = rows[Math.min(selected, rows.length - 1)];
      const button = event.target?.closest?.('button');
      if (event.key === 'ArrowDown') setSelected(Math.min(rows.length - 1, selected + 1));
      else if (event.key === 'ArrowUp') setSelected(Math.max(0, selected - 1));
      else if (event.key === 'Enter' && !button) study(row.deck);
      else if (event.key === 'ArrowRight' && row.children && collapsed.has(row.deck)) toggle(row.deck);
      else if (event.key === 'ArrowLeft' && row.children && !collapsed.has(row.deck)) toggle(row.deck);
      else return;
      if (button) button.blur();
      event.preventDefault();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });
  useEffect(() => {
    if (!menu) return undefined;
    const close = event => { if (!event.target.closest?.('.flash-deck-menu, .flash-deck-more')) setMenu(null); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);
  const create = event => {
    event.preventDefault();
    const name = cleanDeckName(naming?.text ?? '');
    if (name) {
      const full = naming.parent ? `${naming.parent}/${name}` : name;
      newDeck(full);
      if (naming.parent && collapsed.has(naming.parent)) toggle(naming.parent);
    }
    setNaming(null);
  };
  const commitRename = event => {
    event?.preventDefault();
    if (!renaming) return;
    const { deck, text } = renaming;
    const parent = deck.includes('/') ? deck.slice(0, deck.lastIndexOf('/')) : null;
    const name = cleanDeckName(text);
    setRenaming(null);
    if (!name || name === deck.slice(deck.lastIndexOf('/') + 1)) return;
    void renameDeck(deck, parent ? `${parent}/${name}` : name);
  };
  const moveInto = (deck, parent) => {
    if (parent === deck || (parent && parent.startsWith(`${deck}/`))) return;
    const target = deckInside(deck, parent || null);
    if (target !== deck) void renameDeck(deck, target);
  };
  const nameForm = parent => <form className="flash-new-deck" onSubmit={create}>
    {parent && <span className="flash-deck-prefix">{parent} /</span>}
    <input autoFocus value={naming.text} onChange={event => setNaming({ ...naming, text: event.target.value })}
      placeholder={parent ? 'Subdeck name' : 'Deck name'} onKeyDown={event => { if (event.key === 'Escape') setNaming(null); }}
      aria-label={parent ? `New subdeck of ${parent}` : 'New deck name'} />
    <button type="submit" className="flash-primary small" disabled={!cleanDeckName(naming.text)}>Create</button>
    <button type="button" className="flash-quiet" onClick={() => setNaming(null)}>Cancel</button>
  </form>;
  const total = counts.reduce((sum, row) => ({ fresh: sum.fresh + row.fresh, learning: sum.learning + row.learning, due: sum.due + row.due }), { fresh: 0, learning: 0, due: 0 });
  total.fresh = Math.min(total.fresh, newLeft);
  const print = async row => {
    setPrinting(row.deck);
    try { await invoke('print_flashcards', { vaultKey, paths: cards.filter(card => inDeck(card.deck, row.deck)).map(card => card.path) }); }
    catch (error) { setProblem(`Couldn’t print the deck: ${error?.message ?? error}`); }
    finally { setPrinting(null); }
  };
  const waitingLine = waiting > 0 && <button type="button" className="flash-quiet flash-waiting" onClick={showWaiting}>{waiting} {waiting === 1 ? 'flashcard needs' : 'flashcards need'} a question ›</button>;
  if (!counts.length && !side) return <div className="flash-start">
    <h2>Your first flashcard</h2>
    <p>Select a passage in anything you read or write and choose Flashcard (⇧⌘A), or Cloze (⇧⌘C) to hide words in it.
      Your notes stay as they are; each flashcard links back to where it came from.</p>
    {waitingLine}
    <div className="flash-actions"><button type="button" className="flash-primary" onClick={() => add(null)}>Write a Card</button>
      {importFile && <button type="button" className="flash-quiet" onClick={importFile}>Import from Anki…</button>}
      {naming && !naming.parent ? nameForm(null) : <button type="button" className="flash-quiet" onClick={() => setNaming({ parent: null, text: '' })}>+ New Deck</button>}</div>
  </div>;
  const dragProps = deck => ({
    onDragOver: event => { if (!dragging || dragging === deck || deck.startsWith(`${dragging}/`)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropOn(deck); },
    onDragLeave: () => setDropOn(on => on === deck ? null : on),
    onDrop: event => { event.preventDefault(); const from = dragging; setDragging(null); setDropOn(null); if (from) moveInto(from, deck); },
  });
  const listKeys = event => { // up and down through the decks at the side; Return studies the one with the focus
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' || !event.target.matches('.flash-deck-name')) return;
    const names = [...event.currentTarget.querySelectorAll('.flash-deck-name')];
    names[names.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
    event.preventDefault();
  };
  return <div className="flash-decks" onScroll={side ? () => setMenu(null) : undefined} onKeyDown={side ? listKeys : undefined}>
    {side && <div className="chrome-list-header"><h2 className="chrome-list-title">Decks</h2>
      <button type="button" className="chrome-icon-button" title="New Deck" aria-label="New Deck" onClick={() => setNaming({ parent: null, text: '' })}><Glyph name="plus" size={18} className="chrome-icon" /></button></div>}
    {(!side || naming && !naming.parent) && <div className="flash-deck-bar">
      {naming && !naming.parent ? nameForm(null)
        : <button type="button" className="flash-quiet flash-new-deck-button" onClick={() => setNaming({ parent: null, text: '' })} title="A deck is a folder in your vault">+ New Deck</button>}
      {!side && waitingLine}
    </div>}
    {counts.length > 0 && <table>
      <thead><tr><th>Deck</th><th title="New cards waiting">New</th><th title="Being learned today">{side ? 'Learn' : 'Learning'}</th><th title="Reviews due today">Due</th><th /></tr></thead>
      <tbody>
        {side && <tr className={active === null ? 'selected' : undefined} onClick={() => pick(null)}>
          <td><span className="flash-disclosure" /><button type="button" className="flash-deck-name" aria-current={active === null || undefined} onClick={event => { event.stopPropagation(); pick(null); }}>All Decks</button></td>
          {[['new', total.fresh], ['learning', total.learning], ['due', total.due]].map(([kind, n]) => <td key={kind} className={`flash-${kind}${n ? '' : ' flash-zero'}`}>{n}</td>)}<td />
        </tr>}
        {rows.flatMap((row, index) => {
          const own = row.deck;
          const isDefault = own === 'Default';
          const line = <tr key={own} className={[(side ? own === active : index === selected) && 'selected', dropOn === own && 'drop-target', dragging === own && 'dragging'].filter(Boolean).join(' ') || undefined}
            onMouseEnter={() => setSelected(index)} onClick={side ? () => pick(own) : undefined}
            onContextMenu={side ? event => { event.preventDefault(); openMenu(own, event.clientX, event.clientY); } : undefined} draggable={!isDefault && renaming?.deck !== own}
            onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', own); setDragging(own); }}
            onDragEnd={() => { setDragging(null); setDropOn(null); }} {...dragProps(own)}>
            <td style={{ paddingLeft: `${side ? 4 + row.depth * 14 : 10 + row.depth * 22}px` }}>
              {row.children ? <button type="button" className="flash-disclosure" aria-expanded={!collapsed.has(own)} onClick={event => { event.stopPropagation(); toggle(own); }}
                title={collapsed.has(own) ? 'Show subdecks' : 'Hide subdecks'}>{collapsed.has(own) ? '▸' : '▾'}</button> : <span className="flash-disclosure" />}
              {renaming?.deck === own
                ? <form className="flash-rename" onSubmit={commitRename}>
                    <input autoFocus value={renaming.text} onChange={event => setRenaming({ ...renaming, text: event.target.value })}
                      onFocus={event => event.target.select()} onBlur={() => commitRename()} aria-label={`Rename ${own}`}
                      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setRenaming(null); } }} />
                  </form>
                : <button type="button" className="flash-deck-name" aria-current={side && own === active || undefined} onClick={event => { event.stopPropagation(); if (side) pick(own); else browse(own); }}
                    onDoubleClick={event => { event.preventDefault(); if (!isDefault) setRenaming({ deck: own, text: row.name }); }}
                    title={side ? `${row.deck} · ${row.cards.toLocaleString()} ${row.cards === 1 ? 'card' : 'cards'}` : isDefault ? 'See the cards in this deck' : 'See the cards · double-click to rename'}>{row.name}</button>}
              {!side && <small>{row.cards.toLocaleString()} {row.cards === 1 ? 'card' : 'cards'}</small>}
            </td>
            {[['new', row.fresh], ['learning', row.learning], ['due', row.due]].map(([kind, n]) => <td key={kind} className={`flash-${kind}${n ? '' : ' flash-zero'}`}>{n}</td>)}
            <td className="flash-row-actions" onClick={event => event.stopPropagation()}>
              {!side && <button type="button" className={row.fresh + row.learning + row.due ? 'flash-primary small flash-study-deck' : 'flash-quiet'} onClick={() => study(own)}>Study</button>}
              <span className="flash-deck-more-wrap">
                <button type="button" className="flash-quiet flash-deck-more" aria-label={`More for ${own}`} aria-expanded={menu === own}
                  onClick={event => { if (menu === own) setMenu(null); else if (side) { const box = event.currentTarget.getBoundingClientRect(); openMenu(own, box.left, box.bottom + 4); } else setMenu(own); }}>⋯</button>
                {menu === own && <div className="flash-deck-menu" role="menu" style={side ? menuAt : undefined}>
                  {side && <button type="button" role="menuitem" onClick={() => { setMenu(null); browse(own); }}>Browse Cards</button>}
                  <button type="button" role="menuitem" onClick={() => { setMenu(null); add(own); }}>Add Card{side ? ' (⇧⌘N)' : ''}</button>
                  <button type="button" role="menuitem" disabled={isDefault} onClick={() => { setMenu(null); setRenaming({ deck: own, text: row.name }); }}>Rename…</button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(null); setNaming({ parent: own, text: '' }); if (collapsed.has(own)) toggle(own); }}>New Subdeck…</button>
                  <label className="flash-deck-move">Move into
                    <select value="" disabled={isDefault} onChange={event => { setMenu(null); moveInto(own, event.target.value === '\u0000top' ? null : event.target.value); }}>
                      <option value="" disabled>Choose a deck…</option>
                      {row.parent && <option value={'\u0000top'}>Top level</option>}
                      {tree.filter(other => other.deck !== own && !other.deck.startsWith(`${own}/`) && other.deck !== row.parent && other.deck !== 'Default')
                        .map(other => <option key={other.deck} value={other.deck}>{other.deck.replaceAll('/', ' / ')}</option>)}
                    </select>
                  </label>
                  <button type="button" role="menuitem" onClick={() => { setMenu(null); void print(row); }} disabled={printing !== null || !row.cards}
                    title="Print questions and answers double-sided (flip on the short edge)">{printing === own ? 'Printing…' : 'Print…'}</button>
                  <button type="button" role="menuitem" className="flash-danger" disabled={isDefault}
                    title={isDefault ? 'Default holds the cards at the top of the vault, so it can’t be deleted' : 'Move this deck and its flashcards to the Trash'}
                    onClick={() => { setMenu(null); deleteDeck(own); }}>{row.cards ? 'Delete Deck…' : 'Delete Deck'}</button>
                </div>}
              </span>
            </td>
          </tr>;
          const sub = naming?.parent === own
            ? [<tr key={`${own}\u0000new`} className="flash-new-row"><td colSpan={5} style={{ paddingLeft: `${10 + (row.depth + 1) * 22}px` }}>{nameForm(own)}</td></tr>]
            : [];
          return [line, ...sub];
        })}
      </tbody>
    </table>}
    {side && waitingLine}
    {dragging && dragging.includes('/') && <div className={`flash-top-drop${dropOn === '' ? ' drop-target' : ''}`}
      onDragOver={event => { event.preventDefault(); setDropOn(''); }} onDragLeave={() => setDropOn(on => on === '' ? null : on)}
      onDrop={event => { event.preventDefault(); const from = dragging; setDragging(null); setDropOn(null); moveInto(from, null); }}>
      Drop here to make it a top-level deck</div>}
    {!side && counts.length > 1 && <div className="flash-all">
      <span><b className="flash-new">{total.fresh}</b> new · <b className="flash-learning">{total.learning}</b> learning · <b className="flash-due">{total.due}</b> due</span>
      <button type="button" className="flash-primary" onClick={() => study(null)}>Study All</button>
    </div>}
  </div>;
}

function Study({ deck, only, items: every, cardsByPath, data, update, openCard, deleteCard, finish, whole, next, add, session }) {
  const items = useMemo(() => only ? every.filter(item => only.paths.has(item.path)) : every, [only, every]);
  const place = only ? `“${only.name}”` : deck;
  const kept = session.current;
  const [heldId, setHeldId] = useState(kept.heldId ?? null); // the question on screen: it stays put until it's answered
  const [shownId, setShownId] = useState(kept.shownId ?? null);
  const [typedFor, setTypedFor] = useState(kept.typedFor ?? { id: null, text: '' });
  const [history, setHistory] = useState(kept.history ?? []); // [{ id, before }] or, set aside, [{ id, paused }] for Undo
  const [clock, setClock] = useState(() => Date.now());
  const input = useRef(null);
  const queue = useMemo(() => studyQueue(items, data, clock, deck), [items, data, clock, deck]);
  // The next card: learning cards wait until due (up to 20 minutes ahead when nothing else is left).
  // Another side of the card just answered waits, when there is anything else to show (Anki's sibling burying, lite).
  const lastPath = useRef(kept.lastPath ?? null);
  const current = useMemo(() => {
    const held = heldId && queue.find(item => item.id === heldId);
    if (held) return held;
    const ready = queue.filter(item => (data.items[item.id]?.due ?? 0) <= clock);
    const pick = list => list.find(item => item.path !== lastPath.current) ?? list[0];
    return pick(ready) ?? pick(queue.filter(item => (data.items[item.id]?.due ?? 0) <= clock + LEARN_AHEAD)) ?? null;
  }, [queue, data, clock, heldId]);
  useEffect(() => { if (current && current.id !== heldId) setHeldId(current.id); }, [current, heldId]);
  useEffect(() => { session.current = { heldId, shownId, typedFor, history, lastPath: lastPath.current }; }, [session, heldId, shownId, typedFor, history]);
  const shown = Boolean(current) && shownId === current.id;
  const typed = current && typedFor.id === current.id ? typedFor.text : '';
  const setShown = value => setShownId(value && current ? current.id : null);
  const setTyped = text => setTypedFor({ id: current?.id ?? null, text });
  const waiting = !current && queue.length ? Math.min(...queue.map(item => data.items[item.id]?.due ?? clock)) : null;
  useEffect(() => { if (!waiting) return undefined; const t = setTimeout(() => setClock(Date.now()), Math.max(1000, waiting - LEARN_AHEAD - Date.now())); return () => clearTimeout(t); }, [waiting]);
  const card = current ? cardsByPath.get(current.path) : null;
  const sides = card ? itemSides(card, current, DRAWN_BLANKS) : null;
  const covers = useMemo(() => card && current.kind === 'picture' ? drawnCovers(card, current, shown) : undefined, [card, current, shown]);
  const schedule = current ? data.items[current.id] ?? newSchedule(clock) : null;
  const waits = schedule ? previewIntervals(schedule, Date.now(), paramsOf(data)) : null;
  const controller = useController();
  const expected = card && current.kind === 'typed' ? typedAnswer(card) : '';
  const verdict = shown && expected ? compareTyped(typed, expected) : null;

  useEffect(() => { if (current?.kind === 'typed') setTimeout(() => input.current?.focus(), 0); }, [current?.id]);
  // Once the answer is on show the keys rate it: the field lets go of them.
  useEffect(() => { if (shown && document.activeElement === input.current) input.current?.closest('.flash-view')?.focus({ preventScroll: true }); }, [shown]);

  const rate = rating => {
    if (!current) return;
    const before = data.items[current.id];
    lastPath.current = current.path;
    setHeldId(null); setShownId(null); setTypedFor({ id: null, text: '' });
    setHistory(list => [...list.slice(-49), { id: current.id, before }]);
    update(d => recordAnswer(d, current.id, rating, Date.now()));
    setClock(Date.now());
    if (rating === 1) rumble('again');
  };
  /** Not asked again until tomorrow, or (0) until it is brought back in Browse. */
  const setAside = until => {
    setHistory(list => [...list.slice(-49), { id: current.id, paused: keyOf(current.id) }]);
    setHeldId(null); setShownId(null); setTypedFor({ id: null, text: '' });
    update(d => pauseCards(d, [keyOf(current.id)], until));
  };
  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(list => list.slice(0, -1));
    setHeldId(last.id); setShownId(null); setTypedFor({ id: null, text: '' }); // back to the card itself
    update(d => {
      if (last.paused) return pauseCards(d, [last.paused], null);
      const items = { ...d.items };
      if (last.before) items[last.id] = last.before; else delete items[last.id];
      const index = d.log.findLastIndex(entry => entry.id === last.id);
      return { ...d, items, log: index < 0 ? d.log : [...d.log.slice(0, index), ...d.log.slice(index + 1)] };
    });
    setClock(Date.now());
  };

  useEffect(() => {
    const keys = event => {
      const elsewhere = event.target !== document.body && !event.target?.closest?.('.flash-view') && event.target instanceof Element;
      if (elsewhere || event.isComposing) return; // typing in the card beside, or using another part of the app
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        if ((event.metaKey || event.ctrlKey) && event.key === 'z' && history.length) { event.preventDefault(); undo(); }
        return;
      }
      const typing = event.target?.closest?.('input, textarea, select, [contenteditable="true"]');
      // Holding a key shows the answer and stops there.
      if (event.repeat) { if (!typing && (event.key === ' ' || event.key === 'Enter')) event.preventDefault(); return; }
      if (!shown && (event.key === 'Enter' && (!typing || event.target === input.current) || event.key === ' ' && !typing)) { event.preventDefault(); setShown(true); return; }
      if (typing) return;
      if (shown && ['1', '2', '3', '4'].includes(event.key)) { event.preventDefault(); rate(Number(event.key)); }
      else if (shown && (event.key === ' ' || event.key === 'Enter' && !event.target?.closest?.('button, a'))) { event.preventDefault(); rate(3); }
      else if (event.key === 'u' && history.length) { event.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  useGamepadButtons(button => {
    if (!current) { if (button === BUTTON.cross || button === BUTTON.options) (next ?? finish)(); else if (button === BUTTON.l1) undo(); return; }
    if (button === BUTTON.l1) { undo(); return; }
    if (button === BUTTON.options) { (next ?? finish)(); return; }
    if (button === BUTTON.touchpad) { openCard(card.path); return; }
    if (!shown) { if ([BUTTON.cross, BUTTON.r1, BUTTON.down, BUTTON.right].includes(button)) { setShown(true); rumble('tap'); } return; }
    const rating = { [BUTTON.square]: 1, [BUTTON.left]: 1, [BUTTON.triangle]: 2, [BUTTON.cross]: 3, [BUTTON.right]: 3, [BUTTON.r1]: 3, [BUTTON.circle]: 4 }[button];
    if (rating) rate(rating);
  });
  const doneOnce = useRef(false);
  useEffect(() => { if (!current && history.length && !waiting && !doneOnce.current) { doneOnce.current = true; rumble('done'); } }, [current, waiting, history.length]);

  const moreNew = !current && items.filter(item => inDeck(item.deck, deck) && !data.items[item.id] && !isPaused(data, keyOf(item.id), clock)).length;
  if (!current && !only && !history.length && !items.some(item => inDeck(item.deck, deck))) {
    return <div className="flash-finished">
      <h2>No cards here yet</h2>
      <p>Choose this deck when you make a flashcard, or add one now.</p>
      <div className="flash-actions">{!whole && <button type="button" className="flash-quiet" onClick={finish}>Back to Decks</button>}
        <button type="button" className="flash-primary" onClick={() => add(deck)}>Add Card</button></div>
    </div>;
  }
  if (!current) {
    return <div className="flash-finished">
      <h2>{waiting ? 'Waiting for the next card' : 'Done for today'}</h2>
      <p>{waiting ? `Cards you are learning come back in ${Math.max(1, Math.round((waiting - Date.now()) / 60_000))} min.` : `You’ve reviewed everything due in ${place ?? 'every deck'}.${moreNew ? ` ${moreNew.toLocaleString()} new ${moreNew === 1 ? 'card is' : 'cards are'} waiting for another day.` : ''}`}</p>
      <div className="flash-actions">
        {history.length > 0 && <button type="button" className="flash-quiet" onClick={undo}>Undo Last</button>}
        {moreNew > 0 && <button type="button" className="flash-quiet" onClick={() => { const at = Date.now(); update(d => allowMoreToday(d, Math.min(10, moreNew), at)); setClock(at); }}>Study {Math.min(10, moreNew)} More</button>}
        {!whole ? <button type="button" className="flash-primary" onClick={finish}>Back to Decks</button>
          : only && <button type="button" className="flash-primary" onClick={whole}>Study the Whole Deck</button>}
      </div>
    </div>;
  }
  const left = queue.length;
  return <div className="flash-study" data-kind={current.kind}>
    <div className="flash-progress"><span>{place ?? 'All decks'}</span><span>{left} left</span></div>
    <article className="flash-card" aria-live="polite" onClick={event => { // on a touch screen, a tap on the card turns it
      if (!shown && event.currentTarget.closest('.m-app') && !event.target.closest('a, button, input')) setShown(true); }}>
      <div className="flash-question"><CardFace text={sides.question} source={current.path} covers={covers} /></div>
      {current.kind === 'typed' && <input ref={input} className="flash-typed" value={typed} readOnly={shown} placeholder="Type the answer, then press Return"
        onChange={event => setTyped(event.target.value)} aria-label="Your answer" />}
      {shown && <>
        {(sides.answer || card.source) && <hr />}
        {verdict && (verdict !== 'wrong' || typed.trim()) && <p className={`flash-verdict ${verdict}`}>{verdict === 'exact' ? '✓ Correct' : verdict === 'close' ? 'Almost' : typed.trim() ? 'Not quite' : ''}</p>}
        <div className="flash-answer"><CardFace text={sides.answer} source={current.path} /></div>
        {card.source && <div className="flash-origin" title="Where this comes from">↗ <CardFace text={card.source} source={current.path} /></div>}
      </>}
    </article>
    {shown && isStuck(data.items[current.id]) && <p className="flash-stuck">You’ve missed this {data.items[current.id].lapses} times.
      <button type="button" className="flash-quiet" onClick={() => openCard(card.path)}>Reword It</button><button type="button" className="flash-quiet" onClick={() => setAside(0)}>Set It Aside</button></p>}
    <footer className="flash-controls">
      {!shown ? <button type="button" className="flash-primary wide" onClick={() => setShown(true)}>Show Answer <kbd>{controller ? '✕' : 'Space'}</kbd></button>
        : <div className="flash-ratings" role="group" aria-label="How well did you remember?">
            {RATINGS.map(([rating, name]) => <button key={rating} type="button" className="flash-rate" data-rating={rating} title={`${name} (${rating})`} onClick={() => rate(rating)}>
              {controller && <kbd>{GLYPHS[rating]}</kbd>}<span>{name}</span><small>{waits[rating]}</small>
            </button>)}
          </div>}
      <div className="flash-minor">
        <button type="button" className="flash-quiet" onClick={() => openCard(card.path)} title="Edit this card beside">Edit Card</button>
        {history.length > 0 && <button type="button" className="flash-quiet" onClick={undo}>Undo</button>}
        <MoreMenu up items={[['Skip Until Tomorrow', () => setAside(startOfTomorrow(Date.now()))], ['Set Aside', () => setAside(0)], ['Delete…', () => void deleteCard(card.path)]]} />
      </div>
    </footer>
  </div>;
}

/** The first screen: what's waiting, how the year has gone, the week ahead, and the cards that won't stick. */
function Home({ items, data, now, cardsByPath, study, openCard, blocked, setNewPerDay, setRetention, training, train }) {
  const stats = useMemo(() => flashcardStats(items, data, now), [items, data, now]);
  const queue = useMemo(() => studyQueue(items, data, now), [items, data, now]);
  const hard = useMemo(() => hardest(items, data, now), [items, data, now]);
  const waiting = { learning: 0, due: 0, fresh: 0 };
  for (const item of queue) { const state = data.items[item.id]?.state ?? 'new'; waiting[state === 'new' ? 'fresh' : state === 'review' ? 'due' : 'learning']++; }
  const ahead = Math.max(1, ...stats.forecast);
  const percent = value => value == null ? '—' : `${Math.round(value * 100)}%`;
  const start = () => { if (queue.length) study(null); };
  useGamepadButtons(button => { if (button === BUTTON.cross) start(); }, !blocked);
  // Space or Return starts, as they go on to the next card once studying.
  useEffect(() => {
    const keys = event => {
      if (event.defaultPrevented || event.repeat || blocked || event.metaKey || event.ctrlKey || event.altKey || !queue.length || event.key !== ' ' && event.key !== 'Enter') return;
      if (event.target !== document.body && !event.target?.closest?.('.flash-view') || event.target?.closest?.('button, summary, input, textarea, select, [role="menu"]')) return;
      event.preventDefault();
      start();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });
  return <div className="flash-stats flash-home">
    <div className="flash-today">
      <p>{queue.length ? <><b>{queue.length}</b> to study today
        <small>{[[waiting.fresh, 'new'], [waiting.learning, 'learning'], [waiting.due, 'due']].filter(([count]) => count).map(([count, name]) =>
          <span key={name} className={`flash-${name}`}>{count} {name}</span>)}</small></> : 'Nothing left to study today.'}</p>
      {queue.length > 0 && <button type="button" className="flash-primary" onClick={start}>Study<kbd>Space</kbd></button>}
    </div>
    <div className="flash-tiles">
      <div><b>{stats.reviewedToday}</b><span>reviewed today</span></div>
      <div><b>{stats.streak}</b><span>{stats.streak === 1 ? 'day' : 'days'} in a row</span></div>
      <div><b>{percent(stats.retention30)}</b><span>remembered (30 days)</span></div>
      <div><b>{stats.mature}</b><span>mature · {stats.young} young · {stats.fresh} new</span></div>
    </div>
    <Year days={stats.byDay} studied={stats.studied} longest={stats.longest} />
    <h3>Due this week</h3>
    <div className="flash-forecast">
      {stats.forecast.map((count, day) => <div key={day}><span style={{ height: `${(count / ahead) * 100}%` }} /><small>{day === 0 ? 'Today' : new Date(now + day * 86_400_000).toLocaleDateString(undefined, { weekday: 'short' })}</small><b>{count}</b></div>)}
    </div>
    {hard.length > 0 && <><h3>Often forgotten</h3>
      <ul className="flash-hard">{hard.map(item => <li key={item.id}><button type="button" title="Open to reword it" onClick={() => openCard(item.path)}>
        <span>{cardsByPath.get(item.path)?.title}</span><small>{data.items[item.id].lapses} times</small></button></li>)}</ul></>}
    <details className="flash-options"><summary>Study settings</summary>
      <label className="flash-setting">New cards a day
        <input type="number" min="0" max="9999" value={data.newPerDay} onChange={event => { const value = Math.round(Number(event.target.value)); if (Number.isFinite(value) && value >= 0 && value <= 9999) setNewPerDay(value); }} />
      </label>
      <Memory data={data} training={training} train={train} setRetention={setRetention} />
      <p className="flash-note">Scheduled with FSRS-5. History is kept in the vault’s .notebauer/flashcards.json.</p>
    </details>
  </div>;
}

/** A year of reviews, a square a day, a column a week. Shades are set against this person's own busy days. */
function Year({ days, studied, longest }) {
  const counts = days.map(day => day.count).filter(Boolean).sort((a, b) => a - b);
  const busy = Math.max(20, counts[Math.floor(counts.length * 0.9)] ?? 0);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7));
  const plural = (count, name) => `${count.toLocaleString()} ${name}${count === 1 ? '' : 's'}`;
  const summary = `${plural(total, 'review')} on ${plural(studied, 'day')}${longest > 1 ? `, ${longest} in a row at best` : ''}`;
  return <><h3>The last year</h3>
    <div className="flash-year" role="img" aria-label={`The last year: ${summary}`}>
      {weeks.map((week, i) => { const first = week.find(day => new Date(day.at).getDate() === 1);
        return <div key={week[0].at}><small>{first && i < weeks.length - 1 ? new Date(first.at).toLocaleDateString(undefined, { month: 'short' }) : ''}</small>
          {week.map(day => <span key={day.at} data-level={day.count ? Math.min(4, Math.ceil(day.count / busy * 4)) : undefined}
            title={`${new Date(day.at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}: ${day.count ? plural(day.count, 'review') : 'no reviews'}`} />)}</div>; })}
    </div>
    <p className="flash-note">{summary}</p></>;
}

/** FSRS settings: desired retention, and weights trained on your own reviews with how well they predict you. */
function Memory({ data, training, train, setRetention }) {
  const trained = data.trained;
  const report = training && typeof training === 'object' && training.report;
  const pct = value => `${(value * 100).toFixed(1)}%`;
  const better = trained && trained.rmseDefault > 0 ? 1 - trained.rmse / trained.rmseDefault : 0;
  return <div className="flash-memory">
    <h3>Memory model</h3>
    <label className="flash-setting">Aim to remember
      <input type="range" min="0.7" max="0.97" step="0.01" value={data.retention} onChange={event => setRetention(Number(event.target.value))} />
      <b>{Math.round(data.retention * 100)}%</b>
    </label>
    <p className="flash-note">Higher means more reviews, shorter waits. 85–92% suits most people.</p>
    {trained
      ? <p className="flash-fit">Trained on <b>{trained.reviews.toLocaleString()}</b> of your reviews ({new Date(trained.trainedAt).toLocaleDateString()}).
          Prediction error <b>{pct(trained.rmse)}</b> vs <b>{pct(trained.rmseDefault)}</b> with the defaults{better > 0 ? ` (${Math.round(better * 100)}% better)` : ''}.</p>
      : <p className="flash-fit">Using FSRS’s default weights. {data.log.length < MIN_REVIEWS ? `It learns your memory after about ${MIN_REVIEWS} reviews spaced a day or more apart.` : 'Train it on your reviews to fit your memory.'}</p>}
    {report && !report.adopted && <p className="flash-note">{report.reason}</p>}
    {report?.calibration?.length > 0 && <div className="flash-calibration" role="img" aria-label="Predicted versus actual recall: dots on the line mean the predictions match what happened">
      {report.calibration.filter(bin => bin.count >= 5).map((bin, i) => <span key={i} title={`Predicted ${pct(bin.predicted)}, remembered ${pct(bin.actual)} (${bin.count} reviews)`}
        style={{ left: `${bin.predicted * 100}%`, bottom: `${bin.actual * 100}%` }} />)}
    </div>}
    {training && typeof training === 'object' && training.error && <p className="flash-problem">{training.error}</p>}
    <button type="button" className="flash-quiet" onClick={train} disabled={training === 'running' || data.log.length < 2}>
      {training === 'running' ? 'Training…' : trained ? 'Train Again' : 'Train on My Reviews'}</button>
  </div>;
}

/** The cards in a deck (and its subdecks), with where each stands. Click one to edit it. */
function Browse({ deck = null, cards, data, now, openCard, study, add, back, decks, moveCards, deleteCards, pause, startOver, beside }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(() => new Set()); // paths ticked for Move to Deck
  const [newName, setNewName] = useState(null);
  const pick = (path, on) => setPicked(previous => { const next = new Set(previous); if (on) next.add(path); else next.delete(path); return next; });
  const move = async target => { await moveCards([...picked], target); setPicked(new Set()); setNewName(null); };
  const [sort, setSort] = useState('due');
  const [limit, setLimit] = useState(200); // a large deck is drawn a part at a time
  useEffect(() => { setLimit(200); }, [query, sort, deck]);
  const chosen = () => cards.filter(card => picked.has(card.path));
  const allPaused = picked.size > 0 && chosen().every(card => isPaused(data, card.key, now));
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return cards.filter(card => inDeck(card.deck, deck))
      .filter(card => !needle || `${card.title}\n${card.front}\n${card.back}\n${card.source}\n${card.covers.map(cover => cover.label).join('\n')}`.toLowerCase().includes(needle))
      .map(card => {
        const schedules = reviewItems(card).map(item => data.items[item.id]).filter(Boolean);
        const started = schedules.filter(item => item.state !== 'new');
        const due = started.length ? Math.min(...started.map(item => item.due)) : null;
        const state = isPaused(data, card.key, now) ? 'set aside' : !started.length ? 'new' : started.some(item => item.state === 'learning' || item.state === 'relearning') ? 'learning'
          : started.every(item => item.stability >= 21) ? 'mature' : 'young';
        return { card, due, state, sides: reviewItems(card).length, lapses: started.reduce((sum, item) => sum + item.lapses, 0),
          stability: started.length ? Math.min(...started.map(item => item.stability)) : 0 };
      })
      .sort((a, b) => sort === 'name' ? a.card.title.localeCompare(b.card.title)
        : sort === 'lapses' ? b.lapses - a.lapses
        : (a.due ?? Infinity) - (b.due ?? Infinity) || a.card.title.localeCompare(b.card.title));
  }, [cards, deck, data, query, sort]);
  const when = due => {
    if (due == null) return 'New';
    const days = Math.round((due - now) / 86_400_000);
    if (due <= now) return 'Due now';
    if (days < 1) return 'Today';
    return days === 1 ? 'Tomorrow' : days < 60 ? `In ${days} days` : new Date(due).toLocaleDateString();
  };
  const firstLine = text => text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^#+\s*/, '').split('\n').find(line => line.trim())?.replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '[$1]') ?? '';
  useGamepadButtons(button => { if (button === BUTTON.circle || button === BUTTON.options) back(); else if (button === BUTTON.cross) study?.(); });
  return <div className="flash-browse">
    <div className="flash-browse-bar">
      {!beside && <button type="button" className="flash-quiet" onClick={back}>‹ Decks</button>}
      <h2>{deck ?? 'All cards'}</h2>
      <span className="flash-spacer" />
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search cards" aria-label="Search cards" />
      <select value={sort} onChange={event => setSort(event.target.value)} aria-label="Sort by">
        <option value="due">By due date</option><option value="name">By name</option><option value="lapses">Most forgotten</option>
      </select>
      {add && <button type="button" className="flash-quiet" onClick={add}>Add Card</button>}
      {study && <button type="button" className="flash-primary small" onClick={() => study(query.trim() ? { name: query.trim(), paths: new Set(rows.map(row => row.card.path)) } : null)} disabled={!rows.length}>{query.trim() ? 'Study These' : 'Study'}</button>}
    </div>
    {picked.size > 0 && <div className="flash-move-bar">
      <b>{picked.size} {picked.size === 1 ? 'card' : 'cards'} selected</b>
      {newName == null
        ? <label>Move to deck <select value="" onChange={event => event.target.value === '\u0000new' ? setNewName('') : void move(event.target.value)} aria-label="Move to deck">
            <option value="" disabled>Choose…</option>
            {decks.filter(name => name !== 'Default').map(name => <option key={name} value={name}>{name.replaceAll('/', ' / ')}</option>)}
            <option value="Default">Default (top of the vault)</option>
            <option value={'\u0000new'}>New Deck…</option>
          </select></label>
        : <form className="flash-new-deck" onSubmit={event => { event.preventDefault(); if (cleanDeckName(newName)) void move(newName); }}>
            <input autoFocus value={newName} onChange={event => setNewName(event.target.value)} placeholder="New deck name" aria-label="New deck name"
              onKeyDown={event => { if (event.key === 'Escape') setNewName(null); }} />
            <button type="submit" className="flash-primary small" disabled={!cleanDeckName(newName)}>Move</button>
            <button type="button" className="flash-quiet" onClick={() => setNewName(null)}>Cancel</button>
          </form>}
      <button type="button" className="flash-quiet" onClick={() => setPicked(new Set())}>Clear</button>
      <span className="flash-spacer" />
      <MoreMenu items={[
        allPaused ? ['Bring Back', () => { pause(chosen().map(card => card.key), null); setPicked(new Set()); }]
          : ['Set Aside', () => { pause(chosen().map(card => card.key), 0); setPicked(new Set()); }],
        ['Start Over…', () => { if (window.confirm(`Ask ${picked.size === 1 ? 'this card' : `these ${picked.size} cards`} as new again?`)) { startOver(chosen().map(card => card.key)); setPicked(new Set()); } }],
        ['Delete…', () => void deleteCards([...picked]).then(gone => { if (gone) setPicked(new Set()); })],
      ]} />
    </div>}
    {!rows.length ? <p className="flash-empty">{query ? 'No cards match.' : 'No cards in this deck yet. Add one here, or tick cards in another deck and use Move to Deck.'}</p>
      : <table className="flash-card-list">
        <thead><tr><th className="flash-pick"><input type="checkbox" aria-label="Select all"
          checked={rows.length > 0 && rows.every(row => picked.has(row.card.path))}
          onChange={event => setPicked(event.target.checked ? new Set(rows.map(row => row.card.path)) : new Set())} /></th><th>Card</th>{deck == null && <th>Deck</th>}<th>Type</th><th>Next</th><th title="Times forgotten">Lapses</th></tr></thead>
        <tbody>{rows.slice(0, limit).map(({ card, due, state, sides, lapses }) => <tr key={card.path} onClick={() => openCard(card.path)} title="Open this card" className={picked.has(card.path) ? 'picked' : undefined}>
          <td className="flash-pick" onClick={event => event.stopPropagation()}><input type="checkbox" aria-label={`Select ${card.title}`}
            checked={picked.has(card.path)} onChange={event => pick(card.path, event.target.checked)} /></td>
          <td><b>{needsQuestion(card) ? 'No question yet' : firstLine(card.title)}</b>{card.type === 'picture' ? <small>{[...new Set(card.covers.map(cover => cover.label).filter(Boolean))].join(', ')}</small> : card.back ? <small>→ {firstLine(card.back)}</small>
            : firstLine(card.front) !== firstLine(card.title) ? <small>{firstLine(card.front)}</small> : null}</td>
          {deck == null && <td>{card.deck}</td>}
          <td>{TYPES.find(([value]) => value === card.type)?.[1] ?? card.type}{sides > 1 ? <small>{sides} {card.type === 'picture' ? 'covers' : 'sides'}</small> : null}</td>
          <td><span className={`flash-state ${state}`}>{state}</span>{due != null && state !== 'set aside' && <small>{when(due)}</small>}</td>
          <td>{lapses || ''}</td>
        </tr>)}</tbody>
      </table>}
    {rows.length > limit && <p className="flash-note"><button type="button" className="flash-quiet" onClick={() => setLimit(limit + 500)}>Show More</button></p>}
    <p className="flash-note">{rows.length.toLocaleString()} {rows.length === 1 ? 'card' : 'cards'}{deck ? ` in ${deck}` : ''}.</p>
  </div>;
}

/** Passages saved while reading, waiting for a question: write it, press Return, and the next one is ready. */
function Questions({ cards, openCard, back, write, remove, beside }) {
  const [words, setWords] = useState({});
  const [problem, setProblem] = useState('');
  const list = useRef(null);
  const save = async (event, card, index) => {
    event.preventDefault();
    const question = (words[card.path] ?? '').trim();
    if (!question) return;
    list.current.querySelectorAll('input')[index + 1]?.focus();
    try { await write(card.path, question); setProblem(''); } catch (error) { setProblem(String(error?.message ?? error)); }
  };
  return <div className="flash-browse">
    <div className="flash-browse-bar">{!beside && <button type="button" className="flash-quiet" onClick={back}>‹ Decks</button>}<h2>Need a question</h2></div>
    {problem && <p className="flash-problem" role="alert">{problem}</p>}
    {!cards.length ? <p className="flash-empty">Every flashcard has its question.</p>
      : <div className="flash-questions" ref={list}>{cards.map((card, index) => <form key={card.path} onSubmit={event => void save(event, card, index)}>
        <input autoFocus={index === 0} value={words[card.path] ?? ''} onChange={event => setWords({ ...words, [card.path]: event.target.value })}
          placeholder="What does this answer?" aria-label={`Question for ${card.title}`} />
        <MoreMenu items={[['Open Card', () => openCard(card.path)], ['Delete…', () => remove(card.path)]]} />
        <div className="flash-question-back"><CardFace text={card.back} source={card.path} /></div>
      </form>)}</div>}
  </div>;
}

/** Connecting a controller: the system pairs it over Bluetooth; this shows how and when it's ready. */
function Pairing({ name, close }) {
  const mac = navigator.platform?.startsWith('Mac'), windows = navigator.platform?.startsWith('Win');
  useEffect(() => { const keys = event => { if (event.key === 'Escape') close(); }; window.addEventListener('keydown', keys); return () => window.removeEventListener('keydown', keys); }, [close]);
  useGamepadButtons(button => { if (button === BUTTON.circle || button === BUTTON.cross) close(); });
  return <div className="flash-pairing-backdrop" onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="flash-pairing" role="dialog" aria-label="Connect a controller">
      <h2>{name ? `${name} is connected` : 'Connect a controller'}</h2>
      {name ? <p>Study with it: <b>✕</b> shows the answer, then <b>□</b> Again, <b>△</b> Hard, <b>✕</b> Good, <b>○</b> Easy. <b>L1</b> undoes, the touchpad edits the card, <b>Options</b> goes on to the next deck with cards waiting. On a full-screen deck list, the d-pad chooses a deck, <b>✕</b> studies it and <b>△</b> shows its cards.</p>
        : <ol>
            <li>Turn on pairing: on a <b>DualSense</b> hold <b>Create</b> and the <b>PS</b> button; on a <b>DualShock 4</b> hold <b>Share</b> and <b>PS</b>, until the light flashes quickly.</li>
            <li>Choose it in {mac ? 'System Settings ▸ Bluetooth' : windows ? 'Settings ▸ Bluetooth & devices ▸ Add device' : 'your Bluetooth settings'} (it appears as “DualSense Wireless Controller” or “Wireless Controller”).</li>
            <li>Press any button. notebauer finds it on its own; a USB-C cable works too.</li>
          </ol>}
      <div className="flash-actions">
        {!name && <button type="button" className="flash-quiet" onClick={() => void invoke('open_bluetooth_settings').catch(() => {})}>Open Bluetooth Settings</button>}
        <button type="button" className="flash-primary" onClick={close}>{name ? 'Done' : 'Close'}</button>
      </div>
      <p className="flash-note">{name ? 'It rumbles when you forget a card.' : 'Waiting for a controller…'}</p>
    </div>
  </div>;
}
