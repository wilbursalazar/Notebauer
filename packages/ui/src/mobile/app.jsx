import { createPortal } from 'react-dom';
// Notebauer on iPhone and iPad (Swift's iPad app: PadRootView, CardDetailView), on the shared core
// through the same commands as the desktop (desktop/backend.js). iPad and wide windows get Swift's
// three columns, Library │ Cards │ Card; iPhone gets the same pieces as a navigation stack with an
// edge swipe back. Long-press a card for its menu; swipe a row left to move it to the Trash.
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { titleFollowingName } from '@notebauer/core/filename-policy.ts';
import { cardDeepLink, missedCardLinkMessage, parseCardDeepLink, resolveCardDeepLink } from '@notebauer/core/deep-links.ts';
import { headerOf, savedHeaderEdit } from '../desktop/saved-header.js';
import { invoke, listen } from '../desktop/backend.js';
import { create as createEditor } from '../shared/live-editor.mjs';
import { haptics } from './haptics.js';
import { pictures } from '../shared/pictures.js';
import { keepBoth, keepUnsaved, keepUnsavedNow, newSlot, openEditor, recoverUnsaved, sameText, settleEditors, textEdit, writtenEdit } from './unsaved.js';
import CardPreview, { cardFontSizes, initialPortrait } from '../desktop/preview.jsx';
import { cardDimensions, cardSizes, savedCardLayout } from '../desktop/card-formatting.jsx';
import { displayCardTitle, EXPOSITION_FONTS, EXPOSITION_SPACING, EXPOSITION_WIDTHS, INTERFACE_ZOOM, zettelTreeTarget, interfacePreferences, readPreferences, zettelTimestamp } from '../desktop/app-layout.js';
import { relocationSummary } from '../desktop/library-file-ops.js';
import { cardLink, pdfLink, resolveCardLink } from '../desktop/card-links.js';
import { addonAccessText, applyChanges, backFrom, displayTitle, isEdgeSwipe, layoutFor, listTitle, manuscriptList, pdfChoices, previewPlacement, readerPlacement, sidebarFolders, swipeOutcome, SWIPE_REVEAL, visibleCards } from './mobile-model.js';
import PdfReader from '../desktop/reader.jsx';
import { noteFolders, rowMeta } from '../desktop/card-library.js';
import { imageUrl, mathImage, pickImage } from '../desktop/math-image.js';
import { Glyph } from '../desktop/icons.jsx';
import { updateManuscriptResearch } from '../desktop/exposition-panes.jsx';
import { attachCards, detachCard, manuscriptSections, pileCards } from '../desktop/exposition-stacks.js';
import { insertCitation, manuscriptInsertion, researchCardText } from '../desktop/manuscript-insertion.js';
import { usedCards, writingNear } from '../desktop/quote-card.js';
import { autoBibliography } from '../desktop/zotero-citations.js';
import { matchWikiPdf } from '../desktop/card-links.js';
import { appearanceOptions, applyAppearance, readThemePacks } from '../desktop/appearance.js';
import { applySnippets } from '../desktop/snippet-styles.js';
import '../shared/styles.css';
import '../desktop/shell.css';
import '../desktop/polish.css';
import FlashcardsView from '../desktop/flashcards-view.jsx';
import '../desktop/flashcards-view.css';
import MapView from '../desktop/map-view.jsx';
import DebateView from '../desktop/debate-view.jsx';
import '../desktop/debate-view.css';
import { setAddonOn, useAddonOn } from '../desktop/official-addons.js';
import '../desktop/map-view.css';
import { FlashcardBoxHost, flashcardFromEditor, newFlashcard } from '../desktop/flashcard-box.jsx';
import SourceDialog from '../desktop/source-dialog.jsx';
import { saveSourceCard } from '../desktop/save-source.js';
import CaptureDialog from '../desktop/capture.jsx';
import { AddToIndexSheet, fileUnder, IndexList } from './card-index.jsx';
import { takeShared } from './shared-clips.js';
import { HistorySheet } from './file-history.jsx';
import { CompileSheet } from './compile.jsx';
import { countToday, GoalsSheet, useWritingStats, WordCount } from './writing-goals.jsx';
import { goalEdit } from '../desktop/word-goals.js';
import { AddonLibrary, ThemeLibrary } from './library-sheets.jsx';
import { CiteSheet, DeskSheet, ReferenceSheet } from './research-tools.jsx';
import { refreshReferences } from '../../../workshops/src/writers-workshop.js';
import { CitationSheet, citationsOf, QuoteSheet } from './quote-sheet.jsx';
import { bibliographyUpdate } from './bibliography.js';
import { cardMoved, madeFromPassage, nameFromThought, placeForThought } from './thoughts.js';
import { readerTouch } from './reader-touch.jsx';
import { history } from './history.js';
import { bookFor, cardTemplates, chooseSource, sourceCards, templatedDraft } from './new-cards.js';
import { passageCard } from '../desktop/passage-card.js';
import { bookOf, ChapterSteps, Expositions, writingRoot } from './expositions.jsx';
import { placeChapterLast } from '../desktop/exposition-list.jsx';
import { movedFolderLabels, readFolderLabels, writeFolderLabels } from '../shared/label-colors.js';
import { Guard } from './guard.jsx';
import { ActionMenu, NameSheet, Sheet } from './parts.jsx';
import { FindBar } from './find-bar.jsx';
import { keepLine, keepPlace, resumePlace, showLine } from './resume.js';
import './mobile-app.css';
import './touch.css';

const KINDS = [['zettel', 'New Zettel Card', 'zettel'], ['research', 'New Research Card', 'quote'], ['quick', 'New Quick Card', 'quick']];
const LABEL_COLOURS = [['red', 'Red'], ['orange', 'Orange'], ['yellow', 'Yellow'], ['green', 'Green'], ['blue', 'Blue'], ['purple', 'Purple']];
const withoutHeader = text => text.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, '');
const folderOf = id => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '');
const SAVE_DELAY = 900; // Swift's CardDetailView saves 0.9 s after the last change.
const SAVE_RETRY = 5000; // a save that failed is tried again


function useWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resized = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  return width;
}

/** A long press (or a right click / two-finger click) opens a menu at the finger. */
/** iOS large titles: the big title scrolls with the list; once it has gone, the bar shows the small one. */
function useScrolledPast() {
  const [past, setPast] = useState(false);
  const onScroll = useCallback(event => setPast(event.currentTarget.scrollTop > 34), []);
  return [past, onScroll];
}

