import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { loadPdfLibrary } from './preview.jsx';
import { Glyph } from './icons.jsx';
import ReaderPages, { markRect, pdfRect } from './reader-pages.jsx';
import ReaderHighlightMenu from './reader-highlight-menu.jsx';
import { inFolder } from './board-folders.js';
import { NameDialog, PopupMenu, REVEAL_LABEL } from './card-library.jsx';

const colors = [['Yellow', '#ffd400'], ['Red', '#ff6666'], ['Green', '#5fb236'], ['Blue', '#2ea8e5'], ['Purple', '#a28ae5']];
const cardModes = [['quick', 'Quick Card'], ['research', 'Research Card'], ['zettel', 'Numbered Zettel'], ['ask', 'Ask Each Time']];
const cardModeKey = 'reader-card-mode';
const pathOrder = new Intl.Collator(undefined, { numeric: true });
const filename = path => path.split('/').at(-1);
const bookTitle = path => filename(path).replace(/\.pdf$/i, '');

export function MediaLibrary({ vaultKey, revision, query = '', folder, showHeading, active, open, busy, rename, reveal }) {
  const [files, setFiles] = useState([]);
  const [menu, setMenu] = useState(null);
  const [naming, setNaming] = useState(null);
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);
  const [imported, setImported] = useState(0);
  useEffect(() => {
    if (!vaultKey) return;
    let current = true;
    invoke('reader_media', { vaultKey }).then(entries => {
      if (current) {
        setFiles(entries.sort((a, b) => pathOrder.compare(a.path, b.path)));
        setStatus('');
      }
    }, error => { if (current) setStatus(String(error)); });
    return () => { current = false; };
  }, [vaultKey, revision, imported]);

  async function add() {
    setAdding(true);
    try {
      const paths = await invoke('reader_import', { vaultKey });
      if (paths.length) {
        setImported(previous => previous + 1);
        open({ id: paths[0] });
      }
    } catch (error) { setStatus(String(error)); }
    finally { setAdding(false); }
  }

  const visible = files.filter(file => (folder ? inFolder(file.path, folder) : file.path.toLowerCase().includes(query.toLowerCase())));
  return <>
    {!folder && <div className="media-actions"><button disabled={!vaultKey || busy || adding} onClick={add}>Add PDFs…</button></div>}
    {showHeading && visible.length > 0 && <h3 className="folder-media-heading">Media</h3>}
    {visible.length > 0 && <ul id={folder ? undefined : 'cards'} className={`media-list${folder ? ' folder-media' : ''}`}>{visible.map(file =>
      <li key={file.path}><button aria-current={active === file.path ? 'true' : undefined}
        title={file.path} disabled={busy} onClick={() => open({ id: file.path })}
        onContextMenu={event => {
          event.preventDefault();
          const items = [];
          if (rename) items.push({ label: 'Rename…', disabled: busy, run: () => setNaming({ path: file.path, title: `Rename “${file.path.split('/').at(-1)}”`,
            initial: file.path.split('/').at(-1).replace(/\.[^.]+$/, ''), confirm: 'Rename', placeholder: 'Name',
            message: 'Links to it in your cards, and its highlights, follow the new name.' }) });
          if (reveal) items.push({ label: REVEAL_LABEL, run: () => reveal(file.path) });
          if (items.length) setMenu({ x: event.clientX, y: event.clientY, items });
        }}>
        <span>{bookTitle(file.path)}{file.highlights > 0 && <span className="media-count">{file.highlights}</span>}</span>
        <small>{file.path}</small>
      </button></li>)}</ul>}
    {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={() => setMenu(null)} />}
    <NameDialog request={naming} done={name => {
      const path = naming?.path;
      setNaming(null);
      if (name && path) void rename(path, name).then(() => setImported(previous => previous + 1));
    }} />
    {status ? <p className="media-status" role="status">{status}</p> : !visible.length &&
      (folder ? !showHeading && <p className="media-status">No cards or PDFs in this folder.</p> :
        <p className="media-status">{query ? 'No PDFs match this search.' : 'PDFs in this vault appear here.'}</p>)}
  </>;
}

