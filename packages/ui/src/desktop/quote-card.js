// What Quote a Card shows of a card: the part of its passage that holds the words looked for.
import { researchCardText } from './manuscript-insertion.js';
import { cardMarkdown, researchCitations } from './zotero-citations.js';

// Same length as the text, so a place found in one is the same place in the other.
const plain = text => text.replace(/[^\x00-\x7f]/g, char => {
  if (char === '\u2018' || char === '\u2019') return "'";
  if (char === '\u201c' || char === '\u201d') return '"';
  const base = char.normalize('NFD')[0].toLowerCase();
  return base.length === char.length ? base : char;
}).toLowerCase();
const flat = text => text.replace(/\s+/g, ' ').trim();

/** The excerpt as [{ text, hit }] pieces, about `size` characters around where most of the words fall. */
export function excerpt(raw, query = '', size = 190) {
  const text = flat(researchCardText(raw));
  const folded = plain(text);
  const phrase = plain(flat(query));
  const words = phrase.split(' ').filter(Boolean);
  let hits = [];
  const find = word => { for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) hits.push([at, at + word.length]); };
  if (phrase && folded.includes(phrase)) find(phrase); else words.forEach(find);
  hits.sort((a, b) => a[0] - b[0]);
  let start = 0;
  if (hits.length && text.length > size) {
    const holds = ([from]) => new Set(hits.filter(([a, b]) => a >= from && b <= from + size).map(([a, b]) => folded.slice(a, b))).size;
    const best = hits.reduce((top, hit) => (holds(hit) > holds(top) ? hit : top));
    start = best[0] < size * .7 ? 0 : Math.max(0, text.lastIndexOf(' ', best[0] - 40) + 1);
  }
  let end = Math.min(text.length, start + size);
  if (end < text.length) end = Math.max(text.lastIndexOf(' ', end), start + 1);
  const pieces = [];
  let at = start;
  for (const [from, to] of hits) {
    if (from < at || to > end) continue;
    if (from > at) pieces.push({ text: text.slice(at, from), hit: false });
    pieces.push({ text: text.slice(from, to), hit: true });
    at = to;
  }
  if (at < end) pieces.push({ text: text.slice(at, end), hit: false });
  if (start > 0) pieces.unshift({ text: '… ', hit: false });
  if (end < text.length) pieces.push({ text: ' …', hit: false });
  return pieces;
}

// Words in a row that make a passage recognizable, wherever it was moved and whatever was trimmed around it.
const RUN = 7;
const NOTE_LINES = /^\[\^[^\]\s]+\]:.*(?:\n(?: {4}|\t).*)*/gm;
const blank = text => ' '.repeat(text.length);
const wordsOf = text => [...text.toLowerCase().matchAll(/[\p{L}\p{N}]+(?:['’]\p{L}+)*/gu)];
const runs = (words, size, each) => { for (let at = 0; at + size <= words.length; at++) each(words.slice(at, at + size).map(word => word[0]).join(' '), words[at].index); };

/** Finds cards' passages in a piece of writing: ask it for a card and it says where the passage starts, or -1. */
export function passagesIn(writing) {
  // Not the notes: their sources are shared by every card from the same book.
  const words = wordsOf(writing.replace(NOTE_LINES, blank).replace(/\[\^[^\]\s]+\]/g, blank));
  const places = new Map();
  runs(words, RUN, (run, at) => { if (!places.has(run)) places.set(run, at); });
  return raw => {
    const { lines, sourceLines } = cardMarkdown(raw);
    const passage = wordsOf(researchCardText(lines.filter((_, index) => !sourceLines.has(index)).join('\n')));
    if (passage.length >= RUN) {
      let found = -1;
      runs(passage, RUN, run => { if (found < 0) found = places.get(run) ?? -1; });
      return found;
    }
    if (passage.length < 3) return -1;
    const short = passage.map(word => word[0]).join(' ');
    let found = -1;
    runs(words, passage.length, (run, at) => { if (found < 0 && run === short) found = at; });
    return found;
  };
}

const citation = text => text.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');

/**
 * Which of these cards ([id, raw] pairs) the writing uses, and where: their passage is in it, or a note cites the
 * very place only that card is from. Two cards from one page are not told apart by a note, so neither counts.
 */
export function usedCards(cards, writing) {
  const place = passagesIn(writing);
  const notes = new Map();
  for (const [, label, body] of writing.matchAll(/^\[\^([^\]\s]+)\]:[ \t]*(.*)$/gm)) {
    const at = writing.indexOf(`[^${label}]`);
    if (at >= 0 && writing[at + label.length + 3] !== ':' && !notes.has(citation(body))) notes.set(citation(body), at);
  }
  const cited = cards.map(([, raw]) => citation(researchCitations(raw)[0]?.text ?? ''));
  const shared = new Map();
  for (const text of cited) shared.set(text, (shared.get(text) ?? 0) + 1);
  return new Map(cards.map(([id, raw], index) => {
    const at = place(raw);
    return [id, at >= 0 ? at : shared.get(cited[index]) === 1 ? notes.get(cited[index]) ?? -1 : -1];
  }).filter(([, at]) => at >= 0));
}

/** The writing just before the cursor, which says what card would fit: this paragraph, or the one before a new one. */
export function writingNear(text, at) {
  const before = text.slice(0, at).replace(/^---\n[\s\S]*?\n---\n/, '').replace(/\[\^[^\]]+\]/g, '').trimEnd();
  const heading = [...before.matchAll(/^#{1,6}[ \t]+(.+)$/gm)].at(-1)?.[1] ?? '';
  return `${heading}\n${before.slice(before.lastIndexOf('\n\n') + 1).slice(-500)}`;
}
