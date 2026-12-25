// Footnotes read by their place in the writing, not by their names: the first note cited is 1, so a passage
// moved earlier takes its number along. Only the drawing changes; the file keeps the names it has.
const REFERENCE = /\[\^([^\]\s]+)\](?!:)/g;
const DEFINITION = /^\[\^([^\]\s]+)\]:[ \t]*/;

/** The start of a note's own line, or null: { label, length }. */
export function noteDefinition(line) {
  const found = DEFINITION.exec(line);
  return found && { label: found[1], length: found[0].length };
}

/** Each defined note's number: the order they are first cited, then any never cited. Code is left out. */
export function noteNumbers(lines) {
  const defined = [], cited = [];
  let fence = null;
  for (const line of lines) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) { fence = fence ? null : mark; continue; }
    if (fence || !line.includes('[^')) continue;
    const own = noteDefinition(line);
    if (own) defined.push(own.label);
    for (const found of line.replace(/(`+)[^`].*?\1/g, '').matchAll(REFERENCE)) cited.push(found[1]);
  }
  const known = new Set(defined);
  return new Map([...new Set([...cited.filter(label => known.has(label)), ...defined])].map((label, index) => [label, String(index + 1)]));
}

/** Where the notes at the end of the writing start (the last run of notes, with their indented lines), or -1. */
export function notesStart(text) {
  let start = -1, end = text.length;
  while (end >= 0) {
    const from = end ? text.lastIndexOf('\n', end - 1) + 1 : 0;
    const line = text.slice(from, end);
    if (DEFINITION.test(line)) start = from;
    else if (line.trim() && !/^(?: {4}|\t)/.test(line)) break;
    if (!from) break;
    end = from - 1;
  }
  return start;
}

export const notesCited = text => new Set([...text.matchAll(REFERENCE)].map(found => found[1]));

/**
 * The end notes in the order they are cited, without the ones only a removed passage cited: { from, to, insert },
 * or null when they already read that way. removed holds the labels the removed text cited.
 */
export function tidyNotes(text, removed = new Set()) {
  const from = notesStart(text);
  if (from < 0) return null;
  const old = text.slice(from), tail = /\s*$/.exec(old)[0];
  const parts = old.slice(0, old.length - tail.length).split(/(\n+)(?=\[\^[^\]\s]+\]:)/);
  const entries = parts.filter((_, index) => index % 2 === 0), gaps = parts.filter((_, index) => index % 2);
  const label = entry => DEFINITION.exec(entry)[1];
  const numbers = noteNumbers(text.split('\n')), cited = notesCited(text);
  const kept = entries.filter(entry => !removed.has(label(entry)) || cited.has(label(entry)))
    .sort((a, b) => numbers.get(label(a)) - numbers.get(label(b)));
  if (!kept.length) {
    const before = text.slice(0, from).replace(/\n+$/, '\n');
    return { from: before.length, to: text.length, insert: '' };
  }
  const insert = kept.map((entry, index) => (index ? gaps[index - 1] : '') + entry).join('') + tail;
  return insert === old ? null : { from, to: text.length, insert };
}
