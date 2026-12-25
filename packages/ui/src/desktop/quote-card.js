// What Quote a Card shows of a card: the part of its passage that holds the words looked for.
import { researchCardText } from './manuscript-insertion.js';

// Same length as the text, so a place found in one is the same place in the other.
const plain = text => text.replace(/[^\x00-\x7f]/g, char => {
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

/** Whether the writing already has this card's passage in it. */
export function alreadyQuoted(raw, writing) {
  const opening = flat(researchCardText(raw)).slice(0, 80);
  return opening.length > 20 && flat(writing.replace(/\[\^[^\]]+\]|^> ?|[*_=~`]/gm, '')).includes(opening);
}

/** The writing just before the cursor, which says what card would fit: this paragraph, or the one before a new one. */
export function writingNear(text, at) {
  const before = text.slice(0, at).replace(/^---\n[\s\S]*?\n---\n/, '').replace(/\[\^[^\]]+\]/g, '').trimEnd();
  const heading = [...before.matchAll(/^#{1,6}[ \t]+(.+)$/gm)].at(-1)?.[1] ?? '';
  return `${heading}\n${before.slice(before.lastIndexOf('\n\n') + 1).slice(-500)}`;
}
