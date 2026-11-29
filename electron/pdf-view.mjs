import { getDocument, GlobalWorkerOptions, PDFWorker, TextLayer } from './node_modules/pdfjs-dist/build/pdf.min.mjs';

const assets = new URL('./node_modules/pdfjs-dist/', import.meta.url);
GlobalWorkerOptions.workerSrc = new URL('build/pdf.worker.min.mjs', assets).href;
let worker;

export function createPDFView(ui, api, openCard) {
  let pdf;
  let task;
  let source;
  let highlights;
  let labels;
  let pageIndex;
  let viewport;
  let selected;
  let locked = false;
  let session = 0;

  async function perform(action) {
    if (locked) return;
    locked = true;
    controls();
    try { await action(); }
    catch (error) { if (ui['pdf-dialog'].open) ui['pdf-status'].textContent = error.message; }
    finally { locked = false; controls(); }
  }

  function controls() {
    ui['pdf-prev'].disabled = locked || !pdf || pageIndex === 0;
    ui['pdf-next'].disabled = locked || !pdf || pageIndex >= pdf.numPages - 1;
    ui['pdf-mark'].disabled = locked || !selected;
  }

  function rectFromSelection(clientRect, sheet) {
    const x = Math.max(0, clientRect.left - sheet.left);
    const y = Math.max(0, clientRect.top - sheet.top);
    const right = Math.min(sheet.width, clientRect.right - sheet.left);
    const bottom = Math.min(sheet.height, clientRect.bottom - sheet.top);
    if (right <= x || bottom <= y) return null;
    const a = viewport.convertToPdfPoint(x, y);
    const b = viewport.convertToPdfPoint(right, bottom);
    return [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]];
  }

  document.addEventListener('selectionchange', () => {
    if (!ui['pdf-dialog'].open || !viewport) return;
    const selection = document.getSelection();
    const text = selection?.toString().trim();
    if (!text || !ui['pdf-sheet'].contains(selection.anchorNode) || !ui['pdf-sheet'].contains(selection.focusNode)) return;
    const sheet = ui['pdf-sheet'].getBoundingClientRect();
    const rects = [...selection.getRangeAt(0).getClientRects()].map(rect => rectFromSelection(rect, sheet)).filter(Boolean);
    if (!rects.length) return;
    selected = { pageIndex, pageLabel: labels?.[pageIndex] ?? String(pageIndex + 1), text, rects };
    controls();
  });

  function renderHighlights(focus) {
    const layer = ui['pdf-sheet'].querySelector('.pdf-marks');
    if (!layer || !viewport) return;
    layer.replaceChildren();
    const items = [];
    for (const highlight of highlights) {
      if (highlight.pageIndex === pageIndex) {
        for (const [[x, y], [width, height]] of highlight.rects) {
          const [left, first] = viewport.convertToViewportPoint(x, y);
          const [right, second] = viewport.convertToViewportPoint(x + width, y + height);
          const mark = document.createElement('span');
          mark.className = 'pdf-mark';
          if (/^#[a-f\d]{6}$/i.test(highlight.color)) mark.style.backgroundColor = highlight.color;
          mark.style.left = `${Math.min(left, right)}px`;
          mark.style.top = `${Math.min(first, second)}px`;
          mark.style.width = `${Math.abs(right - left)}px`;
          mark.style.height = `${Math.abs(second - first)}px`;
          if (highlight.id === focus) mark.classList.add('focused');
          layer.append(mark);
        }
      }
      const li = document.createElement('li');
      const jump = document.createElement('button');
      jump.textContent = `p. ${highlight.pageLabel} · ${highlight.text.trim().slice(0, 65) || 'Area highlight'}`;
      jump.addEventListener('click', () => perform(() => renderPage(highlight.pageIndex, highlight.id)));
      li.append(jump);
      if (highlight.note) {
        const note = document.createElement('p');
        note.textContent = highlight.note;
        li.append(note);
      }
      if (highlight.kind === 'text') {
        const card = document.createElement('button');
        card.textContent = 'Open or Create Research Card';
        card.addEventListener('click', () => perform(async () => {
          const id = await api.makeHighlightCard(source, highlight.id);
          ui['pdf-dialog'].close();
          await openCard(id);
        }));
        li.append(card);
      }
      items.push(li);
    }
    ui['pdf-highlights'].replaceChildren(...items);
    const mark = layer.querySelector('.focused');
    if (mark) mark.scrollIntoView({ block: 'center' });
  }

  async function renderPage(nextIndex, focus) {
    const currentSession = session;
    if (!pdf) return;
    pageIndex = Math.max(0, Math.min(nextIndex, pdf.numPages - 1));
    selected = null;
    const page = await pdf.getPage(pageIndex + 1);
    if (currentSession !== session) return;
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(1.6, Math.max(240, ui['pdf-sheet'].parentElement.clientWidth - 24) / base.width);
    const nextViewport = page.getViewport({ scale });
    const ratio = window.devicePixelRatio || 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(nextViewport.width * ratio);
    canvas.height = Math.ceil(nextViewport.height * ratio);
    canvas.style.width = `${nextViewport.width}px`;
    canvas.style.height = `${nextViewport.height}px`;
    const text = document.createElement('div');
    text.className = 'textLayer';
    const marks = document.createElement('div');
    marks.className = 'pdf-marks';
    const sheet = ui['pdf-sheet'];
    sheet.style.width = canvas.style.width;
    sheet.style.height = canvas.style.height;
    sheet.style.setProperty('--total-scale-factor', scale * page.userUnit);
    sheet.style.setProperty('--scale-round-x', '1px');
    sheet.style.setProperty('--scale-round-y', '1px');
    sheet.replaceChildren(canvas, marks, text);
    await Promise.all([
      page.render({ canvas, viewport: nextViewport, transform: [ratio, 0, 0, ratio, 0, 0] }).promise,
      new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport: nextViewport }).render(),
    ]);
    if (currentSession !== session) return;
    viewport = nextViewport;
    ui['pdf-page'].textContent = `${labels?.[pageIndex] ?? pageIndex + 1} / ${pdf.numPages}`;
    renderHighlights(focus);
  }

  ui['pdf-prev'].addEventListener('click', () => perform(() => renderPage(pageIndex - 1)));
  ui['pdf-next'].addEventListener('click', () => perform(() => renderPage(pageIndex + 1)));
  ui['pdf-mark'].addEventListener('click', () => perform(async () => {
    const draft = { ...selected, note: ui['pdf-note'].value.trim() };
    const highlight = await api.highlightPDF(source, draft);
    highlights.push(highlight);
    ui['pdf-note'].value = '';
    selected = null;
    document.getSelection()?.removeAllRanges();
    renderHighlights(highlight.id);
    ui['pdf-status'].textContent = 'Highlight saved';
  }));
  ui['pdf-close'].addEventListener('click', () => ui['pdf-dialog'].close());
  ui['pdf-dialog'].addEventListener('close', () => {
    session++;
    task?.destroy().catch(() => {});
    task = pdf = viewport = selected = null;
  });

  return function open(id, page = 1, focus) {
    return perform(async () => {
      source = id;
      const currentSession = ++session;
      ui['pdf-title'].textContent = id.split('/').at(-1);
      ui['pdf-status'].textContent = 'Opening PDF…';
      ui['pdf-sheet'].replaceChildren();
      ui['pdf-highlights'].replaceChildren();
      ui['pdf-page'].textContent = '';
      ui['pdf-note'].value = '';
      ui['pdf-dialog'].showModal();
      const { data, highlights: saved } = await api.openPDF(id);
      if (currentSession !== session) return;
      highlights = [...saved];
      worker ??= new PDFWorker();
      task = getDocument({
        worker,
        data: new Uint8Array(data),
        cMapUrl: new URL('cmaps/', assets).href, cMapPacked: true,
        standardFontDataUrl: new URL('standard_fonts/', assets).href,
        wasmUrl: new URL('wasm/', assets).href,
      });
      const doc = await task.promise;
      if (currentSession !== session) return;
      pdf = doc;
      labels = await doc.getPageLabels();
      await renderPage(page - 1, focus);
      if (currentSession === session) ui['pdf-status'].textContent = '';
    });
  };
}
