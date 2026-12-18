// Printing a mind map: the map drawn as a plain vector SVG (dark ink on white paper, each card's
// colour as a thin bar), then laid on a page by Typst so it prints sharp at any size.

const COLORS = { red: '#ff3b30', orange: '#ff9500', yellow: '#ffcc00', green: '#34c759', blue: '#007aff', purple: '#af52de' };
const PAD = 24;
const escape = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Splits text into lines no wider than `width`, at most `max` lines (the last ends in … when cut). */
export function wrapLines(text, width, measure, max = Infinity) {
  const lines = [];
  for (const paragraph of String(text ?? '').split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (!line || measure(next) <= width) { line = next; continue; }
      lines.push(line);
      line = word;
    }
    lines.push(line);
  }
  while (lines.length > 1 && !lines.at(-1)) lines.pop();
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  let last = kept[max - 1];
  while (last.includes(' ') && measure(`${last}…`) > width) last = last.slice(0, last.lastIndexOf(' '));
  while (last && measure(`${last}…`) > width) last = last.slice(0, -1);
  kept[max - 1] = `${last.trimEnd()}…`;
  return kept;
}

/**
 * The map as SVG. nodes: [{ kind: 'card'|'idea', x, y, w, h, title?, text?, color? }];
 * links: [{ x1, y1, x2, y2, label? }]. measure(text, font) gives a width in px.
 */
export function mapPrintSvg({ nodes, links, measure }) {
  if (!nodes.length) return null;
  const bounds = [...nodes, ...links.flatMap(l => (l.controls ?? []).map(([x,y]) => ({ x,y,w:0,h:0 })))];
  const left = Math.min(...bounds.map(n => n.x)) - PAD, top = Math.min(...bounds.map(n => n.y)) - PAD;
  const right = Math.max(...bounds.map(n => n.x + n.w)) + PAD, bottom = Math.max(...bounds.map(n => n.y + n.h)) + PAD;
  const width = Math.round(right - left), height = Math.round(bottom - top);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${Math.round(left)} ${Math.round(top)} ${width} ${height}" font-family="Helvetica, Arial, sans-serif">`];
  for (const link of links) {
    if (link.d) {
      out.push(`<path d="${escape(link.d)}" fill="none" stroke="#55535c" stroke-width="1.6" stroke-linecap="round"${link.dotted ? ' stroke-dasharray="1 5"' : ''}/>`);
      if (link.arrowPath) out.push(`<path d="${escape(link.arrowPath)}" fill="#55535c"/>`);
    } else out.push(`<line x1="${link.x1}" y1="${link.y1}" x2="${link.x2}" y2="${link.y2}" stroke="#55535c" stroke-width="1.5"/>`);
  }
  for (const link of links) {
    if (!link.label) continue;
    const label = wrapLines(link.label, 160, text => measure(text, 11), 1)[0];
    const w = measure(label, 11) + 12, [x,y] = link.center ?? [(link.x1 + link.x2) / 2, (link.y1 + link.y2) / 2];
    out.push(`<rect x="${x - w / 2}" y="${y - 9}" width="${w}" height="18" rx="9" fill="#ffffff" stroke="#9a98a2" stroke-width="0.75"/>`,
      `<text x="${x}" y="${y + 4}" font-size="11" fill="#33313a" text-anchor="middle">${escape(label)}</text>`);
  }
  for (const node of nodes) {
    const card = node.kind === 'card';
    out.push(`<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="${card ? 8 : 18}" fill="${card ? '#ffffff' : '#f4f3f6'}" stroke="#4a4852" stroke-width="${card ? 1 : 0.75}"/>`);
    const color = COLORS[node.color];
    if (color) out.push(`<rect x="${node.x + 8}" y="${node.y + 3}" width="${node.w - 16}" height="2.5" rx="1.2" fill="${color}"/>`);
    const inner = node.w - 24;
    let y = node.y + 22;
    const room = Math.max(1, Math.floor((node.h - 16) / 16));
    if (card) {
      const title = wrapLines(node.title || 'Untitled', inner, text => measure(text, 13, 600), 2);
      for (const line of title) { out.push(`<text x="${node.x + 12}" y="${y}" font-size="13" font-weight="600" fill="#1d1c22">${escape(line)}</text>`); y += 17; }
      const rest = Math.max(0, room - title.length);
      if (node.text && rest) {
        y += 2;
        for (const line of wrapLines(node.text, inner, text => measure(text, 11), rest)) {
          out.push(`<text x="${node.x + 12}" y="${y}" font-size="11" fill="#55535c">${escape(line)}</text>`); y += 15;
        }
      }
    } else {
      const lines = wrapLines(node.text, inner, text => measure(text, 13), room);
      y = node.y + node.h / 2 - (lines.length - 1) * 8.5 + 4.5;
      for (const line of lines) { out.push(`<text x="${node.x + node.w / 2}" y="${y}" font-size="13" fill="#1d1c22" text-anchor="middle">${escape(line)}</text>`); y += 17; }
    }
  }
  out.push('</svg>');
  return { svg: out.join('\n'), width, height };
}

/** The Typst page for a printed map: the map's name, then the map scaled to fit, turned to suit its shape. */
export function mapPrintJob({ svg, width, height }, name, paper) {
  const [short, long] = [Math.min(...paper), Math.max(...paper)];
  const landscape = width > height;
  const quote = text => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const main = [
    `#set page(width: ${landscape ? long : short}pt, height: ${landscape ? short : long}pt, margin: 36pt)`,
    '#set text(font: ("Helvetica", "Arial", "Libertinus Serif"), size: 10pt)',
    `#text(size: 14pt, weight: "bold")[#${quote(name || 'Map')}]`,
    '#v(6pt)',
    '#block(width: 100%, height: 1fr)[#align(center + horizon)[#image("map.svg", width: 100%, height: 100%, fit: "contain")]]',
  ].join('\n');
  return { files: { 'main.typ': main, 'map.svg': svg }, gray: false };
}