function useLongPress(open) {
  const timer = useRef(null);
  const start = useRef(null);
  const cancel = () => { clearTimeout(timer.current); timer.current = null; };
  return {
    onPointerDown: event => {
      if (event.pointerType === 'mouse') return;
      start.current = { x: event.clientX, y: event.clientY };
      cancel();
      timer.current = setTimeout(() => { timer.current = null; haptics.press(); open({ x: start.current.x, y: start.current.y }); }, 480);
    },
    onPointerMove: event => {
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: event => { event.preventDefault(); cancel(); open({ x: event.clientX, y: event.clientY }); },
  };
}

export default function MobileApp() {
  const [sidebarPast, sidebarScroll] = useScrolledPast();
  const [listPast, listScroll] = useScrolledPast();
  const width = useWidth();
  const layout = layoutFor(width, Math.min(window.screen.width, window.screen.height));
  const [library, setLibrary] = useState(undefined); // undefined: opening; null: no vault yet
  const [problem, setProblem] = useState('');
  const [selection, setSelection] = useState({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState(null);
  const [open, setOpen] = useState(null); // { id } or { draft: { kind, text, parent, continuation, folder } }
  const [beside, setBesideCard] = useState(null);
  // iPad: all three columns, or the card alone (Swift's NavigationSplitView column visibility).
  const padSide = 300; // the one column left of the writing (mobile-app.css)
  const [cardOnly, setCardOnly] = useState(false);
  // iPad: an open manuscript takes the whole width (its centred column needs the room), as on the Mac; its bar
  // brings the lists back. Remembered.
  const [manuscriptWide, setManuscriptWide] = useState(() => localStorage.getItem('m-manuscript-wide') === 'true');
  // Research upright borrows the list's place; the list is back when there is room again. Only the sidebar button is remembered.
  const [listLent, setListLent] = useState(false);
  const listHidden = manuscriptWide || (listLent && width < 1000);
  const toggleManuscriptWide = () => listHidden && !manuscriptWide ? setListLent(false) : setManuscriptWide(value => { localStorage.setItem('m-manuscript-wide', String(!value)); return !value; });
  // iPad in Split View or the 11-inch upright: the Library folds away behind a "‹ Library" button.
  const [libraryShown, setLibraryShown] = useState(false); // iPad: the left column shows the Library instead of the list
  // Two pages side by side need the room, so the left column folds; it comes back with one page (unless it was folded by hand).
  const foldedFor = useRef(false);
  const makeRoom = needed => {
    if (needed && !cardOnly) { foldedFor.current = true; setCardOnly(true); }
    else if (!needed && foldedFor.current) { foldedFor.current = false; setCardOnly(false); }
  };
  const setBeside = id => { setBesideCard(id); makeRoom(Boolean(id)); };
  const [screen, setScreen] = useState('cards'); // iPhone's stack
  const [sheet, setSheet] = useState(null); // 'quick' | 'new' | 'settings' | 'pdfs'
  // The Reader (Swift's PadReaderView): one PDF at a time, beside the card or alone.
  const [reading, setReading] = useState(null); // { id, page, highlight, key, from }
  // Exposition (Swift's PadManuscriptList and PadExpositionEditor): one manuscript at a time.
  const [writing, setWriting] = useState(null); // { id } or { draft: true }, with a serial
  const [readerExpanded, setReaderExpanded] = useState(false);
  const readerPages = useRef(new Map());
  const readerSerial = useRef(0);
  const [menu, setMenu] = useState(null); // { card, at }
  const [status, setStatus] = useState('');
  const [undo, setUndo] = useState(null); // { message, run }: offered while its message shows
  const [naming, setNaming] = useState(null); // a name being asked for (NameSheet's props)
  const [actions, setActions] = useState(null); // { at, items }: a menu that isn't a card's
  const [sourcing, setSourcing] = useState(false);
  const [quoting, setQuoting] = useState(null); // Same Book: { source, sourceId }
  const [contributed, setContributed] = useState([]); // card templates from community add-ons
  const [flashCard, setFlashCard] = useState(null); // iPad: a card opened beside Flashcards
  const [mapCard, setMapCard] = useState(null); // iPad: a card opened beside the map
  const [mapBoard, setMapBoard] = useState(() => localStorage.getItem('mobile-map'));
  const [mapWide, setMapWide] = useState(false); // iPad: the map has the whole width
  const [flashcardsDue, setFlashcardsDue] = useState(0);
  const openSerial = useRef(0);
  const rowAct = useRef({});
  const relocateNow = useRef(null);

  // A card the editor saved, created or renamed: its row in the list shows the new text and date at once.
  const cardSaved = useCallback((entry, previousId = null) => {
    if (!entry?.id) return;
    setLibrary(state => state && ({ ...state,
      cards: [...state.cards.filter(item => item.id !== entry.id && item.id !== previousId), entry] }));
  }, []);

  // The app opens where it was left: the same list, card or chapter, and line.
  const resumed = useRef(false);
  const resume = result => {
    if (resumed.current || !result) return;
    resumed.current = true;
    const place = resumePlace({ key: result.recovery_key, cards: result.cards, folders: result.folders });
    if (!place) return;
    setSelection(place.selection);
    if (place.open) setOpen({ id: place.open, serial: ++openSerial.current });
    if (place.writing) setWriting({ id: place.writing, serial: ++openSerial.current });
    setScreen(place.screen);
  };
  useEffect(() => {
    if (library && resumed.current) keepPlace({ key: library.key, selection, screen, open: open?.id ?? null, writing: writing?.id ?? null });
  }, [library?.key, selection, screen, open?.id, writing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadVault = useCallback(result => {
    resume(result);
    setLibrary(result ? { session: result.session, key: result.recovery_key, name: result.name, cards: result.cards, folders: result.folders, waiting: result.waiting ?? 0 } : null);
    if (!result) return;
    setProblem('');
    void recoverUnsaved({ key: result.recovery_key, left: result.recovery, cards: result.cards }).then(back => {
      if (!back.length) return;
      const ids = new Set(back.map(card => card.id));
      setLibrary(state => state && state.key === result.recovery_key ? { ...state, cards: [...state.cards.filter(card => !ids.has(card.id)), ...back] } : state);
      setStatus(back.length === 1 ? `Unsaved writing was put back in “${back[0].title}”.` : `Unsaved writing was put back in ${back.length} cards.`);
    });
  }, []);

  // Words chosen with a trackpad or mouse get the small formatting menu; a finger or Pencil has iOS's own menu there
  // and the bar above the keyboard (touch.css). A finger on the menu itself doesn't put it away.
  useEffect(() => {
    const pointed = event => {
      if (event.target.closest?.('.nb-format-tooltip')) return;
      document.documentElement.classList.toggle('nb-cursor', event.pointerType === 'mouse');
    };
    window.addEventListener('pointerdown', pointed, true);
    return () => window.removeEventListener('pointerdown', pointed, true);
  }, []);

  useEffect(() => {
    invoke('reopen_vault').then(loadVault, error => { setLibrary(null); setProblem(String(error.message ?? error)); });
    const stops = [];
    const follow = (event, handle) => listen(event, ({ payload }) => handle(payload)).then(stop => stops.push(stop));
    follow('vault-changed', payload => setLibrary(state => applyChanges(state, payload)));
    // The vault's CSS snippets and its community add-ons' notices (the backend runs both, as on the Mac).
    follow('snippets-changed', payload => applySnippets(Array.isArray(payload) ? payload : []));
    follow('addon-notice', ({ addon, message }) => setStatus(`${addon}: ${message}`));
    return () => stops.forEach(stop => stop());
  }, [loadVault]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), undo?.message === status ? 9000 : 5000); // Swift clears the status after 5 s; longer to reach for Undo
    return () => clearTimeout(timer);
  }, [status, undo]);

  // Search: the core's index, as the desktop library search.
  useEffect(() => {
    const words = query.trim();
    if (!library || !words) { setMatches(null); return; }
    let current = true;
    const timer = setTimeout(() => invoke('search_cards', { query: words, manuscripts: false })
      .then(({ ids, ranked }) => { if (current) setMatches(Object.assign(new Map(ids.map((id, at) => [id, at])), { ranked })); }, error => { if (current) setStatus(String(error)); }), 120);
    return () => { current = false; clearTimeout(timer); };
  }, [query, library?.session]);

  const folder = selection.kind === 'folder' ? selection.path : null;
  const cards = useMemo(() => (library ? visibleCards(library.cards, { folder, matches }) : []), [library, folder, matches]);
  // A folder lists its PDFs after its cards (the desktop's folder Media), so Attachments isn't empty.
  const [folderPdfs, setFolderPdfs] = useState([]);
  useEffect(() => {
    if (!library?.key || folder == null) { setFolderPdfs([]); return; }
    let current = true;
    invoke('reader_media', { vaultKey: library.key }).then(files => {
      if (current) setFolderPdfs(pdfChoices(files, query).filter(item => item.path.startsWith(folder + '/')));
    }, () => { if (current) setFolderPdfs([]); });
    return () => { current = false; };
  }, [library, folder, query]);
  const folders = useMemo(() => sidebarFolders(noteFolders(library?.folders ?? [], library?.cards ?? [])), [library?.folders, library?.cards]);
  // Nested folders fold (Wilbur, 12 Dec): a folder with subfolders has a disclosure arrow; subfolders start folded,
  // and which are open is remembered. The open folder's parents stay unfolded so it is always visible.
  const [openFolders, setOpenFolders] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem('m-open-folders') ?? '[]')); } catch { return new Set(); }
  });
  function toggleFolder(path) {
    setOpenFolders(previous => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path); else next.add(path);
      localStorage.setItem('m-open-folders', JSON.stringify([...next]));
      return next;
    });
  }
  const exposition = selection.kind === 'exposition';
  const flashcards = selection.kind === 'flashcards';
  const mapsShown = selection.kind === 'maps';
  const debateOn = useAddonOn('debate');
  const debateShown = selection.kind === 'debate' && debateOn;
  const canvasShown = mapsShown || debateShown; // the whole width is the canvas's, a card opens beside it
  const indexShown = selection.kind === 'index';
  const [filing, setFiling] = useState(null); // the card Add to Index… was chosen for
  const manuscripts = useMemo(() => (library ? manuscriptList(library.cards) : []), [library]);
  // How many are due, counted again when cards change and when a study session ends.
  useEffect(() => {
    if (!library?.key || flashcards) return undefined;
    let live = true;
    const timer = setTimeout(() => invoke('flashcards_due', { vaultKey: library.key }).then(due => { if (live) setFlashcardsDue(due); }, () => {}), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [library?.key, library?.cards, flashcards]);

  const refresh = () => invoke('refresh_vault', { session: library.session });
  /** Moves or renames files (links follow), then shows what is open at its new place. */
  async function relocate(request, undoing = false) {
    const now = await settleEditors(); // what is open is saved first: a move must not leave typed words behind
    const result = await invoke('relocate', { request: request.ids ? { ...request, ids: request.ids.map(now) } : request, expected: {} });
    const moved = new Map(result.moved.map(item => [item.from, item.to]));
    if (result.folder) writeFolderLabels(library.key, movedFolderLabels(readFolderLabels(library.key), result.folder.from, result.folder.to));
    await refresh();
    openSerial.current++;
    if (moved.has(open?.id)) setOpen({ id: moved.get(open.id), serial: openSerial.current });
    if (moved.has(writing?.id)) setWriting({ id: moved.get(writing.id), serial: openSerial.current });
    if (beside && moved.has(beside)) setBeside(moved.get(beside));
    const summary = relocationSummary(request, result);
    if (undoing) setStatus('Moved back.');
    else if (summary) {
      setStatus(summary.message);
      setUndo(summary.undo ? { message: summary.message, run: async () => { for (const back of [summary.undo].flat()) await relocateNow.current(back, true); } } : null);
    }
    return result;
  }
  /** A document's or chapter's colour label, from the writing list: what is open is saved first, then shown again with it. */
  async function colorCard(id, value) {
    const now = (await settleEditors())(id);
    const expected = await invoke('read_card', { id: now });
    const edit = await invoke('card_metadata_edit', { id: now, text: expected, change: { field: 'color', value } });
    if (!edit) return;
    await invoke('save_card', { id: now, text: expected.slice(0, edit.from) + edit.insert + expected.slice(edit.to), expected, metadataOnly: true });
    await refresh();
    openSerial.current++;
    if (writing?.id === now) setWriting({ id: now, serial: openSerial.current });
    if (open?.id === now) setOpen({ id: now, serial: openSerial.current });
  }
  relocateNow.current = relocate; // undoing works on what is open then, not on what was open at the move
  const flashcardFiles = {
    moveCards: async (ids, folder) => Boolean(await relocate({ kind: 'moveCards', ids, folder, preserveKind: true, asCard: false })),
    moveFolder: (path, into) => relocate({ kind: 'moveFolder', path, into, preserveKind: true }),
    renameFolder: (path, name) => relocate({ kind: 'renameFolder', path, name, preserveKind: true }),
    cardsIn: path => library.cards.filter(card => card.id.startsWith(`${path}/`)),
  };
  const newFolder = () => setNaming({ title: folder ? `New Folder in ${listTitle(folder)}` : 'New Folder', label: 'Folder name', action: 'Create', done: async name => {
    const path = await invoke('create_folder', { parent: folder ?? '', name });
    setLibrary(state => state && ({ ...state, folders: [...new Set([...state.folders, path])] }));
    setSelection({ kind: 'folder', path });
    setScreen('cards');
  } });
  async function saveSource(fields, citation, _quotes, anyway) {
    const sources = library.cards.filter(card => card.kind === 'bibliography' && !card.manuscript).map(card => ({ id: card.id, title: card.title }));
    const result = await saveSourceCard({ vaultKey: library.key, fields, citation, anyway, sources, folders: library.folders });
    if (result.duplicate) return result;
    cardSaved(result.card);
    if (result.newFolder) void refresh();
    setSourcing(false);
    haptics.done();
    setStatus(`Saved in ${result.folder}.`);
    openCard(result.card.id);
    return undefined;
  }

  // Same Book: a new Research card from what the open card cites, or from the source used last.
  const readCard = id => invoke('read_card', { id });
  const lastSource = `last-library-source:${library?.key}`;
  async function sameBook(card = null) {
    setSheet(null);
    try {
      const book = await bookFor(card, library.cards, readCard, localStorage.getItem(lastSource));
      if (book) setQuoting(book); else setSourcing(true); // no sources yet: the first one is made here
    } catch (error) { setStatus(String(error.message ?? error)); }
  }
  async function saveQuote(kind, text, another) {
    const result = await invoke('create_card', { kind, text, folder: null });
    if (!result) throw new Error('Give the card a title or write some text first.');
    cardSaved(result.card);
    haptics.done();
    setStatus(`Saved “${result.card.title}”.`);
    if (!another) setQuoting(null);
    return result.card;
  }

  function openManuscript(id) {
    openSerial.current++;
    setWriting({ id, serial: openSerial.current });
    setScreen('card');
  }
  function newManuscript(into = writingRoot(library.folders)) {
    openSerial.current++;
    setWriting({ draft: true, folder: into, serial: openSerial.current });
    setScreen('card');
  }

  // Deep links (notebauer://card/…) from other apps or a link in a card: the card opens, found by its
  // uid after a rename or move, else by its path (core/deep-links.ts, as on the desktop).
  function copyDeepLink(entry) {
    const link = entry && cardDeepLink(entry, library?.name);
    if (!link) { setStatus('Only cards in the vault have deep links.'); return; }
    void navigator.clipboard?.writeText(link).then(() => setStatus('Deep link copied.'), () => setStatus('Could not copy the deep link.'));
  }
  const [linkSignal, setLinkSignal] = useState(1);
  useEffect(() => {
    const arrived = () => setLinkSignal(value => value + 1);
    window.addEventListener('notebauer-card-link', arrived); // iOS (capacitor-bridge.ts)
    let stop = null, live = true;
    void listen('notebauer-card-link', arrived).then(unlisten => { if (live) stop = unlisten; else unlisten(); }, () => {}); // the desktop shell
    return () => { live = false; stop?.(); window.removeEventListener('notebauer-card-link', arrived); };
  }, []);
  // Pages and passages shared from Safari and other apps become cards as soon as the app is in front.
  const takingShared = useRef(false);
  useEffect(() => {
    const bridge = window.notebauer.universal;
    if (!library?.key || typeof bridge.sharedClips !== 'function') return undefined;
    const take = async () => {
      if (document.visibilityState !== 'visible' || takingShared.current) return;
      takingShared.current = true;
      try {
        const cards = await takeShared({ bridge, create: async ({ kind, text }) => {
          const made = await invoke('create_card', { kind, text, vaultKey: library.key, folder: null });
          if (made) cardSaved(made.card);
          return made;
        } });
        if (cards.length) setStatus(cards.length === 1 ? `Added “${cards[0].title}”.` : `Added ${cards.length} cards you shared.`);
      } catch (error) { setStatus(`Couldn't add what you shared yet: ${error?.message ?? error} It is kept, and tried again next time.`); }
      finally { takingShared.current = false; }
    };
    void take();
    document.addEventListener('visibilitychange', take);
    return () => document.removeEventListener('visibilitychange', take);
  }, [library?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const takingLinks = useRef(false);
  useEffect(() => {
    if (!library || takingLinks.current) return;
    takingLinks.current = true;
    void invoke('take_card_links').then(values => {
      const target = (values ?? []).map(parseCardDeepLink).filter(Boolean).at(-1);
      if (!target) return;
      const entry = resolveCardDeepLink(target, library.cards, library.name);
      if (!entry) { setStatus(missedCardLinkMessage(target, library.name)); return; }
      if (entry.manuscript) openManuscript(entry.id); else openCard(entry.id);
    }, () => {}).finally(() => { takingLinks.current = false; });
  }, [linkSignal, Boolean(library)]); // eslint-disable-line react-hooks/exhaustive-deps

  function openCard(id, { besides = false } = {}) {
    if (flashcards && layout === 'regular') { setFlashCard(id); return; }
    if (canvasShown && layout === 'regular') { setMapCard({ id, serial: ++openSerial.current }); return; }
    if (exposition) setSelection({ kind: 'all' });
    if (besides && layout === 'regular' && open?.id && open.id !== id) { setBeside(id); return; }
    openSerial.current++;
    setOpen({ id, serial: openSerial.current });
    setScreen('card');
  }

  async function newCard(kind, related = null, template = null) {
    try {
      const parent = related?.number ?? null;
      const continuation = Boolean(related?.continuation);
      const timestamp = kind === 'zettel' && !parent ? zettelTimestamp(interfacePreferences(localStorage).zettelIdStyle) : null;
      let text = await invoke('begin_draft', { kind, portrait: localStorage.getItem('card-orientation') === 'portrait', parent, continuation, timestamp,
        template: template?.markdown == null ? template?.key ?? null : null });
      text = templatedDraft(text, kind, template);
      // As on the desktop: a continued or branched card links back to the card it came from.
      if (related) text += `${text.endsWith('\n') ? '' : '\n'}Related: ${cardLink(related.id, library.cards)} — ${continuation ? 'continues' : 'branches from'} this card.\n`;
      const folderKind = folder?.split('/')[0].toLowerCase();
      const draftFolder = related ? (related.id.includes('/') ? related.id.slice(0, related.id.lastIndexOf('/')) : null)
        : folderKind === kind ? folder : null;
      openSerial.current++;
      setOpen({ draft: { kind, text, parent, continuation, folder: draftFolder, template: Boolean(template) }, serial: openSerial.current });
      setBeside(null);
      setSheet(null);
      setScreen('card');
    } catch (error) { setStatus(String(error.message ?? error)); }
  }

  // As on the Mac: from a source's card, a numbered Zettel that links back to it.
  const newIdea = card => newCard('zettel', null, { key: 'linked-idea', markdown: `# Idea\n\n\n\n## Related cards\n\n- ${cardLink(card.id, library.cards)} — develops this card.\n` });

  async function trash(card) {
    setMenu(null);
    try {
      const id = (await settleEditors())(card.id);
      if (id !== card.id) card = { ...card, id };
      const text = await invoke('read_card', { id: card.id });
      await invoke('trash_card', { id: card.id, expected: text });
      // The row goes now: iOS sends no change event for our own trash (the Mac's watcher does).
      setLibrary(state => state && ({ ...state, cards: state.cards.filter(item => item.id !== card.id) }));
      if (open?.id === card.id) { setOpen(null); setScreen('cards'); }
      if (writing?.id === card.id) { setWriting(null); setScreen('cards'); }
      if (beside === card.id) setBeside(null);
      const message = `Moved “${card.title}” to the Trash.`;
      const shown = open?.id === card.id ? 'card' : writing?.id === card.id ? 'writing' : null;
      setStatus(message);
      setUndo({ message, run: async () => {
        const back = await invoke('restore_card', { id: card.id, text });
        cardSaved(back);
        if (shown) {
          (shown === 'card' ? setOpen : setWriting)({ id: back.id, serial: ++openSerial.current });
          setScreen('card');
        }
        setStatus(`Put back “${card.title}”.`);
      } });
    } catch (error) { setStatus(String(error.message ?? error)); }
  }

  async function share(card) {
    setMenu(null);
    try {
      const text = await invoke('read_card', { id: card.id });
      await invoke('export_pdf', exportArgs(card.id, text));
    } catch (error) { setStatus(String(error.message ?? error)); }
  }

  function openReader(target) {
    setSheet(null);
    if (layout === 'regular' && (flashcards || canvasShown)) setSelection({ kind: 'all' }); // no room for a book there
    setReading({ ...target, page: target.page ?? readerPages.current.get(target.id) ?? (/\.epub$/i.test(target.id) ? undefined : 1), // a book remembers its own chapter
      key: ++readerSerial.current, from: screen === 'reader' ? reading?.from ?? 'cards' : screen });
    setScreen('reader');
    if (layout === 'regular') makeRoom(true); // the Reader needs the room, like Open Beside
  }

  function closeReader() {
    setReading(null);
    setReaderExpanded(false);
    makeRoom(Boolean(beside));
    setScreen(current => (current === 'reader' ? (reading?.from === 'card' && open ? 'card' : reading?.from === 'library' ? 'library' : 'cards') : current));
  }

  // A card made from a highlight: listed at once, and opened when asked (the desktop's showReaderCard).
  // On iPhone a card just made stays in the list (the Reader keeps the screen); Open Card opens it.
  function showReaderCard(entry, show, { made = false } = {}) {
    if (made) madeFromPassage(entry);
    setLibrary(state => state && ({ ...state, cards: [...state.cards.filter(item => item.id !== entry.id), entry] }));
    if (show && !(made && (layout === 'compact' || (exposition && writing)))) { // what is being written stays too
      setReaderExpanded(false);
      if (layout === 'compact') setReading(current => current && { ...current, from: 'card' });
      openCard(entry.id);
    }
  }

  function followLink(value, wiki, source) {
    try {
      const pdf = pdfLink(value, wiki, source);
      if (pdf) {
        if (!wiki) { openReader(pdf); return; }
        void invoke('reader_media', { vaultKey: library.key }).then(files => openReader({ ...pdf, id: matchWikiPdf(pdf.id, files) }), error => setStatus(String(error.message ?? error)));
        return;
      }
      if (!wiki && /^[a-z][a-z\d+.-]*:/i.test(value.trim())) {
        void invoke('open_external_card_link', { value }).catch(error => setStatus(String(error.message ?? error)));
        return;
      }
      const { entry, newTitle } = resolveCardLink(value, wiki, source, library?.cards ?? []);
      if (entry) openCard(entry.id, { besides: layout === 'regular' });
      else if (newTitle) {
        void invoke('open_or_create_linked_quick_card', { title: newTitle }).then(card => openCard(card.id), error => setStatus(String(error.message ?? error)));
      }
    } catch (error) { setStatus(String(error.message ?? error)); }
  }

  // Keyboard shortcuts that work anywhere, the same as the Mac's. An open card or chapter takes its own first (cardShortcuts).
  useEffect(() => {
    const keys = event => {
      if (!event.metaKey || !library || event.defaultPrevented) return;
      const key = event.key.toLowerCase(), { code } = event;
      if ((key === 'k' || key === 'o') && !event.altKey && !event.shiftKey) { event.preventDefault(); setSheet('quick'); }
      else if (key === ',') { event.preventDefault(); setSheet('settings'); }
      else if (code === 'KeyB' && event.altKey && !event.shiftKey) { event.preventDefault(); setSelection({ kind: 'maps' }); setMapCard(null); setScreen('cards'); }
      else if (code === 'KeyB' && event.shiftKey && !event.altKey) { event.preventDefault(); setSheet(null); setSourcing(true); }
      else if (code === 'KeyD' && event.shiftKey && !event.altKey) { event.preventDefault(); void sameBook(); }
      else if (key === 'n' && event.shiftKey && !event.altKey) { event.preventDefault(); void newCard('quick'); }
      else if (key === 'n' && !event.altKey) { event.preventDefault(); void newCard('zettel'); }
      // ⌥⌘F searches the card list, and so does ⌘F with nothing open to look in; on iPhone the list comes forward first.
      else if ((key === 'f' || code === 'KeyF') && !event.shiftKey) {
        event.preventDefault();
        if (layout === 'compact') setScreen('cards'); else if (cardOnly) setCardOnly(false);
        requestAnimationFrame(() => document.querySelector('.m-cards .m-search input')?.focus());
      }
      else if (event.code === 'KeyR' && event.altKey) { event.preventDefault(); setSheet('pdfs'); }
      else if (key === 's' && event.ctrlKey && layout === 'regular') { event.preventDefault(); setCardOnly(value => !value); }
      else if (event.key === 'Escape') setSheet(null);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  if (library === undefined) return <Opening reload={() => window.location.reload()} choose={() => invoke('choose_vault').then(result => { if (result) loadVault(result); }, error => setProblem(String(error.message ?? error)))} />;
  if (!library) {
    return <main className="m-app m-welcome">
      <div className="m-welcome-icon" aria-hidden="true">▤</div>
      <h1>Notebauer</h1>
      <p className="m-secondary">Choose your notes folder: the same iCloud Drive folder your Mac uses keeps both in step.</p>
      <button className="m-prominent" onClick={() => invoke('choose_vault').then(loadVault, error => setProblem(String(error.message ?? error)))}>Choose Notes Folder</button>
      {problem && <p className="m-problem">{problem}</p>}
    </main>;
  }

  const sidebar = <nav className="m-column m-sidebar" aria-label="Library" onClick={event => { if (event.target.closest('li button') && !event.target.closest('.m-folder-disclosure')) setLibraryShown(false); }}>
    <header className={`m-bar${sidebarPast ? ' m-bar-scrolled' : ''}`}><h1>Notebauer</h1><button className="m-icon" aria-label="Settings" onClick={() => setSheet('settings')}><Glyph name="settings" size={22} /></button></header>
    <div className="m-scroll" onScroll={sidebarScroll}>
      <h2 className="m-large-title" aria-hidden="true">Notebauer</h2>
      <h2 className="m-section">Library</h2>
      <ul className="m-list m-inset">
        <li><button aria-current={selection.kind === 'all' ? 'true' : undefined} onClick={() => { setSelection({ kind: 'all' }); setScreen('cards'); }}>
          <Glyph name="cards" className="m-glyph" />All Cards<span className="m-count">{library.cards.filter(card => !card.manuscript && !card.flashcard).length}</span></button></li>
        <li><button aria-current={flashcards ? 'true' : undefined} onClick={() => { setSelection({ kind: 'flashcards' }); setFlashCard(null); setScreen('cards'); }}>
          <Glyph name="flashcards" className="m-glyph" />Flashcards{flashcardsDue > 0 && <span className="m-count">{flashcardsDue} due</span>}</button></li>
        <li><button aria-current={mapsShown ? 'true' : undefined} onClick={() => { setSelection({ kind: 'maps' }); setMapCard(null); setScreen('cards'); }}>
          <Glyph name="mindmap" className="m-glyph" />Maps</button></li>
        {debateOn && <li><button aria-current={debateShown ? 'true' : undefined} onClick={() => { setSelection({ kind: 'debate' }); setMapCard(null); setScreen('cards'); }}>
          <Glyph name="debate" className="m-glyph" />Debate</button></li>}
        <li><button aria-current={indexShown ? 'true' : undefined} onClick={() => { setSelection({ kind: 'index' }); setScreen('cards'); }}>
          <Glyph name="index" className="m-glyph" />Index</button></li>
        <li><button aria-current={reading ? 'true' : undefined} onClick={() => setSheet('pdfs')}><Glyph name="research" className="m-glyph" />Books and PDFs</button></li>
        <li><button aria-current={exposition ? 'true' : undefined} onClick={() => { setSelection({ kind: 'exposition' }); setScreen('cards'); }}>
          <Glyph name="exposition" className="m-glyph" />Exposition<span className="m-count">{manuscripts.length}</span></button></li>
      </ul>
      <h2 className="m-section">Folders</h2>
      <ul className="m-list m-inset">
        {folders.filter(item => {
          const parts = item.path.split('/');
          return parts.slice(1).every((_, i) => {
            const parent = parts.slice(0, i + 1).join('/');
            return openFolders.has(parent) || folder === parent || folder?.startsWith(parent + '/');
          });
        }).map(item => {
          const nested = folders.some(other => other.path.startsWith(item.path + '/'));
          const open = nested && (openFolders.has(item.path) || Boolean(folder?.startsWith(item.path + '/')));
          return <li key={item.path} className="m-folder-row">
            {nested && <button type="button" className="m-folder-disclosure" aria-label={`${open ? 'Fold' : 'Unfold'} ${item.name}`} aria-expanded={open}
              style={{ left: 2 + item.depth * 16 }} onClick={event => { event.stopPropagation(); toggleFolder(item.path); }}>
              <Glyph name="disclosure" size={14} /></button>}
            <button style={{ paddingLeft: 26 + item.depth * 16 }}
              aria-current={folder === item.path ? 'true' : undefined} onClick={() => { setSelection({ kind: 'folder', path: item.path }); setScreen('cards'); }}>
              <Glyph name="folderFill" className="m-glyph m-folder-glyph" />{item.name}</button></li>;
        })}
      </ul>
    </div>
  </nav>;

  const libraryBack = <button className="m-back" onClick={() => (layout === 'compact' ? setScreen('library') : setLibraryShown(true))}>‹ Library</button>;
  const manuscriptsList = <section className="m-column m-cards" aria-label="Exposition">
    <header className="m-bar">{libraryBack}<h1>Exposition</h1><span className="m-icon" /></header>
    <h2 className="m-large-title" aria-hidden="true">Exposition</h2>
    <Expositions library={library} active={writing?.id} draft={layout === 'regular' && writing?.draft ? { title: 'Untitled', draftFolder: writing.folder } : null}
      open={openManuscript} create={newManuscript} relocate={relocate} refresh={refresh} trash={trash} colorCard={colorCard} setStatus={setStatus}
      showMenu={(at, items) => setActions({ at, items })} ask={setNaming} />
  </section>;

  const flashcardsScreen = flashcards && <section className="m-column m-cards m-flashcards" aria-label="Flashcards">
    <FlashcardsView vaultKey={library.key} leading={layout === 'compact' ? libraryBack : null} busy={false} close={() => { setSelection({ kind: 'all' }); setScreen('library'); }}
      openCard={id => openCard(id)} openLink={followLink} ankiTools={[]} runTool={() => {}} files={flashcardFiles}
      offer={null} tookOffer={() => {}} />
  </section>;

  // The Mac's menus for a map, as this app's own: a part with more in it opens in its place.
  const mapMenu = (at, items) => setActions({ at, items: items.filter(item => item !== '-' && !item.disabled && (!item.children || item.children.some(child => !child.disabled)))
    .map(item => [item.children ? `${item.label} ›` : item.label, item.children ? () => mapMenu(at, item.children) : () => item.run(), item.destructive || /^Remove/.test(item.label)]) });
  const chooseMap = id => { setMapBoard(id); if (id) localStorage.setItem('mobile-map', id); else localStorage.removeItem('mobile-map'); };
  const canvasTouch = { compact: layout === 'compact', leading: layout === 'compact' ? <button className="m-back" aria-label="Library" onClick={() => setScreen('library')}>‹</button> : mapCard ? null
        : <button className="m-icon" aria-label={mapWide ? 'Show Library' : 'Hide Library'} onClick={() => setMapWide(value => !value)}><Glyph name={mapWide ? 'showLibrary' : 'hideLibrary'} size={22} /></button> };
  const mapScreen = mapsShown && <section className="m-column m-maps" aria-label="Maps">
    <MapView vaultKey={library.key} cards={library.cards} boardId={mapBoard} chooseBoard={chooseMap} openCard={card => openCard(card.id)} onCreatedCard={card => cardSaved(card)}
      showMenu={(event, items) => mapMenu({ x: event.clientX, y: event.clientY }, items)} copyDeepLink={copyDeepLink} busy={false} portrait={localStorage.getItem('card-orientation') === 'portrait'}
      reveal={id => { const place = folderOf(id); setSelection(place ? { kind: 'folder', path: place } : { kind: 'all' }); setScreen('cards'); }}
      manuscripts={[]} sendResearch={null} createSection={null} dropResearch={null} close={() => { setSelection({ kind: 'all' }); setScreen('library'); }}
      touch={canvasTouch} />
  </section>;

  const debateScreen = debateShown && <section className="m-column m-maps" aria-label="Debate">
    <DebateView vaultKey={library.key} cards={library.cards} openCard={card => openCard(card.id)} onCreatedCard={card => cardSaved(card)} busy={false}
      portrait={localStorage.getItem('card-orientation') === 'portrait'} showMenu={(event, items) => setActions({ at: { x: event.clientX, y: event.clientY }, items })}
      touch={{ ...canvasTouch, settle: settleEditors, changed: refresh }} />
  </section>;

  // Rows are drawn again only when their own card changes, so what they do is looked up when they are used.
  rowAct.current = { open: card => openCard(card.id), trash: card => trash(card), menu: (card, at) => setMenu({ card, at }) };
  const today = new Date().toDateString(); // the dates say "Today": at midnight every row is drawn again

  const newSubject = () => setNaming({ title: 'New Subject', label: 'Subject', action: 'Create', done: async name => {
    const card = await fileUnder(name);
    cardSaved(card);
    openCard(card.id);
  } });
  const indexScreen = indexShown && <IndexList library={library} back={libraryBack} openId={layout === 'regular' ? open?.id : null} open={id => openCard(id)} newSubject={newSubject} changed={refresh} setStatus={setStatus} />;

  const list = indexShown ? indexScreen : debateShown ? debateScreen : mapsShown ? mapScreen : flashcards ? flashcardsScreen : exposition ? manuscriptsList : <section className="m-column m-cards" aria-label={listTitle(folder)}>
    <header className={`m-bar${listPast ? ' m-bar-scrolled' : ''}`}>
      {libraryBack}
      <h1>{listTitle(folder)}</h1>
      <button className="m-icon" aria-label="New Card" title="New Card" onClick={() => setSheet('new')}><Glyph name="compose" size={22} /></button>
    </header>
    <div className="m-scroll" onScroll={listScroll}>
    <h2 className="m-large-title" aria-hidden="true">{listTitle(folder)}<span className="m-large-count">{cards.length} {cards.length === 1 ? 'card' : 'cards'}</span></h2>
    <div className="m-search"><input type="search" placeholder="Search cards" aria-label="Search cards" value={query} onChange={event => setQuery(event.target.value)} /></div>
    {library.waiting > 0 && <p className="m-footnote m-waiting" role="status">{library.waiting === 1 ? 'One card is' : `${library.waiting} cards are`} still downloading from iCloud.</p>}
    <ul className="m-list m-rows">
      {cards.map(card => <CardRow key={card.id} card={card} selected={open?.id === card.id} width={width} today={today} act={rowAct} />)}
      {!cards.length && !folderPdfs.length && <li className="m-empty">{query ? 'No cards match.' : 'No cards here yet.'}</li>}
    </ul>
    {folderPdfs.length > 0 && <>
      <h2 className="m-section">Books and PDFs</h2>
      <ul className="m-list m-rows m-folder-pdfs">{folderPdfs.map(item => <li key={item.path}>
        <button className="m-two-line" aria-current={reading?.id === item.path ? 'true' : undefined} onClick={() => openReader({ id: item.path })}>
          <span>{item.name.replace(/\.(pdf|epub)$/i, '')}</span>{item.folder !== folder && <span className="m-row-detail">{item.folder}</span>}</button></li>)}</ul>
    </>}
    </div>
  </section>;

  const cardTools = { addToIndex: setFiling, newIdea, sameBook, relocate, trash, copyDeepLink, openLinked: id => openCard(id), showMenu: (at, items) => setActions({ at, items }) };
  const detail = open
    ? <div className="m-column m-detail">
      <CardDetail key={open.serial} entry={open} library={library} saved={cardSaved} width={layout === 'regular' ? (cardOnly ? width : width - padSide) / (beside ? 2 : 1) : width} compact={layout === 'compact'}
        back={() => setScreen('cards')} cardOnly={layout === 'regular' ? cardOnly : null} toggleColumns={() => setCardOnly(value => !value)} setStatus={setStatus} followLink={followLink} opened={id => setOpen(current => ({ ...current, id, draft: undefined }))}
        newRelated={(card, continuation) => newCard('zettel', { ...card, continuation })} {...cardTools} />
      {beside && layout === 'regular' && <CardDetail key={`beside-${beside}`} entry={{ id: beside }} library={library} saved={cardSaved} width={(cardOnly ? width : width - padSide) / 2} besides
        close={() => setBeside(null)} setStatus={setStatus} followLink={followLink} />}
    </div>
    : <div className="m-column m-detail m-unavailable"><div className="m-empty">
      <p>No card open</p><p className="m-secondary">Choose one from the list, or write a new one.</p></div></div>;

  const placement = reading ? readerPlacement(layout, { cardOpen: Boolean(exposition ? writing : open), expanded: readerExpanded }) : null;
  const reader = reading && <div className="m-reader">
    <PdfReader touch={readerTouch} key={reading.key} source={reading} vaultKey={library.key} expanded={placement === 'alone' && layout === 'regular'}
      toggleExpanded={layout === 'regular' && (exposition ? writing : open) ? () => setReaderExpanded(value => !value) : null} close={closeReader}
      rememberPage={(id, page) => readerPages.current.set(id, page)} libraryCards={library.cards}
      preferredCardMode={localStorage.getItem('reader-card-mode') ?? 'quick'} changePreferredCardMode={value => localStorage.setItem('reader-card-mode', value)}
      parentCard={null} showReaderCard={showReaderCard} />
  </div>;
  const manuscriptDetail = writing
    ? <div className="m-column m-detail"><ManuscriptDetail key={writing.serial} entry={writing} compact={layout === 'compact'} back={() => setScreen('cards')}
      setStatus={setStatus} opened={id => { setWriting(current => ({ ...current, id, draft: undefined })); void refresh(); }} library={library}
      openChapter={openManuscript} wide={layout === 'regular' && !reading ? listHidden : null} toggleWide={toggleManuscriptWide} roomy={layout === 'regular' && width >= 760 && !reading} wideScreen={width >= 1000} lendList={setListLent} />{placement === 'beside' && reader}</div>
    : <div className="m-column m-detail m-unavailable"><div><div className="m-welcome-icon" aria-hidden="true">≡</div>
      <h2>Nothing Open</h2><p className="m-secondary">Choose something to write in, or start a new document.</p></div></div>;
  const regularDetail = canvasShown ? (mapCard ? <div className="m-column m-detail"><CardDetail key={`map-${mapCard.serial}`} entry={{ id: mapCard.id }} library={library} saved={cardSaved}
      width={width / 2} besides close={() => setMapCard(null)} setStatus={setStatus} followLink={followLink} /></div> : null)
    : flashcards ? (flashCard ? <div className="m-column m-detail"><CardDetail key={`flash-${flashCard}`} entry={{ id: flashCard }} library={library} saved={cardSaved}
      width={(width - padSide) / 2} besides close={() => setFlashCard(null)} setStatus={setStatus} followLink={followLink} /></div> : null)
    : placement === 'alone' ? <div className="m-column m-detail">{reader}</div> : exposition ? manuscriptDetail
    : placement === 'beside' ? <div className="m-column m-detail">{open && <CardDetail key={open.serial} entry={open} library={library} saved={cardSaved} width={(cardOnly ? width : width - padSide) / 2}
      back={() => setScreen('cards')} cardOnly={cardOnly} toggleColumns={() => setCardOnly(value => !value)} setStatus={setStatus} followLink={followLink}
      opened={id => setOpen(current => ({ ...current, id, draft: undefined }))} newRelated={(card, continuation) => newCard('zettel', { ...card, continuation })} {...cardTools} />}{reader}</div>
    : detail;
  const compactBack = () => (screen === 'reader' ? closeReader() : setScreen(backFrom(screen) ?? screen));

  return <main className={`m-app m-${layout}`} data-screen={screen}>
    {layout === 'regular'
      ? <div className={`m-columns${flashcards && flashCard ? ' m-flash-beside' : ''}${canvasShown ? mapCard ? ' m-map-beside' : mapWide ? ' m-card-only' : '' : ''}${(cardOnly && !canvasShown && !exposition && !flashcards && (open || reading)) || (exposition && (reading || (writing && listHidden))) ? ' m-card-only' : ''}`}>
        {flashcards || canvasShown || libraryShown ? sidebar : list}{flashcards || canvasShown ? list : null}{regularDetail}</div>
      : <EdgeStack screen={screen} width={width} back={compactBack}>
        {screen === 'reader' && reading ? <div className="m-column m-detail">
          <header className="m-bar"><button className="m-back" onClick={closeReader}>‹ {reading.from === 'card' && open ? 'Card' : reading.from === 'library' ? 'Library' : 'Cards'}</button><h1>{reading.id.split('/').pop().replace(/\.(pdf|epub)$/i, '')}</h1><span className="m-icon" /></header>
          {reader}</div>
          : screen === 'library' ? sidebar : flashcards || canvasShown ? (screen === 'card' && open ? detail : list) : exposition ? (screen === 'card' && writing ? manuscriptDetail : list) : screen === 'cards' || !open ? list : detail}
      </EdgeStack>}
    {status && <div className="m-status" role="status">{status}{undo?.message === status && <button className="m-status-undo" onClick={() => {
      setUndo(null);
      setStatus('');
      undo.run().catch(error => setStatus(`Couldn't undo: ${error?.message ?? error}`));
    }}>Undo</button>}</div>}
    {menu && <ActionMenu at={menu.at} close={() => setMenu(null)} items={[
      ['Open', () => { setMenu(null); if (menu.card.manuscript) openManuscript(menu.card.id); else openCard(menu.card.id); }],
      ...(layout === 'regular' && !menu.card.manuscript && open?.id && open.id !== menu.card.id ? [['Open Beside', () => { setMenu(null); setBeside(menu.card.id); }]] : []),
      ['Share PDF…', () => share(menu.card)],
      ...(menu.card.manuscript || menu.card.index_subject ? [] : [['Add to Index…', () => { setMenu(null); setFiling(menu.card); }]]),
      ['Copy Deep Link', () => { setMenu(null); copyDeepLink(menu.card); }],
      ['Move to Trash', () => trash(menu.card), true],
    ]} />}
    {actions && <ActionMenu at={actions.at} items={actions.items} close={() => setActions(null)} />}
    {filing && <AddToIndexSheet library={library} card={filing} close={() => setFiling(null)}
      filed={(card, title) => { cardSaved(card); haptics.done(); setStatus(`Added to the Index under “${title}”.`); }} />}
    {naming && <NameSheet {...naming} close={() => setNaming(null)} />}
    {sourcing && <SourceDialog save={saveSource} close={() => setSourcing(false)} quotes={false}
      lookup={typeof window.notebauer.universal.lookupSource === 'function' ? value => invoke('lookup_source', { value }) : undefined}
      openSource={id => { setSourcing(false); openCard(id); }} />}
    {quoting && <CaptureDialog request={quoting} vault={library} save={saveQuote} close={() => setQuoting(null)} className="source-dialog"
      library={sourceCards(library.cards)} newSource={() => { setQuoting(null); setSourcing(true); }}
      chooseSource={async id => { const source = await chooseSource(id, library.cards, readCard); localStorage.setItem(lastSource, id); return source; }} />}
    <FlashcardBoxHost vaultKey={library.key} openCard={made => openCard(made.id)} />
    {sheet === 'new' && <Sheet title="New" close={() => setSheet(null)} done="Cancel">
      <ul className="m-list m-inset">{KINDS.map(([kind, label, glyph]) => <li key={kind}>
        <button onClick={() => newCard(kind)}><Glyph name={glyph} className="m-glyph" />{label}</button></li>)}
        <li><button onClick={() => { invoke('addons_contributions').then(value => setContributed(value.templates ?? []), () => {}); setSheet('templates'); }}><Glyph name="draft" className="m-glyph" />From a Template…</button></li>
        <li><button onClick={() => void sameBook()}><Glyph name="research" className="m-glyph" />Quote from a Source…</button></li></ul>
      <ul className="m-list m-inset m-inset-next">
        <li><button onClick={() => { setSheet(null); newFlashcard({ type: 'basic' }); }}><Glyph name="flashcards" className="m-glyph" />New Flashcard</button></li>
        <li><button onClick={() => { setSheet(null); setSourcing(true); }}><Glyph name="bibliography" className="m-glyph" />New Source</button></li>
        <li><button onClick={() => { setSheet(null); newFolder(); }}><Glyph name="folder" className="m-glyph" />New Folder</button></li>
      </ul>
    </Sheet>}
    {sheet === 'templates' && <Sheet title="Templates" close={() => setSheet(null)} done="Cancel">
      <ul className="m-list m-inset">{cardTemplates(contributed).map(template => <li key={template.key}>
        <button className="m-two-line" onClick={() => newCard(template.kind, null, template)}><span>{template.title}</span>
          <span className="m-row-detail">{template.kind[0].toUpperCase() + template.kind.slice(1)} card</span></button></li>)}</ul>
    </Sheet>}
    {sheet === 'pdfs' && <PdfPicker setStatus={setStatus} vaultKey={library.key} close={() => setSheet(null)} open={path => openReader({ id: path })} />}
    {sheet === 'quick' && <QuickOpen cards={library.cards.filter(card => !card.flashcard)} close={() => setSheet(null)} open={id => { setSheet(null); openCard(id); }} />}
    {sheet === 'settings' && <Settings library={library} close={() => setSheet(null)} chooseVault={() => invoke('choose_vault').then(result => {
      if (result) { loadVault(result); setOpen(null); setReading(null); setSheet(null); } }, error => setStatus(String(error.message ?? error)))} />}
  </main>;
}

/** iPhone's stack: the screen slides in; a swipe from the left edge goes back. */
function EdgeStack({ screen, width, back, children }) {
  const start = useRef(null);
  const [offset, setOffset] = useState(0);
  return <div className="m-stack" style={offset ? { transform: `translateX(${offset}px)`, transition: 'none' } : undefined}
    onPointerDown={event => { if (event.clientX <= 24 && screen !== 'library') start.current = { x: event.clientX, y: event.clientY }; }}
    onPointerMove={event => { if (start.current) setOffset(Math.max(0, event.clientX - start.current.x)); }}
    onPointerUp={event => {
      const from = start.current;
      start.current = null;
      setOffset(0);
      if (from && isEdgeSwipe(from, { x: event.clientX, y: event.clientY }, width)) back();
    }}
    onPointerCancel={() => { start.current = null; setOffset(0); }}>
    <div key={screen} className="m-screen">{children}</div>
  </div>;
}

/** A card in a list: tap to open, long-press for its menu, swipe left for Trash. */
/** While the vault opens. It takes a moment; if it takes long, say so and offer a way out. */
function Opening({ reload, choose }) {
  const [long, setLong] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setLong(true), 8000); return () => clearTimeout(timer); }, []);
  return <main className="m-app m-welcome">
    <p className="m-secondary">{long ? 'Still opening. iCloud may be busy or offline.' : 'Opening…'}</p>
    {long && <><button className="m-prominent" onClick={reload}>Try Again</button><button onClick={choose}>Choose Another Folder…</button></>}
  </main>;
}

const CardRow = memo(function CardRow({ card, selected, width, act }) {
  const open = () => act.current.open(card), trash = () => act.current.trash(card), showMenu = at => act.current.menu(card, at);
  const [dx, setOffset] = useState(0);
  const offset = useRef(0);
  const setDx = value => { offset.current = value; setOffset(value); };
  const drag = useRef(null);
  const press = useLongPress(showMenu);
  const folder = card.id.includes('/') ? card.id.slice(0, card.id.lastIndexOf('/')) : '';
  return <li className="m-row" aria-selected={selected}>
    <button className="m-row-trash" tabIndex={dx ? 0 : -1} onClick={trash} aria-hidden={dx ? 'false' : 'true'}>Trash</button>
    <button className="m-row-main" style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
      {...press}
      onPointerDown={event => { press.onPointerDown(event); if (event.pointerType !== 'mouse') drag.current = { x: event.clientX, y: event.clientY, base: offset.current, moved: false }; }}
      onPointerMove={event => {
        press.onPointerMove(event);
        const current = drag.current;
        if (!current) return;
        const moveX = event.clientX - current.x;
        if (!current.moved && Math.abs(moveX) > 12 && Math.abs(moveX) > Math.abs(event.clientY - current.y)) current.moved = true;
        if (current.moved) {
          const next = Math.min(0, current.base + moveX);
          // One tap as the row crosses the point where letting go trashes it (either way).
          if ((swipeOutcome(next, width) === 'trash') !== (swipeOutcome(offset.current, width) === 'trash')) haptics.tick();
          setDx(next);
        }
      }}
      onPointerUp={event => {
        press.onPointerUp(event);
        const current = drag.current;
        drag.current = null;
        if (!current?.moved) return;
        const outcome = swipeOutcome(offset.current, width);
        if (outcome === 'trash') { setDx(0); trash(); } else setDx(outcome === 'reveal' ? -SWIPE_REVEAL : 0);
      }}
      onClick={() => { if (dx) setDx(0); else open(); }}>
      <span className="m-row-heading">
        {card.color && <span className="m-row-color" data-color={card.color} role="img" aria-label={`Colour label: ${card.color}`} />}
        <span className="m-row-title">{displayCardTitle(card.title)}</span></span>
      <span className="m-row-preview">{card.preview || 'No additional text'}</span>
      <span className="m-row-detail">{rowMeta(card) || folder}</span>
    </button>
  </li>;
});

// Bear and Obsidian's keyboard bar: basic formatting above the iOS keyboard while a card is being edited.
const KEYBOARD_TOOLS = [['undo', 'undo', 'Undo'], ['redo', 'redo', 'Redo'], ['heading', 'H', 'Heading'], ['bold', 'B', 'Bold'],
  ['italic', 'I', 'Italic'], ['strike', 'S', 'Strikethrough'], ['highlight', 'mark', 'Highlight'], ['bullet', 'bullet', 'Bulleted List'],
  ['numbered', 'numbered', 'Numbered List'], ['task', 'task', 'Checkbox'], ['quote', 'quote', 'Quote'], ['link', 'link', 'Link to a Card'],
  ['outdent', 'outdent', 'Outdent'], ['indent', 'indent', 'Indent']];
// Letters for the type styles, as in the system's own formatting bar; line icons for the rest.
const keyFace = label => (label.length === 1 ? label : <Glyph name={label} size={21} />);

/** `passage` { flashcard(type), card() }: what words chosen in the text can become; its tools lead the bar while some are. */
/**
 * The Mac's shortcuts for the card or chapter that is open: find (⌘F, with Replace ⌥⇧⌘F), print, Save PDF, a web link over the
 * chosen words, citing, and ⌃ with the arrows to walk the numbered cards. With two cards side by side, the one being written in.
 */
function useCardShortcuts(host, editor, run) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const keys = event => {
      const mine = host.current?.closest('article'), written = document.activeElement?.closest?.('article');
      if (!mine?.checkVisibility() || document.querySelector('.m-sheet')) return;
      if (written ? written !== mine : mine !== document.querySelector('article:not(.m-card-beside)')) return;
      const { find, savePdf, print, cite, sameBook, walk, setStatus } = latest.current;
      const take = action => { event.preventDefault(); event.stopPropagation(); action(); };
      const { code } = event, alt = event.altKey, shift = event.shiftKey;
      if (event.ctrlKey && !event.metaKey && !alt && !shift && code.startsWith('Arrow')) { if (walk?.(event.key.toLowerCase())) take(() => {}); return; }
      if (!event.metaKey || event.ctrlKey) return;
      if (code === 'KeyF' && alt === shift) take(() => find({ replace: alt }));
      else if (code === 'KeyF' && shift && cite) take(cite);
      else if (code === 'KeyP' && !alt && !shift) take(print);
      else if (code === 'KeyE' && shift && !alt) take(savePdf);
      else if (code === 'KeyD' && shift && !alt && sameBook) take(sameBook);
      else if (code === 'KeyK' && !alt && !shift && host.current.contains(document.activeElement)) take(() => webLink(editor.current, setStatus));
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  }, []);
}

/** ⌘K while writing, as on the Mac: the chosen words become a link to the address given. */
function webLink(target, setStatus) {
  const label = target.selectedText(), value = window.prompt('Web address');
  if (!value) return;
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value.trim()) ? value.trim() : `https://${value.trim()}`); } catch { setStatus('Enter a valid web address.'); return; }
  if (!['http:', 'https:'].includes(url.protocol)) { setStatus('Enter an HTTP or HTTPS address.'); return; }
  target.replaceSelection(`[${(label || url.hostname).replace(/[\[\]]/g, '\\$&')}](<${url.href}>)`);
}

