import PdfControls from './pdf-controls.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { loadPdfLibrary } from './preview.jsx';
import { Glyph } from './icons.jsx';
import ReaderPages, { markRect, pdfRect } from './reader-pages.jsx';
import ReaderHighlightMenu from './reader-highlight-menu.jsx';
import { flowing, newFlashcard, useCanMakeFlashcards } from './flashcard-box.jsx';
import BookPages from './book-pages.jsx';
import { locationLabel } from '@notebauer/core/epub.ts';
import { encodeLink } from '@notebauer/core/reader.ts';
import { isPicturePath } from './picture-view.jsx';
import { parentOf } from './library-file-ops.js';
import { ChromeMenu } from './app-layout.jsx';
import { NameDialog, PopupMenu, REVEAL_LABEL } from './card-library.jsx';

const colors = [['Yellow', '#ffd400'], ['Red', '#ff6666'], ['Green', '#5fb236'], ['Blue', '#2ea8e5'], ['Purple', '#a28ae5']];
const cardModes = [['quick', 'Quick Card'], ['research', 'Research Card'], ['zettel', 'Numbered Zettel'], ['ask', 'Ask Each Time']];
const cardModeKey = 'reader-card-mode';
const pathOrder = new Intl.Collator(undefined, { numeric: true });
const KINDS = [['all', 'All'], ['reading', 'Reading'], ['pictures', 'Pictures']];
const isReading = path => /\.(pdf|epub|webclip)$/i.test(path);
const filename = path => path.split('/').at(-1);
const bookTitle = path => filename(path).replace(/\.(pdf|epub)$/i, '');
const isBookFile = path => /\.epub$/i.test(path);
const bookSetting = (key, fallback) => localStorage.getItem(`book-${key}`) ?? fallback;

/** The paperclip's list: every attachment in the vault. Under a folder's cards, or in a search, only what can be read. */
export function MediaLibrary({ vaultKey, revision, query = '', folder, results = false, showHeading, active, open, busy, rename, reveal }) {
  const all = !folder && !results;
  const [kind, setKind] = useState(() => localStorage.getItem('attachments-kind') ?? 'all');
  const [files, setFiles] = useState([]);
  const [menu, setMenu] = useState(null);
  const [naming, setNaming] = useState(null);
  const [status, setStatus] = useState('');
  const [imported, setImported] = useState(0);
  useEffect(() => {
    if (!vaultKey) return;
    let current = true;
    invoke('reader_media', { vaultKey, all }).then(entries => {
      if (current) {
        setFiles(entries.sort((a, b) => pathOrder.compare(a.path, b.path)));
        setStatus('');
      }
    }, error => { if (current) setStatus(String(error)); });
    return () => { current = false; };
  }, [vaultKey, revision, imported]);

  // The filter is there only when it would sort something: both things to read and pictures.
  const mixed = all && files.some(file => isReading(file.path)) && files.some(file => isPicturePath(file.path));
  const shown = mixed ? kind : 'all';
  const visible = files.filter(file => (shown === 'all' || (shown === 'reading' ? isReading : isPicturePath)(file.path)) && (!folder || (results ? file.path.startsWith(folder + '/') : parentOf(file.path) === folder))
    && file.path.toLowerCase().includes(query.toLowerCase()));
  if (results && !visible.length) return null;
  return <>
    {mixed && <div className="segments media-kinds" role="group" aria-label="Show">{KINDS.map(([key, label]) =>
      <button key={key} type="button" aria-pressed={shown === key} onClick={() => { setKind(key); localStorage.setItem('attachments-kind', key); }}>{label}</button>)}</div>}
    {showHeading && visible.length > 0 && <h3 className="folder-media-heading">Reading</h3>}
    {visible.length > 0 && <ul id={folder || results ? undefined : 'cards'} className={`media-list${folder ? ' folder-media' : ''}`}>{visible.map(file =>
      <li key={file.path}><button aria-current={active === file.path ? 'true' : undefined}
        title={file.path} disabled={busy} onClick={() => isReading(file.path) || isPicturePath(file.path) || !reveal ? open({ id: file.path }) : reveal(file.path)}
        onContextMenu={event => {
          event.preventDefault();
          const items = [];
          if (rename && !file.path.endsWith('.webclip')) items.push({ label: 'Rename…', disabled: busy, run: () => setNaming({ path: file.path, title: `Rename “${file.path.split('/').at(-1)}”`,
            initial: file.path.split('/').at(-1).replace(/\.[^.]+$/, ''), confirm: 'Rename', placeholder: 'Name',
            message: 'Links to it in your cards, and its highlights, follow the new name.' }) });
          if (reveal) items.push({ label: REVEAL_LABEL, run: () => reveal(file.path) });
          if (items.length) setMenu({ x: event.clientX, y: event.clientY, items });
        }}>
        <span>{file.path.endsWith('.webclip') ? file.path.split('/').at(-1).slice(0,-8) : bookTitle(file.path)}{file.highlights > 0 && <span className="media-count">{file.highlights}</span>}</span>
        {parentOf(file.path) !== (folder ?? 'Attachments') && <small>{parentOf(file.path).replace(/^Attachments\//, '')}</small>}
      </button></li>)}</ul>}
    {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={() => setMenu(null)} />}
    <NameDialog request={naming} done={name => {
      const path = naming?.path;
      setNaming(null);
      if (name && path) void rename(path, name).then(() => setImported(previous => previous + 1));
    }} />
    {status ? <p className="media-status" role="status">{status}</p> : !visible.length &&
      (folder ? !showHeading && <p className="media-status">No cards or PDFs in this folder.</p> :
        <p className="media-status">{query ? 'No attachments match this search.' : 'PDFs, books and pictures you add appear here.'}</p>)}
  </>;
}

function CitationForm({ id, save, close, busy, suggested, action = "Open" }) {
  return <form className="reader-citation" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save({ action: 'citation', citation: Object.fromEntries(data) });
  }}>
    <h2>How should cards cite this {isBookFile(id) ? 'book' : 'PDF'}?</h2>
    <label>Author <input name="author" autoFocus defaultValue={suggested?.author ?? ''} /></label>
    <label>Title <input name="title" defaultValue={suggested?.title || bookTitle(id)} /></label>
    <label>Year <input name="year" defaultValue={suggested?.year ?? ''} /></label>
    <div className="actions">
      <button type="button" onClick={close}>Cancel</button>
      <button className="primary" disabled={busy}>{action}</button>
    </div>
  </form>;
}

async function captureFigure(documentPdf, mark) {
  const [page, { AnnotationMode }] = await Promise.all([
    documentPdf.getPage(mark.pageIndex + 1), loadPdfLibrary(),
  ]);
  const viewport = page.getViewport({ scale: 3 });
  const { left, top, width, height } = markRect(viewport, mark.rects[0]);
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(width);
  canvas.height = Math.floor(height);
  // PDFKit anchors its cropped bitmap at the bottom-left of the rectangle.
  const cropTop = top + height - canvas.height;
  await page.render({
    canvas, viewport, transform: [1, 0, 0, 1, -left, -cropTop],
    background: '#fff', annotationMode: AnnotationMode.DISABLE,
  }).promise;
  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('The selected figure could not be captured.');
  const encoded = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(png);
  });
  return encoded.slice(encoded.indexOf(',') + 1);
}

