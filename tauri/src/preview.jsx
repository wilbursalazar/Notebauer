import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

let pdfLibrary;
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

export default function CardPreview({ card, editor, schedule, portrait, setPortrait, fontSize, setFontSize, color, busy }) {
  const [pdf, setPdf] = useState(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const stage = useRef(null);
  const sheet = useRef(null);

  useEffect(() => {
    if (!card) { setPdf(null); return; }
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
          invoke('preview_pdf', { id: card.id ?? '', text: editor.current.text(), portrait, fontSize, color }),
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
  }, [card?.id, portrait, fontSize, color, editor, schedule]);

  useEffect(() => {
    if (!pdf) return;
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
        const scale = Math.min((stage.current.clientWidth - 26) / unit.width, (stage.current.clientHeight - 26) / unit.height);
        if (scale <= 0) return;
        const viewport = sheetPage.getViewport({ scale });
        const ratio = window.devicePixelRatio || 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width * ratio);
        canvas.height = Math.ceil(viewport.height * ratio);
        canvas.style.width = viewport.width + 'px';
        canvas.setAttribute('aria-label', `Page ${page} of ${pdf.numPages}`);
        running = sheetPage.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
        await running.promise;
        if (!stale && revision === requested) sheet.current.replaceChildren(canvas);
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
  }, [pdf, page]);

  return <aside className="print-preview" aria-label="Print preview">
    <div className="preview-header"><h2>Preview</h2></div>
    <div className="preview-controls">
      <select aria-label="Card orientation" value={portrait ? 'portrait' : 'landscape'} disabled={!card || busy} onChange={event => setPortrait(event.target.value === 'portrait')}>
        <option value="landscape">Landscape · 5 × 3</option>
        <option value="portrait">Portrait · 3 × 5</option>
      </select>
      <select aria-label="Preview text size" value={fontSize} disabled={!card || busy} onChange={event => setFontSize(Number(event.target.value))}>
        {[8, 9, 10, 11, 12].map(size => <option key={size} value={size}>{size} pt</option>)}
      </select>
    </div>
    <div className="preview-stage" ref={stage}>
      {card && pdf && <div className="print-preview-sheet" ref={sheet} />}
    </div>
    {pdf?.numPages > 1 && <div className="preview-controls">
        <button aria-label="Previous preview page" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
        <span>{page} / {pdf.numPages}</span>
        <button aria-label="Next preview page" disabled={page >= pdf.numPages} onClick={() => setPage(page + 1)}>›</button>
    </div>}
    <p id="preview-status" role="status">{card ? status : ''}</p>
  </aside>;
}
