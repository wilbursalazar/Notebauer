import { getDocument, GlobalWorkerOptions, PDFWorker } from './node_modules/pdfjs-dist/build/pdf.min.mjs';
import { previewLinkButtons } from './preview-links.mjs';

let worker;

async function startBundledWorker(url) {
  // Use the app's local scheme directly. PDF.js otherwise wraps custom schemes in a blob URL.
  const port = new Worker(url, { type: 'module' });
  await new Promise((resolve, reject) => {
    port.addEventListener('message', resolve, { once: true });
    port.addEventListener('error', event => {
      port.terminate();
      reject(new Error(event.message || 'Could not start the PDF viewer.'));
    }, { once: true });
  });
  return new PDFWorker({ port });
}

export async function preparePreview(data, stage, { fitWidth, zoom, anchor, onError, onFollow }, bundled) {
  const assets = bundled?.assets ?? new URL(/* @vite-ignore */ './node_modules/pdfjs-dist/', import.meta.url);
  GlobalWorkerOptions.workerSrc = new URL('build/pdf.worker.min.mjs', assets).href;
  worker ??= bundled ? startBundledWorker(bundled.worker).catch(error => { worker = undefined; throw error; }) : Promise.resolve(new PDFWorker());
  const state = getDocument({
    worker: await worker, data: new Uint8Array(data),
    cMapUrl: new URL('cmaps/', assets).href, cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
    wasmUrl: new URL('wasm/', assets).href,
  });
  let disposed = false;
  let observer;
  let drawing = false;
  let currentTask;
  let currentSlot;
  const mounted = new Set();
  const wanted = new Set();

  function release(slot) {
    const canvas = slot.firstElementChild;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
      slot.replaceChildren();
    }
    mounted.delete(slot);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    currentTask?.cancel();
    for (const slot of mounted) release(slot);
    void state.destroy().catch(() => {});
  }

  try {
    const doc = await state.promise;
    const first = await doc.getPage(1);
    const base = first.getViewport({ scale: 1 });
    const style = getComputedStyle(stage);
    const horizontal = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const vertical = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const gap = parseFloat(style.rowGap);
    const availableWidth = Math.max(1, stage.clientWidth - horizontal);
    const availableHeight = Math.max(1, stage.clientHeight - vertical);
    const fit = !fitWidth && doc.numPages === 1 ? Math.min(availableWidth, availableHeight * base.width / base.height) : availableWidth;
    const width = fit * zoom;
    const height = width * base.height / base.width;
    const ratio = window.devicePixelRatio || 1;
    const slots = Array.from({ length: doc.numPages }, (_, index) => {
      const slot = document.createElement('div');
      slot.className = 'print-preview-sheet';
      slot.dataset.page = String(index + 1);
      slot.style.width = `${width}px`;
      slot.style.height = `${height}px`;
      return slot;
    });

    async function draw(slot) {
      const number = Number(slot.dataset.page);
      const page = number === 1 ? first : await doc.getPage(number);
      if (disposed || !wanted.has(slot)) { page.cleanup(); return; }
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / size.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width * ratio);
      canvas.height = Math.ceil(viewport.height * ratio);
      canvas.setAttribute('aria-label', `Page ${number} of ${doc.numPages}`);
      currentTask = page.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      try {
        const [annotations] = await Promise.all([page.getAnnotations().catch(() => []), currentTask.promise]);
        if (!disposed && wanted.has(slot)) {
          slot.append(canvas, ...previewLinkButtons(annotations, viewport, onFollow));
          mounted.add(slot);
        }
      } finally {
        currentTask = null;
        page.cleanup();
        if (!canvas.parentNode) { canvas.width = 0; canvas.height = 0; }
      }
    }

    async function drawNearby() {
      if (disposed || drawing) return;
      drawing = true;
      try {
        while (!disposed) {
          const center = stage.scrollTop + stage.clientHeight / 2;
          const next = [...wanted].filter(slot => !mounted.has(slot)).sort((a, b) => Math.abs(a.offsetTop + height / 2 - center) - Math.abs(b.offsetTop + height / 2 - center))[0];
          if (!next) break;
          currentSlot = next;
          try { await draw(next); } catch (error) {
            if (!disposed && wanted.has(next) && error.name !== 'RenderingCancelledException') {
              wanted.delete(next);
              onError(error);
            }
          }
          currentSlot = null;
        }
      } finally { drawing = false; }
    }

    const focus = anchor ? anchor.page - 1 : stage.scrollTop ? Math.floor((stage.scrollTop + stage.clientHeight / 2) / (height + gap)) : 0;
    const initial = slots[Math.min(slots.length - 1, focus)];
    wanted.add(initial);
    await draw(initial);

    return {
      count: doc.numPages,
      dispose,
      mount() {
        const scrollTop = stage.scrollTop;
        const scrollLeft = stage.scrollLeft;
        stage.replaceChildren(...slots);
        stage.scrollTo(scrollLeft, scrollTop);
        const anchored = anchor && slots[anchor.page - 1];
        if (anchored) {
          const sheet = anchored.getBoundingClientRect();
          const viewport = stage.getBoundingClientRect();
          stage.scrollTo(stage.scrollLeft + sheet.left - viewport.left + sheet.width * anchor.fx - anchor.x,
            stage.scrollTop + sheet.top - viewport.top + sheet.height * anchor.fy - anchor.y);
        }
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (entry.isIntersecting) wanted.add(entry.target);
            else {
              wanted.delete(entry.target);
              if (entry.target === currentSlot) currentTask?.cancel();
              release(entry.target);
            }
          }
          void drawNearby();
        }, { root: stage, rootMargin: '175px 0px' });
        for (const slot of slots) observer.observe(slot);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
