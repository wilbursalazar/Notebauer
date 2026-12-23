// New cards from a template and from a book already cited (Same Book), as the Mac makes them (desktop/main.jsx).
import { addonTemplates, readCardAddons, readTemplateEdits, replaceDraftBody } from '../desktop/card-addons.js';
import { cardLink } from '../desktop/card-links.js';
import { researchCitations } from '../desktop/zotero-citations.js';
import { typedSource } from '../shared/same-source.mjs';

const BUILT_IN = [
  { key: 'idea', kind: 'zettel', title: 'Idea' },
  { key: 'reading', kind: 'research', title: 'Reading' },
  { key: 'index', kind: 'quick', title: 'Index' },
];

/** The templates there are: the built-in ones, the vault's card packs, and what community add-ons bring. */
export function cardTemplates(contributed = [], storage = localStorage) {
  const all = [...BUILT_IN, ...addonTemplates(readCardAddons(storage)),
    ...contributed.map(item => ({ key: item.key, kind: item.kind, title: item.name, markdown: item.markdown }))];
  return all.filter((template, index) => all.findIndex(other => other.key === template.key) === index);
}

/** A draft's text with its template's words, or the ones written for it in Settings. */
export function templatedDraft(raw, kind, template = null, storage = localStorage) {
  const edits = readTemplateEdits(storage), key = template?.key ?? kind;
  const body = Object.hasOwn(edits, key) ? edits[key] : template?.markdown;
  return body == null ? raw : replaceDraftBody(raw, body);
}

export const sourceCards = cards => cards.filter(card => card.kind === 'bibliography' && !card.manuscript)
  .map(card => ({ id: card.id, title: card.title })).sort((a, b) => a.title.localeCompare(b.title));

/** A source card as Same Book's source; quotes link back to it. `read(id)` answers a card's text. */
export async function chooseSource(id, cards, read) {
  const typed = typedSource(await read(id));
  if (!typed || typed.form !== 'line') throw new Error('That source card has no “Source:” line. Open it and add one.');
  return { ...typed, link: cardLink(id, cards) };
}

/** What the open card cites, else the source used last: { source, sourceId }, or null when there is nothing to go by.
 *  `card`: { id, kind, text } or null. */
export async function bookFor(card, cards, read, last = null) {
  const cited = card ? researchCitations(card.text).filter(source => source.action === 'select') : [];
  const items = [...new Map(cited.map(source => [`${source.library}/${source.key}`, source])).values()];
  if (items.length === 1) return { source: { ...items[0], citation: items[0].title } }; // Zotero itself is on the Mac
  const typed = !items.length && card ? typedSource(card.text) : null;
  if (typed) {
    const own = card.id && card.kind === 'bibliography' ? card.id : null;
    const sourceId = own ?? sourceCards(cards).find(item => typed.link && cardLink(item.id, cards) === typed.link)?.id ?? null;
    return { source: own ? { ...typed, link: cardLink(own, cards) } : typed, sourceId };
  }
  const sources = sourceCards(cards);
  if (!sources.length) return null;
  const sourceId = sources.some(item => item.id === last) ? last : sources[0].id;
  return { source: await chooseSource(sourceId, cards, read), sourceId };
}
