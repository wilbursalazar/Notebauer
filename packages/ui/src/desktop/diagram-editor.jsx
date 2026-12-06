// Insert or Edit Diagram… (Swift's DiagramEditor sheet): choose a kind, fill its fields, see the
// printed card, Apply. The block is written by the core (diagram.ts), as Swift's CardDiagram does.
import React, { useEffect, useRef, useState } from 'react';
import { diagramKinds, diagramLabels, diagramMarkdown, newDiagram } from '@notebauer/core/diagram.ts';
import { invoke } from './backend.js';
import { loadPdfLibrary } from './preview.jsx';

export default function DiagramEditor({ initial, portrait, fontSize, color, layout, apply, close }) {
  const dialog = useRef(null);
  const sheet = useRef(null);
  const [diagram, setDiagram] = useState(initial);
  const [status, setStatus] = useState('Preparing preview…');
  const [pages, setPages] = useState(1);
  const labels = diagramLabels(diagram);
  useEffect(() => { dialog.current.showModal(); }, []);

  // The preview, 180 ms after the last change (Swift's .task(id: diagram)).
  useEffect(() => {
    let live = true;
    let task;
    let paint;
    const timer = setTimeout(async () => {
      try {
        const [data, { getDocument, worker }] = await Promise.all([
          invoke('preview_pdf', { id: '', text: diagramMarkdown(diagram), portrait, fontSize, color, layout, document: false }),
          loadPdfLibrary(),
        ]);
        if (!live) return;
        task = getDocument({ worker, data: new Uint8Array(data), disableFontFace: true });
        const pdf = await task.promise;
        const page = await pdf.getPage(1);
        if (!live) return;
        const width = sheet.current.clientWidth || 280;
        const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * (window.devicePixelRatio || 1) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.setAttribute('aria-label', 'Printed card preview');
        paint = page.render({ canvas, viewport });
        await paint.promise;
        if (!live) return;
        sheet.current.replaceChildren(canvas);
        setPages(pdf.numPages);
        setStatus('');
      } catch (error) {
        if (live) setStatus(String(error));
      } finally {
        await task?.destroy().catch(() => {});
      }
    }, 180);
    return () => { live = false; clearTimeout(timer); paint?.cancel(); };
  }, [diagram, portrait, fontSize, color, layout]);

  const setValue = (index, value) => setDiagram(current => ({ ...current, values: current.values.map((old, i) => i === index ? value : old) }));
  const growable = diagram.kind === 'Flowchart' || diagram.kind === 'Timeline';

  return <dialog ref={dialog} className="diagram-editor" aria-label="Diagram" onCancel={event => { event.preventDefault(); close(); }}>
    <form method="dialog" onSubmit={event => { event.preventDefault(); apply(diagram); }}>
      <label className="diagram-kind">Diagram
        <select value={diagram.kind} onChange={event => setDiagram(newDiagram(event.target.value))}>
          {diagramKinds.map(kind => <option key={kind} value={kind}>{kind}</option>)}
        </select>
      </label>
      <div className="diagram-body">
        <div className="diagram-fields">
          {diagram.values.map((value, i) => labels[i] && <label key={`${diagram.kind}-${i}`}><span>{labels[i]}</span>
            <textarea rows={1} placeholder={labels[i]} value={value} onChange={event => setValue(i, event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.altKey) { event.preventDefault(); event.currentTarget.form.requestSubmit(); } }} />
          </label>)}
          {growable && <div className="diagram-grow">
            <button type="button" onClick={() => setDiagram(current => ({ ...current, values: [...current.values, ''] }))}>Add</button>
            <button type="button" disabled={diagram.values.length < 2}
              onClick={() => setDiagram(current => ({ ...current, values: current.values.slice(0, -1) }))}>Remove Last</button>
          </div>}
        </div>
        <div className="diagram-preview">
          <div className="diagram-sheet" ref={sheet} hidden={!!status} />
          {status ? <p>{status}</p> : pages > 1 && <p className="diagram-pages">{pages} printed cards</p>}
        </div>
      </div>
      <footer>
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary">Apply</button>
      </footer>
    </form>
  </dialog>;
}