function KeyboardBar({ editor, host, passage = null, picture = null, quoteCard = null }) {
  const [shown, setShown] = useState(false);
  const [chosen, setChosen] = useState(false);
  const [place, setPlace] = useState({ bottom: 0, keyboard: false, left: 0 });
  useEffect(() => {
    const node = host.current;
    if (!node) return undefined;
    const check = () => {
      const inside = node.contains(document.activeElement);
      setShown(inside);
      const selection = window.getSelection();
      setChosen(inside && Boolean(selection) && !selection.isCollapsed && node.contains(selection.anchorNode));
    };
    const focusIn = () => setShown(true);
    const focusOut = () => setTimeout(check, 0);
    const viewport = window.visualViewport;
    // The native side sets --nb-keyboard to the docked keyboard's height and the bar sits on it (the style below);
    // where only the visual viewport shrinks (Safari, older builds) the bar sits on that viewport's bottom edge.
    // The tallest height seen is the no-keyboard height.
    let tallest = Math.max(window.innerHeight, viewport?.height ?? 0);
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const height = viewport?.height ?? window.innerHeight;
        tallest = Math.max(tallest, window.innerHeight, height);
        const bottom = viewport ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)) : 0;
        const keyboard = tallest - height > 120;
        // With the on-screen keyboard hidden (an iPad with a hardware keyboard, or after Hide Keyboard) the bar
        // stays under the card's own column, so it doesn't cover the card list beside it.
        const left = keyboard || !node.closest('.m-regular') ? 0 : Math.max(0, Math.round(node.closest('.m-column')?.getBoundingClientRect().left ?? 0));
        setPlace(previous => {
          const next = { bottom, keyboard, left };
          return previous.bottom === next.bottom && previous.keyboard === next.keyboard && previous.left === next.left ? previous : next;
        });
      });
    };
    node.addEventListener('focusin', focusIn);
    node.addEventListener('focusout', focusOut);
    document.addEventListener('selectionchange', check); // a tap that moves the caret without a focus event
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    // What was tapped stays in sight when the keyboard comes up over it.
    const risen = event => { if (event.detail?.overlap > 0) setTimeout(() => {
      if (node.contains(document.activeElement)) editor.current?.flashcard(view => view.dispatch({ effects: view.constructor.scrollIntoView(view.state.selection.main, { y: 'nearest', yMargin: 24 }) }));
    }, 80); };
    window.addEventListener('notebauer-keyboard', risen);
    window.addEventListener('notebauer-keyboard', measure); // iPad: the docked keyboard's height, from the native side
    measure();
    check(); // already focused (a new card opens with the caret in it)
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener('focusin', focusIn);
      node.removeEventListener('focusout', focusOut);
      document.removeEventListener('selectionchange', check);
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      window.removeEventListener('notebauer-keyboard', measure);
      window.removeEventListener('notebauer-keyboard', risen);
    };
  }, [host]);
  if (!shown) return null;
  // Tapping a tool keeps the keyboard up: iOS moves focus on the mousedown it sends after a tap, not on
  // pointerdown, so both are stopped; if focus left anyway, the tool hands it back to the card (in the tap).
  const keep = event => event.preventDefault();
  const tool = name => {
    editor.current?.format(name);
    if (!host.current?.contains(document.activeElement)) editor.current?.focus();
  };
  // In document.body: a transformed ancestor (the screen's slide-in, the edge swipe) would otherwise
  // make "fixed" relative to it and float the bar away from the keyboard.
  return createPortal(<div className={`m-keybar${place.keyboard ? ' m-keybar-over-keyboard' : ''}`} role="toolbar" aria-label="Formatting"
    style={{ bottom: `max(${place.bottom}px, var(--nb-keyboard, 0px))`, left: place.left }}>
    <div className="m-keybar-tools">
      {chosen && passage && [['Flashcard', 'flashcards', () => passage.flashcard('basic')], ['Cloze', null, () => passage.flashcard('cloze')], ['Card', 'compose', passage.card]]
        .map(([label, glyph, run]) => <button key={label} type="button" className="m-key m-key-passage" tabIndex={-1} onPointerDown={keep} onMouseDown={keep}
          onClick={run} aria-label={label === 'Card' ? 'New Card from Selection' : label}>{glyph ? <Glyph name={glyph} size={17} /> : <span aria-hidden="true">[…]</span>}{label}</button>)}
      {!chosen && quoteCard && <button type="button" className="m-key m-key-passage" tabIndex={-1} onPointerDown={keep} onMouseDown={keep}
        onClick={quoteCard} aria-label="Quote a Card"><Glyph name="cards" size={17} />Card</button>}
      {KEYBOARD_TOOLS.map(([name, label, title]) => <React.Fragment key={name}><button type="button" className={`m-key m-key-${name}`} aria-label={title} title={title}
        tabIndex={-1} onPointerDown={keep} onMouseDown={keep} onClick={() => tool(name)}>{keyFace(label)}</button>
        {name === 'highlight' && picture && <button type="button" className="m-key m-key-picture" aria-label="Picture" title="Picture" tabIndex={-1} onPointerDown={keep} onMouseDown={keep}
        onClick={picture}><Glyph name="picture" size={21} /></button>}</React.Fragment>)}
    </div>
    <button type="button" className="m-key m-key-hide" aria-label="Hide Keyboard" title="Hide Keyboard" tabIndex={-1} onPointerDown={keep} onMouseDown={keep}
      onClick={() => document.activeElement?.blur?.()}><Glyph name="hideKeyboard" size={22} /></button>
  </div>, document.querySelector('.m-app') ?? document.body);
}

