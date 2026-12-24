// A card made from a highlighted passage: where the reader's own thought goes, and the title it gives
// the card. The quotation names the card only until there is a thought to name it with.
import { cleanTitle } from './drafts.ts';

const EDGES = /^[.,;:!?—–\-"'“”‘’()[\] ]+|[.,;:!?—–\-"'“”‘’()[\] ]+$/g;

/** Up to 60 characters of whole words, as a title; a longer text stops at its last pause, not mid-phrase. */
export function excerptTitle(text: string): string {
  const flat = text.split(/\s+/).filter(Boolean).join(' ');
  let count = 0;
  const words = [];
  for (const word of flat.split(' ').filter(Boolean)) {
    count += [...word].length + (count > 0 ? 1 : 0);
    if (count > 60) break;
    words.push(word);
  }
  let title = words.length ? words.join(' ') : [...flat].slice(0, 60).join('');
  if (title.length < flat.length) {
    const pause = [...title.matchAll(/[.,;:!?—–](?=\s|$)/g)].at(-1)?.index ?? 0;
    if (pause >= 15) title = title.slice(0, pause);
  }
  return cleanTitle(title.replace(EDGES, '')) || 'Highlight';
}

/** The title a thought gives its card: its first sentence, or as much of it as fits. '' when it has no words. */
export function thoughtTitle(thought: string): string {
  const line = thought.split('\n').map(part => part.trim()).find(Boolean) ?? '';
  const plain = line.replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, target, label) => label ?? target.split('/').pop())
    .replace(/\[\^[^\]]*\]/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^(?:[-*+]|\d+[.)])\s+/, '').replace(/[*_`~=]{1,2}/g, '')
    .replace(/(^|\s)#\p{L}[\p{L}\p{N}_/-]*/gu, '$1').trim();
  if (!/[\p{L}\p{N}]/u.test(plain)) return '';
  const sentence = /^.{8,}?[.!?](?=\s)/.exec(plain)?.[0] ?? plain;
  return excerptTitle(sentence);
}

/** Where the title, passage and thought are in a card made from a passage; null when it isn't one any more. */
function parts(text: string) {
  const lines = text.split('\n');
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) { offsets.push(offset); offset += line.length + 1; }
  const title = lines.findIndex(line => /^# /.test(line));
  const quote = lines.findIndex((line, index) => index > title && /^(?:>|!\[)/.test(line));
  if (title < 0 || quote < 0) return null;
  let after = quote;
  while (/^(?:>|!\[)/.test(lines[after + 1] ?? '')) after++;
  // A Research card answers under Response (its own heading there may have been renamed).
  const heading = lines.findIndex((line, index) => index > after && /^#{1,6} /.test(line));
  if (heading > 0 && !/^## Related cards\s*$/.test(lines[heading]) && !lines.slice(after + 1, heading).some(line => line.trim())) after = heading;
  let end = lines.findIndex((line, index) => index > after && /^(?:#{1,6} |\[\^[^\]\s]+\]:)/.test(line));
  if (end < 0) end = lines.length;
  const first = lines.findIndex((line, index) => index > after && index < end && line.trim() !== '');
  return { lines, offsets, title, after, end, first };
}

/** The caret for a new card from a passage: the empty line for the thought, or the end of the note already there. */
export function thoughtPlace(text: string): number | null {
  const at = parts(text);
  if (!at) return null;
  if (at.first >= 0) {
    let last = at.first;
    while (last + 1 < at.end && at.lines[last + 1].trim()) last++;
    return at.offsets[last] + at.lines[last].length;
  }
  return at.offsets[Math.min(at.after + 2, at.end - 1)] ?? null;
}

/**
 * The edit that names the card after its thought: only while its title is still `given` (the one the
 * passage gave it), and once the caret has left the thought's first line (null: the card is being left).
 */
export function thoughtTitleEdit(text: string, given: string, caret: number | null): { from: number; to: number; insert: string } | null {
  const at = parts(text);
  if (!at || at.first < 0 || at.lines[at.title].slice(2).trim() !== given) return null;
  const start = at.offsets[at.first];
  if (caret != null && caret >= start && caret <= start + at.lines[at.first].length) return null;
  const title = thoughtTitle(at.lines[at.first]);
  if (!title || title === given) return null;
  const from = at.offsets[at.title] + 2;
  return { from, to: from + at.lines[at.title].length - 2, insert: title };
}
