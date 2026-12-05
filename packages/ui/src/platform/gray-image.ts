// Grayscaler for the web platforms (Electron renderer and mobile WebViews): decode with the
// browser, convert each pixel with core's grayPixel, encode a PNG.
import { grayPixel, type Grayscaler } from '@notebauer/core/assets.ts';

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

export const canvasGrayscaler: Grayscaler = async (data, format) => {
  const bitmap = await createImageBitmap(new Blob([data as BlobPart], { type: TYPES[format] ?? 'application/octet-stream' }));
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, bitmap.width, bitmap.height, { colorSpace: 'srgb' });
    const pixels = image.data;
    for (let index = 0; index < pixels.length; index += 4) {
      const gray = grayPixel(pixels[index], pixels[index + 1], pixels[index + 2], pixels[index + 3]);
      pixels[index] = pixels[index + 1] = pixels[index + 2] = gray;
      pixels[index + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  } finally {
    bitmap.close();
  }
};
