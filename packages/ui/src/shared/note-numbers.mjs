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
