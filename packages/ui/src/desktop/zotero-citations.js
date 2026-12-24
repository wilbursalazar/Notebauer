const header = /^\uFEFF?---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
const definition = /^\[\^([^\]\s]+)\]:[ \t]*(.*)$/;
const sourceLine = /^(?:\[\d+\][ \t]*)?Source:[ \t]*(.+)$/i;
const zoteroLink = /(?<!!)\[((?:\\.|[^\]\\\n])*)\]\((zotero:\/\/[^)\s]+)\)/gi;

export function cardMarkdown(raw) {
  const text = raw.replace(/\r\n?/g, '\n');
  const metadata = header.exec(text)?.[0] ?? '';
  const lines = text.slice(metadata.length).split('\n');
  const definitions = new Map();
  const definitionLines = new Set();
  const sourceLines = new Map();
  const sources = [];
  let fence = '';
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (mark) {
      if (!fence) fence = mark[1];
      else if (mark[1].startsWith(fence) && !mark[2].trim()) fence = '';
      continue;
    }
    if (fence) continue;
    const note = definition.exec(line);
    if (note) {
      const parts = [note[2].trim()];
      definitionLines.add(index);
      while (/^(?: {4}|\t)[ \t]*\S/.test(lines[index + 1] ?? '')) {
        definitionLines.add(++index);
        parts.push(lines[index]);
      }
      const body = parts.join('\n');
      if (!definitions.has(note[1])) {
        definitions.set(note[1], body);
        sources.push({ label: note[1], body });
      }
    } else {
      const source = sourceLine.exec(line);
      if (source) {
        sources.push({ label: null, body: source[1].trim() });
        sourceLines.set(index, source[1].trim());
      }
    }
  }
  return { metadata, lines, definitions, definitionLines, sourceLines, sources };
}

function destination(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'zotero:' || !['select', 'open-pdf', 'open'].includes(url.hostname) ||
        url.username || url.password || url.port) return null;
    const item = /^\/(?:library|groups\/(\d+))\/items\/([a-z0-9]+)$/i.exec(url.pathname);
    return item && { action: url.hostname === 'open' ? 'open-pdf' : url.hostname, library: item[1] ?? 'personal', key: item[2],
      page: url.searchParams.get('page') ?? '' };
  } catch { return null; }
}

