// The Mac's Update Bibliography, for a device without Zotero: a Zotero source keeps the entry the Mac wrote for it,
// and one the Mac hasn't seen yet goes in as its footnote names it (the Mac formats it when it next opens the text).
import { bibliographyEdit, researchCitations } from '../desktop/zotero-citations.js';
import { citedWorks } from '../shared/cited-works.js';

const BLOCK = /<!-- notebauer-zotero-bibliography -->[\s\S]*?<!-- \/notebauer-zotero-bibliography -->/;
const ITEM = /\(zotero:\/\/select\/(library|groups\/(\d+))\/items\/([a-z0-9]+)\)/i;

/** The change that brings the bibliography up to date, or null when nothing is cited or it already is. */
export function bibliographyUpdate(text) {
  const { sources, manual } = citedWorks(text);
  if (!sources.length && !manual.length && !BLOCK.test(text)) return null;
  const written = new Map();
  for (const line of (BLOCK.exec(text)?.[0] ?? '').split('\n')) {
    const item = ITEM.exec(line);
    if (item) written.set(`${item[2] ?? 'personal'}:${item[3]}`, line.trim());
  }
  const named = new Map();
  for (const item of researchCitations(text.replace(BLOCK, ''))) {
    if (item.action === 'select' && !named.has(`${item.library}:${item.key}`)) named.set(`${item.library}:${item.key}`, item.title);
  }
  const zotero = sources.map(({ library, key }) => written.get(`${library}:${key}`)
    ?? `[${named.get(`${library}:${key}`) ?? 'Zotero item'}](zotero://select/${library === 'personal' ? 'library' : `groups/${library}`}/items/${key})`);
  const edit = bibliographyEdit(text, [], [...manual, ...zotero]);
  return text.slice(edit.from, edit.to) === edit.insert ? null : edit;
}
