import { createPortal } from 'react-dom';
// Notebauer on iPhone and iPad (Swift's iPad app: PadRootView, CardDetailView), on the shared core
// through the same commands as the desktop (desktop/backend.js). iPad and wide windows get Swift's
// three columns, Library │ Cards │ Card; iPhone gets the same pieces as a navigation stack with an
// edge swipe back. Long-press a card for its menu; swipe a row left to move it to the Trash.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { titleFollowingName } from '@notebauer/core/filename-policy.ts';
import { cardDeepLink, missedCardLinkMessage, parseCardDeepLink, resolveCardDeepLink } from '@notebauer/core/deep-links.ts';
import { savedHeaderEdit } from '../desktop/saved-header.js';
import { invoke, listen } from '../desktop/backend.js';
import { create as createEditor } from '../shared/live-editor.mjs';
import { haptics } from './haptics.js';
import CardPreview, { cardFontSizes, initialPortrait } from '../desktop/preview.jsx';
import { savedCardLayout } from '../desktop/card-formatting.jsx';
import { displayCardTitle, EXPOSITION_FONTS, EXPOSITION_SPACING, EXPOSITION_WIDTHS, INTERFACE_ZOOM, interfacePreferences, readPreferences, zettelTimestamp } from '../desktop/app-layout.js';
import { cardLink, pdfLink, resolveCardLink } from '../desktop/card-links.js';
import { addonAccessText, applyChanges, backFrom, displayTitle, isEdgeSwipe, layoutFor, listTitle, manuscriptList, pdfChoices, previewPlacement, readerPlacement, sidebarFolders, swipeOutcome, SWIPE_REVEAL, visibleCards } from './mobile-model.js';
import PdfReader from '../desktop/reader.jsx';
import { rowMeta } from '../desktop/card-library.js';
import { imageUrl, mathImage, pickImage } from '../desktop/math-image.js';
import { Glyph } from '../desktop/icons.jsx';
import { updateManuscriptResearch } from '../desktop/exposition-panes.jsx';
import { attachCards, detachCard, manuscriptSections, pileCards } from '../desktop/exposition-stacks.js';
import { manuscriptInsertion, researchCardText } from '../desktop/manuscript-insertion.js';
import { matchWikiPdf } from '../desktop/card-links.js';
import { appearanceOptions, applyAppearance, readThemePacks } from '../desktop/appearance.js';
import { applySnippets } from '../desktop/snippet-styles.js';
import '../shared/styles.css';
import '../desktop/shell.css';
import '../desktop/polish.css';
import './mobile-app.css';

