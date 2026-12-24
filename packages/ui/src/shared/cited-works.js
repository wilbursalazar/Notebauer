import { cardMarkdown, researchCitations } from '../desktop/zotero-citations.js';
import { typedSource } from './same-source.mjs';
import { prose } from './prose.js';

/** The page of a passage made in the Reader: a link to its highlight in the vault's own PDF or book. */
const placeInFile = /,?\s*\[(?:\\.|[^\]\\\n])*\]\(\/[^)\s]+#[^)\s]*(?:page|highlight|cfi)=[^)\s]*\)\.?\s*$/;

/** What a text cites, each work once: Zotero items by key, and every other source as its footnotes name it. */
export function citedWorks(raw) {
  const text = raw.replace(/<!-- notebauer-zotero-bibliography -->[\s\S]*?<!-- \/notebauer-zotero-bibliography -->/g, '');
  const { lines, sources, definitionLines } = cardMarkdown(text);
  const writing = prose(lines.map((line, i) => definitionLines.has(i) ? '' : line).join('\n'));
  const used = new Set([...writing.matchAll(/\[\^([^\]\s]+)\]/g)].map(m => m[1]));
  const manual = new Set(), zotero = new Map();
  for (const { body, label } of sources) {
    if (label !== null && !used.has(label)) continue;
    const note = body.replace(placeInFile, '.');
    const linked = researchCitations('Source: ' + note).filter(s => s.action === 'select');
    for (const { library, key } of linked) zotero.set(library + ':' + key, { library, key });
    if (linked.length) continue;
    const explicit = label === null || /^Source:\s+/i.test(note) || /^(?:ch\d+-)?cite-\d+$/.test(label);
    const source = typedSource((explicit ? 'Source: ' : '[^1]: ') + note.replace(/^Source:\s+/i, ''));
    if (source?.base) manual.add(source.base + '.');
  }
  return { manual: [...manual], sources: [...zotero.values()] };
}
