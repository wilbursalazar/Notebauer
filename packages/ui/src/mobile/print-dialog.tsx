import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Note } from './vault';
import type { Paper, PrintDocument, Printing, PrintOptions, PrintPDF, PrintPreview, PrintScope, PrintScopes } from './printing';

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function PDFPreviewStage({ pdf, printing, follow }: { pdf: PrintPDF; printing: Printing; follow(url: string, wiki: boolean): void }) {
  const stage = useRef<HTMLDivElement>(null);
  const followLink = useRef(follow);
  followLink.current = follow;
  const render = useRef<Promise<void> | undefined>(undefined);
  const [size, setSize] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pages, setPages] = useState(0);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const resize = () => setSize(`${element.clientWidth}x${element.clientHeight}`);
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = stage.current;
    if (!element || !size) return;
    let active = true;
    let mounted: PrintPreview | undefined;
    setError('');
    render.current = (render.current ?? Promise.resolve()).then(async () => {
      if (!active) return;
      try {
        const next = await printing.preparePreview(pdf.data, element, {
          fitWidth: false, zoom,
          onError: error => { if (active) setError(message(error)); },
          onFollow: (url, wiki) => followLink.current(url, wiki),
        });
        if (!active) { next.dispose(); return; }
        mounted = next;
        next.mount();
        setPages(next.count);
      } catch (error) {
        if (active) setError(message(error));
      }
    });
    return () => { active = false; mounted?.dispose(); };
  }, [pdf, printing, size, zoom]);

  return <div className="shared-print-preview">
    <div className="shared-print-preview-controls">
      <label>Preview size <select value={zoom} onChange={event => setZoom(Number(event.target.value))}>
        <option value={0.75}>75%</option><option value={1}>Fit</option><option value={1.5}>150%</option><option value={2}>200%</option>
      </select></label>
      <span>{pages ? `${pages} ${pages === 1 ? 'page' : 'pages'}` : ''}</span>
    </div>
    <div className="preview-stage" ref={stage} aria-label="Print preview pages" />
    {error && <p role="alert">{error}</p>}
    {pdf.engine === 'basic' && <p>Basic PDF layout. Typst is unavailable.</p>}
  </div>;
}

