import { typedCitation } from '../../ui/src/shared/same-source.mjs';

import { readSource, sourceUses as usesOf, sourceSearchTerm, duplicateSource, sourceFrontmatter } from '../../ui/src/shared/source-identity.mjs';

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

export { citedWorks } from '../../ui/src/shared/cited-works.js';

// ---- Sources: one source card per work ----

/** A source card read back: { id, title, author, citation, ids }. */
export const sourceInfo = (raw, id) => readSource(raw, id);

/** What to search the vault for to find a source's citations: its main title, and its DOI when it has one. */
export function sourceSearchTerms(raw, id) {
  const source = readSource(raw, id);
  return [sourceSearchTerm(source), source.ids.doi].filter(term => term && term.length >= 3);
}

/** Where a source is cited: { cards: [{ id, title, pages }], manuscripts: [{ id, title, count, pages }] }. */
export const sourceUses = (raw, id, files) => usesOf(readSource(raw, id), files);

/** The source card that is already this work, or null. */
export const findDuplicateSource = (fields, sources) => duplicateSource(fields, sources);

/** Frontmatter holding a new source's DOI, ISBN and arXiv ID. */
export const newSourceFrontmatter = fields => sourceFrontmatter(fields);

// ---- Research Desk ----
export { deskOverview, deskThemes } from './desk.js';
