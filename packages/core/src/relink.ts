// Link rewriting for card moves and renames. Port of relink.rs (Swift's rewriteLinks and the
// linkUpdates mapping). Keys are folded (lowercase + NFC).
import { folded } from './text.ts';

export interface LinkSpan { start: number; end: number; raw: string }

/** Every wiki link and embed, skipping code, escapes and the inside of Markdown links. */
export function wikiSpans(text: string): LinkSpan[] {
  const spans: LinkSpan[] = [];
  if (!text.includes('[[')) return spans;
  let fence: [string, number] | null = null;
  let lineStart = 0;
  while (lineStart < text.length) {
    const newline = text.indexOf('\n', lineStart);
    const end = newline < 0 ? text.length : newline + 1;
    let first = lineStart;
    while (first < end && text[first] === ' ' && first - lineStart < 4) first++;
    if (first - lineStart <= 3 && first < end && (text[first] === '`' || text[first] === '~')) {
      const marker = text[first];
      let after = first;
      while (after < end && text[after] === marker) after++;
      const count = after - first;
      if (count >= 3) {
        if (fence) {
          if (fence[0] === marker && count >= fence[1] && !text.slice(after, end).trim()) fence = null;
        } else fence = [marker, count];
        lineStart = end;
        continue;
      }
    }
    if (fence || first - lineStart >= 4 || text[lineStart] === '\t') { lineStart = end; continue; }
    let i = lineStart;
    while (i < end) {
      const c = text[i];
      if (c === '\\') { i = Math.min(i + 2, end); continue; }
      if (c === '`') {
        let after = i;
        while (after < end && text[after] === '`') after++;
        const ticks = text.slice(i, after);
        const close = text.slice(after, end).indexOf(ticks);
        i = close < 0 ? after : after + close + ticks.length;
        continue;
      }
      if (c === '[' && text[i + 1] === '[' && i + 1 < end) {
        const close = text.slice(i + 2, end).indexOf(']]');
        if (close > 0) {
          spans.push({ start: i, end: i + 2 + close + 2, raw: text.slice(i + 2, i + 2 + close) });
          i += 2 + close + 2;
          continue;
        }
      } else if (c === '[') {
        const next = markdownLinkEnd(text, i, end);
        if (next !== null) { i = next; continue; }
      }
      i++;
    }
    lineStart = end;
  }
  return spans;
}

function markdownLinkEnd(text: string, i: number, end: number): number | null {
  let labelEnd = i + 1;
  while (labelEnd < end && text[labelEnd] !== ']') {
    if (text[labelEnd] === '\\' && labelEnd + 1 < end) labelEnd++;
    labelEnd++;
  }
  if (!(labelEnd > i + 1 && labelEnd + 1 < end && text[labelEnd] === ']' && text[labelEnd + 1] === '(')) return null;
  let j = labelEnd + 2;
  const blank = (ch: string) => ch === ' ' || ch === '\t';
  while (j < end && blank(text[j])) j++;
  const angle = j < end && text[j] === '<';
  const targetStart = angle ? j + 1 : j;
  if (angle) j++;
  let depth = 0;
  while (j < end) {
    const c = text[j];
    if (c === '\\' && j + 1 < end) { j += 2; continue; }
    if (angle && c === '>') break;
    if (!angle) {
      if (c === '(') depth++;
      if (c === ')') { if (depth === 0) break; depth--; }
      if (/[\t\n\f\r ]/.test(c)) break;
    }
    j++;
  }
  const targetEnd = j;
  if (angle && j < end && text[j] === '>') j++;
  while (j < end && blank(text[j])) j++;
  if (j < end && (text[j] === '"' || text[j] === "'")) {
    const quote = text[j++];
    while (j < end && text[j] !== quote) { if (text[j] === '\\' && j + 1 < end) j++; j++; }
    if (j < end) j++;
    while (j < end && blank(text[j])) j++;
  }
  return targetEnd > targetStart && j < end && text[j] === ')' ? j + 1 : null;
}

/** The card part of a link (before # and |), trimmed, without .md or a leading /. */
export function linkPath(raw: string): string {
  let path = raw.split('|')[0].split('#')[0].trim();
  if (path.toLowerCase().endsWith('.md')) path = path.slice(0, -3);
  return path.startsWith('/') ? path.slice(1) : path;
}

/** Rewrites links whose folded path is a key, keeping #Heading and |Label. One pass. null when unchanged. */
export function rewriteLinks(text: string, mapping: Map<string, string>): string | null {
  if (!mapping.size) return null;
  let result = '';
  let last = 0;
  let changed = false;
  for (const span of wikiSpans(text)) {
    const next = mapping.get(folded(linkPath(span.raw)));
    if (next === undefined) continue;
    const at = span.raw.search(/[#|]/);
    result += `${text.slice(last, span.start)}[[${next}${at < 0 ? '' : span.raw.slice(at)}]]`;
    last = span.end;
    changed = true;
  }
  return changed ? result + text.slice(last) : null;
}

const nameOf = (path: string) => path.split('/').pop() ?? path;

/** The link rewrites a set of moves needs. `paths` and moves are vault paths without .md. */
export function linkMapping(paths: string[], moves: Array<[string, string]>): Map<string, string> {
  const count = (list: Iterable<string>) => {
    const counts = new Map<string, number>();
    for (const path of list) { const key = folded(nameOf(path)); counts.set(key, (counts.get(key) ?? 0) + 1); }
    return counts;
  };
  const before = count(paths);
  const changed = new Map(moves.map(([from, to]) => [folded(from), to]));
  const after = count(paths.map(path => changed.get(folded(path)) ?? path));
  const mapping = new Map<string, string>();
  for (const [from, to] of moves) {
    if (from === to) continue;
    if (from.includes('/')) mapping.set(folded(from), to);
    const oldName = nameOf(from), newName = nameOf(to);
    if (from === oldName || before.get(folded(oldName)) === 1) {
      const target = after.get(folded(newName)) === 1 ? newName : to;
      if (oldName !== target) mapping.set(folded(oldName), target);
    }
  }
  return mapping;
}
