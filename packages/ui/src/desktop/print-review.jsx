import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadPdfLibrary } from './preview.jsx';

export async function reviewPrint(jobs, warnings) {
  const { getDocument, worker } = await loadPdfLibrary();
  // PDF.js transfers its input to the worker. Keep the originals intact for printing.
  const tasks = jobs.map(job => getDocument({ worker, data: Uint8Array.from(job.pdf) }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    const files = await Promise.all(tasks.map(task => task.promise));
    const pages = [];
    jobs.forEach(({ entries }, index) => {
      let number = 0;
      for (const entry of entries) {
        for (let i = 0; i < entry.pages; i++) pages.push({ file: files[index], number: ++number, id: entry.id });
      }
    });
    return await new Promise(resolve => root.render(
      <Review pages={pages} jobs={jobs.length} warnings={warnings} finish={resolve} />
    ));
  } finally {
    root.unmount();
    host.remove();
    await Promise.all(tasks.map(task => task.destroy()));
  }
}

function Review({ pages, jobs, warnings, finish }) {
  const dialog = useRef(null);
  const canvas = useRef(null);
  const [index, setIndex] = useState(0);
  const [rendered, setRendered] = useState(null);
  const [error, setError] = useState('');
  const current = pages[index];
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    let stopped = false, render;
    setError('');
    setRendered(null);
    async function draw() {
      const page = await current.file.getPage(current.number);
      if (stopped) return;
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, 1800 / Math.max(size.width, size.height)) });
      const node = canvas.current;
      node.width = Math.ceil(viewport.width);
      node.height = Math.ceil(viewport.height);
      render = page.render({ canvasContext: node.getContext('2d'), viewport });
      await render.promise;
      if (!stopped) setRendered({ index, width: size.width / 72, height: size.height / 72 });
    }
    draw().catch(reason => { if (!stopped) setError(String(reason)); });
    return () => { stopped = true; render?.cancel(); };
  }, [current, index]);
  const ready = rendered?.index === index;
  return <dialog className="print-review" ref={dialog} aria-label="Print review" onCancel={() => finish(false)}>
    <header><strong>Print review</strong> · {pages.length} {pages.length === 1 ? 'page' : 'pages'} · {jobs} {jobs === 1 ? 'print job' : 'print jobs'}
      {jobs > 1 && ' (one per orientation)'}</header>
    {!!warnings.length && <ul>{warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
    <div className="proof-sheet">
      {error || <canvas ref={canvas} key={index} data-page={ready ? index + 1 : undefined} aria-label={current.id} />}
    </div>
    <div className="proof-controls">
      <button disabled={!index} onClick={() => setIndex(index - 1)}>Previous</button>
      <select aria-label="Printed page" value={index} onChange={event => setIndex(Number(event.target.value))}>
        {pages.map((page, i) => <option key={i} value={i}>{i + 1} · {page.id}</option>)}
      </select>
      <button className="next" disabled={index === pages.length - 1} onClick={() => setIndex(index + 1)}>Next</button>
    </div>
    <div className="actions">
      <span>{ready && rendered.width.toFixed(2) + ' × ' + rendered.height.toFixed(2) + ' in'}</span>
      <button className="cancel" onClick={() => finish(false)}>Cancel</button>
      <button className="primary" disabled={!ready} onClick={() => finish(true)}>Print…</button>
    </div>
  </dialog>;
}
