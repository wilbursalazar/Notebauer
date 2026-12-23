// Pinch to zoom in the Reader: what the fingers' distance means, and where the page must then be scrolled to.
export const WIDEST = 400;

/** The zoom after pinching a page `ratio` times larger. `scale` is what it is drawn at, `fit` at Fit Width; never smaller than that. */
export function pinchedZoom(scale, ratio, fit) {
  const wanted = Math.min(WIDEST / 75, scale * ratio);
  return wanted <= fit * 1.02 ? 'width' : String(Math.round(wanted * 75 * 10) / 10);
}

/** Keeps the point under the fingers under them: `at` is its place on the sheet (0–1), `finger` its place in the view. */
export function scrollFor(sheet, at, finger) {
  return { left: Math.max(0, sheet.left + at.x * sheet.width - finger.x), top: Math.max(0, sheet.top + at.y * sheet.height - finger.y) };
}

/** The word of `text` at `offset`: [start, end], or null on a space. "neighbour's" and "slip-box" are one word; quotes and stops aren't in it. */
export function wordAt(text, offset) {
  const word = /[\p{L}\p{N}\p{M}]+(?:['’\-‐‑][\p{L}\p{N}\p{M}]+)*/gu;
  for (const match of text.matchAll(word)) if (offset >= match.index && offset <= match.index + match[0].length) return [match.index, match.index + match[0].length];
  return null;
}