const KINDS = [['zettel', 'New Zettel Card', '#'], ['research', 'New Research Card', '❝'], ['quick', 'New Quick Card', 'ϟ']];
const SAVE_DELAY = 900; // Swift's CardDetailView saves 0.9 s after the last change.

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
  const layout = layoutFor(width);
  const narrowPad = layout === 'regular' && width < 1000;
  const [library, setLibrary] = useState(undefined); // undefined: opening; null: no vault yet
  const [problem, setProblem] = useState('');
  const [selection, setSelection] = useState({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState(null);
  const [open, setOpen] = useState(null); // { id } or { draft: { kind, text, parent, continuation, folder } }
  const [beside, setBesideCard] = useState(null);
  // iPad: all three columns, or the card alone (Swift's NavigationSplitView column visibility).
  const [cardOnly, setCardOnly] = useState(false);
  // iPad: an open manuscript takes the whole width (its centred column needs the room), as on the Mac; its bar
  // brings the lists back. Remembered.
  const [manuscriptWide, setManuscriptWide] = useState(() => localStorage.getItem('m-manuscript-wide') !== 'false');
  const toggleManuscriptWide = () => setManuscriptWide(value => { localStorage.setItem('m-manuscript-wide', String(!value)); return !value; });
  // iPad in Split View or the 11-inch upright: the Library folds away behind a "‹ Library" button.
  const [libraryShown, setLibraryShown] = useState(false);
  const setBeside = id => { setBesideCard(id); if (id) setCardOnly(true); };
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
  const openSerial = useRef(0);

  // A card the editor saved, created or renamed: its row in the list shows the new text and date at once.
  const cardSaved = useCallback((entry, previousId = null) => {
    if (!entry?.id) return;
    setLibrary(state => state && ({ ...state,
      cards: [...state.cards.filter(item => item.id !== entry.id && item.id !== previousId), entry] }));
  }, []);

  const loadVault = useCallback(result => {
    setLibrary(result ? { session: result.session, key: result.recovery_key, name: result.name, cards: result.cards, folders: result.folders } : null);
    if (result) setProblem('');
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
    const timer = setTimeout(() => setStatus(''), 5000); // Swift clears the status after 5 s
    return () => clearTimeout(timer);
  }, [status]);

  // Search: the core's index, as the desktop library search.
  useEffect(() => {
    const words = query.trim();
    if (!library || !words) { setMatches(null); return; }
    let current = true;
    const timer = setTimeout(() => invoke('search_cards', { query: words, manuscripts: false })
      .then(ids => { if (current) setMatches(new Set(ids)); }, error => { if (current) setStatus(String(error)); }), 120);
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
  const folders = useMemo(() => sidebarFolders(library?.folders ?? []), [library?.folders]);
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
  const manuscripts = useMemo(() => (library ? manuscriptList(library.cards) : []), [library]);

  function openManuscript(id) {
    openSerial.current++;
    setWriting({ id, serial: openSerial.current });
    setScreen('card');
  }
  function newManuscript() {
    openSerial.current++;
    setWriting({ draft: true, serial: openSerial.current });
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
    if (besides && layout === 'regular' && open?.id && open.id !== id) { setBeside(id); return; }
    openSerial.current++;
    setOpen({ id, serial: openSerial.current });
    setScreen('card');
  }

  async function newCard(kind, related = null) {
    try {
      const parent = related?.number ?? null;
      const continuation = Boolean(related?.continuation);
      const timestamp = kind === 'zettel' && !parent ? zettelTimestamp(interfacePreferences(localStorage).zettelIdStyle) : null;
      let text = await invoke('begin_draft', { kind, portrait: localStorage.getItem('card-orientation') === 'portrait', parent, continuation, timestamp });
      // As on the desktop: a continued or branched card links back to the card it came from.
      if (related) text += `${text.endsWith('\n') ? '' : '\n'}Related: ${cardLink(related.id, library.cards)} — ${continuation ? 'continues' : 'branches from'} this card.\n`;
      const folderKind = folder?.split('/')[0].toLowerCase();
      const draftFolder = related ? (related.id.includes('/') ? related.id.slice(0, related.id.lastIndexOf('/')) : null)
        : folderKind === kind ? folder : null;
      openSerial.current++;
      setOpen({ draft: { kind, text, parent, continuation, folder: draftFolder }, serial: openSerial.current });
      setBeside(null);
      setSheet(null);
      setScreen('card');
    } catch (error) { setStatus(String(error.message ?? error)); }
  }

  async function trash(card) {
    setMenu(null);
    try {
      await invoke('trash_card', { id: card.id, expected: null });
      // The row goes now: iOS sends no change event for our own trash (the Mac's watcher does).
      setLibrary(state => state && ({ ...state, cards: state.cards.filter(item => item.id !== card.id) }));
      if (open?.id === card.id) { setOpen(null); setScreen('cards'); }
      if (writing?.id === card.id) { setWriting(null); setScreen('cards'); }
      if (beside === card.id) setBeside(null);
      setStatus(`Moved “${card.title}” to the Trash.`);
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
    setReading({ ...target, page: target.page ?? readerPages.current.get(target.id) ?? 1, key: ++readerSerial.current, from: screen === 'reader' ? reading?.from ?? 'cards' : screen });
    setScreen('reader');
    if (layout === 'regular') setCardOnly(true); // the Reader needs the room, like Open Beside
  }

  function closeReader() {
    setReading(null);
    setReaderExpanded(false);
    setScreen(current => (current === 'reader' ? (reading?.from === 'card' && open ? 'card' : reading?.from === 'library' ? 'library' : 'cards') : current));
  }

  // A card made from a highlight: listed at once, and opened when asked (the desktop's showReaderCard).
  // On iPhone a card just made stays in the list (the Reader keeps the screen); Open Card opens it.
  function showReaderCard(entry, show, { made = false } = {}) {
    setLibrary(state => state && ({ ...state, cards: [...state.cards.filter(item => item.id !== entry.id), entry] }));
    if (show && !(made && layout === 'compact')) {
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

  // Keyboard shortcuts that work anywhere (Swift's PadColumns background buttons).
  useEffect(() => {
    const keys = event => {
      if (!event.metaKey || !library) return;
      const key = event.key.toLowerCase();
      if (key === 'k' && !event.altKey) { event.preventDefault(); setSheet('quick'); }
      else if (key === 'n' && event.shiftKey && !event.altKey) { event.preventDefault(); void newCard('quick'); }
      else if (key === 'n' && !event.altKey) { event.preventDefault(); void newCard('zettel'); }
      // ⌘F: search the card list (Bear); on iPhone the list comes forward first.
      else if (key === 'f' && !event.altKey && !event.shiftKey) {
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

  if (library === undefined) return <main className="m-app m-welcome"><p className="m-secondary">Opening…</p></main>;
  if (!library) {
    return <main className="m-app m-welcome">
      <div className="m-welcome-icon" aria-hidden="true">▤</div>
      <h1>Notebauer</h1>
      <p className="m-secondary">Choose your notes folder: the same iCloud Drive folder your Mac uses keeps both in step.</p>
      <button className="m-prominent" onClick={() => invoke('choose_vault').then(loadVault, error => setProblem(String(error.message ?? error)))}>Choose Notes Folder</button>
      {problem && <p className="m-problem">{problem}</p>}
    </main>;
  }

  const sidebar = <nav className="m-column m-sidebar" aria-label="Library" onClick={event => { if (narrowPad && event.target.closest('li button')) setLibraryShown(false); }}>
    <header className={`m-bar${sidebarPast ? ' m-bar-scrolled' : ''}`}><h1>Notebauer</h1><button className="m-icon" aria-label="Settings" onClick={() => setSheet('settings')}><Glyph name="settings" size={22} /></button></header>
    <div className="m-scroll" onScroll={sidebarScroll}>
      <h2 className="m-large-title" aria-hidden="true">Notebauer</h2>
      <h2 className="m-section">Library</h2>
      <ul className="m-list m-inset">
        <li><button aria-current={selection.kind === 'all' ? 'true' : undefined} onClick={() => { setSelection({ kind: 'all' }); setScreen('cards'); }}>
          <Glyph name="cards" className="m-glyph" />All Cards<span className="m-count">{library.cards.filter(card => !card.manuscript).length}</span></button></li>
        <li><button aria-current={reading ? 'true' : undefined} onClick={() => setSheet('pdfs')}><Glyph name="research" className="m-glyph" />Read a PDF…</button></li>
        <li><button aria-current={exposition ? 'true' : undefined} onClick={() => { setSelection({ kind: 'exposition' }); setScreen('cards'); }}>
          <Glyph name="exposition" className="m-glyph" />Manuscripts<span className="m-count">{manuscripts.length}</span></button></li>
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

  const manuscriptsList = <section className="m-column m-cards" aria-label="Manuscripts">
    <header className="m-bar">
      {(layout === 'compact' || (narrowPad && !libraryShown)) && <button className="m-back" onClick={() => (layout === 'compact' ? setScreen('library') : setLibraryShown(true))}>‹ Library</button>}
      <h1>Manuscripts</h1>
      <button className="m-icon" aria-label="New Manuscript" title="New Manuscript" onClick={newManuscript}><Glyph name="compose" size={22} /></button>
    </header>
    <ul className="m-list m-rows m-scroll">
      {manuscripts.map(item => <ManuscriptRow key={item.id} item={item} current={writing?.id === item.id} open={() => openManuscript(item.id)}
        showMenu={at => setMenu({ card: { id: item.id, title: item.name, manuscript: true }, at })} />)}
      {!manuscripts.length && <li className="m-empty"><strong>No Manuscripts</strong><br />Start one with the New Manuscript button.</li>}
    </ul>
  </section>;

  const list = exposition ? manuscriptsList : <section className="m-column m-cards" aria-label={listTitle(folder)}>
    <header className={`m-bar${listPast ? ' m-bar-scrolled' : ''}`}>
      {(layout === 'compact' || (narrowPad && !libraryShown)) && <button className="m-back" onClick={() => (layout === 'compact' ? setScreen('library') : setLibraryShown(true))}>‹ Library</button>}
      <h1>{listTitle(folder)}</h1>
      <button className="m-icon" aria-label="New Card" title="New Card" onClick={() => setSheet('new')}><Glyph name="compose" size={22} /></button>
    </header>
    <div className="m-scroll" onScroll={listScroll}>
    <h2 className="m-large-title" aria-hidden="true">{listTitle(folder)}<span className="m-large-count">{cards.length} {cards.length === 1 ? 'card' : 'cards'}</span></h2>
    <div className="m-search"><input type="search" placeholder="Search cards" aria-label="Search cards" value={query} onChange={event => setQuery(event.target.value)} /></div>
    <ul className="m-list m-rows">
      {cards.map(card => <CardRow key={card.id} card={card} selected={open?.id === card.id} width={width}
        open={() => openCard(card.id)} trash={() => trash(card)} showMenu={at => setMenu({ card, at })} />)}
      {!cards.length && !folderPdfs.length && <li className="m-empty">{query ? 'No cards match.' : 'No cards here yet.'}</li>}
    </ul>
    {folderPdfs.length > 0 && <>
      <h2 className="m-section">PDFs</h2>
      <ul className="m-list m-rows m-folder-pdfs">{folderPdfs.map(item => <li key={item.path}>
        <button className="m-two-line" aria-current={reading?.id === item.path ? 'true' : undefined} onClick={() => openReader({ id: item.path })}>
          <span>{item.name.replace(/\.pdf$/i, '')}</span>{item.folder !== folder && <span className="m-row-detail">{item.folder}</span>}</button></li>)}</ul>
    </>}
    </div>
  </section>;

  const detail = open
    ? <div className="m-column m-detail">
      <CardDetail key={open.serial} entry={open} library={library} saved={cardSaved} width={layout === 'regular' ? (cardOnly ? width : width - 600) / (beside ? 2 : 1) : width} compact={layout === 'compact'}
        back={() => setScreen('cards')} cardOnly={layout === 'regular' ? cardOnly : null} toggleColumns={() => setCardOnly(value => !value)} setStatus={setStatus} followLink={followLink} opened={id => setOpen(current => ({ ...current, id, draft: undefined }))}
        newRelated={(card, continuation) => newCard('zettel', { ...card, continuation })} />
      {beside && layout === 'regular' && <CardDetail key={`beside-${beside}`} entry={{ id: beside }} library={library} saved={cardSaved} width={(cardOnly ? width : width - 600) / 2} besides
        close={() => setBeside(null)} setStatus={setStatus} followLink={followLink} />}
    </div>
    : <div className="m-column m-detail m-unavailable"><div className="m-empty">
      <p>No card open</p><p className="m-secondary">Choose one, or press ⌘N for a new card and ⌘K to find one.</p></div></div>;

  const placement = reading ? readerPlacement(layout, { cardOpen: Boolean(open), expanded: readerExpanded }) : null;
  const reader = reading && <div className="m-reader">
    <PdfReader key={reading.key} source={reading} vaultKey={library.key} expanded={placement === 'alone' && layout === 'regular'}
      toggleExpanded={layout === 'regular' && open ? () => setReaderExpanded(value => !value) : null} close={closeReader}
      rememberPage={(id, page) => readerPages.current.set(id, page)} libraryCards={library.cards}
      preferredCardMode={localStorage.getItem('reader-card-mode') ?? 'quick'} changePreferredCardMode={value => localStorage.setItem('reader-card-mode', value)}
      parentCard={null} showReaderCard={showReaderCard} />
  </div>;
  const manuscriptDetail = writing
    ? <div className="m-column m-detail"><ManuscriptDetail key={writing.serial} entry={writing} compact={layout === 'compact'} back={() => setScreen('cards')}
      setStatus={setStatus} opened={id => setWriting(current => ({ ...current, id, draft: undefined }))} library={library}
      wide={layout === 'regular' ? manuscriptWide : null} toggleWide={toggleManuscriptWide} roomy={layout === 'regular' && width >= 760} wideScreen={width >= 1000} /></div>
    : <div className="m-column m-detail m-unavailable"><div><div className="m-welcome-icon" aria-hidden="true">≡</div>
      <h2>No Manuscript Selected</h2><p className="m-secondary">Choose a manuscript, or start a new one.</p></div></div>;
  const regularDetail = exposition ? manuscriptDetail : placement === 'alone' ? <div className="m-column m-detail">{reader}</div>
    : placement === 'beside' ? <div className="m-column m-detail">{open && <CardDetail key={open.serial} entry={open} library={library} saved={cardSaved} width={(cardOnly ? width : width - 600) / 2}
      back={() => setScreen('cards')} cardOnly={cardOnly} toggleColumns={() => setCardOnly(value => !value)} setStatus={setStatus} followLink={followLink}
      opened={id => setOpen(current => ({ ...current, id, draft: undefined }))} newRelated={(card, continuation) => newCard('zettel', { ...card, continuation })} />}{reader}</div>
    : detail;
  const compactBack = () => (screen === 'reader' ? closeReader() : setScreen(backFrom(screen) ?? screen));

  return <main className={`m-app m-${layout}`} data-screen={screen}>
    {layout === 'regular'
      ? <div className={`m-columns${(cardOnly && !exposition && (open || reading)) || (exposition && writing && manuscriptWide) ? ' m-card-only' : narrowPad ? (libraryShown ? ' m-library-over' : ' m-no-library') : ''}`}
        onPointerDown={event => { if (narrowPad && libraryShown && !event.target.closest('.m-sidebar')) setLibraryShown(false); }}>{sidebar}{list}{regularDetail}</div>
      : <EdgeStack screen={screen} width={width} back={compactBack}>
        {screen === 'reader' && reading ? <div className="m-column m-detail">
          <header className="m-bar"><button className="m-back" onClick={closeReader}>‹ {reading.from === 'card' && open ? 'Card' : reading.from === 'library' ? 'Library' : 'Cards'}</button><h1>{reading.id.split('/').pop().replace(/\.pdf$/i, '')}</h1><span className="m-icon" /></header>
          {reader}</div>
          : screen === 'library' ? sidebar : exposition ? (screen === 'card' && writing ? manuscriptDetail : list) : screen === 'cards' || !open ? list : detail}
      </EdgeStack>}
    {status && <div className="m-status" role="status">{status}</div>}
    {menu && <ActionMenu at={menu.at} close={() => setMenu(null)} items={[
      ['Open', () => { setMenu(null); if (menu.card.manuscript) openManuscript(menu.card.id); else openCard(menu.card.id); }],
      ...(layout === 'regular' && !menu.card.manuscript && open?.id && open.id !== menu.card.id ? [['Open Beside', () => { setMenu(null); setBeside(menu.card.id); }]] : []),
      ['Share PDF…', () => share(menu.card)],
      ['Copy Deep Link', () => { setMenu(null); copyDeepLink(menu.card); }],
      ['Move to Trash', () => trash(menu.card), true],
    ]} />}
    {sheet === 'new' && <Sheet title="New Card" close={() => setSheet(null)}>
      <ul className="m-list m-inset">{KINDS.map(([kind, label, glyph]) => <li key={kind}>
        <button onClick={() => newCard(kind)}><span className="m-glyph">{glyph}</span>{label}</button></li>)}</ul>
    </Sheet>}
    {sheet === 'pdfs' && <PdfPicker vaultKey={library.key} close={() => setSheet(null)} open={path => openReader({ id: path })} />}
    {sheet === 'quick' && <QuickOpen cards={library.cards} close={() => setSheet(null)} open={id => { setSheet(null); openCard(id); }} />}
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
/** A manuscript in the list: tap to write, long-press (or right-click) for Share PDF and Move to Trash. */
function ManuscriptRow({ item, current, open, showMenu }) {
  const press = useLongPress(showMenu);
  return <li className="m-row"><button className="m-row-main m-manuscript-row" aria-selected={current ? 'true' : undefined} {...press}
    onClick={open}>
    <span className="m-row-title">{item.name}</span>{item.folder && <span className="m-row-detail">{item.folder}</span>}
    {current && <span className="m-check" aria-hidden="true">✓</span>}</button></li>;
}

function CardRow({ card, selected, width, open, trash, showMenu }) {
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
}

// Bear and Obsidian's keyboard bar: basic formatting above the iOS keyboard while a card is being edited.
const KEYBOARD_TOOLS = [['undo', 'undo', 'Undo'], ['redo', 'redo', 'Redo'], ['heading', 'H', 'Heading'], ['bold', 'B', 'Bold'],
  ['italic', 'I', 'Italic'], ['strike', 'S', 'Strikethrough'], ['highlight', 'mark', 'Highlight'], ['bullet', 'bullet', 'Bulleted List'],
  ['numbered', 'numbered', 'Numbered List'], ['task', 'task', 'Checkbox'], ['quote', 'quote', 'Quote'], ['link', 'link', 'Link to a Card'],
  ['outdent', 'outdent', 'Outdent'], ['indent', 'indent', 'Indent']];
// Letters for the type styles, as in the system's own formatting bar; line icons for the rest.
const keyFace = label => (label.length === 1 ? label : <Glyph name={label} size={21} />);

function KeyboardBar({ editor, host }) {
  const [shown, setShown] = useState(false);
  const [place, setPlace] = useState({ bottom: 0, keyboard: false, left: 0 });
  useEffect(() => {
    const node = host.current;
    if (!node) return undefined;
    const check = () => setShown(node.contains(document.activeElement));
    const focusIn = () => setShown(true);
    const focusOut = () => setTimeout(check, 0);
    const viewport = window.visualViewport;
    // With the Keyboard plugin's native resize (capacitor.config.json) the web view itself shrinks above
    // the keyboard, so the bar sits at bottom 0; where only the visual viewport shrinks (Safari, older
    // builds) it sits on that viewport's bottom edge. The tallest height seen is the no-keyboard height.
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
        const left = keyboard ? 0 : Math.max(0, Math.round(node.closest('.m-column')?.getBoundingClientRect().left ?? 0));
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
      {KEYBOARD_TOOLS.map(([name, label, title]) => <button key={name} type="button" className={`m-key m-key-${name}`} aria-label={title} title={title}
        tabIndex={-1} onPointerDown={keep} onMouseDown={keep} onClick={() => tool(name)}>{keyFace(label)}</button>)}
    </div>
    <button type="button" className="m-key m-key-hide" aria-label="Hide Keyboard" title="Hide Keyboard" tabIndex={-1} onPointerDown={keep} onMouseDown={keep}
      onClick={() => document.activeElement?.blur?.()}><Glyph name="hideKeyboard" size={22} /></button>
  </div>, document.querySelector('.m-app') ?? document.body);
}

function ActionMenu({ at, items, close }) {
  const left = Math.min(at.x, window.innerWidth - 230), top = Math.min(at.y, window.innerHeight - items.length * 46 - 16);
  return <div className="m-scrim m-scrim-clear" onPointerDown={event => { if (event.target === event.currentTarget) close(); }}>
    <ul className="m-menu" role="menu" style={{ left: Math.max(8, left), top: Math.max(8, top) }}>
      {items.map(([label, run, destructive]) => <li key={label}><button role="menuitem" className={destructive ? 'm-destructive' : undefined} onClick={run}>{label}</button></li>)}
    </ul>
  </div>;
}

function Sheet({ title, close, children, done }) {
  useEffect(() => {
    const escape = event => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [close]);
  return <div className="m-scrim" onPointerDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section className="m-sheet" role="dialog" aria-modal="true" aria-label={title}>
      <header className="m-sheet-bar"><span /><h2>{title}</h2><button className="m-text-button" onClick={close}>{done ?? 'Done'}</button></header>
      <div className="m-scroll">{children}</div>
    </section>
  </div>;
}

/**
 * A manuscript (Swift's PadExpositionEditor): the writing in a centred column, Settings ▸ Exposition's
 * typeface, width and spacing; ⌘+ ⌘− ⌘0 size the writing; words and Saved below; saved as you write.
 */
function ManuscriptDetail({ entry, compact, back, setStatus, opened, library = null, wide = null, toggleWide = null, roomy = false, wideScreen = false }) {
  const host = useRef(null);
  const editor = useRef(null);
  const state = useRef({ id: entry.id ?? null, raw: entry.draft ? null : undefined, draft: Boolean(entry.draft), timer: null, saving: null });
  const [title, setTitle] = useState(entry.id ? entry.id.split('/').pop().replace(/\.md$/i, '') : 'New Manuscript');
  const [words, setWords] = useState(0);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState('');
  const [style] = useState(() => interfacePreferences(localStorage));
  const [scale, setScale] = useState(style.expositionTextSize);
  const getText = useCallback(() => editor.current?.text() ?? '', []);
  // The Research pane (iPad, as on the Mac): each chapter's cards, from the same .kaster-boards.json.
  // Shown at first on a wide screen (landscape, the 13-inch); on a narrower iPad the bar's Research button shows it.
  const [research, setResearch] = useState(() => roomy && (localStorage.getItem('m-manuscript-research') ?? String(wideScreen)) === 'true');
  const [outlineText, setOutlineText] = useState('');
  const showResearch = value => { localStorage.setItem('m-manuscript-research', String(value)); setResearch(value); };

  async function save() {
    const current = state.current;
    clearTimeout(current.timer);
    if (current.saving) return current.saving;
    const value = getText();
    if (current.draft ? !value.trim() : value === current.raw) return true;
    current.saving = (async () => {
      try {
        if (current.draft) {
          const created = await invoke('create_card', { kind: 'manuscript', text: value, folder: 'Manuscripts', parent: null, continuation: false, proposedNumber: null });
          if (!created) return false;
          current.draft = false;
          current.id = created.card.id;
          current.raw = created.text;
          setTitle(created.card.id.split('/').pop().replace(/\.md$/i, ''));
          opened?.(created.card.id);
        } else {
          current.raw = (await invoke('save_card', { id: current.id, expected: current.raw, text: value })).text;
        }
        setSaved(getText() === current.raw);
        setProblem('');
        return true;
      } catch (error) {
        setProblem(/changed on disk/i.test(String(error)) ? 'Not saved: this manuscript changed elsewhere. Reopen it to see the latest.' : `Not saved: ${error.message ?? error}`);
        return false;
      } finally { current.saving = null; }
    })();
    return current.saving;
  }

  useEffect(() => {
    const view = createEditor(host.current, {
      nonce: '', nativeTyping: true,
      changed: () => {
        const value = getText();
        setWords(value.split(/\s+/).filter(Boolean).length);
        setSaved(false);
        clearTimeout(state.current.outlineTimer);
        state.current.outlineTimer = setTimeout(() => setOutlineText(getText()), 500);
        clearTimeout(state.current.timer);
        state.current.timer = setTimeout(() => void save(), 650); // the desktop's manuscript autosave
      },
      follow: () => {},
      candidates: () => [],
    });
    editor.current = view;
    let live = true;
    (async () => {
      try {
        const raw = entry.draft ? '' : await invoke('read_card', { id: entry.id });
        if (!live) return;
        state.current.raw = entry.draft ? null : raw;
        view.load(raw);
        setOutlineText(raw);
        setWords(raw.split(/\s+/).filter(Boolean).length);
        setSaved(!entry.draft);
        requestAnimationFrame(() => view.focus());
      } catch (error) { if (live) setStatus(`Couldn't open this manuscript: ${error.message ?? error}`); }
    })();
    return () => { live = false; void save(); view.destroy?.(); };
  }, []);

  useEffect(() => {
    const keys = event => {
      if (!event.metaKey) return;
      const step = direction => INTERFACE_ZOOM[Math.min(INTERFACE_ZOOM.length - 1, Math.max(0, INTERFACE_ZOOM.indexOf(scale) + direction))];
      let next = null;
      if (event.key === '=' || event.key === '+') next = step(1);
      else if (event.key === '-') next = step(-1);
      else if (event.key === '0') next = 1;
      else if (event.key.toLowerCase() === 's') { event.preventDefault(); void save(); return; }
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
      {compact && <button className="m-back" onClick={() => { void save(); back(); }}>‹ Manuscripts</button>}
      {wide != null && <button className="m-icon" aria-label={wide ? 'Show Sidebar' : 'Hide Sidebar'} onClick={toggleWide}>
        <Glyph name={wide ? 'showLibrary' : 'hideLibrary'} size={22} /></button>}
      <h1>{title}</h1>
      {compact && <span className="m-icon" />}
      {roomy && library && <button className="m-icon" aria-label={research ? 'Hide Research' : 'Show Research'} aria-pressed={research}
        onClick={() => showResearch(!research)}><Glyph name="inspector" size={22} /></button>}
    </header>
    <div className="m-card-body m-manuscript-body">
      <div className="m-editor side-card-body" ref={host} />
      {roomy && research && library && state.current.id && <ManuscriptResearchPane library={library} manuscriptId={state.current.id} title={title}
        text={outlineText} editor={editor} setStatus={setStatus} />}
    </div>
    <footer className="m-manuscript-footer">
      {problem && <span className="m-problem">{problem}</span>}
      <span className="m-spacer" />
      <span>{words} {words === 1 ? 'word' : 'words'}</span>
      {saved && <span>✓ Saved</span>}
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
  const changeDotGrid = value => { const next = { ...layout, dotGrid: value }; setLayout(next); localStorage.setItem('card-layout', JSON.stringify(next)); };
  return <Sheet title="Settings" close={close}>
    <h2 className="m-section">Appearance</h2>
    <ul className="m-list m-inset">
      <li><label className="m-row-static">Theme<select aria-label="Theme" value={appearance} onChange={event => changeAppearance(event.target.value)}>
        {appearanceOptions(packs).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></li>
    </ul>
    <h2 className="m-section">Cards</h2>
    <ul className="m-list m-inset">
      <li><label className="m-row-static">Orientation<select aria-label="Orientation" value={portrait ? 'portrait' : 'landscape'} onChange={event => changePortrait(event.target.value === 'portrait')}>
        <option value="landscape">Landscape (5 × 3 in)</option><option value="portrait">Portrait (3 × 5 in)</option></select></label></li>
      <li><label className="m-row-static">Text size<select aria-label="Text size" value={fontSize} onChange={event => changeFontSize(Number(event.target.value))}>
        {cardFontSizes.map(size => <option key={size} value={size}>{size} pt</option>)}</select></label></li>
      <li><label className="m-row-static">Dot grid<input type="checkbox" role="switch" aria-label="Dot grid" checked={layout.dotGrid} onChange={event => changeDotGrid(event.target.checked)} /></label></li>
    </ul>
    <p className="m-footnote">Previews and printed cards use these, as on the Mac.</p>
    <h2 className="m-section">Manuscripts</h2>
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
    <p className="m-footnote">While writing a manuscript, ⌘+ and ⌘− change the text size.</p>
    <SnippetSettings />
    <AddonSettings />
    <h2 className="m-section">Notes folder</h2>
    <ul className="m-list m-inset">
      <li><span className="m-row-static">Folder<span className="m-secondary">{library.name}</span></span></li>
      <li><button onClick={chooseVault}>Choose Another Folder…</button></li>
    </ul>
  </Sheet>;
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
function AddonSettings() {
  const [state, setState] = useState(null);
  const [message, setMessage] = useState('');
  const [removing, setRemoving] = useState(null);
  const load = () => invoke('addons_state').then(value => { setState(value); setMessage(''); }, error => setMessage(problemText(error)));
  useEffect(() => { void load(); }, []);
  const act = (command, args) => invoke(command, args).then(load, error => setMessage(problemText(error)));
  return <>
    <h2 className="m-section">Add-ons</h2>
    <ul className="m-list m-inset">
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
          ? <span className="m-row-static">Move {addon.manifest.name} to the Trash?
            <button className="m-destructive" onClick={() => { setRemoving(null); void act('addon_remove', { id: addon.manifest.id }); }}>Move to Trash</button>
            <button onClick={() => setRemoving(null)}>Cancel</button></span>
          : <button className="m-destructive" aria-label={`Remove ${addon.manifest.name}`} onClick={() => setRemoving(addon.manifest.id)}>Remove {addon.manifest.name}…</button>}</li>
      </React.Fragment>)}
      {/* Folders that aren't add-ons at all (left from an older notebauer) are one row, not a red error each. */}
      {(() => {
        const stale = state?.addons.filter(addon => addon.problem && !addon.manifest.version) ?? [];
        if (!stale.length) return null;
        return <li>{removing === ':stale'
          ? <span className="m-row-static">Move {stale.length === 1 ? 'it' : `all ${stale.length}`} to the Trash?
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
    </ul>
    <p className="m-footnote">{message || 'Only enable add-ons you trust. They can read and change cards and save settings. Review any extra permissions listed above before enabling. Put them in Notebauer ▸ Add-ons in your notes folder.'}</p>
  </>;
}

/** Read a PDF… (Swift's PadPDFPicker): the vault's PDFs, searchable by path. */
function PdfPicker({ vaultKey, open, close }) {
  const [files, setFiles] = useState(null);
  const [query, setQuery] = useState('');
  useEffect(() => { invoke('reader_media', { vaultKey }).then(setFiles, () => setFiles([])); }, [vaultKey]);
  const choices = files ? pdfChoices(files, query) : [];
  return <Sheet title="Read a PDF" close={close} done="Cancel">
    <div className="m-search"><input type="search" placeholder="Find a PDF" aria-label="Find a PDF" value={query} onChange={event => setQuery(event.target.value)} /></div>
    {files && !files.some(file => /\.pdf$/i.test(file.path)) && <p className="m-empty">No PDFs in your notes folder yet. Add one from Files on your Mac, or attach one to a card there.</p>}
    <ul className="m-list m-inset">{choices.map(item => <li key={item.path}><button className="m-two-line" onClick={() => open(item.path)}>
      <span>{item.name}</span>{item.folder && <span className="m-row-detail">{item.folder}</span>}</button></li>)}</ul>
  </Sheet>;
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
      {item.number && <span className="m-number">{item.number}</span>}{item.title}</button></li>)}</ul>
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
 * The Mac's Research pane on iPad: one group per chapter and section, each listing the cards collected for it
 * (references: the card files stay where they are). Tap a card to read its passage; Insert puts it at the caret
 * with its notes; + adds cards; Remove takes a card off the section (the card itself is untouched).
 */
function ManuscriptResearchPane({ library, manuscriptId, title, text, editor, setStatus }) {
  const [stacks, setStacks] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [passages, setPassages] = useState({});
  const [adding, setAdding] = useState(null);
  const [query, setQuery] = useState('');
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
  const groups = sections.map(section => ({ section, cards: stacks ? pileCards(stacks.boards, stacks.boardId, stacks.piles[section.key], cards) : [] }));
  async function passage(card) {
    if (passages[card.id] != null) return passages[card.id];
    const raw = await invoke('read_card', { id: card.id });
    setPassages(previous => ({ ...previous, [card.id]: raw }));
    return raw;
  }
  async function insert(card) {
    try {
      const raw = await passage(card);
      if (!editor.current?.editAtCursor((value, at) => manuscriptInsertion(raw, value, at))) { setStatus('Nothing to insert from this card.'); return; }
      setStatus(`Inserted “${card.title}”.`);
    } catch (error) { setStatus(`Couldn't insert: ${error.message ?? error}`); }
  }
  const add = (section, card) => {
    setAdding(null); setQuery('');
    void refresh(synced => attachCards(synced.boards, synced.boardId, synced.piles[section.key], [card]).boards);
    setStatus(`Added “${card.title}” to ${section.title}. The card stays in ${card.id.includes('/') ? card.id.slice(0, card.id.lastIndexOf('/')) : 'the vault'}.`);
  };
  const remove = (section, card) => {
    void refresh(synced => detachCard(synced.boards, synced.boardId, synced.piles[section.key], card));
    setStatus(`Removed “${card.title}” from ${section.title}. The card itself is unchanged.`);
  };
  const matches = adding ? cards.filter(card => !query.trim() || card.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 40) : [];
  return <aside className="m-research" aria-label="Research">
    <h2 className="m-section">Research</h2>
    {!sections.length && <p className="m-secondary m-research-empty">Add a heading to start a section and collect its research.</p>}
    {groups.map(({ section, cards: group }) => <section key={section.key} className="m-research-group">
      <header><span style={{ paddingLeft: Math.max(0, section.level - 1) * 10 }}>{section.title}</span>
        <button className="m-icon" aria-label={`Add Cards to ${section.title}`} onClick={() => { setAdding(adding === section.key ? null : section.key); setQuery(''); }}>+</button></header>
      {adding === section.key && <div className="m-research-add">
        <input type="search" placeholder="Find a card" value={query} autoFocus onChange={event => setQuery(event.target.value)} />
        <ul>{matches.map(card => <li key={card.id}><button onClick={() => add(section, card)}>{card.title}
          <span className="m-secondary">{card.id.includes('/') ? card.id.slice(0, card.id.lastIndexOf('/')) : ''}</span></button></li>)}</ul>
      </div>}
      {group.map(card => {
        const open = expanded === section.key + '\n' + card.id;
        return <div key={card.id} className="m-research-card" data-open={open || undefined}>
          <button className="m-research-title" aria-expanded={open} onClick={() => {
            setExpanded(open ? null : section.key + '\n' + card.id);
            if (!open) void passage(card).catch(() => {});
          }}>{card.title}</button>
          {open && <>
            <p className="m-research-passage">{passages[card.id] == null ? 'Loading…' : researchCardText(passages[card.id]) || 'No text.'}</p>
            <div className="m-research-actions"><button onClick={() => void insert(card)}>Insert</button>
              <button onClick={() => remove(section, card)}>Remove</button></div>
          </>}
        </div>;
      })}
    </section>)}
  </aside>;
}

function CardDetail({ entry, library, width, compact, besides, back, close, cardOnly, toggleColumns, setStatus, followLink, opened, newRelated, saved: cardSaved = null }) {
  const host = useRef(null);
  const editor = useRef(null);
  const state = useRef({ id: entry.id ?? null, raw: null, draft: entry.draft ?? null, timer: null, saving: null, failed: false });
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

  async function save() {
    const current = state.current;
    clearTimeout(current.timer);
    current.timer = null;
    if (current.saving) return current.saving;
    const value = getText();
    if (current.draft ? !value.trim() : value === current.raw) return true;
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
          const saved = await invoke('save_card', { id: current.id, expected: current.raw, text: value });
          current.raw = saved.text;
          adoptHeader(value, saved.text);
          cardSaved?.(saved.card);
          await followTitle(current, saved.text, saved.card);
        }
        current.failed = false;
        return true;
      } catch (error) {
        current.failed = true;
        setStatus(/changed on disk/i.test(String(error))
          ? 'Not saved: this card changed elsewhere (perhaps on your Mac). Reopen it to see the latest.' : `Not saved: ${error.message ?? error}`);
        return false;
      } finally { current.saving = null; }
    })();
    return current.saving;
  }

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
        schedule.current?.();
        clearTimeout(state.current.timer);
        state.current.timer = setTimeout(() => void save(), SAVE_DELAY);
      },
      follow: (value, wiki) => { void save(); followLink(value, wiki, state.current.id); },
      // Math, images and "/" Image as on the desktop (desktop/math-image.js, the same backend commands).
      renderMath: mathImage,
      loadImage: location => imageUrl(state.current.id, location),
      pickImage: () => (state.current.id ? pickImage(state.current.id, setStatus) : Promise.resolve(null)),
      candidates: () => (library.cards ?? []).flatMap(item => {
        const destination = item.id.replace(/\.md$/i, '');
        return /[\[\]|#]/.test(destination) ? [] : [{ label: destination, search: destination.toLowerCase(), destination }];
      }),
    });
    editor.current = view;
    let live = true;
    (async () => {
      try {
        const raw = entry.draft ? entry.draft.text : await invoke('read_card', { id: entry.id });
        if (!live) return;
        state.current.raw = entry.draft ? null : raw;
        view.load(raw);
        setText(raw);
        // A preview that was already open (it stays open from card to card) typeset the empty editor before the card
        // arrived; loading isn't an edit, so tell it now.
        schedule.current?.();
        setPortrait(initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait'));
        // A new card: the caret on its title line, after the "# " (the frontmatter stays hidden).
        if (entry.draft) {
          const title = raw.split('\n').findIndex(line => /^#\s/.test(line));
          requestAnimationFrame(() => (title >= 0 ? view.revealLine(title + 1, true) : view.focus()));
        }
      } catch (error) { if (live) setStatus(`Couldn't open this card: ${error.message ?? error}`); }
    })();
    // Leaving the card or the app saves at once.
    const hidden = () => { if (document.visibilityState === 'hidden') void save(); };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', hidden);
      void save();
      view.destroy();
    };
  }, []);

  const title = displayTitle(card.id || null, text);
  const number = /^card_id:[ \t]*["']?([^"'\r\n]+?)["']?[ \t]*$/m.exec(text.slice(0, 600))?.[1] ?? null;
  const output = { id: card.id, text: getText, portrait };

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

  useEffect(() => {
    if (besides) return;
    const keys = event => {
      if (!event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'p' && event.altKey) { event.preventDefault(); setPreview(value => !value); }
      else if (key === 'p') { event.preventDefault(); void printCard(); }
      else if (key === 's') { event.preventDefault(); void save(); }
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
      [preview ? 'Hide Card Preview' : 'Show Card Preview', () => { setPrintMenu(false); setPreview(value => !value); }],
      ['Print Card', () => { setPrintMenu(false); printCard(); }],
      ['Save PDF…', () => { setPrintMenu(false); savePdf(); }],
    ]} />}
    <div className="m-card-body">
      {/* On iPad the card sits as a card in the middle of the column, as on the desktop (a sheet with its colour bar). */}
      <div className="m-card-sheet" data-color={cardColor ?? undefined}>
        {cardColor && <div className="m-card-colorbar" aria-hidden="true" />}
        <div className="m-editor side-card-body" ref={host} />
      </div>
      <KeyboardBar editor={editor} host={host} />
      {preview && <div className="m-preview">
        <CardPreview card={card.id || card.draftKey ? card : null} getText={output.text} schedule={schedule} compact portrait={portrait}
          setPortrait={setPortrait} fontSize={printing.fontSize} setFontSize={() => {}} color={printing.color}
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
  createRoot(element).render(<MobileApp />);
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
  };
  measure();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') measure(); });
}
