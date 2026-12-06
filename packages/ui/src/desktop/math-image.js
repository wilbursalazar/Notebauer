// Equations for the editor's math blocks, drawn by the same Typst engine that prints the card,
// so LaTeX and Typst math look as they will on paper. Each is typeset alone on a transparent page
// and turned into an image the editor uses as a mask (it takes the theme's ink colour).
import { invoke } from './backend.js';
import { loadPdfLibrary } from './preview.jsx';

const SCALE = 3; // pixels per point: sharp on Retina at the editor's sizes

export async function mathImage(markdown) {
  const [data, { getDocument, worker }] = await Promise.all([invoke('math_pdf', { text: markdown, fontSize: 16 }), loadPdfLibrary()]);
  const task = getDocument({ worker, data: new Uint8Array(data), disableFontFace: true });
  try {
    const document = await task.promise;
    const page = await document.getPage(1);
    const viewport = page.getViewport({ scale: SCALE });
    const canvas = window.document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgba(0,0,0,0)' }).promise;
    return { url: canvas.toDataURL('image/png'), width: viewport.width / SCALE, height: viewport.height / SCALE };
  } finally {
    void task.destroy();
  }
}

/** A blob URL for an image the card links to, or null when it can't be found (cached per card). */
const images = new Map();
export function imageUrl(cardId, location) {
  const key = `${cardId}\u0000${location}`;
  if (!images.has(key)) {
    images.set(key, invoke('image_data', { id: cardId ?? '', location }).then(found =>
      found ? URL.createObjectURL(new Blob([found.bytes], { type: found.type })) : null).catch(() => null));
    if (images.size > 200) {
      const [oldest, url] = images.entries().next().value;
      images.delete(oldest);
      void url.then(value => value && URL.revokeObjectURL(value));
    }
  }
  return images.get(key);
}
