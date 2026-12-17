export function pageText(items) {
  return items.map(item => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('');
}

export function findPassages(text, query) {
  if (!query.trim()) return [];
  const words = query.trim().split(/\s+/).map(word => RegExp.escape(word));
  return Array.from(text.matchAll(new RegExp(words.join('\\s+'), 'giu')), m => [m.index, m.index + m[0].length]);
}

export async function resolveChapter(pdf, dest) {
  const target = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
  if (!target || target[0] == null) return null;
  const index = Number.isInteger(target[0]) ? target[0] : await pdf.getPageIndex(target[0]);
  return index >= 0 && index < pdf.numPages ? index + 1 : null;
}

// Build ranges without rewriting the spans that PDF.js uses for text selection.
export function markPassages(layer, query, index) {
  const runs = [];
  let text = '';
  for (const element of layer.querySelectorAll('span:not(.markedContent), br')) {
    if (element.tagName === 'BR') { text += '\n'; continue; }
    const node = element.firstChild;
    if (node?.nodeType !== Node.TEXT_NODE) continue;
    runs.push({ node, start: text.length, end: text.length + node.length });
    text += node.data;
  }
  const ranges = [];
  let run = 0;
  for (const [start, end] of findPassages(text, query)) {
    while (runs[run]?.end <= start) run++;
    if (!runs[run]) break;
    const range = new Range();
    range.setStart(runs[run].node, start - runs[run].start);
    while (runs[run]?.end < end) run++;
    if (!runs[run]) break;
    range.setEnd(runs[run].node, end - runs[run].start);
    ranges.push(range);
  }
  const active = ranges[index];
  CSS.highlights.set('pdf-result', new Highlight(...ranges));
  if (active) {
    CSS.highlights.set('pdf-current', new Highlight(active));
    const surface = layer.closest('.reader-stage');
    const rect = active.getBoundingClientRect(), bounds = surface.getBoundingClientRect();
    surface.scrollBy(rect.left - bounds.left - bounds.width / 3, rect.top - bounds.top - bounds.height / 3);
  }
  return () => {
    CSS.highlights.delete('pdf-result');
    CSS.highlights.delete('pdf-current');
  };
}