export default function PdfReader({ vaultKey, source, expanded, toggleExpanded, close, rememberPage, parentCard, showReaderCard,
  detach, returnToEditor, destination, libraryCards, preferredCardMode, changePreferredCardMode, touch = null }) {
  const { id, zotero } = source;
  const pending = useRef(false);
  const mounted = useRef(true);
  const figureDrag = useRef(null);
  const titleDrag = useRef(null);
  const [record, setRecord] = useState(undefined);
  const [cardLinks, setCardLinks] = useState({});
  const [documentPdf, setDocumentPdf] = useState(null);
  const [labels, setLabels] = useState(null);
  const [page, setPage] = useState(source.page ?? 1);
  const [citation, setCitation] = useState(null);
  const [zoom, setZoom] = useState('width');
  const [match, setMatch] = useState(null);
  const findPassage = useCallback(hit => {
    setMatch(hit);
    if (hit) setJump({ page: hit.page });
  }, []);
  const [jump, setJump] = useState(null);
  const [initial, setInitial] = useState(source.page ?? 1);
  const [selected, setSelected] = useState(null);
  const [passage, setPassage] = useState(null);
  const [activeMark, setActiveMark] = useState(source.highlight);
  const [note, setNote] = useState('');
  const [color, setColor] = useState(colors[0][1]);
  const [savedCardMode, setCardMode] = useState(() => localStorage.getItem(cardModeKey) ?? 'quick');
  const cardMode = preferredCardMode ?? savedCardMode;
  const [cardPrompt, setCardPrompt] = useState(null);
  const [marksOpen, setMarksOpen] = useState(false); // touch: the highlights are a sheet
  // The list of highlights: beside the writing it waits behind its button, so the page has the room.
  const [marksPanel, setMarksPanel] = useState(() => ({
    beside: localStorage.getItem('reader-marks-beside') === 'true', wide: localStorage.getItem('reader-marks-wide') !== 'false' }));
  const clearing = useRef(0);
  const [figureMode, setFigureMode] = useState(false);
  const [figureBox, setFigureBox] = useState(null);
  const [figureFlash, setFigureFlash] = useState(() => localStorage.getItem('reader-figure') === 'flashcard'); // what a dragged box becomes
  const [busy, setBusy] = useState(false);
  const isBook = isBookFile(id);
  const bookView = useRef(null);
  const [bookInfo, setBookInfo] = useState(null);
  const [textMenu, setTextMenu] = useState(false);
  const [positions, setPositions] = useState({});
  const [bookSettings, setBookSettings] = useState(() => ({
    mode: bookSetting('layout', 'scroll'), face: bookSetting('face', 'serif'), width: bookSetting('width', 'medium'),
    scale: Number(bookSetting('scale', '1')) || 1, contents: bookSetting('contents', 'true') === 'true',
  }));
  const changeBook = change => setBookSettings(current => {
    const next = { ...current, ...change };
    for (const [key, value] of Object.entries(change)) localStorage.setItem(`book-${key === 'mode' ? 'layout' : key}`, String(value));
    return next;
  });
  const [status, setStatus] = useState(isBook ? 'Opening book…' : 'Opening PDF…');
  const top = mark => (mark.rects?.[0]?.[0]?.[1] ?? 0) + (mark.rects?.[0]?.[1]?.[1] ?? 0);
  // Book order: by chapter, then by position in it (Swift's ReaderModel).
  const highlights = [...(record?.highlights ?? [])].sort((a, b) => a.pageIndex - b.pageIndex
    || (isBook ? (positions[a.id] ?? 0) - (positions[b.id] ?? 0) : top(b) - top(a)));
  const focused = highlights.find(mark => mark.id === activeMark);
  const passageMark = passage?.highlight ? highlights.find(mark => mark.id === passage.highlight) : null;
  const label = index => labels?.[index - 1] ?? String(index);
  const showCardStrip = expanded && Boolean(libraryCards);
  const sourceCards = new Map();
  if (showCardStrip) {
    for (const mark of highlights) {
      const path = cardLinks[mark.id];
      if (path && !sourceCards.has(path)) sourceCards.set(path, mark);
    }
  }
  const selectPassage = useCallback(selection => {
    setSelected(selection);
    if (touch) {
      // Held text brings the actions up, and moving its handles changes what they act on. iOS can drop
      // the selection as a button is tapped, so they outlast it by a moment.
      clearTimeout(clearing.current);
      if (selection) setPassage(current => ({ selection, anchor: selection.anchor, withNote: current?.withNote }));
      else clearing.current = setTimeout(() => {
        if (!document.activeElement?.closest('.reader-highlight-menu')) setPassage(current => current?.selection ? null : current);
      }, 350);
      return;
    }
    if (!selection && !document.activeElement?.closest('.reader-highlight-menu')) {
      setPassage(current => current?.selection ? null : current);
    }
  }, [touch]);
  // On touch the actions stay while words are chosen (scrolling moves the page, not the choice) and while a note is typed.
  const dismissBookPassage = () => {
    if (touch && document.activeElement?.closest('.reader-highlight-menu')) return;
    setPassage(current => (touch && current?.selection ? current : null));
  };
  const displayedPage = useCallback(number => {
    setPage(number);
    rememberPage(id, number);
    try { localStorage.setItem('reading-page:' + JSON.stringify([vaultKey, id]), String(number)); }
    catch { /* Keep the in-memory page when preferences are full. */ }
  }, [vaultKey, id, rememberPage]);

  useEffect(() => {
    mounted.current = true;
    invoke('reader_entry', { vaultKey, id, zotero }).then(entry => {
      if (!mounted.current) return;
      setRecord(entry ?? {});
      if (entry?.notice) setStatus(entry.notice);
      if (source.highlight) {
        const mark = entry?.highlights?.find(item => item.id === source.highlight);
        if (mark && !isBookFile(id)) setJump({ page: mark.pageIndex + 1, rect: mark.rects?.[0] });
      }
      if (!entry?.notice) setStatus('');
    }, error => { if (mounted.current) setStatus(String(error)); });
    return () => { mounted.current = false; };
  }, [vaultKey, id, source.highlight]);

  // A book loads at once: its citation is suggested from the book itself (Swift's suggestedCitation).
  useEffect(() => {
    if (!isBook) return;
    let disposed = false;
    invoke('book_open', { vaultKey, id, zotero }).then(info => {
      if (disposed) return;
      setBookInfo(info);
      setStatus('');
    }, error => { if (!disposed) setStatus(String(error)); });
    return () => { disposed = true; };
  }, [vaultKey, id]);

  useEffect(() => {
    if (!record || isBook) return;
    let disposed = false;
    let task;
    async function load() {
      try {
        const [data, library] = await Promise.all([
          invoke('reader_pdf', { vaultKey, id, zotero }), loadPdfLibrary(),
        ]);
        if (disposed) return;
        const assets = new URL('./typst-mobile/pdfjs/', window.location.href);
        task = library.getDocument({
          worker: library.worker, data: new Uint8Array(data),
          cMapUrl: new URL('cmaps/', assets).href, cMapPacked: true,
          standardFontDataUrl: new URL('standard_fonts/', assets).href,
          wasmUrl: new URL('wasm/', assets).href, useWorkerFetch: true,
        });
        const document = await task.promise;
        const pageLabels = await document.getPageLabels();
        if (disposed) return;
        setLabels(pageLabels);
        // A Zotero link gives the printed page; the PDF's own page labels say which page that is (Swift).
        const printed = source.printed && source.page ? pageLabels?.indexOf(String(source.page)) ?? -1 : -1;
        setInitial(Math.max(1, Math.min(printed >= 0 ? printed + 1 : source.page ?? 1, document.numPages)));
        setDocumentPdf(document);
      } catch (error) {
        if (!disposed) setStatus(String(error));
      }
    }
    void load();
    return () => {
      disposed = true;
      void task?.destroy().catch(() => {});
    };
  }, [vaultKey, id, Boolean(record)]);

  useEffect(() => {
    if (!showCardStrip || !record?.citation) return;
    let current = true;
    invoke('reader_card_links', { vaultKey, id, zotero }).then(links => {
      if (current) setCardLinks(links);
    }, error => { if (current) setStatus(String(error)); });
    return () => { current = false; };
  }, [showCardStrip, vaultKey, id, record, libraryCards]);

  useEffect(() => {
    if (!isBook || !bookInfo || !record?.citation) return;
    const wanted = destination ?? source;
    const mark = record.highlights?.find(item => item.id === wanted?.highlight);
    if (mark) { setActiveMark(mark.id); requestAnimationFrame(() => bookView.current?.reveal(mark)); }
    else if (wanted?.page && destination) bookView.current?.go(wanted.page - 1);
  }, [destination, bookInfo, Boolean(record?.citation)]);

  useEffect(() => {
    if (!destination || !documentPdf) return;
    const mark = record?.highlights?.find(item => item.id === destination.highlight);
    setActiveMark(mark?.id ?? null);
    const target = mark ? mark.pageIndex + 1 : destination.page;
    if (target) setJump({ page: Math.max(1, Math.min(target, documentPdf.numPages)), rect: mark?.rects?.[0] });
  }, [destination, documentPdf]);

  useEffect(() => {
    if (!passage) return;
    const dismiss = event => {
      if (touch && passage.selection) return; // it goes when the selection does
      if (!event.target.closest('.reader-highlight-menu')) setPassage(null);
    };
    const resized = () => { if (!touch) setPassage(null); }; // on touch that is the keyboard, for the note
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('resize', resized);
    };
  }, [passage]);

  // "Made …" goes by itself; a problem stays.
  useEffect(() => {
    if (!status.startsWith('Made ')) return undefined;
    const timer = setTimeout(() => setStatus(''), 3500);
    return () => clearTimeout(timer);
  }, [status]);

  async function save(change) {
    if (pending.current) return null;
    pending.current = true;
    setBusy(true);
    try {
      const updated = await invoke('reader_update', { vaultKey, id, zotero, change });
      if (mounted.current) {
        setRecord(updated);
        setStatus('');
      }
      return updated;
    } catch (error) {
      if (mounted.current) setStatus(String(error));
      return null;
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function addHighlight(kind, selection, makeCard, capture = { color, note }) {
    const id = crypto.randomUUID().toUpperCase();
    const { page, text, rects } = selection;
    const created = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    // A book passage: its chapter, its CFI, and the printed page or heading before it (Swift's BookController).
    const highlight = isBook ? {
      id, kind: 'text', pageIndex: selection.chapter, pageLabel: locationLabel(bookInfo.book, selection.page ?? null, selection.toc ?? null, selection.chapter),
      text: text.trim(), rects: [], cfi: selection.cfi, color: capture.color, note: capture.note.trim(), created,
    } : {
      id, kind, pageIndex: page - 1, pageLabel: label(page), text, rects, color: capture.color, note: capture.note.trim(), created,
    };
    // A Zotero source: Zotero needs the page height (its sort index counts from the top) and gives the key.
    const pageHeight = zotero && !isBook ? (await documentPdf.getPage(page)).view[3] : undefined;
    const updated = await save({ action: 'add', highlight, pageHeight, offset: selection.offset ?? 0 });
    if (updated?.added) highlight.id = updated.added;
    if (isBook && updated) setPositions(current => ({ ...current, [highlight.id]: selection.offset ?? 0 }));
    if (updated && mounted.current) {
      document.getSelection()?.removeAllRanges();
      bookView.current?.clearSelection();
      setSelected(null);
      setNote('');
      setPassage(null);
      setActiveMark(highlight.id);
      if (makeCard) requestCard(highlight);
    }
  }

  function add(makeCard = false) {
    if (selected) void addHighlight('text', selected, makeCard);
  }

  function chooseFigure() {
    document.getSelection()?.removeAllRanges();
    setSelected(null);
    setPassage(null);
    setFigureMode(value => !value);
    if (touch) setStatus(figureMode ? '' : 'Drag a box around the figure.');
  }

  function figurePoint(event, viewport) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(viewport.width, event.clientX - bounds.left)),
      Math.max(0, Math.min(viewport.height, event.clientY - bounds.top)),
    ];
  }

  function startFigure(event, page, viewport) {
    if (!figureMode || busy || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    figureDrag.current = { pointerId: event.pointerId, start: figurePoint(event, viewport), page, viewport };
  }

  function moveFigure(event) {
    const drag = figureDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = pdfRect(drag.viewport, drag.start, figurePoint(event, drag.viewport));
    setFigureBox({ page: drag.page, rect: markRect(drag.viewport, rect) });
  }

  function endFigure(event) {
    const drag = figureDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    figureDrag.current = null;
    setFigureBox(null);
    if (event.type !== 'pointerup') return;
    const rect = pdfRect(drag.viewport, drag.start, figurePoint(event, drag.viewport));
    if (rect[1].some(size => size <= 8)) return;
    setFigureMode(false);
    if (touch) setStatus('');
    if (figureFlash && canFlashcard) { void pictureFlashcard({ pageIndex: drag.page - 1, rects: [rect] }); return; }
    void addHighlight('area', { page: drag.page, text: '', rects: [rect] }, true);
  }

  function linkedCard(mark) {
    return cardLinks[mark.id] ?? record?.cards?.[mark.id] ?? mark.card;
  }

  function requestCard(mark, cited = false) {
    if (!isBook && !zotero && !record?.citation && !cited && !linkedCard(mark)) {
      setCitation({ mark });
      return;
    }
    if (linkedCard(mark)) {
      void makeCard(mark, null, null, true);
    } else if (cardMode === 'ask' || (cardMode === 'zettel' && !record.zettelParent)) {
      setCardPrompt({ mark, kind: cardMode === 'ask' ? 'quick' : cardMode, parent: parentCard ?? '' });
    } else {
      void makeCard(mark, cardMode, null, !expanded);
    }
  }

  async function makeCard(mark, kind, parent, open) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const figurePng = kind && mark.kind === 'area' ? await captureFigure(documentPdf, mark) : null;
      if (!mounted.current) return;
      const result = await invoke('reader_make_card', { vaultKey, id, zotero, highlight: mark.id, kind, parent, figurePng });
      if (!mounted.current) return;
      setRecord(result.entry);
      setCardPrompt(null);
      setStatus(kind ? 'Made ' + result.card.title : '');
      showReaderCard(result.card, open, { made: Boolean(kind) });
    } catch (error) {
      if (mounted.current) setStatus(String(error));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function openPassage(target) {
    if (busy) return;
    if (target.highlight) setActiveMark(target.highlight);
    setPassage(target);
  }

  function updatePassage(fields) {
    if (passageMark) {
      void save({
        action: 'edit', id: passageMark.id, color: fields.color ?? passageMark.color,
        note: fields.note ?? passageMark.note ?? '',
      });
    } else if (passage.selection) {
      if (fields.color) setColor(fields.color);
      void addHighlight('text', passage.selection, fields.card, {
        color: fields.color ?? color, note: fields.note ?? '',
      });
    }
    setPassage(null);
  }

  async function copyPassage() {
    const text = passageMark?.text ?? passage.selection?.text ?? '';
    try {
      await navigator.clipboard.writeText(text);
      setPassage(null);
    } catch {
      const input = document.createElement('textarea');
      input.value = text;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.querySelector('.reader-highlight-menu')?.append(input);
      input.select();
      const copied = document.execCommand('copy');
      input.remove();
      if (copied) setPassage(null);
      else setStatus('Could not copy this passage.');
    }
  }

  async function removeMark(mark) {
    if (await save({ action: 'remove', id: mark.id })) {
      setPassage(null);
      setActiveMark(null);
    }
  }

  function showMark(mark) {
    setPassage(touch ? { highlight: mark.id } : null);
    setActiveMark(mark.id);
    if (isBook) { bookView.current?.reveal(mark); return; }
    setJump({ page: mark.pageIndex + 1, rect: mark.rects?.[0] });
  }

  function navigate(number) {
    if (!documentPdf) return;
    document.getSelection()?.removeAllRanges();
    setSelected(null);
    setPassage(null);
    setActiveMark(null);
    setJump({ page: Math.min(documentPdf.numPages, Math.max(1, number)) });
  }

  const canFlashcard = useCanMakeFlashcards();
  /** A box on the page, or a figure already kept, as a flashcard with parts to cover. */
  async function pictureFlashcard(area) {
    const place = area.pageIndex + 1, box = passage?.anchor?.rect, name = zotero?.title || title;
    setPassage(null);
    try {
      const png = await captureFigure(documentPdf, area);
      if (!mounted.current) return;
      newFlashcard({ type: 'picture', picture: { name: `${name.replace(/[\\/:]/g, ' ').slice(0, 60).trim()} p${label(place)} flashcard.png`, bytes: Uint8Array.from(atob(png), ch => ch.charCodeAt(0)) },
        place: id, source: { href: passageLink(place, label(place)), label: `${name}, p. ${label(place)}` }, anchor: box });
    } catch (error) { if (mounted.current) setStatus(String(error?.message ?? error)); }
  }
  const passageLink = (place, where) => zotero ? `zotero://open-pdf/${zotero.library === 'personal' ? 'library' : `groups/${zotero.library}`}/items/${zotero.attachment}${isBook ? '' : `?page=${encodeURIComponent(where)}`}`
    : `/${encodeLink(id)}#${isBook ? 'chapter' : 'page'}=${place}`;
  /** The chosen passage as a flashcard: its answer, or its text to hide words in. The page stays where it is. */
  function flashcard(type) {
    const mark = passageMark, chosen = mark ?? passage?.selection ?? selected;
    if (canFlashcard && mark?.kind === 'area' && !isBook) { void pictureFlashcard(mark); return true; }
    const text = flowing(chosen?.text ?? '');
    if (!canFlashcard || !text) return false;
    const place = mark ? mark.pageIndex + 1 : isBook ? chosen.chapter + 1 : chosen.page;
    const where = mark ? mark.pageLabel : isBook ? locationLabel(bookInfo.book, chosen.page ?? null, chosen.toc ?? null, chosen.chapter) : label(place);
    const name = zotero?.title || title;
    const href = passageLink(place, where);
    const box = (passage?.anchor ?? selected?.anchor)?.rect;
    setPassage(null);
    return newFlashcard({ type, front: type === 'cloze' ? text : '', back: type === 'cloze' ? '' : text, place: id,
      source: { href, label: `${name}, ${isBook ? where : `p. ${where}`}` }, anchor: box });
  }

  function citationForm() {
    return <CitationForm id={id} suggested={record?.citation} busy={busy} close={() => setCitation(null)}
        action={citation.mark ? 'Make Card' : 'Save'} save={async change => {
          if (record.citation?.url) change.citation.url = record.citation.url;
          if (!await save(change)) return;
          setCitation(null);
          if (citation.mark) requestCard(citation.mark, true);
        }} />;
  }

  function promptForm() {
    return <form className="reader-card-prompt" onSubmit={event => {
            event.preventDefault();
            void makeCard(cardPrompt.mark, cardPrompt.kind, cardPrompt.parent, !expanded);
          }}>
            <label>Make which card? <select value={cardPrompt.kind}
              onChange={event => setCardPrompt({ ...cardPrompt, kind: event.target.value })}>
              {cardModes.slice(0, 3).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            {cardPrompt.kind === 'zettel' && !record.zettelParent &&
              <label title="Each highlight becomes the next card in that branch (for example 21/3a, 21/3b…). Notebauer remembers it for this PDF.">
                Branch cards from this PDF under which card? <input autoFocus required value={cardPrompt.parent}
                onChange={event => setCardPrompt({ ...cardPrompt, parent: event.target.value })} placeholder="Card ID, e.g. 21/3" /></label>}
            <div className="actions">
              <button type="button" onClick={() => setCardPrompt(null)}>Cancel</button>
              <button disabled={busy}>Create Card</button>
            </div>
    </form>;
  }

  function changeCardMode(value) {
    setCardMode(value);
    localStorage.setItem(cardModeKey, value);
    changePreferredCardMode?.(value);
  }

  const title = record?.citation?.title || bookTitle(id);
  const loaded = isBook ? Boolean(bookInfo) : Boolean(documentPdf);
  const shownPage = isBook ? (bookView.current?.chapter ?? 0) + 1 : page;
  const location = { id, page: shownPage, highlight: focused?.pageIndex + 1 === shownPage ? activeMark : null };

  async function detachWindow(position) {
    if (pending.current || !loaded) return;
    pending.current = true;
    setBusy(true);
    try { await detach(location, title, position); }
    catch (error) { if (mounted.current) setStatus(String(error)); }
    finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const marksPlace = expanded ? 'wide' : 'beside';
  const marksShown = touch ? expanded : marksPanel[marksPlace] || Boolean(cardPrompt);
  function toggleMarks() {
    localStorage.setItem(`reader-marks-${marksPlace}`, String(!marksShown));
    setMarksPanel(current => ({ ...current, [marksPlace]: !marksShown }));
    if (marksShown) setCardPrompt(null);
  }
  const menuItems = [
    ...cardModes.map(([value, name]) => ({ label: value === 'ask' ? 'Ask Which Card Each Time' : `New Cards: ${name.replace(' Card', '')}`, checked: cardMode === value, run: () => changeCardMode(value) })),
    ...(!isBook && !zotero ? ['-', { label: 'Citation…', disabled: !record || busy, run: () => setCitation({}) }] : []),
    ...(detach ? ['-', { label: 'Open in New Window', disabled: busy || !loaded, run: () => void detachWindow() }] : []),
  ];
  const marksButton = <button className="reader-icon reader-marks-toggle" aria-label="Highlights" aria-pressed={marksShown}
    title={marksShown ? 'Hide highlights' : 'Show highlights'} onClick={toggleMarks}><Glyph name="outline" size={14} />{highlights.length > 0 && <small>{highlights.length}</small>}</button>;

  return <aside className={`reader${expanded ? ' reader-expanded' : ''}${returnToEditor ? ' reader-window' : ''}`} aria-label={isBook ? 'Book Reader' : 'PDF Reader'}
    onKeyDown={event => {
      const key = event.key.toLowerCase();
      if (key === 'escape' && passage) {
        event.preventDefault();
        event.stopPropagation();
        setPassage(null);
      } else if ((event.metaKey || event.ctrlKey) && selected && !figureMode && !busy) {
        if (event.shiftKey && !event.altKey && (key === 'a' || key === 'c') && flashcard(key === 'c' ? 'cloze' : 'basic')) {
          event.preventDefault();
          event.stopPropagation();
        } else if (key === 'e' || (event.shiftKey && key === 'h')) {
          event.preventDefault();
          event.stopPropagation();
          if (key === 'e' && event.shiftKey) {
            openPassage({ selection: selected, anchor: selected.anchor, withNote: true });
          } else {
            add(key === 'e');
          }
        }
      }
    }}>
    {touch ? <header className="reader-toolbar reader-touch-bar">
      {expanded || toggleExpanded ? <h2>{title}</h2> : null}
      {documentPdf ? <PdfControls touch={touch} menu={zotero ? [] : [['Citation…', () => setCitation({})]]} pdf={documentPdf} storageKey={'pdf-bookmarks:' + JSON.stringify([vaultKey, id])}
        page={page} label={label} navigate={navigate} zoom={zoom} changeZoom={setZoom} find={findPassage} status={setStatus}>
        <button className="m-icon" aria-label="Figure Tool" aria-pressed={figureMode} disabled={busy} onClick={chooseFigure}><Glyph name="rectangle" size={20} /></button>
        {!expanded && <button className="m-icon" aria-label="Highlights" onClick={() => { setPassage(null); setMarksOpen(true); }}><Glyph name="mark" size={20} />{highlights.length > 0 && <small>{highlights.length}</small>}</button>}
      </PdfControls> : isBook && bookInfo && record?.citation ? <touch.BookControls book={bookInfo.book} view={bookView} settings={bookSettings} change={changeBook}
        highlights={expanded ? null : highlights.length} showHighlights={() => { setPassage(null); setMarksOpen(true); }} /> : <span className="m-spacer" />}
      {toggleExpanded && <button className="m-icon" aria-label={expanded ? 'Read Beside Card' : 'Expand Reader'} onClick={toggleExpanded}><Glyph name="fullscreen" size={19} /></button>}
      {(expanded || toggleExpanded) && <button className="m-icon" aria-label="Close Reader" onClick={close}><Glyph name="close" size={19} /></button>}
    </header> : <header className="reader-toolbar">
      <h2 className={detach && loaded ? 'reader-tear-off' : undefined}
        title={detach && loaded ? `Drag the title to open the ${isBook ? 'book' : 'PDF'} in its own window` : title}
        onPointerDown={event => {
          if (!detach || busy || !loaded || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          titleDrag.current = event.clientY;
        }}
        onPointerCancel={() => { titleDrag.current = null; }}
        onPointerUp={event => {
          const start = titleDrag.current;
          titleDrag.current = null;
          if (start !== null && Math.abs(event.clientY - start) > 34) void detachWindow([event.screenX, event.screenY]);
        }}><Glyph name="research" size={14} />{title}</h2>
      {selected && !passage && !figureMode && <>
        <button className="reader-icon" aria-label="Highlight Selection" title="Highlight the selection (⌘E makes a card)"
          disabled={busy} onClick={() => add()}><Glyph name="mark" size={14} /></button>
        <button className="reader-make-card" disabled={busy} onClick={() => add(true)}><Glyph name="cards" size={13} />Make Card</button>
      </>}
      {documentPdf && <PdfControls pdf={documentPdf} storageKey={'pdf-bookmarks:' + JSON.stringify([vaultKey, id])} menu={menuItems}
        page={page} label={label} navigate={navigate} zoom={zoom} changeZoom={setZoom} find={findPassage} status={setStatus}>
        <button aria-pressed={figureMode} disabled={busy} title="Drag a box around a figure or table"
          onClick={chooseFigure} className="reader-icon" aria-label="Figure Tool"><Glyph name="rectangle" size={14} /></button>
        {marksButton}
      </PdfControls>}
      {isBook && bookInfo && <>
        <button className="reader-icon" aria-label="Contents" aria-pressed={bookSettings.contents} title={bookSettings.contents ? 'Hide the contents' : 'Show the contents'}
          onClick={() => changeBook({ contents: !bookSettings.contents })}><Glyph name="bookOpen" size={14} /></button>
        <div className="book-text-menu-anchor">
          <button aria-expanded={textMenu} title="Font, width and text size" onClick={() => setTextMenu(open => !open)}>Aa</button>
          {textMenu && <div className="book-text-menu" role="dialog" aria-label="Book text">
            <div className="segments" role="group" aria-label="Layout" title="Scroll through each chapter, or turn pages (arrow keys, space, swipe)">
              <button aria-pressed={bookSettings.mode === 'scroll'} onClick={() => changeBook({ mode: 'scroll' })}>Scroll</button>
              <button aria-pressed={bookSettings.mode === 'pages'} onClick={() => changeBook({ mode: 'pages' })}>Pages</button>
            </div>
            <label>Font <select aria-label="Book font" value={bookSettings.face} onChange={event => changeBook({ face: event.target.value })}>
              <option value="serif">Serif</option><option value="sans">Sans Serif</option>
            </select></label>
            <label>Width <select aria-label="Book width" value={bookSettings.width} onChange={event => changeBook({ width: event.target.value })}>
              <option value="narrow">Narrow</option><option value="medium">Medium</option><option value="wide">Wide</option>
            </select></label>
            <div className="actions">
              <button onClick={() => changeBook({ scale: Math.max(0.7, +(bookSettings.scale - 0.1).toFixed(1)) })}>Smaller Text</button>
              <button onClick={() => changeBook({ scale: Math.min(2, +(bookSettings.scale + 0.1).toFixed(1)) })}>Larger Text</button>
              <button onClick={() => changeBook({ scale: 1 })}>Actual Size</button>
            </div>
          </div>}
        </div>
        {marksButton}
        <ChromeMenu label="Reader options" icon="more" bare items={menuItems} />
      </>}
      {returnToEditor ? <button className="reader-icon" aria-label="Move to Main Window" title="Move to Main Window" disabled={busy || !loaded} onClick={() => returnToEditor(location)}><Glyph name="back" size={14} /></button> :
        toggleExpanded && <button className="reader-icon" aria-label={expanded ? 'Read Beside Card' : 'Expand Reader'} title={expanded ? 'Read Beside Card' : 'Expand Reader'} onClick={toggleExpanded}><Glyph name="fullscreen" size={14} /></button>}
      <button className="reader-icon" aria-label="Close Reader" title="Close Reader" onClick={close}><Glyph name="close" size={14} /></button>
    </header>}
    {citation && (touch ? <touch.Sheet title="Citation" close={() => setCitation(null)} done="Cancel">{citationForm()}{status && <p className="m-problem" role="alert">{status}</p>}</touch.Sheet> : <dialog className="library-name-dialog" ref={node => { if (node && !node.open) node.showModal(); }}
      aria-label="PDF citation" onCancel={() => setCitation(null)}>
      {citationForm()}
      {status && <p role="status">{status}</p>}
    </dialog>)}
    {isBook && record && !record.citation ? (!isBook || bookInfo ? <CitationForm id={id} save={save} close={close} busy={busy} suggested={bookInfo?.suggested} /> : null) :
      <div className={`reader-content${showCardStrip ? ' reader-with-cards' : ''}${marksShown ? '' : ' reader-marks-hidden'}`}>
        <div className="reader-document">
          {isBook ? bookInfo && <BookPages ref={bookView} id={id} base={bookInfo.base} book={bookInfo.book}
            startChapter={(() => { const mark = record?.highlights?.find(item => item.id === source.highlight); return mark ? mark.pageIndex : source.page ? source.page - 1 : undefined; })()}
            marks={highlights} activeMark={activeMark} settings={bookSettings} showContents={!touch && bookSettings.contents} touch={Boolean(touch)}
            onSelect={selectPassage} onPassage={openPassage} onDismiss={dismissBookPassage}
            onOffsets={offsets => setPositions(current => Object.keys(offsets).some(key => current[key] !== offsets[key]) ? { ...current, ...offsets } : current)} onError={setStatus} /> : <>
          {documentPdf && <ReaderPages onZoom={touch ? setZoom : null} zoom={zoom} match={match} pdf={documentPdf} initial={initial} jump={jump}
            marks={highlights} activeMark={activeMark} onPage={displayedPage} onSelect={selectPassage} onError={setStatus}
            onPassage={openPassage} onDismiss={() => setPassage(null)}
            figure={{ enabled: figureMode, start: startFigure, move: moveFigure, end: endFigure, box: figureBox }} />}
          </>}
          {figureMode && canFlashcard && <div className="reader-figure-choice segments" role="group" aria-label="What the box becomes">
            {[[false, 'Card'], [true, 'Flashcard']].map(([flash, name]) => <button key={name} type="button" aria-pressed={figureFlash === flash}
              onClick={() => { setFigureFlash(flash); localStorage.setItem('reader-figure', flash ? 'flashcard' : 'card'); }}>{name}</button>)}</div>}
          {passage && (passageMark || passage.selection) && <ReaderHighlightMenu
            key={passage.highlight ?? (passage.withNote ? 'note' : 'selection')}
            anchor={passage.anchor} docked={Boolean(touch)} colors={colors} mark={passageMark} withNote={passage.withNote}
            hasCard={Boolean(passageMark && linkedCard(passageMark))} busy={busy}
            onColor={color => updatePassage({ color })}
            onCard={note => {
              if (passageMark) {
                setPassage(null);
                requestCard(passageMark);
              } else updatePassage({ note, card: true });
            }}
            picture={passageMark?.kind === 'area'}
            onFlashcard={canFlashcard && (passageMark ? passageMark.text || passageMark.kind === 'area' && !isBook : passage.selection?.text) ? flashcard : null}
            onNote={note => updatePassage({ note })}
            onCopy={copyPassage} onDelete={() => removeMark(passageMark)} />}
        </div>
        {marksShown && <section className="reader-highlights" aria-label="Highlights">
          <h3 className="reader-highlights-title">Highlights ({highlights.length})</h3>
          <div className="reader-capture">
            <label title="Colour for new highlights"><span className="reader-color-dot" style={{ backgroundColor: color }} />
              <select aria-label="Color" value={color} onChange={event => setColor(event.target.value)}>
              {colors.map(([name, hex]) => <option key={hex} value={hex}>{name}</option>)}
            </select></label>
            {touch && <label>Card type <select value={cardMode} onChange={event => changeCardMode(event.target.value)}>{cardModes.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>}
          </div>
          {cardPrompt && promptForm()}
          {!highlights.length && <p className="reader-highlights-hint">Select text to highlight it, make a card, or add a note. Drag a box with the Figure Tool to keep a figure.</p>}
          <ul>{highlights.map(mark => <li key={mark.id}>
            <button title={mark.text} onClick={() => showMark(mark)}>
              <i className="reader-highlight-dot" style={{ backgroundColor: mark.color }} />
              <span>{mark.text || 'Figure'}</span><small>{mark.pageLabel}</small>
            </button>
            {mark.note && <p>{mark.note}</p>}
            {focused?.id === mark.id && <form key={mark.id} onSubmit={event => {
              event.preventDefault();
              const fields = Object.fromEntries(new FormData(event.currentTarget));
              void save({ action: 'edit', id: mark.id, ...fields });
            }}>
              <input aria-label="Edit highlight note" name="note" defaultValue={mark.note ?? ''} />
              <label>Color <select aria-label="Edit highlight color" name="color" defaultValue={mark.color}>
                {colors.map(([name, hex]) => <option key={hex} value={hex}>{name}</option>)}
              </select></label>
              <div className="actions">
                <button disabled={busy}>Save Highlight</button>
                <button type="button" disabled={busy} onClick={() => requestCard(mark)}>
                  {linkedCard(mark) ? 'Open Card' : 'Make Card'}
                </button>
                <button type="button" disabled={busy} onClick={() => removeMark(mark)}>Delete</button>
              </div>
            </form>}
          </li>)}</ul>
        </section>}
        {showCardStrip && <section className="reader-source-cards" aria-labelledby="reader-source-card-heading">
          <h3 id="reader-source-card-heading">Cards from this PDF ({sourceCards.size})</h3>
          {sourceCards.size ? <ul>{[...sourceCards.keys()].sort().map(path => {
            const card = libraryCards.find(card => card.id === path);
            return <li key={path}><button title={path} disabled={busy}
              onClick={() => makeCard(sourceCards.get(path), null, null, true)}>
              <span>{card?.title ?? filename(path).replace(/\.md$/i, '')}</span>
              {card?.number && <small>{card.number}</small>}
            </button></li>;
          })}</ul> : <p>Cards you make with {navigator.platform.startsWith('Mac') ? '⌘E' : 'Ctrl+E'} appear here.</p>}
        </section>}
      </div>}
    {touch && marksOpen && <touch.HighlightsSheet highlights={highlights} show={showMark} cardModes={cardModes} cardMode={cardMode} changeCardMode={changeCardMode} close={() => setMarksOpen(false)} />}
    {touch && !expanded && cardPrompt && <touch.Sheet title="New Card" close={() => setCardPrompt(null)} done="Cancel">{promptForm()}</touch.Sheet>}
    {status && <p className="reader-status" role="status">{status}</p>}
  </aside>;
}
