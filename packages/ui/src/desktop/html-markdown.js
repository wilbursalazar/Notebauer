// HTML sent to notebauer (Finder ▸ Send to notebauer) becomes a Markdown card: headings, paragraphs,
// emphasis, links, lists, quotes, code and images, the page's title as the card's title. Scripts,
// styles, navigation and forms are dropped. Works on any DOM-like tree (DOMParser in the app).

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'NAV', 'FOOTER', 'FORM', 'BUTTON', 'SELECT', 'SVG', 'CANVAS', 'HEAD']);
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'ASIDE', 'FIGURE', 'FIGCAPTION', 'TABLE', 'TR', 'DL', 'DT', 'DD', 'ADDRESS']);
const squash = text => text.replace(/[ \t\r\n ]+/g, ' ');
const escapeInline = text => text.replace(/([\\`*_[\]])/g, '\\$1');

function inline(node) {
  let out = '';
  for (const child of node.childNodes ?? []) {
    if (child.nodeType === 3) { out += escapeInline(squash(child.textContent ?? '')); continue; }
    if (child.nodeType !== 1) continue;
    const tag = child.nodeName.toUpperCase();
    if (SKIP.has(tag)) continue;
    const inner = () => inline(child);
    if (tag === 'BR') out += '  \n';
    else if (tag === 'STRONG' || tag === 'B') out += wrap(inner(), '**');
    else if (tag === 'EM' || tag === 'I') out += wrap(inner(), '*');
    else if (tag === 'DEL' || tag === 'S') out += wrap(inner(), '~~');
    else if (tag === 'MARK') out += wrap(inner(), '==');
    else if (tag === 'CODE') out += '`' + (child.textContent ?? '').replace(/`/g, '\\`') + '`';
    else if (tag === 'A') {
      const href = child.getAttribute?.('href') ?? '';
      const text = inner().trim();
      out += /^(https?:|mailto:)/i.test(href) && text ? `[${text}](${href.replace(/\s/g, '%20')})` : text;
    } else if (tag === 'IMG') {
      const src = child.getAttribute?.('src') ?? '';
      if (/^https?:/i.test(src)) out += `![${squash(child.getAttribute?.('alt') ?? '').trim()}](${src})`;
    } else out += inner();
  }
  return out;
}

const wrap = (text, mark) => {
  const trimmed = text.trim();
  if (!trimmed) return text;
  const lead = text.match(/^\s*/)[0], tail = text.match(/\s*$/)[0];
  return `${lead}${mark}${trimmed}${mark}${tail}`;
};

function blocks(node, out, depth = 0) {
  let line = '';
  const flush = () => { const text = line.replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').trim(); if (text) out.push(text); line = ''; };
  for (const child of node.childNodes ?? []) {
    if (child.nodeType === 3) { line += escapeInline(squash(child.textContent ?? '')); continue; }
    if (child.nodeType !== 1) continue;
    const tag = child.nodeName.toUpperCase();
    if (SKIP.has(tag)) continue;
    const heading = /^H([1-6])$/.exec(tag);
    if (heading) { flush(); const text = inline(child).trim(); if (text) out.push(`${'#'.repeat(Number(heading[1]))} ${text}`); }
    else if (tag === 'UL' || tag === 'OL') { flush(); list(child, out, depth, tag === 'OL'); }
    else if (tag === 'BLOCKQUOTE') {
      flush();
      const inner = []; blocks(child, inner, depth);
      if (inner.length) out.push(inner.join('\n\n').split('\n').map(text => text ? `> ${text}` : '>').join('\n'));
    } else if (tag === 'PRE') { flush(); out.push('```\n' + (child.textContent ?? '').replace(/\n+$/, '') + '\n```'); }
    else if (tag === 'HR') { flush(); out.push('---'); }
    else if (BLOCK.has(tag) || tag === 'BODY' || tag === 'HTML' || tag === 'LI') { flush(); blocks(child, out, depth); }
    else line += inline({ childNodes: [child] });
  }
  flush();
}

function list(node, out, depth, ordered) {
  let number = 1;
  const lines = [];
  for (const item of node.childNodes ?? []) {
    if (item.nodeType !== 1 || item.nodeName.toUpperCase() !== 'LI') continue;
    const nested = [];
    const own = { childNodes: [...(item.childNodes ?? [])].filter(child => {
      const tag = child.nodeType === 1 ? child.nodeName.toUpperCase() : '';
      if (tag === 'UL' || tag === 'OL') { list(child, nested, depth + 1, tag === 'OL'); return false; }
      return true;
    }) };
    const parts = []; blocks(own, parts, depth);
    const marker = ordered ? `${number++}.` : '-';
    lines.push(`${'  '.repeat(depth)}${marker} ${parts.join(' ').trim()}`, ...nested);
  }
  if (lines.length) out.push(lines.join('\n'));
}

/** { title, markdown } from a parsed HTML document (title from <title>, else the first heading). */
export function htmlToMarkdown(document) {
  const body = document.body ?? document.documentElement ?? document;
  const out = [];
  blocks(body, out);
  const titleText = squash(document.title ?? document.querySelector?.('title')?.textContent ?? '').trim();
  const firstHeading = out.find(text => /^#{1,6} /.test(text));
  const title = titleText || (firstHeading ? firstHeading.replace(/^#+ /, '').replace(/\\(.)/g, '$1') : '');
  // The title becomes the card's heading unless the page already starts with it.
  if (title && !(out[0] && /^# /.test(out[0]) && out[0].slice(2).replace(/\\(.)/g, '$1') === title)) out.unshift(`# ${escapeInline(title)}`);
  return { title, markdown: out.join('\n\n') + '\n' };
}
