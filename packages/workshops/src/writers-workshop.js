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

export function targets(text) {
  const counts = { Chapter: 0, Section: 0, Figure: 0, Table: 0 };
  const { metadata } = cardMarkdown(text);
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
    result.push({ start, anchor: heading ? start + line.length : start, heading, id: tag?.[1], label: kind + ' ' + (++counts[kind]),
      title: line.replace(/<!--nb-target:[\w-]+-->/, '').replace(/^#+\s+/, '').replace(/^!\[(.*?)\]\(.+?\)/, '$1').trim().slice(0,100) });
  }
  return result;
}

export function refreshReferences(text) {
  const labels = new Map(targets(text).filter(t => t.id).map(t => [t.id, t.label]));
  const changes = [];
  for (const m of prose(text).matchAll(/((?:Chapter|Section|Figure|Table) \d+|Missing reference)<!--nb-ref:([\w-]+)-->/g)) {
    const insert = labels.get(m[2]) ?? 'Missing reference';
    if (insert !== m[1]) changes.push({ from: m.index, to: m.index + m[1].length, insert });
  }
  return changes;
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