// The item and its attachment have different Zotero keys. Keep the saved URI, including its
// locator or annotation, instead of reconstructing it from the item key.
function linkedSources(body, label) {
  const visible = body.replace(/(`+)([^\n]*?)\1/g, value => ' '.repeat(value.length));
  const links = [...visible.matchAll(zoteroLink)].map(match => ({ match, item: destination(match[2]) }))
    .filter(link => link.item);
  const items = links.filter(link => link.item.action === 'select');
  if (!items.length) return links.map(({ item, match }) => ({
    ...item, title: match[1], label, text: links.length === 1 ? body : match[0],
  }));
  return items.map(({ item, match }, index) => {
    const next = items[index + 1]?.match.index ?? body.length;
    const end = match.index + match[0].length;
    const pdf = links.find(link => link.item.action === 'open-pdf' && link.item.library === item.library &&
      link.match.index >= end && link.match.index < next);
    const page = pdf?.match[1] ?? body.slice(end, next).trim().replace(/^[,; ]+|[.;) ]+$/g, '');
    const text = items.length === 1 ? body
      : body.slice(match.index, next).trim().replace(/\s*(?:;|,|and)\s*$/i, '');
    return { ...item, attachment: pdf?.item.key, page, title: match[1], label, text };
  });
}

const linkLabel = text => text.replace(/[\r\n]+/g, ' ').replace(/[\[\]]/g, '\\$&');

export function zoteroMarkdown(html) {
  const marks = { i: '*', em: '*', b: '**', strong: '**' };
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return (html ?? '').replace(/<(\/)?\s*([a-z][\w-]*)\b[^>]*>/gi, (_, close, tag) =>
    marks[tag.toLowerCase()] ?? (close && ['div', 'li', 'p'].includes(tag.toLowerCase()) ? ' ' : ''))
    .replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (entity, name) => {
      if (!name.startsWith('#')) return entities[name] ?? entity;
      const hex = name[1].toLowerCase() === 'x';
      const value = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : entity;
    }).replace(/\s+/g, ' ').trim();
}

export function formatZoteroCitation({ library, key, title, citation, attachment }, locator = '', pdfPage = '') {
  const path = library === 'personal' ? 'library' : `groups/${library}`;
  const page = locator.trim().replace(/[\r\n]+/g, ' ');
  const text = (zoteroMarkdown(citation) || title || `Zotero item ${key}`).trim().replace(/\.$/, '');
  const parenthetical = text.startsWith('(') && text.endsWith(')');
  const label = parenthetical ? text.slice(1, -1) : text;
  const item = `[${linkLabel(label)}](zotero://select/${path}/items/${key})`;
  const firstPage = pdfPage.trim() || /^(?:pp?\.\s*)?(\d+)(?:\s*[-–—]\s*\d+)?$/i.exec(page)?.[1];
  const location = attachment && /^[1-9]\d*$/.test(firstPage ?? '')
    ? `[${linkLabel(page)}](zotero://open-pdf/${path}/items/${attachment}?page=${firstPage})`
    : linkLabel(page);
  const notes = page ? `${item}, ${location}` : item;
  return parenthetical ? `(${notes}).` : `${notes}.`;
}

function legacyCitation(metadata, sources) {
  const fields = new Map();
  for (const line of metadata.split('\n')) {
    const match = /^(zotero(?:-library|-pdf|-cite)?):[ \t]*(.+)$/.exec(line);
    if (!match) continue;
    const value = match[2].trim();
    if (value.startsWith('"')) {
      try { fields.set(match[1], JSON.parse(value)); } catch { continue; }
    } else fields.set(match[1], value.replace(/^'(.*)'$/, '$1'));
  }
  const key = fields.get('zotero');
  const library = fields.get('zotero-library') || 'personal';
  if (typeof key !== 'string' || !/^[a-z0-9]+$/i.test(key) ||
      typeof library !== 'string' || (library !== 'personal' && !/^\d+$/.test(library))) return null;
  const title = typeof fields.get('zotero-cite') === 'string' ? fields.get('zotero-cite') : `Zotero item ${key}`;
  const pdf = fields.get('zotero-pdf');
  const attachment = typeof pdf === 'string' && /^[a-z0-9]+$/i.test(pdf) ? pdf : null;
  const line = sources.findLast(source => source.label === null)?.body;
  const base = title.trim().replace(/[.)]+$/, '');
  const page = base && line?.startsWith(base) ? line.slice(base.length).replace(/^[,; ]+|[.) ]+$/g, '') : '';
  return { action: 'select', library, key, title, page, label: null,
    text: formatZoteroCitation({ library, key, title, attachment }, page) };
}

export function researchCitations(raw) {
  const { metadata, definitions, sources } = cardMarkdown(raw);
  const linked = sources.flatMap(({ body, label }) => linkedSources(body, label));
  const legacy = legacyCitation(metadata, sources);
  if (legacy && !linked.some(item => item.library === legacy.library && item.key === legacy.key)) linked.push(legacy);
  const unique = [...new Map(linked.map(item => [item.text, item])).values()];
  if (unique.length) return unique;
  const fallback = definitions.values().next().value ?? sources.find(source => source.label === null)?.body;
  return fallback ? [{ text: fallback }] : [];
}

// A change detector for generated text. Never refresh legacy or hand-edited sections in the background.
function bibliographyStamp(body) {
  let hash = 0;
  for (let i = 0; i < body.length; i++) hash = (Math.imul(31, hash) + body.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

export function autoBibliography(text) {
  const block = /<!-- notebauer-zotero-bibliography -->\n<!-- nb-auto:(\w+) -->\n([\s\S]*?)\n<!-- \/notebauer-zotero-bibliography -->/.exec(text);
  return Boolean(block && block.index === text.indexOf('<!-- notebauer-zotero-bibliography -->') &&
    bibliographyStamp(block[2]) === block[1]);
}

export function bibliographyEdit(text, entries, manual) {
  const open = '<!-- notebauer-zotero-bibliography -->';
  const close = '<!-- /notebauer-zotero-bibliography -->';
  const start = text.indexOf(open);
  const end = start === -1 ? -1 : text.indexOf(close, start + open.length);
  if (start !== -1 && end === -1) throw new Error('The Zotero bibliography marker is incomplete.');
  const refs = entries.map(({ key, library, bib }) => {
    const path = library === 'personal' ? 'library' : `groups/${library}`;
    return `[${linkLabel(zoteroMarkdown(bib))}](zotero://select/${path}/items/${key})`;
  }).concat(manual ?? []).sort((a, b) => a.replace(/^\[/, '').localeCompare(b.replace(/^\[/, '')));
  const body = '# Bibliography\n\n' + refs.join('\n\n');
  const stamp = manual ? '<!-- nb-auto:' + bibliographyStamp(body) + ' -->\n' : '';
  const block = open + '\n' + stamp + body + '\n' + close;
  if (end !== -1) return { from: start, to: end + close.length, insert: block };
  const notes = /(?:^|\n)(\[\^[^\]\s]+\]:[^\n]*(?:\n(?: {4}|\t)[^\n]*)*(?:\n\[\^[^\]\s]+\]:[^\n]*(?:\n(?: {4}|\t)[^\n]*)*)*\s*)$/.exec(text);
  const from = notes ? text.length - notes[1].length : text.length;
  const gap = '\n'.repeat(Math.max(0, 2 - (/\n*$/.exec(text.slice(0, from))[0].length)));
  return { from, to: from, insert: `${gap}${block}\n${notes ? '\n' : ''}` };
}
