import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { cardInfo } from './card-info.js';
import CardFormatting, { OutputStyle, cardDimensions } from './card-formatting.jsx';
import { previewLinkButtons } from '../shared/preview-links.mjs';
import { Glyph } from './icons.jsx';
import { manuscriptUses } from './exposition-stacks.js';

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
const clampZoom = zoom => Math.min(4, Math.max(0.5, zoom));

export default function CardPreview({ card, getText, schedule, enabled = true, portrait, setPortrait, fontSize, setFontSize, color, busy,
  layout, changeLayout, document: isDocument, documentOnly, changeDocument, vaultKey, cards, openCard, followLink, linkRevision, compact, watchPages = false, onPages }) {
  const [pdf, setPdf] = useState(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState(() => {
    const stored = localStorage.getItem('card-inspector-tab');
    return inspectorTabs.includes(stored) ? stored : 'preview';
  });
  const [links, setLinks] = useState(null);
  // The manuscript chapters whose research holds this card (references; the file stays where it is).
  const [uses, setUses] = useState([]);
  const [linkError, setLinkError] = useState('');
  const [info, setInfo] = useState(null);
  const [created, setCreated] = useState(null);
  const stage = useRef(null);
  const sheet = useRef(null);
  const showPreview = tab === 'preview';
  const sideTab = tab;
  // Edits reach both the preview and the word counts; each registers its own refresh here.
  const previewTick = useRef(null);
  const infoTick = useRef(null);
  useEffect(() => {
    schedule.current = () => { previewTick.current?.(); infoTick.current?.(); };
    return () => { schedule.current = null; };
  }, [schedule]);
  const zoomLevel = useRef(1);
  const zoomAnchor = useRef(null);
  const pages = useRef(onPages);
  pages.current = onPages;
  const follow = useRef(followLink);
  follow.current = followLink;

  function zoomTo(value, event) {
    const next = clampZoom(value);
    if (!Number.isFinite(next) || next === zoomLevel.current) return;
    const canvas = sheet.current?.querySelector('canvas');
    if (canvas && event && !zoomAnchor.current) {
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1) zoomAnchor.current = { x, y, left: event.clientX, top: event.clientY };
    }
    zoomLevel.current = next;
    setZoom(next);
  }

  useEffect(() => {
    if (!enabled || !showPreview || !pdf) return;
    const node = stage.current;
    let pinchStart = null;
    function wheel(event) {
      if (!event.metaKey && !event.ctrlKey) return;
      if (!event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (pinchStart != null) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1);
      zoomTo(zoomLevel.current * Math.exp(-Math.max(-85, Math.min(85, delta)) * 0.009), event);
    }
    function beginPinch(event) {
      event.preventDefault();
      pinchStart = zoomLevel.current;
    }
    function pinch(event) {
      if (pinchStart == null) return;
      event.preventDefault();
      zoomTo(pinchStart * event.scale, event);
    }
    function endPinch(event) {
      event.preventDefault();
      pinchStart = null;
    }
    node.addEventListener('wheel', wheel, { passive: false });
    node.addEventListener('gesturestart', beginPinch, { passive: false });
    node.addEventListener('gesturechange', pinch, { passive: false });
    node.addEventListener('gestureend', endPinch, { passive: false });
    return () => {
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('gesturestart', beginPinch);
      node.removeEventListener('gesturechange', pinch);
      node.removeEventListener('gestureend', endPinch);
      zoomAnchor.current = null;
    };
  }, [enabled, tab, Boolean(pdf)]);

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
    if (!enabled || !vaultKey || !card?.id || card.external || card.manuscript) { setUses([]); return; }
    let live = true;
    const entry = cards?.get?.(card.id) ?? card;
    const load = () => invoke('board_list', { vaultKey }).then(boards => { if (live) setUses(manuscriptUses(boards, entry)); }, () => {});
    load();
    window.addEventListener('notebauer-boards-changed', load);
    return () => { live = false; window.removeEventListener('notebauer-boards-changed', load); };
  }, [enabled, vaultKey, card?.id, card?.external, card?.manuscript, cards, linkRevision]);

  useEffect(() => {
    if (!enabled || sideTab !== 'info' || !vaultKey || !card?.id || card.external) return;
    let live = true;
    invoke('card_created_at', { vaultKey, id: card.id }).then(time => {
      if (live) setCreated(time);
    }, () => { if (live) setCreated(null); });
    return () => { live = false; };
  }, [enabled, sideTab, vaultKey, card?.id, card?.external, cards]);

  useEffect(() => {
    if (!enabled || sideTab !== 'info' || !card) return;
    let timer;
    const update = () => setInfo(cardInfo(getText()));
    update();
    infoTick.current = () => { clearTimeout(timer); timer = setTimeout(update, 80); };
    return () => { clearTimeout(timer); infoTick.current = null; };
  }, [enabled, sideTab, card, getText]);

  useEffect(() => {
    if (!card || !enabled || !(showPreview || watchPages)) { setPdf(null); pages.current?.(0); return; }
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
      // The speed benchmark (apps/desktop/bench.cjs) reads where preview time goes.
      const timing = window.notebauerBench ? { edit: window.notebauerBench.edit, tick: window.notebauerBench.tick, start: performance.now() } : null;
      try {
        const [data, { getDocument, worker }] = await Promise.all([
          invoke('preview_pdf', { id: card.id ?? '', text: getText(), portrait, fontSize, color, layout, document: isDocument, interactive: true }),
          loadPdfLibrary(),
        ]);
        if (timing) timing.typeset = performance.now();
        if (disposed || pending) return;
        next = getDocument({ worker, data: new Uint8Array(data), disableFontFace: true });
        const document = await next.promise;
        if (timing) { timing.parsed = performance.now(); window.notebauerBench.refresh = timing; window.notebauerBench.tick = null; }
        if (disposed || pending) return;
        void current?.destroy().catch(() => {});
        current = next;
        next = null;
        setPdf(document);
        pages.current?.(isDocument ? 0 : document.numPages);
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
    // An edit starts typesetting at once when nothing is typesetting (the 12 ms debounce cost every
    // preview 12 ms); during a typeset, edits only mark it stale and the newest text goes next.
    previewTick.current = () => {
      if (window.notebauerBench) window.notebauerBench.tick ??= performance.now();
      clearTimeout(timer);
      pending = true;
      if (!inFlight) timer = setTimeout(() => void refresh(), 0);
    };
    setPdf(null);
    if (card) setStatus('Typesetting…');
    setPage(1);
    previewTick.current();
    return () => {
      disposed = true;
      previewTick.current = null;
      clearTimeout(timer);
      void current?.destroy().catch(() => {});
    };
  }, [card?.id, portrait, fontSize, color, layout, isDocument, getText, enabled, showPreview, watchPages]);

  useEffect(() => {
    if (!pdf || !showPreview) return;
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
        let inset = compact ? 14 : 26, insetY = inset;
        // The zoom, card-shape and page controls float over the preview; the stage's padding keeps room for
        // them (app-layout.css .preview-mat, mobile-app.css), so the page fits inside that padding. Fitting to the
        // whole stage put the page under the "1/2 cards" pager (17 Dec).
        {
          const box = getComputedStyle(stage.current);
          inset = Math.max(inset, parseFloat(box.paddingLeft) + parseFloat(box.paddingRight));
          insetY = Math.max(insetY, parseFloat(box.paddingTop) + parseFloat(box.paddingBottom));
        }
        const fitWidth = (stage.current.clientWidth - inset) / unit.width;
        const fit = isDocument ? fitWidth : Math.min(fitWidth, (stage.current.clientHeight - insetY) / unit.height);
        const scale = fit * zoom;
        if (scale <= 0) return;
        const viewport = sheetPage.getViewport({ scale });
        const displayRatio = window.devicePixelRatio || 1;
        const ratio = Math.min(displayRatio, 8192 / Math.max(viewport.width, viewport.height),
          Math.sqrt(16_000_000 / (viewport.width * viewport.height)));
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
          if (window.notebauerBench?.refresh) window.notebauerBench.refreshes.push({ ...window.notebauerBench.refresh, painted: performance.now() });
          const anchor = zoomAnchor.current;
          if (anchor) {
            const rect = canvas.getBoundingClientRect();
            const cssScale = rect.width / viewport.width;
            stage.current.scrollLeft += (rect.left + anchor.x * rect.width - anchor.left) / cssScale;
            stage.current.scrollTop += (rect.top + anchor.y * rect.height - anchor.top) / cssScale;
            zoomAnchor.current = null;
          }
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
  }, [pdf, page, showPreview, isDocument, compact, zoom]);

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
  const type = card?.manuscript || card?.draftKind === 'manuscript' ? 'Exposition'
    : card?.zettel || card?.draftKind === 'zettel' ? 'Zettel' : parts[0]?.toLowerCase() === 'research' || card?.draftKind === 'research' ? 'Research' : 'Quick';
  const metadata = card?.id ? cards?.get(card.id) ?? card : card;
  const rows = info && [
    ['Type', type], ['Card ID', info.number ?? card?.number ?? '—'],
    ['File', parts.at(-1) ?? 'Unsaved draft'], ['Folder', parts.slice(0, -1).join('/') || 'Vault'],
    ['Created', created == null ? '—' : dates.format(created)],
    ['Modified', metadata?.modified_at == null ? '—' : dates.format(metadata.modified_at)],
    [isDocument ? 'Paper' : 'Card size', isDocument ? 'Default document paper' : `${cardDimensions(layout, portrait)} in · ${layout.margin}/8 in inset`],
    ['Printing', 'Print at 100% scale'],
    ['Words', info.words], ['Characters', info.characters], ['Linked cards', links?.outgoing.length ?? 0], ['Backlinks', links?.incoming.length ?? 0],
    ...(uses.length ? [['Used in', uses.map(use => use.section ? `${use.title} · ${use.section}` : use.title).join('; ')]] : []),
  ];

  const backlinks = <div className="card-backlinks">
      {linkError ? <p role="status">{linkError}</p> : !card?.id || card.external ? <p>Save the card in the vault to see its links.</p> : links && <>
        <h3>Linked from</h3>
        {links.incoming.length ? linkList(links.incoming) : <p>No cards link here yet.</p>}
        <h3>Links to</h3>
        {links.outgoing.length ? linkList(links.outgoing.map(id => [id])) : <p>No linked cards.</p>}
        {uses.length > 0 && <>
          <h3>Used in</h3>
          {uses.map(use => {
            const manuscript = cards?.get?.(use.manuscript);
            const label = <><span>{use.title}</span>{use.section && <small>{use.section}</small>}</>;
            return manuscript && openCard
              ? <button key={use.manuscript + use.section} disabled={busy} title={use.manuscript} onClick={() => openCard(manuscript)}>{label}</button>
              : <div key={use.manuscript + use.section} className="card-used-in">{label}</div>;
          })}
        </>}
      </>}
    </div>;
  const details = <div className="card-info">
      {card && rows && <>
        <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <h3>Tags</h3>
        {info.tags.length ? <ul>{info.tags.map(tag => <li key={tag}>{tag}</li>)}</ul> : <p>None</p>}
      </>}
    </div>;
  const count = value => <span className="inspector-count">{value}</span>;
  const tabButton = (key, icon, label, badge) => <button type="button" role="tab" className="inspector-tab"
    aria-selected={tab === key} aria-pressed={tab === key} title={label} onClick={() => chooseTab(key)}>
    <Glyph name={icon} size={12} /><span className="inspector-tab-label">{label}</span>{badge != null && count(badge)}</button>;

  // The pane under the card (Preview · Backlinks · Metadata): one view at a
  // time; the preview shows the printed card on a mat, zoom on its right edge, pages along the bottom.
  return <aside className={`print-preview${compact ? ' compact-inspector' : ''} card-inspector`} aria-label={tab === 'preview' ? 'Print preview' : tab === 'backlinks' ? 'Card backlinks' : 'Card metadata'}>
    <div className="preview-header inspector-tabs" role="tablist">
      {tabButton('preview', 'eye', 'Preview')}
      {tabButton('backlinks', 'link', 'Backlinks', card?.id && links ? links.incoming.length : null)}
      {tabButton('info', 'inspector', 'Metadata')}
    </div>
    {tab === 'preview' ? <>
    {!compact && <OutputStyle document={isDocument} change={changeDocument} disabled={!card || documentOnly || busy} />}
    {!compact && <CardFormatting layout={layout} change={changeLayout} disabled={!card || busy} document={isDocument} />}
    <div className="preview-mat">
      <div className="preview-stage" ref={stage} data-document={isDocument || undefined} data-zoomed={zoom > 1 || undefined}>
        {card && pdf && <div className="print-preview-sheet" ref={sheet} />}
        {!card && <p className="preview-empty">Open a card to see how it prints.</p>}
      </div>
      {card && <div className="preview-tools" role="group" aria-label="Preview zoom and card">
        <button type="button" aria-label="Zoom in preview" title="Zoom in" disabled={!pdf || zoom >= 4} onClick={() => zoomTo(zoom * 1.2)}><Glyph name="plus" size={12} /></button>
        <button type="button" aria-label="Zoom out preview" title="Zoom out" disabled={!pdf || zoom <= 0.5} onClick={() => zoomTo(zoom / 1.2)}><Glyph name="minus" size={12} /></button>
        <button type="button" className="preview-zoom-level" aria-label="Fit preview" title={`Fit (${Math.round(zoom * 100)}%)`} disabled={!pdf} onClick={() => zoomTo(1)}><Glyph name="fullscreen" size={12} /></button>
      </div>}
      {card && !isDocument && <div className="preview-card-tools" role="group" aria-label="Card shape">
          <button type="button" aria-label="Card orientation" title={`${portrait ? 'Portrait' : 'Landscape'} ${cardDimensions(layout, portrait)} (click for ${portrait ? 'landscape' : 'portrait'})`}
            disabled={!card || busy} onClick={() => setPortrait(!portrait)}><span className={`preview-orientation${portrait ? ' portrait' : ''}`} /></button>
          <select aria-label="Preview text size" title="Text size" value={fontSize} disabled={!card || busy} onChange={event => setFontSize(Number(event.target.value))}>
            {cardFontSizes.map(size => <option key={size} value={size}>{size}</option>)}
          </select>
      </div>}
      {pdf && pdf.numPages > 1 && <div className="preview-pages" role="group" aria-label="Preview pages">
        <button type="button" aria-label="Previous preview page" disabled={page <= 1} onClick={() => setPage(page - 1)}><Glyph name="back" size={10} /></button>
        <span className="preview-page">{page}/{pdf.numPages} {isDocument ? 'pages' : 'cards'}</span>
        <button type="button" aria-label="Next preview page" disabled={page >= pdf.numPages} onClick={() => setPage(page + 1)}><Glyph name="forward" size={10} /></button>
      </div>}
    </div>
    <p id="preview-status" role="status">{card ? status : ''}</p>
    </> : tab === 'backlinks' ? backlinks : details}
  </aside>;
}
