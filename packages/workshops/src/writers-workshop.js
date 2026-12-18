import { cardMarkdown } from '../../ui/src/desktop/zotero-citations.js';
import { prose } from './prose.js';

export function compare(left, right) {
  return [left, right].map(({ title, text }) => ({ title, text: readingText(text) }));
}

function readingText(raw) {
  return raw.replace(/^﻿?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*\r?\n/, '')
    .replace(/^<!-- (?:\/?notebauer-zotero-bibliography|nb-auto:\w+) -->\r?\n?/gm, '')
    .replace(/<!--nb-(?:target|ref):[\w-]+-->/g, '')
    .replace(/\[\^cite-(\d+)\]/g, '[^$1]');
}

export function compileBook(chapters, front, back) {
  const { pages, problems } = prepareBook(chapters, front, back);
  if (problems.length) throw Error(problems.join('\n'));
  return pages;
}

function assemble(chapters, front, back) {
  // The typesetter starts each input on a fresh page. Keep the original IDs for relative images.
  return [
    ...(front.trim() ? [{ id: 'Front matter.md', text: front }] : []),
    ...chapters.map(({ id, text }, i) => {
      const { lines, definitions } = cardMarkdown(text);
      const body = lines.join('\n');
      const visible = prose(body);
      const scoped = body.replace(/\[\^([^\]\s]+)\]/g, (token, label, pos) =>
        visible[pos] === '[' && definitions.has(label) ? '[^ch' + (i + 1) + '-' + label + ']' : token);
      return { id, text: scoped };
    }),
    ...(back.trim() ? [{ id: 'Back matter.md', text: back }] : []),
  ];
}

