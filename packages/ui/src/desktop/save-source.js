// Saving New Source… (the Mac, iPhone and iPad): one card per work in the Bibliography folder.
import { invoke } from './backend.js';
import { SOURCE_FOLDER, sourceCardMarkdown } from '../shared/same-source.mjs';
import { duplicateSource, sourceFrontmatter } from '../shared/source-identity.mjs';

const plain = citation => citation.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_“”"]/g, '');

/** Answers { duplicate: { id, title } } when the work is already in the library (same DOI, ISBN, arXiv ID, or title and
 *  author) and `anyway` is off; else { card, text, folder, newFolder }. `sources`: the source cards, { id, title }. */
export async function saveSourceCard({ vaultKey, fields, citation, anyway = false, sources, folders }) {
  const titled = (fields.title ?? '').trim();
  if (!anyway && sources.length) {
    const wanted = titled ? fields : { ...fields, title: plain(citation) };
    const texts = await invoke('read_research_texts', { vaultKey, ids: sources.map(source => source.id) });
    const found = duplicateSource(wanted, Object.entries(texts).map(([id, raw]) => ({ id, raw })));
    if (found) return { duplicate: { id: found, title: sources.find(source => source.id === found)?.title ?? found } };
  }
  const known = folders?.find(path => path.toLowerCase() === SOURCE_FOLDER.toLowerCase());
  if (!known) await invoke('create_folder', { parent: '', name: SOURCE_FOLDER });
  const folder = known ?? SOURCE_FOLDER;
  const result = await invoke('create_card', { kind: 'quick', folder,
    text: sourceFrontmatter(fields) + sourceCardMarkdown(titled ? fields : { title: plain(citation).trim().slice(0, 90) }, citation) });
  if (!result) throw new Error('Enter a title, or paste a citation.');
  return { ...result, folder, newFolder: !known };
}
