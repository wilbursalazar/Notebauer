// Images in cards: find each one in the vault the way typeset_images.rs does, and stage it into the
// typesetting job. Images resolve relative to the card's folder and must stay inside the vault.
// Black-only output turns raster images gray with Swift's D50 luminance; decoding and encoding the
// pixels belongs to the platform (Grayscaler).
import { checkPath, type FileSystem } from './fs.ts';
import { prepare } from './typeset.ts';

export const IMAGE_FORMATS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);

/** Decodes an image, maps each pixel through grayPixel, and encodes a PNG; null when it can't. */
export type Grayscaler = (data: Uint8Array, format: string) => Promise<Uint8Array | null>;

/** The vault path an image link points to, or null when it is remote, missing a name, or outside the vault. */
export function locateAsset(cardId: string, location: string, vaultLocation: string): string | null {
  const raw = location.startsWith('<') && location.endsWith('>') ? location.slice(1, -1) : location;
  let parts: string[];
  if (raw.startsWith('file:')) {
    let absolute: string;
    try { absolute = decodeURIComponent(new URL(raw).pathname); } catch { return null; }
    const root = vaultLocation.replace(/\/+$/, '');
    if (!absolute.startsWith(`${root}/`)) return null;
    parts = absolute.slice(root.length + 1).split('/');
  } else {
    let decoded: string;
    try { decoded = decodeURIComponent(raw); } catch { decoded = raw; }
    if (decoded.includes('://') || decoded.startsWith('/')) return null;
    parts = [...cardId.split('/').slice(0, -1), ...decoded.split('/')];
  }
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!resolved.length) return null; resolved.pop(); } else resolved.push(part);
  }
  const path = resolved.join('/');
  try { return checkPath(path, 'outside'); } catch { return null; }
}

const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const CHANNEL = Array.from({ length: 256 }, (_, i) => linear(i / 255));
const CUTOFF = Array.from({ length: 255 }, (_, i) => linear((i + 0.5) / 255));

/** One sRGB pixel as gray: D50 luminance in linear light, quantized, composited over white. */
export function grayPixel(r: number, g: number, b: number, alpha: number): number {
  const luminance = 0.2225 * CHANNEL[r] + 0.7169 * CHANNEL[g] + 0.0606 * CHANNEL[b];
  let gray = 0;
  while (gray < 255 && CUTOFF[gray] <= luminance) gray++;
  return Math.floor((gray * alpha + 255 * (255 - alpha) + 127) / 255);
}

export interface StagedImages {
  /** Per card, the job filename each image location was staged as. */
  names: Array<Map<string, string>>;
  binary: Record<string, Uint8Array>;
}

/** Reads every image the cards show and stages it as image-<card>-<n>.<format>. */
export async function stageImages(fs: FileSystem, cards: Array<{ id: string; text: string }>, color: boolean,
  gray?: Grayscaler): Promise<StagedImages> {
  const staged: StagedImages = { names: [], binary: {} };
  for (const [index, card] of cards.entries()) {
    const names = new Map<string, string>();
    staged.names.push(names);
    const locations: string[] = [];
    prepare(card.text, card.id, false, [], location => { locations.push(location); return null; });
    for (const location of locations) {
      if (names.has(location)) continue;
      const path = locateAsset(card.id, location, fs.location);
      const format = path?.split('.').pop()?.toLowerCase() ?? '';
      if (!path || !path.includes('.') || !IMAGE_FORMATS.has(format)) continue;
      let data: Uint8Array;
      try {
        if ((await fs.stat(path))?.kind !== 'file') continue;
        data = await fs.readBytes(path);
      } catch { continue; }
      const name = `image-${index}-${names.size}`;
      if (!color && format !== 'svg') {
        const converted = gray ? await gray(data, format).catch(() => null) : null;
        if (!converted) continue;
        names.set(location, `${name}.png`);
        staged.binary[`${name}.png`] = converted;
      } else {
        names.set(location, `${name}.${format}`);
        staged.binary[`${name}.${format}`] = data;
      }
    }
  }
  return staged;
}