function CitationForm({ id, save, close, busy }) {
  return <form className="reader-citation" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save({ action: 'citation', citation: Object.fromEntries(data) });
  }}>
    <h2>How should cards cite this PDF?</h2>
    <label>Author <input name="author" autoFocus /></label>
    <label>Title <input name="title" defaultValue={bookTitle(id)} /></label>
    <label>Year <input name="year" /></label>
    <div className="actions">
      <button type="button" onClick={close}>Cancel</button>
      <button className="primary" disabled={busy}>Open</button>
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
  detach, returnToEditor, destination, libraryCards, preferredCardMode, changePreferredCardMode }) {
  const { id } = source;
  const pending = useRef(false);
  const mounted = useRef(true);
  const figureDrag = useRef(null);
  const titleDrag = useRef(null);
  const [record, setRecord] = useState(undefined);
  const [cardLinks, setCardLinks] = useState({});
  const [documentPdf, setDocumentPdf] = useState(null);
  const [labels, setLabels] = useState(null);
  const [page, setPage] = useState(source.page ?? 1);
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
  const [figureMode, setFigureMode] = useState(false);
  const [figureBox, setFigureBox] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Opening PDF…');
  const top = mark => (mark.rects?.[0]?.[0]?.[1] ?? 0) + (mark.rects?.[0]?.[1]?.[1] ?? 0);
  const highlights = [...(record?.highlights ?? [])].sort((a, b) => a.pageIndex - b.pageIndex || top(b) - top(a));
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
    if (!selection && !document.activeElement?.closest('.reader-highlight-menu')) {
      setPassage(current => current?.selection ? null : current);
    }
  }, []);
  const displayedPage = useCallback(number => {
    setPage(number);
    rememberPage(id, number);
  }, [id, rememberPage]);

  useEffect(() => {
    mounted.current = true;
    invoke('reader_entry', { vaultKey, id }).then(entry => {
      if (!mounted.current) return;
      setRecord(entry ?? {});
      if (source.highlight) {
        const mark = entry?.highlights?.find(item => item.id === source.highlight);
        if (mark) setJump({ page: mark.pageIndex + 1, rect: mark.rects?.[0] });
      }
      setStatus('');
    }, error => { if (mounted.current) setStatus(String(error)); });
    return () => { mounted.current = false; };
  }, [vaultKey, id, source.highlight]);

  useEffect(() => {
    if (!record?.citation) return;
    let disposed = false;
    let task;
    async function load() {
      try {
        const [data, library] = await Promise.all([
          invoke('reader_pdf', { vaultKey, id }), loadPdfLibrary(),
        ]);
        if (disposed) return;
        task = library.getDocument({ worker: library.worker, data: new Uint8Array(data) });
        const document = await task.promise;
        const pageLabels = await document.getPageLabels();
        if (disposed) return;
        setLabels(pageLabels);
        setInitial(Math.max(1, Math.min(source.page ?? 1, document.numPages)));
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
  }, [vaultKey, id, Boolean(record?.citation)]);

  useEffect(() => {
    if (!showCardStrip || !record?.citation) return;
    let current = true;
    invoke('reader_card_links', { vaultKey, id }).then(links => {
      if (current) setCardLinks(links);
    }, error => { if (current) setStatus(String(error)); });
    return () => { current = false; };
  }, [showCardStrip, vaultKey, id, record, libraryCards]);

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
      if (!event.target.closest('.reader-highlight-menu')) setPassage(null);
    };
    const resized = () => setPassage(null);
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('resize', resized);
    };
  }, [passage]);

  async function save(change) {
    if (pending.current) return null;
    pending.current = true;
    setBusy(true);
    try {
      const updated = await invoke('reader_update', { vaultKey, id, change });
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

  async function addHighlight(kind, { page, text, rects }, makeCard, capture = { color, note }) {
    const id = crypto.randomUUID().toUpperCase();
    const highlight = {
      id, kind, pageIndex: page - 1, pageLabel: label(page), text, rects, color: capture.color, note: capture.note.trim(),
      created: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
    if (await save({ action: 'add', highlight }) && mounted.current) {
      document.getSelection()?.removeAllRanges();
      setSelected(null);
      setNote('');
      setPassage(null);
      setActiveMark(id);
      if (makeCard) requestCard(highlight);
    }
  }

  function add(makeCard = false) {
    if (selected) void addHighlight('text', selected, makeCard);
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
    void addHighlight('area', { page: drag.page, text: '', rects: [rect] }, true);
  }

  function linkedCard(mark) {
    return cardLinks[mark.id] ?? record?.cards?.[mark.id] ?? mark.card;
  }

  function requestCard(mark) {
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
      const result = await invoke('reader_make_card', { vaultKey, id, highlight: mark.id, kind, parent, figurePng });
      if (!mounted.current) return;
      setRecord(result.entry);
      setCardPrompt(null);
      setStatus(kind ? 'Made ' + result.card.title : '');
      showReaderCard(result.card, open);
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
    setPassage(null);
    setActiveMark(mark.id);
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

  const title = record?.citation?.title || bookTitle(id);
  const location = { id, page, highlight: focused?.pageIndex + 1 === page ? activeMark : null };

  async function detachWindow(position) {
    if (pending.current || !documentPdf) return;
    pending.current = true;
    setBusy(true);
    try { await detach(location, title, position); }
    catch (error) { if (mounted.current) setStatus(String(error)); }
    finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <aside className={`reader${expanded ? ' reader-expanded' : ''}${returnToEditor ? ' reader-window' : ''}`} aria-label="PDF Reader"
    onKeyDown={event => {
      const key = event.key.toLowerCase();
      if (key === 'escape' && passage) {
        event.preventDefault();
        event.stopPropagation();
        setPassage(null);
      } else if ((event.metaKey || event.ctrlKey) && selected && !figureMode && !busy) {
        if (key === 'e' || (event.shiftKey && key === 'h')) {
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
    <header className="reader-toolbar">
      <h2 className={detach && documentPdf ? 'reader-tear-off' : undefined}
        title={detach && documentPdf ? 'Drag the title to open the PDF in its own window' : title}
        onPointerDown={event => {
          if (!detach || busy || !documentPdf || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          titleDrag.current = event.clientY;
        }}
        onPointerCancel={() => { titleDrag.current = null; }}
        onPointerUp={event => {
          const start = titleDrag.current;
          titleDrag.current = null;
          if (start !== null && Math.abs(event.clientY - start) > 34) void detachWindow([event.screenX, event.screenY]);
        }}>{title}</h2>
      {detach && <button disabled={busy || !documentPdf} onClick={() => detachWindow()}>Open in New Window</button>}
      <button aria-pressed={figureMode} disabled={busy || !documentPdf} title="Drag a box around a figure or table"
        onClick={() => {
          document.getSelection()?.removeAllRanges();
          setSelected(null);
          setPassage(null);
          setFigureMode(value => !value);
        }}>Figure Tool</button>
      {returnToEditor ? <button disabled={busy || !documentPdf} onClick={() => returnToEditor(location)}>Move to Main Window</button> :
        <button onClick={toggleExpanded}>{expanded ? 'Read Beside Card' : 'Expand Reader'}</button>}
      <button onClick={close}>Close Reader</button>
    </header>
    {record && !record.citation ? <CitationForm id={id} save={save} close={close} busy={busy} /> :
      <div className={`reader-content${showCardStrip ? ' reader-with-cards' : ''}`}>
        <div className="reader-document">
          <div className="reader-pages">
            <button aria-label="Previous PDF page" disabled={!documentPdf || page <= 1} onClick={() => navigate(page - 1)}><Glyph name="back" size={12} /></button>
            <span aria-label="PDF page counter">{label(page)} / {documentPdf?.numPages ?? '…'}</span>
            <button aria-label="Next PDF page" disabled={!documentPdf || page >= documentPdf.numPages} onClick={() => navigate(page + 1)}><Glyph name="forward" size={12} /></button>
            <form onSubmit={event => {
              event.preventDefault();
              const value = Number(new FormData(event.currentTarget).get('page'));
              if (Number.isInteger(value)) navigate(value);
            }}>
              <input name="page" type="number" min="1" max={documentPdf?.numPages} aria-label="Go to PDF page" disabled={!documentPdf} />
              <button disabled={!documentPdf}>Go</button>
            </form>
          </div>
          {documentPdf && <ReaderPages pdf={documentPdf} initial={initial} jump={jump}
            marks={highlights} activeMark={activeMark} onPage={displayedPage} onSelect={selectPassage} onError={setStatus}
            onPassage={openPassage} onDismiss={() => setPassage(null)}
            figure={{ enabled: figureMode, start: startFigure, move: moveFigure, end: endFigure, box: figureBox }} />}
          {passage && (passageMark || passage.selection) && <ReaderHighlightMenu
            key={passage.highlight ?? (passage.withNote ? 'note' : 'selection')}
            anchor={passage.anchor} colors={colors} mark={passageMark} withNote={passage.withNote}
            hasCard={Boolean(passageMark && linkedCard(passageMark))} busy={busy}
            onColor={color => updatePassage({ color })}
            onCard={note => {
              if (passageMark) {
                setPassage(null);
                requestCard(passageMark);
              } else updatePassage({ note, card: true });
            }}
            onNote={note => updatePassage({ note })}
            onCopy={copyPassage} onDelete={() => removeMark(passageMark)} />}
        </div>
        <section className="reader-highlights" aria-label="Highlights">
          <div className="reader-capture">
            <label>Color <select value={color} onChange={event => setColor(event.target.value)}>
              {colors.map(([name, hex]) => <option key={hex} value={hex}>{name}</option>)}
            </select></label>
            <input placeholder="Note (optional)" aria-label="Highlight note" value={note} onChange={event => setNote(event.target.value)} />
            <button disabled={!selected || busy} onClick={() => add()}>Highlight Selection</button>
            <button disabled={!selected || busy} onClick={() => add(true)}>Make Card</button>
            <label>Card type <select value={cardMode} onChange={event => {
              setCardMode(event.target.value);
              localStorage.setItem(cardModeKey, event.target.value);
              changePreferredCardMode?.(event.target.value);
            }}>{cardModes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          {cardPrompt && <form className="reader-card-prompt" onSubmit={event => {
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
          </form>}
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
        </section>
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
    {status && <p className="reader-status" role="status">{status}</p>}
  </aside>;
}
