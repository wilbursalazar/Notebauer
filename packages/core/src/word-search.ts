// How a search reads its words: what counts as the same letter, which words are near a mistyped one,
// and how much a card has to say about a word. Shared by the library search, Go to Card and Quote a Card.
import { folded } from './text.ts';

/** Case, accents and curly quotes don't matter to a search. */
export function plain(text: string): string {
  const lower = folded(text);
  return /[^\x00-\x7f]/.test(lower)
    ? lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    : lower;
}

/** The words of a query; "words in quotes" stay together, also before the closing quote is typed. */
export function termsOf(query: string): string[] {
  return [...plain(query).matchAll(/(?<!\S)"([^"]*)(?:"|$)|(\S+)/g)]
    .map(found => (found[1] ?? found[2]).trim().replace(/\s+/g, ' ')).filter(Boolean);
}

export const wordsIn = (text: string): string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** A word without its ending, so "wandering" and "wanders" meet. */
export const stem = (word: string): string => word.replace(/(?<=.{4})(?:ing|ed|es|s)$/u, '');

/** Slips between two words (a letter wrong, missing, extra, or two swapped), giving up past `most`.
 * With `open`, the second word may go on: "retreiv" is one slip from the start of "retrieval". */
export function slips(typed: string, word: string, most: number, open = false): number {
  if (typed.length - word.length > most || (!open && word.length - typed.length > most)) return most + 1;
  const width = Math.min(word.length, typed.length + most);
  let before: number[] = [];
  let row = Array.from({ length: width + 1 }, (_, at) => at);
  for (let i = 1; i <= typed.length; i++) {
    const next = [i];
    let least = i;
    for (let j = 1; j <= width; j++) {
      let cost = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (typed[i - 1] === word[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) cost = Math.min(cost, before[j - 2] + 1);
      next.push(cost);
      if (cost < least) least = cost;
    }
    if (least > most) return most + 1;
    before = row;
    row = next;
  }
  return open ? Math.min(...row) : row[width];
}

/** The words closest to a mistyped one, or none. Short words and numbers are taken as typed. */
export function nearWords(typed: string, vocabulary: Iterable<string>): string[] {
  if (typed.length < 4 || !/^[\p{L}']+$/u.test(typed)) return [];
  const most = typed.length < 8 ? 1 : 2;
  const root = stem(typed);
  let best = Infinity;
  let near: string[] = [];
  for (const word of vocabulary) {
    // In a short word the first letter has to be right; one slip there makes it another word.
    if (typed.length < 6 && word[0] !== typed[0]) continue;
    let cost = root !== typed && word.startsWith(root) ? .25 : slips(typed, word, most);
    if (cost > most && typed.length > 4) cost = slips(typed, word, most, true) + .5;
    if (cost > most + .5 || cost > best) continue;
    if (cost < best) { best = cost; near = []; }
    near.push(word);
  }
  return near.sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, 12);
}

/** How often a term is in a text: the start of a word counts fully, its middle a little. Past a few it says no more. */
export function mentions(text: string, term: string): number {
  let count = 0;
  for (let at = text.indexOf(term), seen = 0; at >= 0 && seen < 12; at = text.indexOf(term, at + term.length), seen++) {
    count += at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]) ? 1 : .2;
  }
  return count;
}