export function targets(text, counts = { Chapter: 0, Section: 0, Figure: 0, Table: 0 }) {
  const metadata = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*\r?\n/.exec(text)?.[0] ?? '';
  const lines = prose(text.slice(metadata.length)).split('\n');
  let pos = metadata.length;
  const result = [];
  for (const [i, line] of lines.entries()) {
    const start = pos;
    pos += line.length + 1;
    const kind = /^#\s+\S/.test(line) ? 'Chapter' : /^#{2,6}\s+\S/.test(line) ? 'Section'
      : /^ *!\[.*?\]\(.+?\)/.test(line) ? 'Figure'
      : line.includes('|') && /^ *\|? *:?-+:? *\|/.test(lines[i+1] ?? '') ? 'Table' : null;
    if (!kind || line.trim() === '# Bibliography') continue;
    const heading = kind === 'Chapter' || kind === 'Section';
    const tag = /<!--nb-target:([\w-]+)-->/.exec(heading ? line : lines[i-1] ?? '');
    result.push({ start, anchor: heading ? start + line.replace(/\r$/, '').length : start, heading, id: tag?.[1], label: kind + ' ' + (++counts[kind]),
      title: line.replace(/<!--nb-target:[\w-]+-->/, '').replace(/^#+\s+/, '').replace(/^!\[(.*?)\]\(.+?\)/, '$1').trim().slice(0,100) });
  }
  return result;
}

const references = /((?:Chapter|Section|Figure|Table) \d+|Missing reference)<!--nb-ref:([\w-]+)-->/g;

function indexTargets(items) {
  const index = new Map();
  for (const item of items) {
    if (!item.id) continue;
    if (!index.has(item.id)) index.set(item.id, []);
    index.get(item.id).push(item);
  }
  return index;
}

export function refreshReferences(text) {
  const index = indexTargets(targets(text));
  const changes = [];
  for (const m of prose(text).matchAll(references)) {
    const matches = index.get(m[2]);
    if (matches?.length > 1 || m[2].startsWith('book-')) continue;
    const insert = matches?.[0].label ?? 'Missing reference';
    if (insert !== m[1]) changes.push({ from: m.index, to: m.index + m[1].length, insert });
  }
  return changes;
}

export function prepareBook(chapters, front = '', back = '') {
  const counts = { Chapter: 0, Section: 0, Figure: 0, Table: 0 };
  const problems = [], warnings = [];
  const items = chapters.flatMap(({ id, text }) => targets(text, counts).map(item => ({ ...item, file: id })));
  const index = indexTargets(items);
  for (const group of index.values()) {
    if (group.length > 1) problems.push('Duplicate reference target — ' + group.map(t => t.file + ' · ' + t.label + ' ' + t.title).join(' and '));
  }
  const pages = assemble(chapters, front, back).map(page => {
    const visible = prose(page.text);
    const { definitions } = cardMarkdown(page.text);
    const where = pos => page.id + ' · line ' + (visible.slice(0, pos).split('\n').length);
    for (const m of visible.matchAll(/\[\^([^\]\s]+)\](?!:)/g)) {
      if (!definitions.has(m[1])) problems.push(where(m.index) + ' — undefined footnote ' + m[1]);
    }
    for (const m of visible.matchAll(/\b(?:TODO|FIXME|TK)\b|\[\[.*?\]\]|<!--\s*(?:edit|query):/gi)) {
      if (m[0] === 'tk') continue;
      warnings.push(where(m.index) + ' — review ' + m[0]);
    }
    const text = page.text.replace(references, (token, label, id, pos) => {
      if (visible[pos] === ' ') return token;
      const hits = index.get(id.replace(/^book-/, ''));
      if (!hits) problems.push(where(pos) + ' — unresolved ' + label);
      return hits?.length === 1 ? hits[0].label : token;
    });
    const masked = prose(text);
    return { ...page, text: text.replace(/<!--nb-target:[\w-]+-->/g, (tag, pos) => masked[pos] === '<' ? '' : tag) };
  });
  return { pages, problems, warnings, items };
}


export function referenceEdit(ref, at) {
  const id = ref.id ?? crypto.randomUUID();
  if (at === ref.start) throw new Error('Place the cursor in the text referring to this item.');
  const insert = ref.label + '<!--nb-ref:' + id + '-->';
  const tag = '<!--nb-target:' + id + '-->' + (ref.heading ? '' : '\n');
  const changes = [{ from: at, insert }];
  if (!ref.id) changes.push({ from: ref.anchor, insert: tag });
  return { changes: changes.sort((a,b) => a.from-b.from), caret: at + insert.length + (!ref.id && ref.anchor < at ? tag.length : 0) };
}

// Use exact lines as anchors. A moved or repeated passage without a unique
// anchor stays in a single replacement, never a guess at a different location.
export function revisions(current, earlier) {
  const body = text => text.slice(cardMarkdown(text).metadata.length);
  const split = text => body(text).match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = split(current), b = split(earlier);
  const spans = [];
  let at = current.length - body(current).length;
  function emit(x, y, u, v, changed) {
    if (x === y && u === v) return;
    const left = a.slice(x, y).join(''), right = b.slice(u, v).join('');
    spans.push({ left, right, changed, from: at, to: at + left.length });
    at += left.length;
  }
  function divide(x, y, u, v, depth) {
    let start = x, old = u;
    while (x < y && u < v && a[x] === b[u]) { x++; u++; }
    emit(start, x, old, u, false);
    const end = y, last = v;
    while (x < y && u < v && a[y-1] === b[v-1]) { y--; v--; }
    let pivot = -1;
    if (x < y && u < v && depth < 20) {
      const unique = new Map();
      for (let i = u; i < v; i++) if (b[i].trim()) unique.set(b[i], unique.has(b[i]) ? -1 : i);
      const seen = new Set();
      const repeated = new Set();
      for (let i = x; i < y; i++) {
        if (seen.has(a[i])) repeated.add(a[i]);
        seen.add(a[i]);
      }
      for (let i = x; i < y; i++) {
        if (unique.get(a[i]) >= 0 && !repeated.has(a[i]) &&
            (pivot < 0 || Math.abs(2*i-x-y) < Math.abs(2*pivot-x-y))) pivot = i;
      }
      if (pivot >= 0) {
        const j = unique.get(a[pivot]);
        divide(x, pivot, u, j, depth+1);
        emit(pivot, pivot+1, j, j+1, false);
        divide(pivot+1, y, j+1, v, depth+1);
      }
    }
    if (pivot < 0) emit(x,y,u,v,true);
    emit(y,end,v,last,false);
  }
  divide(0,a.length,0,b.length,0);
  return spans;
}