/** File History's Restore: the earlier text, under the metadata the card has now. What it had is kept first, and Undo works. */
async function restoreText({ body, vault, state, editor, save, setStatus }) {
  if (!await save()) return false;
  await history.keep(vault, state.current.id, editor.current.text(), true);
  editor.current.restoreBody(headerOf(editor.current.text()).length, body);
  const saved = await save();
  if (saved) setStatus('Restored. The text it had is in File History too.');
  return saved;
}

/**
 * A manuscript (Swift's PadExpositionEditor): the writing in a centred column, Settings ▸ Exposition's
 * typeface, width and spacing; ⌘+ ⌘− ⌘0 size the writing; words and Saved below; saved as you write.
 */
function ManuscriptDetail({ entry, compact, back, setStatus, opened, openChapter, library = null, wide = null, toggleWide = null, roomy = false, wideScreen = false, lendList = null }) {
  const host = useRef(null);
  const editor = useRef(null);
  const state = useRef({ id: entry.id ?? null, raw: entry.draft ? null : undefined, draft: Boolean(entry.draft), timer: null, saving: null, slot: newSlot() });
  const live = useRef(true);
  const latest = useRef(null);
  const [picture] = useState(() => pictures({ editor, id: () => state.current.id, save: () => latest.current(), say: setStatus }));
  const [title, setTitle] = useState(entry.id ? entry.id.split('/').pop().replace(/\.md$/i, '') : bookOf(`${entry.folder}/draft`, writingRoot(library?.folders)) ? 'New Chapter' : 'New Document');
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState('');
  const [style] = useState(() => interfacePreferences(localStorage));
  const [scale, setScale] = useState(style.expositionTextSize);
  const getText = useCallback(() => editor.current?.text() ?? '', []);
  // The Research pane (iPad, as on the Mac): each chapter's cards, from the same .kaster-boards.json.
  // Shown at first on a wide screen (landscape, the 13-inch); on a narrower iPad the bar's Research button shows it.
  const [research, setResearch] = useState(() => roomy && (localStorage.getItem('m-manuscript-research') ?? String(wideScreen)) === 'true');
  const [outlineText, setOutlineText] = useState(null); // null until it is read
  const stats = useWritingStats(library?.key, state.current.id, outlineText);
  const [sheet, setSheet] = useState(null); // 'goals', 'compile', 'desk' or 'reference'
  const [citing, setCiting] = useState(null); // { from, to, text, source? }
  const [quoting, setQuoting] = useState(null); // Quote a Card: { writing, near }
  const [several, setSeveral] = useState(null); // a card with several sources, being cited: { title, sources }
  const quoteCard = () => { const writing = getText(); setQuoting({ writing, near: writingNear(writing, editor.current.selectionRange().from) }); };
  const openQuote = useRef(quoteCard);
  openQuote.current = quoteCard;
  // The sheet closes first, so the caret is back in the writing when the words go in.
  const write = edit => requestAnimationFrame(() => { if (editor.current?.editAtCursor(edit)) haptics.done(); else setStatus('Nothing to insert from this card.'); });
  const closeSheets = () => { setQuoting(null); setSeveral(null); if (sheet === 'research') setSheet(null); };
  const insertCard = card => { closeSheets(); write((value, at) => manuscriptInsertion(card.raw, value, at)); };
  const citeText = source => { closeSheets(); write((value, at) => insertCitation(value, at, source)); };
  const citeCard = card => {
    const sources = citationsOf(card.raw, card.id, library.cards);
    if (sources.length === 1) citeText(sources[0]);
    else { closeSheets(); setSeveral({ title: card.title, sources }); }
  };
  const showInWriting = at => { closeSheets(); requestAnimationFrame(() => editor.current?.revealLine(getText().slice(0, at).split('\n').length)); };
  function updateBibliography() {
    const value = getText(), edit = bibliographyUpdate(value);
    if (edit) editor.current.changeMetadata(edit);
    setStatus(edit ? 'Updated the bibliography.' : value.includes('<!-- notebauer-zotero-bibliography -->') ? 'The bibliography is up to date.'
      : 'No sources cited yet. Quote or cite a card, and its source goes in the bibliography.');
  }
  const latestLibrary = useRef(library);
  latestLibrary.current = library;
  const citeAtCaret = source => { const { to } = editor.current.selectionRange(); setCiting({ from: to, to, text: getText(), source }); };
  // Cross-references keep the numbers of what they name, and the bibliography its sources.
  useEffect(() => {
    if (!outlineText || outlineText !== getText()) return;
    const changes = outlineText.includes('<!--nb-ref:') ? refreshReferences(outlineText) : [];
    if (changes.length) { editor.current?.updateGenerated(changes); return; }
    // Once made, the bibliography keeps itself current; one edited by hand is left alone.
    const edit = autoBibliography(outlineText) && bibliographyUpdate(outlineText);
    if (edit) editor.current?.updateGenerated([edit]);
  }, [outlineText]);
  const [menu, setMenu] = useState(null);
  const [past, setPast] = useState(false);
  const [find, setFind] = useState(null);
  // Upright, the list, the writing and the research don't fit side by side: research takes the list's place, never the writing's.
  const besideList = wide || wideScreen;
  const researchShown = roomy && research && besideList;
  const showResearch = value => { lendList?.(value); localStorage.setItem('m-manuscript-research', String(value)); setResearch(value); };

  latest.current = save;
  async function save() {
    const current = state.current;
    clearTimeout(current.timer);
    if (current.saving) return current.saving.then(done => done && save()); // words typed while it was saving
    const value = getText();
    if (current.draft ? !value.replace(/^#+\s*/, '').trim() : current.raw === undefined || sameText(value, current.raw)) { keepUnsaved(current.slot, null); return true; }
    current.saving = (async () => {
      try {
        if (current.draft) {
          const created = await invoke('create_card', { kind: 'manuscript', text: value, folder: entry.folder ?? 'Manuscripts', parent: null, continuation: false, proposedNumber: null });
          if (!created) return false;
          await placeChapterLast(library.key, created.card.id, library.cards.filter(card => card.manuscript)).catch(() => {}); // it is written; only its place is a guess
          current.draft = false;
          current.id = created.card.id;
          current.raw = created.text;
          if (library) countToday(library.key, current.id, 0); // all of it was written today
          setTitle(created.card.id.split('/').pop().replace(/\.md$/i, ''));
          opened?.(created.card.id);
        } else {
          const before = current.raw;
          current.raw = (await invoke('save_card', { id: current.id, expected: before, text: value })).text;
          history.keep(library?.key, current.id, before);
        }
        setSaved(sameText(getText(), current.raw));
        noteUnsaved();
        setProblem('');
        return true;
      } catch (error) {
        try {
          if (current.id && /changed on disk|does not exist|ENOENT/i.test(`${error?.code ?? ''} ${error}`)) {
            const kept = await keepBoth(current.id, value);
            if (kept.same !== undefined) current.raw = kept.same;
            else {
              current.id = kept.card.id;
              current.raw = kept.text;
              setTitle(kept.card.id.split('/').pop().replace(/\.md$/i, ''));
              opened?.(kept.card.id);
              setStatus(`This also changed elsewhere. Both are kept; yours is now “${kept.card.title}”.`);
            }
            setSaved(sameText(getText(), current.raw));
            noteUnsaved();
            setProblem('');
            return true;
          }
        } catch { /* said below; the text stays in the journal */ }
        noteUnsaved();
        setProblem(`Not saved yet: ${error.message ?? error} Your words are kept on this device.`);
        if (live.current) current.timer = setTimeout(() => void save(), SAVE_RETRY);
        return false;
      } finally { current.saving = null; }
    })();
    return current.saving;
  }

  useEffect(() => {
    const view = createEditor(host.current, {
      nonce: '', nativeTyping: true,
      changed: () => {
        setSaved(false);
        noteUnsaved();
        clearTimeout(state.current.outlineTimer);
        state.current.outlineTimer = setTimeout(() => setOutlineText(getText()), 500);
        clearTimeout(state.current.timer);
        state.current.timer = setTimeout(() => void save(), 650); // the desktop's manuscript autosave
      },
      follow: () => {},
      renderMath: mathImage,
      loadImage: location => imageUrl(state.current.id, location),
      pickImage: () => (state.current.id ? pickImage(state.current.id, setStatus) : (setStatus('Give this a title first, then add the picture.'), Promise.resolve(null))),
      candidates: () => linkCandidates(library),
      quoteCard: { available: () => Boolean(latestLibrary.current) && !document.querySelector('.m-sheet'), open: () => openQuote.current() },
      researchTools: () => ({ items: sourceCards(latestLibrary.current?.cards ?? []), choose: (source, from, to) => setCiting({ source, from, to, text: getText() }) }),
    });
    editor.current = view;
    const closed = openEditor({ id: () => state.current.id, save });
    const stopPictures = picture.listen(host.current);
    live.current = true;
    (async () => {
      try {
        const raw = entry.draft ? '# ' : await invoke('read_card', { id: entry.id });
        if (!live.current) return;
        state.current.raw = entry.draft ? null : raw;
        view.load(raw);
        showLine(entry.id, view);
        setOutlineText(raw);
        setSaved(!entry.draft);
        // A new one is ready to be typed in; one opened to read keeps the keyboard away until it is tapped.
        if (entry.draft) requestAnimationFrame(() => view.focus());
      } catch (error) { if (live.current) setStatus(`Couldn't open this exposition: ${error.message ?? error}`); }
    })();
    // Leaving the app saves at once, as leaving the document does.
    const hidden = () => { if (document.visibilityState === 'hidden') { keepLine(state.current.id, view, host.current); void keepUnsavedNow(); void save(); } };
    document.addEventListener('visibilitychange', hidden);
    return () => { live.current = false; closed(); stopPictures(); document.removeEventListener('visibilitychange', hidden); void save(); view.destroy?.(); };
  }, []);

  const book = library && state.current.id ? bookOf(state.current.id, writingRoot(library.folders)) : null;
  async function output(command) {
    await save();
    try { await invoke(command, { ...exportArgs(state.current.id, getText()), document: true }); } catch (error) { setStatus(String(error.message ?? error)); }
  }

  function noteUnsaved() {
    const { slot, id, raw, draft } = state.current;
    const value = getText();
    const unsaved = draft ? value.replace(/^#+\s*/, '').trim() : raw !== undefined && !sameText(value, raw);
    keepUnsaved(slot, unsaved ? { id, baseline: raw, text: value, draft: draft ? { kind: 'manuscript', folder: entry.folder ?? 'Manuscripts' } : null } : null);
  }

  // It changed elsewhere and nothing is unsaved here: show how it is now, the caret kept.
  const listed = (library?.cards ?? []).find(item => item.id === entry.id) ?? null;
  const seen = useRef(null);
  useEffect(() => {
    const current = state.current;
    const first = seen.current === null;
    seen.current = listed;
    if (first || !listed || current.draft || current.raw === undefined) return;
    const clean = () => live.current && !current.saving && current.id === listed.id && sameText(getText(), current.raw);
    if (!clean()) return;
    invoke('read_card', { id: listed.id }).then(disk => {
      if (disk === current.raw || !clean()) return;
      const change = textEdit(getText(), disk.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
      history.keep(library?.key, current.id, current.raw, true); // what was here before it changed elsewhere
      current.raw = disk;
      if (change) editor.current?.syncChanges(change);
      setOutlineText(getText());
    }, () => {});
  }, [listed]);

  useCardShortcuts(host, editor, { find: setFind, savePdf: () => void output('export_pdf'), print: () => void output('print_card'), cite: () => citeAtCaret(), setStatus });
  useEffect(() => {
    const keys = event => {
      if (!event.metaKey) return;
      const step = direction => INTERFACE_ZOOM[Math.min(INTERFACE_ZOOM.length - 1, Math.max(0, INTERFACE_ZOOM.indexOf(scale) + direction))];
      let next = null;
      if (event.key === '=' || event.key === '+') next = step(1);
      else if (event.key === '-') next = step(-1);
      else if (event.key === '0') next = 1;
      else if (event.key.toLowerCase() === 's' && !event.ctrlKey) { event.preventDefault(); void save(); return; }
      if (next == null) return;
      event.preventDefault();
      setScale(next);
      localStorage.setItem('exposition-text-size', String(next));
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  return <article className="m-card m-manuscript" aria-label={title} data-exposition-width={style.expositionWidth}
    data-exposition-spacing={style.expositionSpacing} data-exposition-font={style.expositionFont} style={{ '--exposition-text-scale': scale }}>
    <header className="m-bar">
      {compact && <button className="m-back" onClick={() => { void save(); back(); }}>‹ Exposition</button>}
      {wide != null && <button className="m-icon" aria-label={wide ? 'Show Sidebar' : 'Hide Sidebar'} onClick={toggleWide}>
        <Glyph name={wide ? 'showLibrary' : 'hideLibrary'} size={22} /></button>}
      <h1>{title}</h1>
      {library && !state.current.draft && <button className="m-icon m-more" aria-label="More" aria-haspopup="menu" onClick={event => {
        const box = event.currentTarget.getBoundingClientRect();
        setMenu({ x: box.right - 220, y: box.bottom + 4 });
      }}>⋯</button>}
      {compact && !(library && !state.current.draft) && <span className="m-icon" />}
      {roomy && library && <button className="m-icon" aria-label={researchShown ? 'Hide Research' : 'Show Research'} aria-pressed={researchShown}
        onClick={() => showResearch(!researchShown)}><Glyph name="inspector" size={22} /></button>}
    </header>
    {find && <FindBar editor={editor} find={find} close={() => setFind(null)} />}
    {menu && <ActionMenu at={menu} close={() => setMenu(null)} items={[
      ['Find and Replace…', () => setFind({ replace: true })],
      ...(roomy ? [] : [['Research', () => { setOutlineText(getText()); setSheet('research'); }]]),
      ['Cite Source…', () => citeAtCaret()],
      ['Update Bibliography', () => updateBibliography()],
      ['Cross-reference…', () => setSheet('reference')],
      ['Research Desk', () => setSheet('desk')],
      ['Writing Goals…', () => setSheet('goals')],
      ['Save PDF…', () => void output('export_pdf')],
      ['Print…', () => void output('print_card')],
      ...(book ? [['Compile Manuscript…', () => setSheet('compile')]] : []),
      ['File History…', () => { void save(); setPast(true); }],
    ]} />}
    {sheet === 'goals' && stats && <GoalsSheet stats={stats} vault={library.key} chapter={Boolean(book)} close={() => setSheet(null)} change={edit => {
      const before = getText(), after = edit(before);
      if (after !== before) editor.current?.changeMetadata(goalEdit(before, after));
    }} />}
    {citing && <CiteSheet library={library} editor={editor.current} at={citing} source={citing.source} close={() => setCiting(null)} />}
    {quoting && <QuoteSheet cards={library.cards} near={quoting.near} writing={quoting.writing} insert={insertCard} cite={citeCard} close={() => { setQuoting(null); requestAnimationFrame(() => editor.current?.focus()); }} />}
    {several && <CitationSheet title={several.title} sources={several.sources} choose={citeText} close={() => setSeveral(null)} />}
    {sheet === 'research' && <Sheet title="Research" close={() => setSheet(null)}>
      <ManuscriptResearchPane library={library} manuscriptId={state.current.id} title={title} text={outlineText ?? ''} {...{ insertCard, citeCard, showInWriting, setStatus }} /></Sheet>}
    {sheet === 'reference' && <ReferenceSheet editor={editor.current} close={() => setSheet(null)} />}
    {sheet === 'desk' && <DeskSheet library={library} id={state.current.id} book={book} text={getText} close={() => setSheet(null)} citeSource={source => { setSheet(null); citeAtCaret(source); }}
      open={id => { setSheet(null); void save(); openChapter?.(id); }}
      insert={raw => { const done = editor.current?.editAtCursor((value, at) => manuscriptInsertion(raw, value, at)); if (!done) setStatus('Nothing to insert from this card.'); return done; }} />}
    {sheet === 'compile' && <CompileSheet library={library} book={book} close={() => setSheet(null)} />}
    {past && <HistorySheet vault={library.key} id={state.current.id} text={getText} close={() => setPast(false)}
      restore={body => restoreText({ body, vault: library.key, state, editor, save, setStatus })} />}
    <div className="m-card-body m-manuscript-body">
      <div className="m-editor side-card-body" ref={host} />
      <KeyboardBar editor={editor} host={host} picture={picture.choose} quoteCard={library ? quoteCard : null} passage={passageTools({ editor, state, title, library, save, setStatus })} />
      {researchShown && library && state.current.id && <ManuscriptResearchPane library={library} manuscriptId={state.current.id} title={title}
        text={outlineText ?? ''} {...{ insertCard, citeCard, showInWriting, setStatus }} />}
    </div>
    <footer className="m-manuscript-footer">
      {problem && <span className="m-problem">{problem}</span>}
      {library && state.current.id && <ChapterSteps library={library} id={state.current.id} open={id => { void save(); openChapter?.(id); }} />}
      <span className="m-spacer" />
      {stats && (library && state.current.id ? <WordCount stats={stats} vault={library.key} open={() => setSheet('goals')} />
        : <span>{stats.words} {stats.words === 1 ? 'word' : 'words'}</span>)}
      {saved && <span>✓<span className="m-saved-word"> Saved</span></span>}
    </footer>
  </article>;
}

/**
 * Settings (Swift's PadSettings): the theme, the cards' orientation, text size and dot grid, and the
 * notes folder. Stored as the desktop stores them, so previews and printing use them unchanged.
 */
function Settings({ library, close, chooseVault }) {
  const packs = useMemo(() => { try { return readThemePacks(localStorage); } catch { return []; } }, []);
  const [appearance, setAppearance] = useState(() => readPreferences(localStorage).appearance);
  const [over, setOver] = useState(null); // the Library over the settings: 'themes' or 'addons'
  const [addonsRevision, setAddonsRevision] = useState(0);
  const [portrait, setPortrait] = useState(() => localStorage.getItem('card-orientation') === 'portrait');
  const [fontSize, setFontSize] = useState(savedFontSize);
  const [layout, setLayout] = useState(savedCardLayout);
  const changeAppearance = value => {
    setAppearance(value);
    localStorage.setItem('appearance', value);
    applyAppearance(document.documentElement, value, interfacePreferences(localStorage).accent, packs);
  };
  const changePortrait = value => { setPortrait(value); localStorage.setItem('card-orientation', value ? 'portrait' : 'landscape'); };
  const changeFontSize = value => { setFontSize(value); localStorage.setItem('card-font-size', String(value)); };
  const [writingStyle, setWritingStyle] = useState(() => interfacePreferences(localStorage));
  const changeWriting = (field, key, value) => { setWritingStyle(current => ({ ...current, [field]: value })); localStorage.setItem(key, String(value)); };
  const changeLayout = change => { const next = { ...layout, ...change }; setLayout(next); localStorage.setItem('card-layout', JSON.stringify(next)); };
  return <><Sheet title="Settings" close={() => { if (!over) close(); }}>
    <h2 className="m-section">Appearance</h2>
    <ul className="m-list m-inset">
      <li><label className="m-row-static">Theme<select aria-label="Theme" value={appearance} onChange={event => changeAppearance(event.target.value)}>
        {appearanceOptions(packs).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></li>
      <li><button onClick={() => setOver('themes')}>Get Themes…</button></li>
    </ul>
    <h2 className="m-section">Cards</h2>
    <ul className="m-list m-inset">
      <li><label className="m-row-static">Card size<select aria-label="Card size" value={layout.cardSize} onChange={event => changeLayout({ cardSize: event.target.value })}>
        {cardSizes.map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label></li>
      <li><label className="m-row-static">Orientation<select aria-label="Orientation" value={portrait ? 'portrait' : 'landscape'} onChange={event => changePortrait(event.target.value === 'portrait')}>
        <option value="landscape">Landscape ({cardDimensions(layout, false)} in)</option><option value="portrait">Portrait ({cardDimensions(layout, true)} in)</option></select></label></li>
      <li><label className="m-row-static">Text size<select aria-label="Text size" value={fontSize} onChange={event => changeFontSize(Number(event.target.value))}>
        {cardFontSizes.map(size => <option key={size} value={size}>{size} pt</option>)}</select></label></li>
      <li><label className="m-row-static">Dot grid<input type="checkbox" role="switch" aria-label="Dot grid" checked={layout.dotGrid} onChange={event => changeLayout({ dotGrid: event.target.checked })} /></label></li>
    </ul>
    <p className="m-footnote">Previews and printed cards use these, as on the Mac.</p>
    <h2 className="m-section">Exposition</h2>
    <ul className="m-list m-inset">
      <li><label className="m-row-static">Typeface<select aria-label="Typeface" value={writingStyle.expositionFont} onChange={event => changeWriting('expositionFont', 'exposition-font', event.target.value)}>
        {EXPOSITION_FONTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></li>
      <li><label className="m-row-static">Line width<select aria-label="Line width" value={writingStyle.expositionWidth} onChange={event => changeWriting('expositionWidth', 'exposition-width', event.target.value)}>
        {EXPOSITION_WIDTHS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></li>
      <li><label className="m-row-static">Paragraph spacing<select aria-label="Paragraph spacing" value={writingStyle.expositionSpacing} onChange={event => changeWriting('expositionSpacing', 'exposition-spacing', event.target.value)}>
        {EXPOSITION_SPACING.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></li>
      <li><label className="m-row-static">Text size<select aria-label="Writing text size" value={writingStyle.expositionTextSize} onChange={event => changeWriting('expositionTextSize', 'exposition-text-size', Number(event.target.value))}>
        {INTERFACE_ZOOM.map(scale => <option key={scale} value={scale}>{Math.round(scale * 100)}%</option>)}</select></label></li>
    </ul>
    <p className="m-footnote">While writing an exposition, ⌘+ and ⌘− change the text size.</p>
    <SnippetSettings />
    <AddonSettings get={() => setOver('addons')} revision={addonsRevision} />
    <h2 className="m-section">Notes folder</h2>
    <ul className="m-list m-inset">
      <li><span className="m-row-static">Folder<span className="m-secondary">{library.name}</span></span></li>
      <li><button onClick={chooseVault}>Choose Another Folder…</button></li>
    </ul>
  </Sheet>
  {over === 'themes' && <ThemeLibrary current={appearance} use={changeAppearance} close={() => setOver(null)} />}
  {over === 'addons' && <AddonLibrary changed={() => setAddonsRevision(value => value + 1)} close={() => setOver(null)} />}</>;
}

const problemText = error => String(error?.message ?? error).replace(/^Error: /, '');

/** CSS snippets (Obsidian's): the .css files in the vault's .notebauer/snippets, each switched on here. */
function SnippetSettings() {
  const [snippets, setSnippets] = useState(null);
  const [message, setMessage] = useState('');
  const load = () => invoke('snippets_list').then(setSnippets, error => { setSnippets([]); setMessage(problemText(error)); });
  useEffect(() => { void load(); }, []);
  const toggle = (name, on) => invoke('snippet_enable', { name, on }).then(load, error => setMessage(problemText(error)));
  return <>
    <h2 className="m-section">CSS Snippets</h2>
    <ul className="m-list m-inset">
      {snippets?.map(snippet => <li key={snippet.name}><label className="m-row-static">
        <span>{snippet.name}{snippet.problem && <span className="m-secondary"> {snippet.problem}</span>}</span>
        <input type="checkbox" role="switch" aria-label={`Use ${snippet.name}`} checked={snippet.enabled} disabled={Boolean(snippet.problem)} onChange={event => toggle(snippet.name, event.target.checked)} /></label></li>)}
      <li><button onClick={() => { void load(); void invoke('snippets_reload').catch(() => {}); }}>Reload Snippets</button></li>
    </ul>
    <p className="m-footnote">{message || 'Put .css files in your notes folder’s Notebauer ▸ Snippets folder (on the Mac, or in Files) to restyle notebauer.'}</p>
  </>;
}

/** Community add-ons: off until turned on (kept on this device), then each one switched on here. */
function AddonSettings({ get, revision }) {
  const [state, setState] = useState(null);
  const [message, setMessage] = useState('');
  const [removing, setRemoving] = useState(null);
  const load = () => invoke('addons_state').then(value => { setState(value); setMessage(''); }, error => setMessage(problemText(error)));
  useEffect(() => { void load(); }, [revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (command, args) => invoke(command, args).then(load, async error => { await load(); setMessage(problemText(error)); });
  const debate = useAddonOn('debate');
  return <>
    <h2 className="m-section">Add-ons</h2>
    <ul className="m-list m-inset">
      <li><label className="m-row-static"><span>Debate<span className="m-addon-info">Argument maps, in the Library</span></span>
        <input type="checkbox" role="switch" aria-label="Use Debate" checked={debate} onChange={event => setAddonOn('debate', event.target.checked)} /></label></li>
      <li><label className="m-row-static">Community add-ons<input type="checkbox" role="switch" aria-label="Turn on community add-ons" checked={Boolean(state?.allowed)} onChange={event => act('addons_allow', { on: event.target.checked })} /></label></li>
      {state?.addons.filter(addon => !(addon.problem && !addon.manifest.version)).map(addon => <React.Fragment key={addon.manifest.id}>
        <li><label className="m-row-static">
          <span>{addon.manifest.name}
            {addon.manifest.permissions && <span className="m-addon-info">{addonAccessText(addon.manifest.permissions, state.capabilities, addon.manifest.id)}</span>}
            {addon.problem && <span className="m-secondary"> {addon.problem}</span>}</span>
          <input type="checkbox" role="switch" aria-label={`Use ${addon.manifest.name}`} checked={addon.enabled}
            disabled={!state.allowed || (Boolean(addon.problem) && !addon.enabled)} onChange={event => act('addon_enable', { id: addon.manifest.id, on: event.target.checked })} /></label></li>
        {state.capabilities.credential && addon.manifest.permissions?.credential && <li>
          <form className="m-row-static" onSubmit={async event => {
            event.preventDefault();
            const field = event.currentTarget.elements.namedItem('token');
            const value = field.value.trim();
            field.value = '';
            if (!value) return;
            try {
              await invoke('addon_token', { id: addon.manifest.id, value });
              setMessage('Token saved for this vault on this device.');
            } catch (error) { setMessage(problemText(error)); }
          }}>
            <input type="password" name="token" autoComplete="off" placeholder={addon.manifest.permissions.credential + ' token'}
              aria-label={addon.manifest.permissions.credential + ' token'} required style={{ minWidth: 0 }} />
            <button type="submit">Save</button>
            <button type="button" className="m-destructive" onClick={() =>
              invoke('addon_token', { id: addon.manifest.id, value: null }).then(() => setMessage('Token removed.'), error => setMessage(problemText(error)))}>Forget</button>
          </form>
        </li>}
        {addon.commands.map(command => <li key={command.id}><button onClick={() => act('addon_run', { id: command.id })}>{command.name}</button></li>)}
        <li>{removing === addon.manifest.id
          ? <span className="m-row-static m-ask"><span>Move {addon.manifest.name} to the Trash?</span>
            <button className="m-destructive" onClick={() => { setRemoving(null); void act('addon_remove', { id: addon.manifest.id }); }}>Move to Trash</button>
            <button onClick={() => setRemoving(null)}>Cancel</button></span>
          : <button className="m-destructive" aria-label={`Remove ${addon.manifest.name}`} onClick={() => setRemoving(addon.manifest.id)}>Remove {addon.manifest.name}…</button>}</li>
      </React.Fragment>)}
      {/* Folders that aren't add-ons at all (left from an older notebauer) are one row, not a red error each. */}
      {(() => {
        const stale = state?.addons.filter(addon => addon.problem && !addon.manifest.version) ?? [];
        if (!stale.length) return null;
        return <li>{removing === ':stale'
          ? <span className="m-row-static m-ask"><span>Move {stale.length === 1 ? 'it' : `all ${stale.length}`} to the Trash?</span>
            <button className="m-destructive" onClick={async () => {
              setRemoving(null);
              try { for (const addon of stale) await invoke('addon_remove', { id: addon.manifest.id }); } catch (error) { setMessage(problemText(error)); }
              await load();
            }}>Move to Trash</button>
            <button onClick={() => setRemoving(null)}>Cancel</button></span>
          : <button className="m-two-line" onClick={() => setRemoving(':stale')}>
            <span>{stale.length === 1 ? '1 folder isn’t an add-on' : `${stale.length} folders aren’t add-ons`} this app can run</span>
            <span className="m-secondary">{stale.map(addon => addon.manifest.id).join(', ')} · Move to Trash…</span></button>}</li>;
      })()}
      <li><button onClick={() => get()}>Get Add-ons…</button></li>
    </ul>
    <p className="m-footnote">{message || 'Only use add-ons you trust: they can read and change your cards.'}</p>
  </>;
}

/** Books and PDFs: what the vault has to read, searchable by path, and Add from Files. */
function PdfPicker({ vaultKey, open, close, setStatus }) {
  const [files, setFiles] = useState(null);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const picker = useRef(null);
  useEffect(() => { invoke('reader_media', { vaultKey }).then(setFiles, () => setFiles([])); }, [vaultKey]);
  const all = files ? pdfChoices(files) : [], choices = files ? pdfChoices(files, query) : [];
  async function add(picked) {
    if (!picked.length) return;
    setAdding(true);
    try {
      let last = null;
      for (const file of picked) last = await invoke('add_reading', { vaultKey, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
      open(last);
    } catch (error) { setAdding(false); setStatus(String(error.message ?? error)); }
  }
  return <Sheet title="Books and PDFs" close={close} done="Cancel"><div className="m-books">
    {all.length > 6 && <div className="m-search"><input type="search" placeholder="Find a book or PDF" aria-label="Find a book or PDF" value={query} onChange={event => setQuery(event.target.value)} /></div>}
    <ul className="m-list m-inset">
      {!query && <li><button className="m-accent-row" disabled={adding} onClick={() => picker.current.click()}>{adding ? 'Adding…' : 'Add from Files…'}</button></li>}
      {choices.map(item => <li key={item.path}><button className="m-two-line" onClick={() => open(item.path)}>
        <span>{item.name}</span>{item.folder && <span className="m-row-detail">{item.folder}</span>}</button></li>)}</ul>
    <input ref={picker} type="file" hidden multiple accept="application/pdf,application/epub+zip,.pdf,.epub" aria-label="Add from Files"
      onChange={event => { const picked = [...event.target.files]; event.target.value = ''; void add(picked); }} />
    {files && !all.length && <p className="m-footnote">A PDF or EPUB you add is copied into Attachments, so your Mac has it too.</p>}
  </div></Sheet>;
}

/** ⌘K: find a card by title or ID (the core's Go to Card ranking). */
function QuickOpen({ cards, open, close }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(() => visibleCards(cards).slice(0, 40));
  useEffect(() => {
    // Nothing typed: the first 40 cards (Swift's PadQuickOpen); else the core's Go to Card ranking.
    if (!query.trim()) { setResults(visibleCards(cards).slice(0, 40)); return; }
    let current = true;
    const byId = new Map(cards.map(card => [card.id, card]));
    invoke('quick_open', { query, cardsOnly: true, limit: 40 })
      .then(ids => { if (current) setResults(ids.map(id => byId.get(id)).filter(Boolean)); }, () => {});
    return () => { current = false; };
  }, [query, cards]);
  return <Sheet title="Quick Open" close={close} done="Cancel">
    <div className="m-search"><input autoFocus type="search" placeholder="Find a card" aria-label="Find a card" value={query}
      onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && results[0]) open(results[0].id); }} /></div>
    <ul className="m-list m-inset">{results.map(item => <li key={item.id}><button onClick={() => open(item.id)}>
      {item.number && <span className="m-number">{item.number}</span>}{displayCardTitle(item.title)}</button></li>)}</ul>
  </Sheet>;
}

const linkCandidates = library => (library?.cards ?? []).flatMap(item => {
  const destination = item.id.replace(/\.md$/i, '');
  return item.flashcard || /[\[\]|#]/.test(destination) ? [] : [{ label: destination, search: destination.toLowerCase(), destination }];
});

/** What the chosen words can become: a flashcard, a cloze flashcard, or a card of their own (as on the Mac). */
const passageTools = ({ editor, state, title, library, save, setStatus }) => ({
  flashcard: type => editor.current?.flashcard(view => {
    const made = flashcardFromEditor(view, type, () => (state.current.id ? { id: state.current.id, title } : null));
    if (!made) editor.current.format('cloze'); // already a flashcard: its own words are hidden
  }),
  card: () => editor.current?.flashcard(view => {
    const { from, to } = view.state.selection.main;
    const text = view.state.sliceDoc(from, to), note = view.state.doc.toString();
    if (!text.trim()) return;
    void (async () => {
      try {
        await save();
        if (!state.current.id) { setStatus('Give this card a title first, then make a card from it.'); return; }
        const made = await invoke('create_card', { kind: 'research', text: passageCard(text, note, cardLink(state.current.id, library.cards)), folder: null });
        if (made) { haptics.done(); setStatus(`Made “${made.card.title}” in ${folderOf(made.card.id) || 'the vault'}.`); void invoke('refresh_vault', { session: library.session }); }
      } catch (error) { setStatus(String(error?.message ?? error)); }
    })();
  }),
});

/** A card's links both ways and the flashcards made from it. */
function LinkSheet({ library, id, open, close }) {
  const [links, setLinks] = useState(null);
  useEffect(() => { invoke('card_links', { vaultKey: library.key, id }).then(setLinks, () => setLinks({ incoming: [], outgoing: [] })); }, [id, library.key]);
  const byId = new Map(library.cards.map(card => [card.id, card]));
  const from = (links?.incoming ?? []).map(([source]) => byId.get(source)).filter(Boolean);
  const groups = [['Linked from', from.filter(card => !card.flashcard)], ['Links to', (links?.outgoing ?? []).map(target => byId.get(target)).filter(Boolean)],
    ['Flashcards', from.filter(card => card.flashcard)]];
  return <Sheet title="Links" close={close}>
    {links && groups.every(([, cards]) => !cards.length) && <p className="m-empty">Nothing links here yet. Type [[ in a card to link another.</p>}
    {groups.filter(([, cards]) => cards.length).map(([name, cards]) => <React.Fragment key={name}><h2 className="m-section">{name}</h2>
      <ul className="m-list m-inset">{cards.map(card => <li key={card.id}><button className="m-two-line" onClick={() => { close(); open(card.id); }}>
        <span>{displayCardTitle(card.title)}</span><span className="m-row-detail">{folderOf(card.id)}</span></button></li>)}</ul></React.Fragment>)}
  </Sheet>;
}

/** Where a card goes: the vault's folders, its own left out. */
function MoveSheet({ library, id, move, close }) {
  const own = folderOf(id);
  return <Sheet title="Move to Folder" close={close} done="Cancel">
    <ul className="m-list m-inset">{sidebarFolders(noteFolders(library.folders, library.cards)).filter(item => item.path !== own).map(item => <li key={item.path}>
      <button style={{ paddingLeft: 14 + item.depth * 18 }} onClick={() => { close(); void move(item.path); }}><Glyph name="folder" className="m-glyph" />{item.name}</button></li>)}</ul>
  </Sheet>;
}

/** The card a new Zettel card branches from. */
function ParentSheet({ cards, choose, close }) {
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase();
  const found = cards.filter(card => !words || `${card.number} ${card.title}`.toLowerCase().includes(words)).slice(0, 60);
  return <Sheet title="Branch From" close={close} done="Cancel">
    <div className="m-search"><input autoFocus type="search" placeholder="Find a card" aria-label="Find a card" value={query} onChange={event => setQuery(event.target.value)} /></div>
    <ul className="m-list m-inset">{found.map(card => <li key={card.id}><button onClick={() => choose(card.number)}>
      <span className="m-number">{card.number}</span>{displayCardTitle(card.title)}</button></li>)}</ul>
  </Sheet>;
}

const exportArgs = (id, text) => ({ id, text, portrait: initialPortrait({ raw: text }, localStorage.getItem('card-orientation') === 'portrait'),
  fontSize: savedFontSize(), color: localStorage.getItem('print-ink') === 'color', layout: savedCardLayout(), document: false });
function savedFontSize() {
  const size = Number(localStorage.getItem('card-font-size'));
  return cardFontSizes.includes(size) ? size : 9;
}

/** One card: the Live editor, the preview beside or below it, printing and Save PDF. Saves 0.9 s
 * after the last change against the text it was opened with, so an edit made meanwhile on the Mac
 * is never overwritten (Swift's guarded update). */
/**
 * The Mac's Research pane, beside the writing on iPad and a sheet over it on iPhone: one group per chapter and section, each
 * listing the cards collected for it (references: the card files stay where they are). Tap a card to read its passage; Insert
 * puts it at the caret with its notes, Cite its footnote alone. Cards already in the writing are faint, with a check.
 */
function ManuscriptResearchPane({ library, manuscriptId, title, text, insertCard, citeCard, showInWriting, setStatus }) {
  const [stacks, setStacks] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [passages, setPassages] = useState(() => new Map());
  const [adding, setAdding] = useState(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState([]);
  const [hideUsed, setHideUsed] = useState(() => localStorage.getItem('research-hide-used') === 'true');
  const sections = useMemo(() => manuscriptSections(text), [text]);
  const cards = useMemo(() => library.cards.filter(card => !card.manuscript), [library.cards]);
  const serial = useRef(0);
  async function refresh(change = null) {
    const mine = ++serial.current;
    try {
      const result = await updateManuscriptResearch({ vaultKey: library.key, manuscript: { id: manuscriptId, title, raw: text }, cards,
        isCurrent: () => mine === serial.current, change, createEmpty: Boolean(change) });
      if (result) setStacks(result);
    } catch (error) { setStatus(`Couldn't load the research: ${error.message ?? error}`); }
  }
  useEffect(() => { if (text) void refresh(); }, [text, manuscriptId, library.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // The bibliography the app writes isn't a section to collect for (cards put there on the Mac still show).
  const written = text.indexOf('<!-- notebauer-zotero-bibliography -->');
  const listed = written < 0 ? Infinity : text.slice(0, written).split('\n').length, ended = text.slice(0, text.indexOf('<!-- /notebauer-zotero-bibliography -->')).split('\n').length;
  const groups = sections.map(section => ({ section, cards: stacks ? pileCards(stacks.boards, stacks.boardId, stacks.piles[section.key], cards) : [] }))
    .filter(({ section, cards: group }) => group.length || !(section.line >= listed && section.line <= ended));
  const request = JSON.stringify([...new Map(groups.flatMap(group => group.cards).map(card => [card.id, card.modified_at]))]);
  useEffect(() => {
    const ids = JSON.parse(request).map(([id]) => id);
    if (!ids.length) return undefined;
    let current = true;
    invoke('read_research_texts', { vaultKey: library.key, ids }).then(texts => { if (current) setPassages(new Map(Object.entries(texts))); },
      error => { if (current) setStatus(`Couldn't read the research: ${error.message ?? error}`); });
    return () => { current = false; };
  }, [request, library.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const used = useMemo(() => usedCards([...passages], text), [passages, text]);
  const toggleUsed = () => { localStorage.setItem('research-hide-used', String(!hideUsed)); setHideUsed(!hideUsed); };
  // Finding a card to add works as Go to Card does: the best match first.
  useEffect(() => {
    if (!adding) return undefined;
    const notes = cards.filter(card => !card.flashcard);
    if (!query.trim()) { setMatches(notes.slice(0, 40)); return undefined; }
    let current = true;
    const byId = new Map(notes.map(card => [card.id, card]));
    const timer = setTimeout(() => invoke('quick_open', { query, cardsOnly: true, limit: 40 })
      .then(ids => { if (current) setMatches(ids.map(id => byId.get(id)).filter(Boolean)); }, () => {}), 80);
    return () => { current = false; clearTimeout(timer); };
  }, [adding, query, cards]);
  const add = (section, card) => {
    setAdding(null); setQuery('');
    void refresh(synced => attachCards(synced.boards, synced.boardId, synced.piles[section.key], [card]).boards);
    setStatus(`Added “${card.title}” to ${section.title}. The card stays in ${card.id.includes('/') ? card.id.slice(0, card.id.lastIndexOf('/')) : 'the vault'}.`);
  };
  const remove = (section, card) => {
    void refresh(synced => detachCard(synced.boards, synced.boardId, synced.piles[section.key], card));
    setStatus(`Removed “${card.title}” from ${section.title}. The card itself is unchanged.`);
  };
  return <aside className="m-research" aria-label="Research">
    <header className="m-research-bar"><h2 className="m-section">Research</h2>
      {used.size > 0 && <button className="m-text-button" onClick={toggleUsed}>{hideUsed ? `Show Used (${used.size})` : 'Hide Used'}</button>}</header>
    {!sections.length && <p className="m-secondary m-research-empty">Add a heading to start a section and collect its research.</p>}
    {groups.map(({ section, cards: group }) => <section key={section.key} className="m-research-group">
      <header><span style={{ paddingLeft: Math.max(0, section.level - 1) * 10 }}>{section.title}</span>
        <button className="m-icon" aria-label={`Add Cards to ${section.title}`} onClick={() => { setAdding(adding === section.key ? null : section.key); setQuery(''); }}>+</button></header>
      {adding === section.key && <div className="m-research-add">
        <input type="search" placeholder="Find a card" aria-label="Find a card" value={query} autoFocus onChange={event => setQuery(event.target.value)} />
        <ul>{matches.map(card => <li key={card.id}><button onClick={() => add(section, card)}>{card.title}
          <span className="m-secondary">{card.id.includes('/') ? card.id.slice(0, card.id.lastIndexOf('/')) : ''}</span></button></li>)}</ul>
      </div>}
      {group.filter(card => !hideUsed || !used.has(card.id)).map(card => {
        const open = expanded === section.key + '\n' + card.id, raw = passages.get(card.id), at = used.get(card.id);
        return <div key={card.id} className="m-research-card" data-open={open || undefined} data-used={at !== undefined || undefined}>
          <button className="m-research-title" aria-expanded={open} aria-label={at !== undefined ? `${card.title}, in the writing` : undefined}
            onClick={() => setExpanded(open ? null : section.key + '\n' + card.id)}>{card.title}{at !== undefined && <Glyph name="check" size={15} />}</button>
          {open && <>
            <p className="m-research-passage">{raw == null ? 'Loading…' : researchCardText(raw) || 'No text.'}</p>
            <div className="m-research-actions">
              {at !== undefined && <button onClick={() => showInWriting(at)}>Show in Writing</button>}
              <button disabled={raw == null} onClick={() => insertCard({ id: card.id, title: card.title, raw })}>Insert</button>
              <button disabled={raw == null} onClick={() => citeCard({ id: card.id, title: card.title, raw })}>Cite</button>
              <button onClick={() => remove(section, card)}>Remove</button></div>
          </>}
        </div>;
      })}
    </section>)}
  </aside>;
}

function CardDetail({ entry, library, width, compact, besides, back, close, cardOnly, toggleColumns, setStatus, followLink, opened, newRelated, saved: cardSaved = null,
  relocate = null, trash = null, copyDeepLink = null, openLinked = null, showMenu = null, sameBook = null, newIdea = null, addToIndex = null }) {
  const host = useRef(null);
  const editor = useRef(null);
  const state = useRef({ id: entry.id ?? null, raw: null, draft: entry.draft ?? null, timer: null, saving: null, slot: newSlot(), listed: null, blank: entry.draft?.text ?? null });
  /** A new card nobody has written in: a template's own words alone don't make a card. */
  const blankDraft = value => Boolean(state.current.draft) && (!value.trim() || withoutHeader(value) === withoutHeader(state.current.blank ?? ''));
  const live = useRef(true);
  const latest = useRef(null);
  const [picture] = useState(() => pictures({ editor, id: () => state.current.id, save: () => latest.current(), say: setStatus }));
  const schedule = useRef(null);
  const [card, setCard] = useState(entry.id ? { id: entry.id } : { id: '', draftKey: 'draft' });
  const [text, setText] = useState('');
  // Off unless chosen (Bear-calm); the choice is remembered from the More menu.
  const cardColor = (library.cards ?? []).find(item => item.id === card.id)?.color ?? null;
  const [preview, setPreviewState] = useState(() => !besides && !(compact && width < 500) && localStorage.getItem('mobile-card-preview') === 'on');
  const setPreview = update => setPreviewState(value => {
    const next = typeof update === 'function' ? update(value) : update;
    if (!besides) localStorage.setItem('mobile-card-preview', next ? 'on' : 'off');
    return next;
  });
  const [portrait, setPortrait] = useState(false);
  // Read once per open card: a fresh layout object on every render made the preview start over (blank, page 1) on each keystroke.
  const [printing] = useState(() => ({ fontSize: savedFontSize(), color: localStorage.getItem('print-ink') === 'color', layout: savedCardLayout() }));
  const [printMenu, setPrintMenu] = useState(false);
  const getText = useCallback(() => editor.current?.text() ?? '', []);
  const placement = previewPlacement(width);

  latest.current = save;
  async function save() {
    const current = state.current;
    clearTimeout(current.timer);
    current.timer = null;
    if (current.saving) return current.saving.then(done => done && save()); // words typed while it was saving
    if (live.current && current.id) nameFromThought(current.id, editor.current);
    const value = getText();
    if (current.draft ? blankDraft(value) : current.raw === null || sameText(value, current.raw)) { keepUnsaved(current.slot, null); return true; }
    current.saving = (async () => {
      try {
        if (current.draft) {
          const { kind, parent, continuation, folder } = current.draft;
          const created = await invoke('create_card', { kind, text: value, folder, parent, continuation, proposedNumber: null });
          if (!created) return false;
          current.draft = null;
          current.id = created.card.id;
          current.raw = created.text;
          adoptHeader(value, created.text);
          cardSaved?.(created.card);
          setCard({ id: created.card.id });
          opened?.(created.card.id);
        } else {
          const before = current.raw;
          const saved = await invoke('save_card', { id: current.id, expected: before, text: value });
          current.raw = saved.text;
          history.keep(library.key, current.id, before);
          adoptHeader(value, saved.text);
          cardSaved?.(saved.card);
          await followTitle(current, saved.text, saved.card);
        }
        noteUnsaved();
        return true;
      } catch (error) {
        try {
          if (current.id && /changed on disk|does not exist|ENOENT/i.test(`${error?.code ?? ''} ${error}`)) {
            const kept = await keepBoth(current.id, value);
            if (kept.same !== undefined) current.raw = kept.same;
            else {
              current.id = kept.card.id;
              current.raw = kept.text;
              take(writtenEdit(value, kept.text, getText()));
              cardSaved?.(kept.card);
              setCard({ id: kept.card.id });
              opened?.(kept.card.id);
              setStatus(`This card also changed elsewhere. Both are kept; yours is now “${kept.card.title}”.`);
            }
            noteUnsaved();
            return true;
          }
        } catch { /* said below; the text stays in the journal */ }
        noteUnsaved();
        setStatus(`Not saved yet: ${error.message ?? error} Your words are kept on this device.`);
        if (live.current) current.timer = setTimeout(() => void save(), SAVE_RETRY);
        return false;
      } finally { current.saving = null; }
    })();
    return current.saving;
  }

  /** Text that isn't in the vault goes in the journal (unsaved.js); text that is comes out of it. */
  function noteUnsaved() {
    const { slot, id, raw, draft } = state.current;
    const value = getText();
    const unsaved = draft ? !blankDraft(value) : raw !== null && !sameText(value, raw);
    keepUnsaved(slot, unsaved ? { id, baseline: raw, text: value, draft: draft && { ...draft, text: undefined } } : null);
  }

  /** An edit from outside the editor: not typing, so nothing to save. */
  function take(change) {
    if (!change || !live.current) return;
    editor.current?.syncChanges(change);
    setText(getText());
    schedule.current?.(); // the preview follows too
  }

  // The card changed elsewhere (the Mac, another pane) and nothing is unsaved here: show how it is now, the caret kept.
  const listed = (library.cards ?? []).find(item => item.id === card.id) ?? null;
  useEffect(() => {
    const current = state.current;
    const first = current.listed === null;
    current.listed = listed;
    if (first || !listed || current.draft || current.raw === null) return;
    const clean = () => live.current && !current.saving && current.id === listed.id && sameText(getText(), current.raw);
    if (!clean()) return;
    invoke('read_card', { id: listed.id }).then(disk => {
      if (disk === current.raw || !clean()) return;
      const change = textEdit(getText(), disk.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
      history.keep(library?.key, current.id, current.raw, true); // what was here before it changed elsewhere
      current.raw = disk;
      take(change);
    }, () => {});
  }, [listed]);

  /** The save added metadata above the text (a new card's number, its filename policy): the editor takes it too. */
  function adoptHeader(sent, written) {
    const edit = savedHeaderEdit(sent, written.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), getText());
    if (edit) editor.current?.changeMetadata(edit);
  }

  /** Swift's followSavedTitle (the Mac's rule, used here too): a card whose filename follows its
   * title ("kaster_filename: automatic") is renamed after a save; links follow. Chosen names stay. */
  async function followTitle(current, raw, described = null) {
    if (!titleFollowingName(current.id, raw)) return;
    try {
      const result = await invoke('relocate', { request: { kind: 'followTitle', id: current.id }, expected: { [current.id]: raw } });
      const moved = result.moved.find(item => item.from === current.id);
      if (!moved) return;
      current.id = moved.to;
      cardMoved(moved.from, moved.to);
      if (described) cardSaved?.({ ...described, id: moved.to }, moved.from);
      setCard({ id: moved.to });
      opened?.(moved.to);
      const others = result.updated.filter(item => item.id !== moved.to).length;
      setStatus(`Saved ${moved.to.split('/').pop()}${others ? `; updated links in ${others} card${others === 1 ? '' : 's'}` : ''}.`);
    } catch { setStatus("Card saved. Couldn't rename its file to match its title."); }
  }

  useEffect(() => {
    const view = createEditor(host.current, {
      nonce: '', nativeTyping: true,
      changed: () => {
        setText(getText());
        noteUnsaved();
        schedule.current?.();
        clearTimeout(state.current.timer);
        state.current.timer = setTimeout(() => void save(), SAVE_DELAY);
      },
      follow: (value, wiki) => { void save(); followLink(value, wiki, state.current.id); },
      // Math, images and "/" Image as on the desktop (desktop/math-image.js, the same backend commands).
      renderMath: mathImage,
      loadImage: location => imageUrl(state.current.id, location),
      pickImage: () => (state.current.id ? pickImage(state.current.id, setStatus) : (setStatus('Give this a title first, then add the picture.'), Promise.resolve(null))),
      candidates: () => linkCandidates(library),
    });
    editor.current = view;
    const closed = openEditor({ id: () => state.current.id, save });
    const stopPictures = picture.listen(host.current);
    live.current = true;
    (async () => {
      try {
        const raw = entry.draft ? entry.draft.text : await invoke('read_card', { id: entry.id });
        if (!live.current) return;
        state.current.raw = entry.draft ? null : raw;
        view.load(raw);
        showLine(entry.id, view);
        setText(raw);
        // A preview that was already open (it stays open from card to card) typeset the empty editor before the card
        // arrived; loading isn't an edit, so tell it now.
        schedule.current?.();
        const thought = entry.id ? placeForThought(entry.id, raw) : null;
        if (thought != null) requestAnimationFrame(() => view.placeCaret(thought));
        setPortrait(initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait'));
        // A new card: the caret on its title line, after the "# " (the frontmatter stays hidden).
        if (entry.draft) {
          const title = raw.split('\n').findIndex(line => /^#\s/.test(line));
          requestAnimationFrame(() => (title >= 0 ? view.revealLine(title + 1, !entry.draft.template, Boolean(entry.draft.template)) : view.focus()));
        }
      } catch (error) { if (live.current) setStatus(`Couldn't open this card: ${error.message ?? error}`); }
    })();
    // Leaving the card or the app saves at once.
    const hidden = () => { if (document.visibilityState === 'hidden') { keepLine(state.current.id, view, host.current); void keepUnsavedNow(); void save(); } };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      live.current = false;
      closed();
      stopPictures();
      document.removeEventListener('visibilitychange', hidden);
      nameFromThought(state.current.id, view, true); // the thought is finished: it names the card
      void save();
      view.destroy();
    };
  }, []);

  const restore = body => restoreText({ body, vault: library.key, state, editor, save, setStatus });

  const title = displayTitle(card.id || null, text);
  const number = /^card_id:[ \t]*["']?([^"'\r\n]+?)["']?[ \t]*$/m.exec(text.slice(0, 600))?.[1] ?? null;
  const output = { id: card.id, text: getText, portrait };
  const [side, setSide] = useState(null); // 'links' | 'move' | 'parent'
  const [find, setFind] = useState(null);
  const draftKind = state.current.draft?.kind;
  const kind = draftKind ?? listed?.kind ?? (listed?.zettel || number ? 'zettel' : 'quick');
  const entryNow = () => library.cards.find(item => item.id === state.current.id) ?? { id: state.current.id, title };
  async function colour(value) {
    const edit = await invoke('card_metadata_edit', { id: state.current.id, text: getText(), change: { field: 'color', value } });
    if (edit) { editor.current.changeMetadata(edit); await save(); }
  }
  /** The paper way up is part of the card, as on the Mac; the next new card starts the same way. */
  async function turn(value) {
    const edit = await invoke('change_orientation', { text: getText(), portrait: value });
    if (edit) editor.current.changeMetadata(edit);
    setPortrait(value);
    setText(getText());
    localStorage.setItem('card-orientation', value ? 'portrait' : 'landscape');
    if (state.current.id) await save();
  }
  /** Zettel, Research or Quick: the card moves to that type's folder and gets or loses its number. Links follow. */
  async function changeType(cardType, parent = null) {
    const label = cardType[0].toUpperCase() + cardType.slice(1);
    const timestamp = cardType === 'zettel' && !parent ? zettelTimestamp(interfacePreferences(localStorage).zettelIdStyle) : null;
    try {
      const current = state.current;
      if (current.saving) await current.saving;
      if (current.draft) {
        const before = getText(), blank = blankDraft(before);
        const after = await invoke('change_draft_type', { kind: cardType, text: before, parent, timestamp });
        if (blank) current.blank = after;
        current.draft = { ...current.draft, kind: cardType, parent, continuation: false, folder: null };
        editor.current.changeMetadata({ from: 0, to: before.length, insert: after });
        setText(getText());
        noteUnsaved();
        setStatus(`Now a ${label} card.`);
        return;
      }
      if (!await save()) return;
      const request = { kind: 'changeCardType', id: current.id, cardType, parent, timestamp };
      const plan = await invoke('relocate', { request, dryRun: true });
      const destination = plan.moved[0]?.to ?? current.id;
      if (!window.confirm(`Make this a ${label} card? It moves to ${destination}. Links to it are updated.`)) return;
      await relocate({ ...request, confirmedDestination: destination });
      setStatus(`Now a ${label} card, in ${folderOf(destination)}.`);
    } catch (error) { setStatus(String(error?.message ?? error)); }
  }
  const parents = library.cards.filter(item => item.zettel && item.number && item.id !== card.id);
  const typeMenu = () => showMenu(printMenu, [
    ...[['zettel', 'Zettel'], ['research', 'Research'], ['quick', 'Quick']].filter(([value]) => value !== kind).map(([value, name]) => [name, () => void changeType(value)]),
    ...(kind !== 'zettel' && parents.length ? [['Zettel, Branching From…', () => setSide('parent')]] : []),
  ]);
  async function move(folder) {
    try { await save(); await relocate({ kind: 'moveCards', ids: [state.current.id], folder, preserveKind: true }); }
    catch (error) { setStatus(String(error?.message ?? error)); }
  }

  async function printCard() {
    setPrintMenu(false);
    await save();
    try { await invoke('print_card', exportArgs(state.current.id ?? '', getText())); } catch (error) { setStatus(String(error.message ?? error)); }
  }
  async function savePdf() {
    setPrintMenu(false);
    await save();
    try { await invoke('export_pdf', exportArgs(state.current.id ?? '', getText())); } catch (error) { setStatus(String(error.message ?? error)); }
  }

  useCardShortcuts(host, editor, { find: setFind, savePdf: () => void savePdf(), print: () => void printCard(), setStatus,
    sameBook: sameBook && ['research', 'bibliography'].includes(kind) ? () => { void save(); void sameBook({ id: state.current.id, kind, text: getText() }); } : null,
    walk: openLinked && !besides ? direction => {
      const here = library.cards.find(item => item.id === state.current.id), target = here?.number && zettelTreeTarget(library.cards, here, direction);
      if (target) openLinked(target.id);
      return Boolean(here?.number);
    } : null });
  useEffect(() => {
    if (besides) return;
    const keys = event => {
      if (!event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'p' && event.altKey) { event.preventDefault(); setPreview(value => !value); }
      else if (key === 's' && !event.ctrlKey) { event.preventDefault(); void save(); }
      else if (number && event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowRight')) {
        event.preventDefault();
        void save().then(() => newRelated?.({ id: state.current.id, number }, event.key === 'ArrowDown'));
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  return <article className={`m-card${besides ? ' m-card-beside' : ''} m-preview-${placement}`} aria-label={title}>
    {/* Bear-style: a back chevron, the text, and one menu for everything else. */}
    <header className="m-bar m-bar-quiet">
      {compact && <button className="m-icon m-chevron" aria-label="Back to Cards" onClick={() => { void save(); back(); }}>‹</button>}
      {cardOnly != null && <button className="m-icon" aria-label={cardOnly ? 'Show Sidebar' : 'Hide Sidebar'} title="Show or hide the sidebar (⌃⌘S)"
        onClick={toggleColumns}><Glyph name={cardOnly ? 'showLibrary' : 'hideLibrary'} size={22} /></button>}
      <span className="m-bar-space" />
      <button className="m-icon m-more" aria-label="More" aria-haspopup="menu" onClick={event => {
        const box = event.currentTarget.getBoundingClientRect();
        setPrintMenu({ x: box.right - 220, y: box.bottom + 4 });
      }}>⋯</button>
      {besides && <button className="m-icon" aria-label="Close This Card" onClick={() => { void save(); close(); }}>✕</button>}
    </header>
    {printMenu && <ActionMenu at={printMenu} close={() => setPrintMenu(false)} items={[
      ...(number && !besides ? [
        ['Continue (next card)', () => { setPrintMenu(false); void save().then(() => newRelated({ id: state.current.id, number }, true)); }],
        ['Branch (card below)', () => { setPrintMenu(false); void save().then(() => newRelated({ id: state.current.id, number }, false)); }]] : []),
      ['Find and Replace…', () => setFind({ replace: true })],
      [preview ? 'Hide Card Preview' : 'Show Card Preview', () => { setPrintMenu(false); setPreview(value => !value); }],
      ...(card.id && openLinked ? [['Links…', () => setSide('links')]] : []),
      ...(card.id && addToIndex && !listed?.index_subject ? [['Add to Index…', () => addToIndex(entryNow())]] : []),
      ...(card.id && showMenu ? [['Colour Label…', () => showMenu(printMenu, [...(cardColor ? [['No Colour', () => colour(null)]] : []), ...LABEL_COLOURS.map(([value, name]) => [name, () => colour(value)])])]] : []),
      ...(newIdea && card.id && ['research', 'bibliography'].includes(kind) ? [['New Idea', () => { void save().then(() => newIdea(entryNow())); }]] : []),
      ...(sameBook && ['research', 'bibliography'].includes(kind) ? [['Same Book…', () => { void save(); void sameBook({ id: state.current.id, kind, text: getText() }); }]] : []),
      ...(showMenu && relocate && ['zettel', 'research', 'quick'].includes(kind) ? [['Card Type…', typeMenu]] : []),
      [portrait ? 'Turn to Landscape' : 'Turn to Portrait', () => void turn(!portrait)],
      ...(card.id && relocate ? [['Move to Folder…', () => setSide('move')]] : []),
      ['Print Card', () => { setPrintMenu(false); printCard(); }],
      ['Save PDF…', () => { setPrintMenu(false); savePdf(); }],
      ...(card.id ? [['File History…', () => { void save(); setSide('history'); }]] : []),
      ...(card.id && copyDeepLink ? [['Copy Deep Link', () => copyDeepLink(entryNow())]] : []),
      ...(card.id && trash ? [['Move to Trash', () => trash(entryNow()), true]] : []),
    ]} />}
    {find && <FindBar editor={editor} find={find} close={() => setFind(null)} />}
    {side === 'history' && <HistorySheet vault={library.key} id={state.current.id} text={getText} restore={restore} close={() => setSide(null)} />}
    {side === 'links' && <LinkSheet library={library} id={state.current.id} open={openLinked} close={() => setSide(null)} />}
    {side === 'move' && <MoveSheet library={library} id={state.current.id} move={move} close={() => setSide(null)} />}
    {side === 'parent' && <ParentSheet cards={parents} choose={number => { setSide(null); void changeType('zettel', number); }} close={() => setSide(null)} />}
    <div className="m-card-body">
      {/* On iPad the card sits as a card in the middle of the column, as on the desktop (a sheet with its colour bar). */}
      <div className="m-card-sheet" data-color={cardColor ?? undefined}>
        {cardColor && <div className="m-card-colorbar" aria-hidden="true" />}
        <div className="m-editor side-card-body" ref={host} />
      </div>
      <KeyboardBar editor={editor} host={host} picture={picture.choose} passage={passageTools({ editor, state, title, library, save, setStatus })} />
      {preview && <div className="m-preview">
        <CardPreview card={card.id || card.draftKey ? card : null} getText={output.text} schedule={schedule} compact portrait={portrait}
          setPortrait={value => void turn(value)} fontSize={printing.fontSize} setFontSize={() => {}} color={printing.color}
          layout={printing.layout} changeLayout={() => {}} vaultKey={library.key} followLink={(value, wiki) => followLink(value, wiki, state.current.id)} />
      </div>}
    </div>
  </article>;
}

export function boot(element) {
  // The same appearance as the desktop (Settings ▸ Appearance): built-in themes, theme packs, accent.
  const preferences = readPreferences(localStorage);
  let packs = [];
  try { packs = readThemePacks(localStorage); } catch { /* none */ }
  applyAppearance(document.documentElement, preferences.appearance, interfacePreferences(localStorage).accent, packs);
  followTextSize();
  createRoot(element).render(<Guard><MobileApp /></Guard>);
}

/**
 * The iPhone's own text size (Settings ▸ Display & Brightness ▸ Text Size, and Larger Text in
 * Accessibility): WebKit gives -apple-system-body that size (17 points by default), so writing scales
 * with it as in Notes. Measured again when the app comes back, where the setting may have changed.
 */
function followTextSize() {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;font:-apple-system-body';
  probe.textContent = 'x';
  const measure = () => {
    document.body.append(probe);
    const size = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    // Only where the system font knows the setting (on iOS); elsewhere -apple-system-body is unknown.
    const scale = Number.isFinite(size) && size > 0 && CSS.supports('font', '-apple-system-body') ? Math.min(2.4, Math.max(0.8, size / 17)) : 1;
    document.documentElement.style.setProperty('--m-type-scale', String(scale));
    // Lists, menus and settings grow with it too, less far: past this their rows would hold a word each.
    document.documentElement.style.setProperty('--m-ui-scale', String(Math.min(1.5, Math.max(0.9, scale))));
    document.documentElement.style.setProperty('--m-ui-scale-tight', String(Math.min(1.12, Math.max(0.9, scale))));
  };
  measure();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') measure(); });
}
