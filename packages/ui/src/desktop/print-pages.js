// Turns a typeset PDF into page images for the system print dialog. The WASM typesetter makes
// PDFs only, so pages are rasterized at print resolution: 600 dpi for cards, 300 for documents.
import { loadPdfLibrary } from './preview.jsx';

export async function pageImages(pdf, dpi) {
  const { getDocument, worker } = await loadPdfLibrary();
  const task = getDocument({ worker, data: new Uint8Array(pdf) });
  try {
    const document = await task.promise;
    const pages = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = new OffscreenCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, viewport, background: '#fff' }).promise;
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const size = page.getViewport({ scale: 1 });
      pages.push({ data: new Uint8Array(await blob.arrayBuffer()), width: size.width / 72, height: size.height / 72 });
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
