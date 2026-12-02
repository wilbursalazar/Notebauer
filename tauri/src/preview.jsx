import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { cardInfo } from './card-info.js';
import CardFormatting, { OutputStyle } from './card-formatting.jsx';
import { previewLinkButtons } from '../../electron/preview-links.mjs';
import { Glyph } from './icons.jsx';

let pdfLibrary;
export const cardFontSizes = [7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24];
export function loadPdfLibrary() {
  pdfLibrary ??= import('pdfjs-dist/legacy/build/pdf.mjs').then(library => {
    library.GlobalWorkerOptions.workerSrc = workerUrl;
    return { getDocument: library.getDocument, TextLayer: library.TextLayer,
      AnnotationMode: library.AnnotationMode, worker: new library.PDFWorker() };
  });
  return pdfLibrary;
}

export function initialPortrait(card, fallback = false) {
  const header = /^---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(card?.raw.replace(/^\uFEFF/, '') ?? '')?.[0];
  const stored = /^orientation:[ \t]*["']?([a-z]+)["']?[ \t]*(?:#[^\r\n]*)?\r?$/mi.exec(header ?? '');
  return stored ? stored[1].toLowerCase() === 'portrait' : fallback;
}

const byTitle = new Intl.Collator(undefined, { numeric: true });
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const inspectorTabs = ['preview', 'backlinks', 'info'];

export default function CardPreview({ card, getText, schedule, enabled = true, portrait, setPortrait, fontSize, setFontSize, color, busy,
  layout, changeLayout, document: isDocument, documentOnly, changeDocument, vaultKey, cards, openCard, followLink, linkRevision, compact }) {
  const [pdf, setPdf] = useState(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState(() => {
    const stored = localStorage.getItem('card-inspector-tab');
    return inspectorTabs.includes(stored) ? stored : 'preview';
  });
  const [links, setLinks] = useState(null);
  const [linkError, setLinkError] = useState('');
  const [info, setInfo] = useState(null);
  const [created, setCreated] = useState(null);
  const stage = useRef(null);
  const sheet = useRef(null);
  const follow = useRef(followLink);
  follow.current = followLink;

  useEffect(() => {
    if (!enabled || !vaultKey || !card?.id || card.external) return;
    let live = true;
    invoke('card_links', { vaultKey, id: card.id, includeTitles: !cards }).then(result => {
      if (live) {
        setLinks(result);
        setLinkError('');
      }
    }, error => { if (live) setLinkError(String(error)); });
    return () => { live = false; };
  }, [enabled, vaultKey, card?.id, card?.external, cards, linkRevision]);

  useEffect(() => {
    if (!enabled || tab !== 'info' || !vaultKey || !card?.id || card.external) return;
    let live = true;
    invoke('card_created_at', { vaultKey, id: card.id }).then(time => {
      if (live) setCreated(time);
    }, () => { if (live) setCreated(null); });
    return () => { live = false; };
  }, [enabled, tab, vaultKey, card?.id, card?.external, cards]);

  useEffect(() => {
    if (!enabled || tab !== 'info' || !card) return;
    let timer;
    const update = () => setInfo(cardInfo(getText()));
    update();
    schedule.current = () => { clearTimeout(timer); timer = setTimeout(update, 80); };
    return () => { clearTimeout(timer); schedule.current = null; };
  }, [enabled, tab, card, getText, schedule]);

  useEffect(() => {
    if (!card || !enabled || tab !== 'preview') { setPdf(null); return; }
    let timer;
    let inFlight = false;
    let pending = false;
    let disposed = false;
    let current;
    const refresh = async () => {
      if (disposed || inFlight || !pending) return;
      inFlight = true;
      pending = false;
      let next;
      try {
        const [data, { getDocument, worker }] = await Promise.all([
          invoke('preview_pdf', { id: card.id ?? '', text: getText(), portrait, fontSize, color, layout, document: isDocument, interactive: true }),
          loadPdfLibrary(),
        ]);
        if (disposed || pending) return;
        next = getDocument({ worker, data: new Uint8Array(data) });
        const document = await next.promise;
        if (disposed || pending) return;
        void current?.destroy().catch(() => {});
        current = next;
        next = null;
        setPdf(document);
        setPage(page => Math.min(page, document.numPages));
        setStatus('');
      } catch (error) {
        if (!disposed) setStatus(String(error));
      } finally {
        void next?.destroy().catch(() => {});
        inFlight = false;
        void refresh();
      }
    };
    schedule.current = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { pending = true; void refresh(); }, 12);
    };
    setPdf(null);
    if (card) setStatus('Typesetting…');
    setPage(1);
    schedule.current();
    return () => {
      disposed = true;
      schedule.current = null;
      clearTimeout(timer);
      void current?.destroy().catch(() => {});
    };
  }, [card?.id, portrait, fontSize, color, layout, isDocument, getText, schedule, enabled, tab]);

  useEffect(() => {
    if (!pdf || tab !== 'preview') return;
    let stale = false;
    let running;
    let requested = 0;
    const paint = async () => {
      const revision = ++requested;
      if (running) {
        running.cancel();
        try { await running.promise; } catch {}
      }
      try {
        const sheetPage = await pdf.getPage(page);
        if (stale || revision !== requested) return;
        const unit = sheetPage.getViewport({ scale: 1 });
        const inset = compact ? 14 : 26;
        const fitWidth = (stage.current.clientWidth - inset) / unit.width;
        const scale = isDocument ? fitWidth : Math.min(fitWidth, (stage.current.clientHeight - inset) / unit.height);
        if (scale <= 0) return;
        const viewport = sheetPage.getViewport({ scale });
        const displayRatio = window.devicePixelRatio || 1;
        const ratio = isDocument ? Math.min(displayRatio, 8192 / Math.max(viewport.width, viewport.height),
          Math.sqrt(16_000_000 / (viewport.width * viewport.height))) : displayRatio;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width * ratio);
        canvas.height = Math.ceil(viewport.height * ratio);
        canvas.style.width = viewport.width + 'px';
        canvas.setAttribute('aria-label', `Page ${page} of ${pdf.numPages}`);
        running = sheetPage.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
        const [annotations] = await Promise.all([sheetPage.getAnnotations().catch(() => []), running.promise]);
        if (!stale && revision === requested) {
          const buttons = previewLinkButtons(annotations, viewport, (...args) => follow.current(...args));
          sheet.current.replaceChildren(canvas, ...buttons);
        }
      } catch (error) {
        if (!stale && revision === requested && error.name !== 'RenderingCancelledException') setStatus(error.message);
      }
    };
    const observer = new ResizeObserver(paint);
    observer.observe(stage.current);
    return () => {
      stale = true;
      observer.disconnect();
      running?.cancel();
    };
  }, [pdf, page, tab, isDocument, compact]);

  function chooseTab(next) {
    setTab(next);
    localStorage.setItem('card-inspector-tab', next);
  }

  function linkList(entries) {
    return entries.map(([id, snippet]) => {
      const title = links.titles?.[id];
      return { entry: cards?.get(id) ?? (title ? { id, title } : null), snippet };
    }).filter(item => item.entry)
      .sort((a, b) => byTitle.compare(a.entry.title, b.entry.title)).map(({ entry, snippet }) =>
        <button key={entry.id} disabled={busy} title={entry.id} onClick={() => openCard(entry)}>
          <span>{entry.title}</span>{snippet && <small>{snippet}</small>}
        </button>);
  }

  const parts = card?.id?.split('/') ?? [];
  const type = card?.manuscript || card?.draftKind === 'manuscript' ? 'Manuscript'
    : card?.zettel || card?.draftKind === 'zettel' ? 'Zettel' : parts[0]?.toLowerCase() === 'research' || card?.draftKind === 'research' ? 'Research' : 'Quick';
  const metadata = card?.id ? cards?.get(card.id) ?? card : card;
  const rows = info && [
    ['Type', type], ['Card ID', info.number ?? card?.number ?? '—'],
    ['File', parts.at(-1) ?? 'Unsaved draft'], ['Folder', parts.slice(0, -1).join('/') || 'Vault'],
    ['Created', created == null ? '—' : dates.format(created)],
    ['Modified', metadata?.modified_at == null ? '—' : dates.format(metadata.modified_at)],
    [isDocument ? 'Paper' : 'Card size', isDocument ? 'Default document paper' : `${portrait ? '3 × 5 in' : '5 × 3 in'} · ${layout.margin}/8 in inset`],
    ['Printing', 'Print at 100% scale'],
    ['Words', info.words], ['Characters', info.characters], ['Linked cards', links?.outgoing.length ?? 0], ['Backlinks', links?.incoming.length ?? 0],
  ];

  return <aside className={`print-preview${compact ? ' compact-inspector' : ''}`} aria-label={tab === 'preview' ? 'Print preview' : tab === 'backlinks' ? 'Card backlinks' : 'Card info'}>
    <div className="preview-header inspector-tabs">
      <button aria-pressed={tab === 'preview'} onClick={() => chooseTab('preview')}>Preview</button>
      <button aria-pressed={tab === 'backlinks'} onClick={() => chooseTab('backlinks')}>Backlinks{compact || links ? ` (${links?.incoming.length ?? 0})` : ''}</button>
      <button aria-pressed={tab === 'info'} onClick={() => chooseTab('info')}>Info</button>
    </div>
    {tab === 'preview' ? <>
    <div className="preview-controls">
      {!compact && <OutputStyle document={isDocument} change={changeDocument} disabled={!card || documentOnly || busy} />}
      {!isDocument && <>
      <select aria-label="Card orientation" value={portrait ? 'portrait' : 'landscape'} disabled={!card || busy} onChange={event => setPortrait(event.target.value === 'portrait')}>
        <option value="landscape">Landscape · 5 × 3</option>
        <option value="portrait">Portrait · 3 × 5</option>
      </select>
      <select aria-label="Preview text size" value={fontSize} disabled={!card || busy} onChange={event => setFontSize(Number(event.target.value))}>
        {cardFontSizes.map(size => <option key={size} value={size}>{size} pt</option>)}
      </select>
      </>}
      {compact && pdf && <span className="preview-page-count">{pdf.numPages} {isDocument ? pdf.numPages === 1 ? 'page' : 'pages' : pdf.numPages === 1 ? 'card' : 'cards'}</span>}
    </div>
    {!compact && <CardFormatting layout={layout} change={changeLayout} disabled={!card || busy} document={isDocument} />}
    <div className="preview-stage" ref={stage} data-document={isDocument || undefined}>
      {card && pdf && <div className="print-preview-sheet" ref={sheet} />}
    </div>
    {pdf?.numPages > 1 && <div className="preview-controls">
        <button aria-label="Previous preview page" disabled={page <= 1} onClick={() => setPage(page - 1)}><Glyph name="back" size={12} /></button>
        <span>{page} / {pdf.numPages}</span>
        <button aria-label="Next preview page" disabled={page >= pdf.numPages} onClick={() => setPage(page + 1)}><Glyph name="forward" size={12} /></button>
    </div>}
    <p id="preview-status" role="status">{card ? status : ''}</p>
    </> : tab === 'backlinks' ? <div className="card-backlinks">
      {linkError ? <p role="status">{linkError}</p> : !card?.id || card.external ? <p>Save the card in the vault to see its links.</p> : links && <>
        <h3>Linked from</h3>
        {links.incoming.length ? linkList(links.incoming) : <p>No cards link here yet.</p>}
        <h3>Links to</h3>
        {links.outgoing.length ? linkList(links.outgoing.map(id => [id])) : <p>No linked cards.</p>}
      </>}
    </div> : <div className="card-info">
      {card && rows && <>
        <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <h3>Tags</h3>
        {info.tags.length ? <ul>{info.tags.map(tag => <li key={tag}>{tag}</li>)}</ul> : <p>None</p>}
      </>}
    </div>}
  </aside>;
}