export default function PrintDialog({ document, cards, dirtyId, printing, onClose, flush, follow }: {
  document?: PrintDocument;
  cards: Note[];
  dirtyId?: string;
  printing: Printing;
  onClose(): void;
  flush(): Promise<boolean>;
  follow(url: string, wiki: boolean): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pendingPreview = useRef<Promise<void> | undefined>(undefined);
  const [fallback] = useState<'portrait' | 'landscape'>(() => localStorage.getItem('card-orientation') === 'portrait' ? 'portrait' : 'landscape');
  const [paper, setPaper] = useState<Paper>(fallback);
  const [scope, setScope] = useState<PrintScope>(document ? 'current' : 'changed');
  const [scopes, setScopes] = useState<PrintScopes>();
  const [folder, setFolder] = useState('');
  const [options, setOptions] = useState<PrintOptions>(() => ({
    fontSize: 9, margin: 27, color: localStorage.getItem('print-ink') === 'color' ? 'color' : 'black',
    dotGrid: false, justify: true, hyphenate: false, showLinkNumbers: localStorage.getItem('print-link-numbers') !== 'false',
  }));
  const [ready, setReady] = useState(!document);
  const [pdf, setPDF] = useState<PrintPDF>();
  const [previewError, setPreviewError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useLayoutEffect(() => { dialog.current?.showModal(); }, []);

  useEffect(() => {
    let active = true;
    if (document) void printing.context(document, cards, fallback).then(({ paper, links }) => {
      if (!active) return;
      setPaper(paper);
      setOptions(current => ({ ...current, fontSize: paper === 'document' ? 11 : 9, links }));
      setReady(true);
    }, error => { if (active) setStatus(message(error)); });
    void printing.scopes?.(dirtyId).then(result => {
      if (!active) return;
      setScopes(result);
      setFolder(result.folders[0] ?? '');
      if (!document && !result.changed && result.folders.length) setScope('folder');
    }, error => { if (active) setStatus(message(error)); });
    return () => { active = false; };
  }, [cards, dirtyId, document, fallback, printing]);

  useEffect(() => {
    if (!document || scope !== 'current' || !ready) return;
    let active = true;
    setPDF(undefined);
    setPreviewError('');
    const timer = setTimeout(() => {
      pendingPreview.current = (pendingPreview.current ?? Promise.resolve()).then(async () => {
        if (!active) return;
        try {
          const result = await printing.preview(document, paper, options);
          if (active) setPDF(result);
        } catch (error) { if (active) setPreviewError(message(error)); }
      });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [document, scope, paper, options, printing, ready]);

  const canPrint = !busy && (scope === 'current' ? ready && document : scope === 'changed' ? scopes?.changed : folder);

  async function output(action: 'print' | 'export' | 'beside') {
    if (!canPrint) return;
    setBusy(true);
    setStatus('');
    try {
      if ((scope !== 'current' || action === 'beside') && !await flush()) {
        setStatus('Resolve the save conflict before continuing.');
        return;
      }
      if (scope !== 'current' && printing.batch) {
        const result = await printing.batch(scope, folder, fallback, options);
        const summary = result.count
          ? `Sent ${result.count} ${result.count === 1 ? 'card' : 'cards'} in ${result.printedJobs} ${result.printedJobs === 1 ? 'job' : 'jobs'}.`
          : result.canceled ? 'Print canceled.' : 'No cards to print.';
        setStatus([summary, result.error ?? (result.count && result.canceled ? 'The remaining job was canceled.' : '')].filter(Boolean).join(' '));
        if (result.count) void printing.scopes?.().then(setScopes).catch(() => {});
      } else if (document && action === 'export') {
        const engine = await printing.exportPDF(document, paper, options);
        setStatus(engine === 'typst' ? 'PDF exported.' : engine === 'basic' ? 'PDF exported with basic layout.' : 'Export canceled.');
      } else if (document && action === 'beside') {
        const { name, engine } = await printing.saveBeside(document, paper, options);
        setStatus(`Saved ${name}${engine === 'basic' ? ' with basic layout' : ''}.`);
      } else if (document) {
        const printed = await printing.print(document, paper, options);
        setStatus(printed ? 'Sent to printer.' : 'Print canceled.');
        if (printed) void printing.scopes?.().then(setScopes).catch(() => {});
      }
    } catch (error) { setStatus(message(error)); }
    finally { setBusy(false); }
  }

  function followPreview(url: string, wiki: boolean) {
    if (busy) return;
    if (!wiki && /^(https?:|zotero:)/i.test(url)) {
      void printing.openExternal(url).catch(error => setStatus(message(error)));
    } else {
      onClose();
      follow(url, wiki);
    }
  }

  return <dialog className="shared-print-dialog" aria-label="Print or Export PDF" ref={dialog} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <header><h2>Print or Export PDF</h2><button type="button" disabled={busy} onClick={onClose}>Close</button></header>
    <div className="shared-print-layout" data-preview={scope === 'current' && Boolean(document)}>
      <div className="shared-print-settings">
        {printing.batch && <fieldset disabled={busy}>
          <legend>What to print</legend>
          <label><input type="radio" name="shared-print-scope" checked={scope === 'current'} disabled={!document} onChange={() => setScope('current')} /> {document?.title ?? 'Open note'}</label>
          <label><input type="radio" name="shared-print-scope" checked={scope === 'changed'} disabled={!scopes?.changed} onChange={() => setScope('changed')} /> Cards changed since last print{scopes ? ` (${scopes.changed})` : ''}</label>
          <label><input type="radio" name="shared-print-scope" checked={scope === 'folder'} disabled={!scopes?.folders.length} onChange={() => setScope('folder')} /> All cards in a folder</label>
          {scope === 'folder' && <label>Folder <select value={folder} onChange={event => setFolder(event.target.value)}>
            {scopes?.folders.map(item => <option key={item}>{item}</option>)}
          </select></label>}
        </fieldset>}
        <fieldset disabled={busy || !ready && scope === 'current'}>
          <legend>Layout</legend>
          {scope === 'current' && <label>Page size <select value={paper} onChange={event => {
            const value = event.target.value as Paper;
            setPaper(value);
            if (value !== 'document') localStorage.setItem('card-orientation', value);
          }}>
            <option value="landscape">5 × 3 in landscape card</option><option value="portrait">3 × 5 in portrait card</option><option value="document">US Letter</option>
          </select></label>}
          <label>Text size <select value={options.fontSize} onChange={event => setOptions({ ...options, fontSize: Number(event.target.value) })}>
            {[8, 9, 10, 11, 12].map(size => <option key={size} value={size}>{size} pt</option>)}
          </select></label>
          {(scope !== 'current' || paper !== 'document') && <label>Card margins <select value={options.margin} onChange={event => setOptions({ ...options, margin: Number(event.target.value) })}>
            {[18, 27, 36].map(size => <option key={size} value={size}>{size} pt</option>)}
          </select></label>}
          <label>Ink <select value={options.color} onChange={event => {
            const color = event.target.value === 'color' ? 'color' : 'black';
            setOptions({ ...options, color });
            localStorage.setItem('print-ink', color);
          }}><option value="black">Black only</option><option value="color">Color</option></select></label>
          <label><input type="checkbox" checked={options.dotGrid} disabled={scope === 'current' && paper === 'document'} onChange={event => setOptions({ ...options, dotGrid: event.target.checked })} /> Dot grid</label>
          <label><input type="checkbox" checked={options.justify} onChange={event => setOptions({ ...options, justify: event.target.checked })} /> Justify text</label>
          <label><input type="checkbox" checked={options.hyphenate} onChange={event => setOptions({ ...options, hyphenate: event.target.checked })} /> Hyphenate words</label>
          <label><input type="checkbox" checked={options.showLinkNumbers} onChange={event => {
            setOptions({ ...options, showLinkNumbers: event.target.checked });
            localStorage.setItem('print-link-numbers', String(event.target.checked));
          }} /> Show linked card numbers</label>
        </fieldset>
      </div>
      {scope === 'current' && document && (pdf ? <PDFPreviewStage pdf={pdf} printing={printing} follow={followPreview} />
        : <div className="preview-stage" aria-label="Print preview pages"><p>{previewError || 'Preparing preview…'}</p></div>)}
    </div>
    <footer>
      <p role="status">{busy ? 'Working…' : status}</p>
      <div className="actions">
        {scope === 'current' && document && <>
          <button type="button" disabled={!canPrint} onClick={() => void output('beside')}>Save PDF Beside Note</button>
          <button type="button" disabled={!canPrint} onClick={() => void output('export')}>Export PDF</button>
        </>}
        <button className="primary" type="button" disabled={!canPrint} onClick={() => void output('print')}>Print</button>
      </div>
    </footer>
  </dialog>;
}
