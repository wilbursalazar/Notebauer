import { cardMarkdown, researchCitations } from '../../ui/src/desktop/zotero-citations.js';
import { typedSource, typedCitation } from '../../ui/src/shared/same-source.mjs';

import { prose } from './prose.js';

export function cite(text, from, to, source, page) {
  const location = /^\d+\s*[-–—]\s*\d+$/.test(page.trim()) ? 'pp. ' + page.trim() : page;
  return citationEdit(text, from, to, typedCitation(source, location));
}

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
