import { cardMarkdown, researchCitations } from './zotero-citations.js';
import { typedSource } from '../shared/same-source.mjs';

export function citationEdit(text, from, to, citation) {
  let n = 1;
  while (text.includes('[^cite-' + n + ']')) n++;
  const marker = '[^cite-' + n + ']';
  const note = '\n\n' + marker + ': ' + citation + '\n';
  const changes = [{ from, to, insert: marker }];
  if (to === text.length) changes[0].insert += note;
  else changes.push({ from: text.length, insert: note });
  return { changes, caret: from + marker.length };
}

// Mask code without moving the offsets used by editor transactions.
function prose(text) {
  let fence;
  return text.replace(/^.*$/gm, line => {
    const mark = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (fence || mark) {
      if (!fence) fence = mark;
      else if (mark?.startsWith(fence) && line.trim() === mark) fence = null;
      return ' '.repeat(line.length);
    }
    return line.replace(/\x60+[^\x60]*?\x60+/g, match => ' '.repeat(match.length));
  });
}

export function citedWorks(raw) {
  const text = raw.replace(/<!-- notebauer-zotero-bibliography -->[\s\S]*?<!-- \/notebauer-zotero-bibliography -->/g, '');
  const { lines, sources, definitionLines } = cardMarkdown(text);
  const body = prose(lines.map((line, i) => definitionLines.has(i) ? '' : line).join('\n'));
  const used = new Set([...body.matchAll(/\[\^([^\]\s]+)\]/g)].map(m => m[1]));
  const manual = new Set(), zotero = new Map();
  for (const { body: note, label } of sources) {
    if (label !== null && !used.has(label)) continue;
    const linked = researchCitations('Source: ' + note).filter(s => s.action === 'select');
    for (const { library, key } of linked) zotero.set(library + ':' + key, { library, key });
    if (linked.length) continue;
    const explicit = label === null || /^Source:\s+/i.test(note) || /^(?:ch\d+-)?cite-\d+$/.test(label);
    const source = typedSource((explicit ? 'Source: ' : '[^1]: ') + note.replace(/^Source:\s+/i, ''));
    if (source?.base) manual.add(source.base + '.');
  }
  return { manual: [...manual], sources: [...zotero.values()] };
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

export function dayKey(ms) {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth()+1, d.getDate()].join('-');
}

export function recordSession(rows, time, delta) {
  const last = rows.at(-1);
  if (last && time >= last.end && time - last.end < 15 * 60000 && dayKey(last.start) === dayKey(time)) {
    last.words += delta;
    last.end = time;
  } else rows.push({ start: time, end: time, words: delta });
}
