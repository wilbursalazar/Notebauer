// Notion-style blocks over a Markdown card (new: Swift has no block editor). The card stays plain
// Markdown, so Swift and every other app read it unchanged: a block is a run of lines (a paragraph,
// a heading, one list item with its children, a quote or callout, a fence, a table, a divider).
// Edits here rewrite only the lines of the blocks they touch; everything else stays byte for byte.
// Swift's two structured workspaces become blocks in their own file formats: a to-do list is a run
// of `- [ ]` items, and a habit tracker is Swift's weekly table (HabitTracker.swift), so a card made
// of a heading and that table is still the habit file Swift opens in its Habit Tracker.

export type BlockKind =
  | 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'heading4' | 'heading5' | 'heading6'
  | 'bullet' | 'numbered' | 'todo' | 'quote' | 'callout' | 'code' | 'math' | 'divider'
  | 'table' | 'habits' | 'image' | 'toggle';

export interface Block {
  kind: BlockKind;
  /** Offset of the block's first character, and of the end of its last line (before the newline). */
  from: number;
  to: number;
  /** Indentation of a list item (in columns), 0 otherwise. */
  depth: number;
  /** For to-dos: whether it is ticked. For code: the fence's language. */
  checked?: boolean;
  language?: string;
}

const FRONTMATTER = /^﻿?---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
const LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
const TODO = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\](?:[ \t]+|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const DIVIDER = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const CALLOUT = /^ {0,3}>[ \t]*\[!([A-Za-z][\w-]*)\][+-]?/;
const TOGGLE = /^ {0,3}>[ \t]*\[!toggle\][+-]/i;
const TABLE = /^[ \t]*\|/;
const IMAGE = /^[ \t]*!(?:\[[^\]\n]*\]\([^)\n]*\)|\[\[[^\]\n]+\]\])[ \t]*$/;

/** Where the card's body starts: after the YAML frontmatter, if there is one. */
export function bodyStart(text: string): number {
  return FRONTMATTER.exec(text)?.[0].length ?? 0;
}

interface Line { from: number; to: number; text: string }

function linesOf(text: string, start: number): Line[] {
  const lines: Line[] = [];
  let from = start;
  while (from <= text.length) {
    const newline = text.indexOf('\n', from);
    const to = newline < 0 ? text.length : newline;
    lines.push({ from, to, text: text.slice(from, to) });
    if (newline < 0) break;
    from = newline + 1;
  }
  return lines;
}

const blank = (line: string) => !line.trim();
const indent = (line: string) => {
  let columns = 0;
  for (const character of line) { if (character === ' ') columns++; else if (character === '\t') columns += 4; else break; }
  return columns;
};

/** The card's blocks in order (frontmatter excluded). Blank lines separate blocks and belong to none. */
export function parseBlocks(text: string): Block[] {
  const lines = linesOf(text, bodyStart(text));
  const blocks: Block[] = [];
  let i = 0;
  const push = (kind: BlockKind, first: number, last: number, extra: Partial<Block> = {}) =>
    blocks.push({ kind, from: lines[first].from, to: lines[last].to, depth: 0, ...extra });
  while (i < lines.length) {
    const line = lines[i].text;
    if (blank(line)) { i++; continue; }
    const fence = FENCE.exec(line);
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      const run = fence[1];
      let end = i + 1;
      while (end < lines.length) {
        const close = FENCE.exec(lines[end].text);
        if (close && close[1][0] === run[0] && close[1].length >= run.length && !close[2].trim()) break;
        end++;
      }
      const last = Math.min(end, lines.length - 1);
      push('code', i, last, { language: fence[2].trim().split(/\s/)[0] || undefined });
      i = last + 1; continue;
    }
    if (/^ {0,3}\$\$[ \t]*$/.test(line)) {
      let end = i + 1;
      while (end < lines.length && !/^ {0,3}\$\$[ \t]*$/.test(lines[end].text)) end++;
      const last = Math.min(end, lines.length - 1);
      push('math', i, last); i = last + 1; continue;
    }
    const heading = HEADING.exec(line);
    if (heading) { push(`heading${heading[1].length}` as BlockKind, i, i); i++; continue; }
    if (DIVIDER.test(line)) { push('divider', i, i); i++; continue; }
    if (IMAGE.test(line)) { push('image', i, i); i++; continue; }
    if (QUOTE.test(line)) {
      let end = i;
      while (end + 1 < lines.length && QUOTE.test(lines[end + 1].text)) end++;
      push(TOGGLE.test(line) ? 'toggle' : CALLOUT.test(line) ? 'callout' : 'quote', i, end); i = end + 1; continue;
    }
    if (TABLE.test(line)) {
      let end = i;
      while (end + 1 < lines.length && TABLE.test(lines[end + 1].text)) end++;
      const table = lines.slice(i, end + 1).map(item => item.text).join('\n');
      push(isHabitTable(table) ? 'habits' : 'table', i, end); i = end + 1; continue;
    }
    const list = LIST.exec(line);
    if (list) {
      const depth = indent(list[1]);
      const contentIndent = list[0].length;
      let end = i;
      // Continuation lines: indented past the marker and not themselves list items, or lazy lines.
      while (end + 1 < lines.length) {
        const next = lines[end + 1].text;
        if (blank(next)) {
          const after = lines[end + 2]?.text;
          if (after !== undefined && !blank(after) && !LIST.test(after) && indent(after) >= contentIndent) { end += 2; continue; }
          break;
        }
        if (LIST.test(next) || HEADING.test(next) || FENCE.test(next) || QUOTE.test(next) || DIVIDER.test(next) || TABLE.test(next)) break;
        end++;
      }
      const todo = TODO.exec(line);
      const kind: BlockKind = todo ? 'todo' : /\d/.test(list[2]) ? 'numbered' : 'bullet';
      push(kind, i, end, { depth, ...(todo ? { checked: todo[3] !== ' ' } : {}) });
      i = end + 1; continue;
    }
    let end = i;
    while (end + 1 < lines.length) {
      const next = lines[end + 1].text;
      if (blank(next) || HEADING.test(next) || FENCE.test(next) || QUOTE.test(next) || LIST.test(next) || TABLE.test(next)) break;
      if (DIVIDER.test(next) && !/^ {0,3}-/.test(next)) break; // "---" under text is a Setext heading line
      end++;
    }
    push('paragraph', i, end); i = end + 1;
  }
  return blocks;
}

/** The block containing offset, or the nearest one before it. */
export function blockAt(blocks: Block[], offset: number): number {
  let found = -1;
  for (let index = 0; index < blocks.length; index++) {
    if (blocks[index].from > offset) break;
    found = index;
  }
  return found;
}

const isListKind = (kind: BlockKind) => kind === 'bullet' || kind === 'numbered' || kind === 'todo';

/** The last block that moves with blocks[index]: a list item takes its nested items along. */
export function subtreeEnd(blocks: Block[], index: number): number {
  const block = blocks[index];
  if (!isListKind(block.kind)) return index;
  let end = index;
  while (end + 1 < blocks.length && isListKind(blocks[end + 1].kind) && blocks[end + 1].depth > block.depth) end++;
  return end;
}

export interface BlockEdit { text: string; caret: number }

/** The Markdown a new block starts with, and where the caret goes inside it. */
export function blockTemplate(kind: BlockKind, depth = 0): { markdown: string; caret: number } {
  const pad = ' '.repeat(depth);
  const line = (prefix: string) => ({ markdown: pad + prefix, caret: pad.length + prefix.length });
  switch (kind) {
    case 'paragraph': return line('');
    case 'heading1': case 'heading2': case 'heading3': case 'heading4': case 'heading5': case 'heading6':
      return line('#'.repeat(Number(kind.at(-1))) + ' ');
    case 'bullet': return line('- ');
    case 'numbered': return line('1. ');
    case 'todo': return line('- [ ] ');
    case 'quote': return line('> ');
    case 'callout': return { markdown: '> [!note]\n> ', caret: 12 };
    case 'toggle': return { markdown: '> [!toggle]+ ', caret: 13 };
    case 'code': return { markdown: '```\n\n```', caret: 4 };
    case 'math': return { markdown: '$$\n\n$$', caret: 3 };
    case 'divider': return { markdown: '---', caret: 3 };
    case 'table': return { markdown: '|     |     |\n| --- | --- |\n|     |     |', caret: 2 };
    case 'habits': {
      const markdown = habitTable([{ name: '', checked: Array(7).fill(false) }]);
      return { markdown, caret: markdown.lastIndexOf('\n') + 3 };
    }
    case 'image': return { markdown: '![]()', caret: 4 };
  }
}

/** Two blocks side by side: list items of one list stay tight, anything else gets a blank line. */
function separator(before: Block | BlockKind | null, after: Block | BlockKind | null): string {
  const kind = (value: Block | BlockKind | null) => (value && typeof value === 'object' ? value.kind : value);
  const a = kind(before), b = kind(after);
  if (a && b && isListKind(a) && isListKind(b)) return '\n';
  return '\n\n';
}

/** Inserts a new block after blocks[index] (index -1: at the start of the body). */
export function insertBlock(text: string, index: number, kind: BlockKind): BlockEdit {
  const blocks = parseBlocks(text);
  const after = index >= 0 ? blocks[subtreeEnd(blocks, index)] : null;
  const depth = after && isListKind(after.kind) && isListKind(kind) ? blocks[index].depth : 0;
  const template = blockTemplate(kind, depth);
  if (!after) {
    const start = bodyStart(text);
    const rest = text.slice(start).replace(/^\n+/, '');
    const join = rest ? separator(kind, blocks[0] ?? null) : '\n';
    const insert = template.markdown + join;
    return { text: text.slice(0, start) + insert + rest, caret: start + template.caret };
  }
  const join = separator(after, kind);
  const insert = join + template.markdown;
  return { text: text.slice(0, after.to) + insert + text.slice(after.to), caret: after.to + join.length + template.caret };
}

/** The block's lines with its own marker removed: what is kept when it turns into another kind. */
function content(text: string, block: Block): string[] {
  const lines = text.slice(block.from, block.to).split('\n');
  switch (block.kind) {
    case 'code': case 'math': {
      const inner = lines.slice(1);
      if (inner.length && (FENCE.test(inner.at(-1)!) || /^ {0,3}\$\$[ \t]*$/.test(inner.at(-1)!))) inner.pop();
      return inner;
    }
    case 'callout': return lines.slice(1).map(line => line.replace(/^ {0,3}>[ \t]?/, ''));
    case 'toggle': return [lines[0].replace(CALLOUT, '').trim(), ...lines.slice(1).map(line => line.replace(/^ {0,3}>[ \t]?/, ''))];
    case 'quote': return lines.map(line => line.replace(/^ {0,3}>[ \t]?/, ''));
    case 'todo': return [lines[0].replace(TODO, ''), ...lines.slice(1).map(line => line.replace(/^[ \t]+/, ''))];
    case 'bullet': case 'numbered': return [lines[0].replace(LIST, ''), ...lines.slice(1).map(line => line.replace(/^[ \t]+/, ''))];
    case 'divider': return [];
    default:
      if (block.kind.startsWith('heading')) return [lines[0].replace(HEADING, '').replace(/[ \t]+#+[ \t]*$/, '')];
      return lines;
  }
}

/** Kinds a block can turn into without losing text (tables, habit grids and images stay as they are). */
export const TURNABLE: BlockKind[] = ['paragraph', 'heading1', 'heading2', 'heading3', 'bullet', 'numbered', 'todo', 'quote', 'callout', 'toggle', 'code'];

/** Rewrites blocks[index] as another kind, keeping its words. Returns null for kinds that can't turn. */
export function turnInto(text: string, index: number, kind: BlockKind): BlockEdit | null {
  const blocks = parseBlocks(text);
  const block = blocks[index];
  if (!block || !TURNABLE.includes(kind) || ![...TURNABLE, 'heading4', 'heading5', 'heading6', 'math', 'divider'].includes(block.kind)) return null;
  if (block.kind === kind) return { text, caret: block.to };
  let lines = content(text, block);
  if (!lines.length) lines = [''];
  const pad = isListKind(block.kind) && isListKind(kind) ? ' '.repeat(block.depth) : '';
  let markdown: string;
  switch (kind) {
    case 'paragraph': markdown = lines.join('\n'); break;
    case 'heading1': case 'heading2': case 'heading3':
      markdown = '#'.repeat(Number(kind.at(-1))) + ' ' + lines.map(line => line.trim()).filter(Boolean).join(' '); break;
    case 'bullet': case 'numbered': case 'todo': {
      const marker = kind === 'bullet' ? '- ' : kind === 'numbered' ? '1. ' : '- [ ] ';
      markdown = [pad + marker + lines[0], ...lines.slice(1).map(line => (line ? pad + ' '.repeat(kind === 'numbered' ? 3 : 2) + line : line))].join('\n');
      break;
    }
    case 'quote': markdown = lines.map(line => (line ? '> ' + line : '>')).join('\n'); break;
    case 'callout': markdown = ['> [!note]', ...lines.map(line => (line ? '> ' + line : '>'))].join('\n'); break;
    case 'toggle': markdown = [`> [!toggle]+ ${lines[0].trim()}`.trimEnd(), ...lines.slice(1).map(line => (line ? '> ' + line : '>'))].join('\n'); break;
    case 'code': {
      const longest = Math.max(2, ...lines.map(line => /^ {0,3}(`+)/.exec(line)?.[1].length ?? 0));
      const run = '`'.repeat(longest + 1);
      markdown = [run, ...lines, run].join('\n'); break;
    }
    default: return null;
  }
  const caret = kind === 'code' ? block.from + markdown.lastIndexOf('\n') : block.from + markdown.length;
  return { text: text.slice(0, block.from) + markdown + text.slice(block.to), caret };
}

/**
 * The words blocks[index] gives a card of its own, and the range a link to that card takes in their place: a list item
 * keeps its marker, a heading takes its section along, and a selection that holds the block is taken whole.
 * Null for the card's title and its footnotes.
 */
export function cardChunk(text: string, index: number, anchor = -1, head = -1): { from: number; to: number; words: string; quoted: boolean } | null {
  const blocks = parseBlocks(text), notes = endNotes(text, blocks);
  const block = blocks[index];
  if (!block || (index === 0 && block.kind === 'heading1') || (notes >= 0 && index >= notes)) return null;
  let first = index, last = subtreeEnd(blocks, index);
  const low = Math.min(anchor, head), high = Math.max(anchor, head);
  if (high > low) {
    const chosen = blocks.flatMap((item, at) => (item.to > low && item.from < high ? [at] : []));
    if (chosen.includes(index)) { first = Math.min(first, chosen[0]); last = Math.max(last, subtreeEnd(blocks, chosen.at(-1)!)); }
  }
  if (first === 0 && blocks[0].kind === 'heading1') first = 1;
  if (first === index && last === index && block.kind.startsWith('heading')) {
    const level = Number(block.kind.at(-1));
    while (last + 1 < blocks.length && !(blocks[last + 1].kind.startsWith('heading') && Number(blocks[last + 1].kind.at(-1)) <= level)) last++;
  }
  if (notes >= 0) last = Math.min(last, notes - 1);
  const { from } = blocks[first], { to } = blocks[last];
  const words = text.slice(from, to);
  const root = blocks[first];
  if (!isListKind(root.kind) || subtreeEnd(blocks, first) < last) return { from, to, words, quoted: blocks.slice(first, last + 1).every(item => item.kind === 'quote') };
  const marker = (TODO.exec(words) ?? LIST.exec(words))![0].length, inside = LIST.exec(words)![0].length;
  const [line, ...rest] = words.slice(marker).split('\n');
  return { from: from + marker, to, quoted: false, words: [line, ...rest.map(item => item.slice(Math.min(inside, item.length - item.trimStart().length)))].join('\n') };
}

/** The text range a block occupies together with one separator, so removing it leaves tidy spacing. */
function removalRange(text: string, blocks: Block[], first: number, last: number): [number, number] {
  const from = blocks[first].from;
  const to = blocks[last].to;
  const next = blocks[last + 1];
  if (next) return [from, next.from];
  const previous = blocks[first - 1];
  if (previous) return [previous.to, to];
  return [from, to + (text.slice(to).match(/^\n*/)?.[0].length ?? 0)];
}

/** Deletes blocks[index] (with its nested items). */
export function deleteBlock(text: string, index: number): BlockEdit {
  const blocks = parseBlocks(text);
  const last = subtreeEnd(blocks, index);
  const [from, to] = removalRange(text, blocks, index, last);
  return { text: text.slice(0, from) + text.slice(to), caret: Math.min(from, text.length - (to - from)) };
}

/** Copies blocks[index] (with its nested items) right below itself. */
export function duplicateBlock(text: string, index: number): BlockEdit {
  const blocks = parseBlocks(text);
  const last = subtreeEnd(blocks, index);
  const copy = text.slice(blocks[index].from, blocks[last].to);
  const join = separator(blocks[index], blocks[index]);
  const at = blocks[last].to;
  return { text: text.slice(0, at) + join + copy + text.slice(at), caret: at + join.length + copy.length };
}

/**
 * Moves blocks[index] (with its nested items) so it sits before blocks[target]; target ===
 * blocks.length puts it at the end. Moving onto itself or inside its own nested items changes nothing.
 */
export function moveBlock(text: string, index: number, target: number): BlockEdit {
  const moved = placeBlock(text, index, target);
  const { text: result, place } = renumbered(text, moved.text);
  return { text: result, caret: place(moved.caret) };
}

function placeBlock(text: string, index: number, target: number): BlockEdit {
  const blocks = parseBlocks(text);
  const last = subtreeEnd(blocks, index);
  // The end is above the footnotes, not below them.
  const notes = endNotes(text, blocks);
  if (notes >= 0 && index < notes) target = Math.min(target, notes);
  if (target >= index && target <= last + 1) return { text, caret: blocks[index].to };
  const moving = text.slice(blocks[index].from, blocks[last].to);
  const [cutFrom, cutTo] = removalRange(text, blocks, index, last);
  const shift = (offset: number) => (offset >= cutTo ? offset - (cutTo - cutFrom) : offset);
  const without = text.slice(0, cutFrom) + text.slice(cutTo);
  if (target >= blocks.length) {
    // The block isn't last (that returned above), so the card's last block stays where it is.
    const end = shift(blocks.at(-1)!.to);
    const join = separator(blocks.at(-1)!, blocks[index]);
    return { text: without.slice(0, end) + join + moving + without.slice(end), caret: end + join.length + moving.length };
  }
  const before = blocks[target];
  const at = shift(before.from);
  const join = separator(blocks[index], before);
  // The gap in front of the moved block is redrawn for its new neighbour (a list stays tight).
  const previous = target - 1 > last ? blocks[target - 1] : target > 0 && target - 1 < index ? blocks[target - 1] : null;
  if (!previous) return { text: without.slice(0, at) + moving + join + without.slice(at), caret: at + moving.length };
  const end = shift(previous.to);
  const lead = separator(previous, blocks[index]);
  return { text: without.slice(0, end) + lead + moving + join + without.slice(at), caret: end + lead.length + moving.length };
}

/** The first of the footnotes that close the card, or -1. */
function endNotes(text: string, blocks: Block[]): number {
  let first = -1;
  for (let index = blocks.length - 1; index >= 0; index--) {
    if (blocks[index].kind !== 'paragraph' || !/^\[\^[^\]\s]+\]:/.test(text.slice(blocks[index].from, blocks[index].to))) break;
    first = index;
  }
  return first;
}

/** Moves list items first..last, each with what is nested in it, past the item above (or below); at the list's edge, past the passage there. */
function moveItems(text: string, blocks: Block[], first: number, last: number, anchor: number, head: number, up: boolean) {
  const same = { text, anchor, head };
  const inList = (index: number) => index >= 0 && index < blocks.length && isListKind(blocks[index].kind);
  const depth = Math.min(...blocks.slice(first, last + 1).map(block => block.depth));
  while (inList(last + 1) && blocks[last + 1].depth > Math.min(depth, blocks[last].depth)) last++;
  const chunk = [blocks[first].from, blocks[last].to];
  let beside: number[], loose = false;
  if (inList(up ? first - 1 : last + 1)) {
    if (up) {
      let other = first - 1;
      while (inList(other - 1) && blocks[other].depth > depth) other--;
      // The item it is nested in: above that, it needs another item to be nested in.
      if (blocks[other].depth < depth && !inList(other - 1)) return same;
      beside = [blocks[other].from, blocks[first - 1].to];
    } else {
      const other = last + 1;
      beside = [blocks[other].from, blocks[blocks[other].depth < depth ? other : subtreeEnd(blocks, other)].to];
    }
  } else {
    // Out of the list: past the whole passage beside it, with empty lines between them.
    const other = up ? first - 1 : last + 1, notes = endNotes(text, blocks);
    if (!blocks[other] || other === notes || (other === 0 && blocks[0].kind === 'heading1')) return same;
    beside = [blocks[other].from, blocks[other].to];
    loose = true;
  }
  const [a, b] = up ? [beside, chunk] : [chunk, beside];
  const spaced = (between: string) => (!loose || !between.trim() && between.split('\n').length > 2 ? between : '\n\n');
  const lower = text.slice(b[0], b[1]), gap = spaced(text.slice(a[1], b[0]));
  // What was on either side of the two: the rest of the list, or another passage.
  const before = a[0] > 0 && loose && !up && inList(first - 1) ? text.slice(0, blocks[first - 1].to) + '\n\n' : text.slice(0, a[0]);
  const following = blocks[(up ? last : last + 1) + 1];
  const after = loose && following ? (!up && isListKind(following.kind) ? '\n' : spaced(text.slice(b[1], following.from))) + text.slice(following.from) : text.slice(b[1]);
  const moved = before + lower + gap + text.slice(a[0], a[1]) + after;
  const shift = before.length - a[0] + (up ? a[0] - b[0] : lower.length + gap.length);
  const { text: result, place } = renumbered(text, moved);
  const at = (offset: number) => place(Math.max(chunk[0], Math.min(chunk[1], offset)) + shift);
  return { text: result, anchor: at(anchor), head: at(head) };
}

interface ListGroup { items: { index: number; at: number; digits: string }[] }

/** The numbered lists (and those nested in them) that touch from..to, and how far the lists reach. */
function numberedLists(text: string, blocks: Block[], from: number, to: number): { groups: ListGroup[]; from: number; to: number } {
  const groups: ListGroup[] = [];
  let low = from, high = to;
  for (let index = 0; index < blocks.length; index++) {
    if (!isListKind(blocks[index].kind)) continue;
    let end = index;
    while (end + 1 < blocks.length && isListKind(blocks[end + 1].kind)) end++;
    if (blocks[index].from <= to && blocks[end].to >= from) {
      low = Math.min(low, blocks[index].from); high = Math.max(high, blocks[end].to);
      const open = new Map<number, ListGroup>();
      for (let item = index; item <= end; item++) {
        const { depth } = blocks[item];
        for (const deeper of [...open.keys()]) if (deeper > depth) open.delete(deeper);
        const mark = /^([ \t]*)(\d{1,9})[.)]/.exec(text.slice(blocks[item].from, blocks[item].to));
        if (!mark) { open.delete(depth); continue; }
        if (!open.has(depth)) { const group = { items: [] }; open.set(depth, group); groups.push(group); }
        open.get(depth)!.items.push({ index: item, at: blocks[item].from + mark[1].length, digits: mark[2] });
      }
    }
    index = end;
  }
  return { groups, from: low, to: high };
}

/**
 * `after` with the numbered lists that an item left or joined counted in order again. A list keeps the number it
 * starts at, one whose numbers did not change is left as written, and `place` says where an offset went.
 */
function renumbered(before: string, after: string): { text: string; place: (offset: number) => number } {
  if (before === after) return { text: after, place: offset => offset };
  let start = 0, end = 0;
  const shorter = Math.min(before.length, after.length);
  while (start < shorter && before[start] === after[start]) start++;
  while (end < shorter - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const old = numberedLists(before, parseBlocks(before), start, before.length - end);
  const blocks = parseBlocks(after);
  const now = numberedLists(after, blocks, old.from, after.length - (before.length - old.to));
  const numbers = (group: ListGroup) => group.items.map(item => item.digits).join();
  const kept = new Set(old.groups.map(numbers));
  const starts = old.groups.map(group => Number(group.items[0].digits));
  const edits: { at: number; remove: number; insert: string }[] = [];
  for (const group of now.groups) {
    if (kept.has(numbers(group))) continue;
    const least = Math.min(...group.items.map(item => Number(item.digits)));
    const earlier = starts.filter(number => number <= least);
    let number = earlier.length ? Math.max(...earlier) : least;
    for (const { index, at, digits } of group.items) {
      const insert = String(number++);
      if (insert === digits) continue;
      edits.push({ at, remove: digits.length, insert });
      // A longer number moves the item's text along: the lines nested in it follow, or they would no longer be.
      const wider = insert.length - digits.length;
      if (wider <= 0) continue;
      const until = blocks[subtreeEnd(blocks, index)].to;
      for (let line = after.indexOf('\n', at) + 1; line > 0 && line <= until; line = after.indexOf('\n', line) + 1) {
        if (/[ \t]/.test(after[line] ?? '')) edits.push({ at: line, remove: 0, insert: ' '.repeat(wider) });
      }
    }
  }
  edits.sort((a, b) => a.at - b.at);
  let text = '', from = 0;
  for (const edit of edits) { text += after.slice(from, edit.at) + edit.insert; from = edit.at + edit.remove; }
  return { text: text + after.slice(from),
    place: offset => edits.reduce((sum, edit) => (edit.at + edit.remove <= offset ? sum + edit.insert.length - edit.remove : sum), offset) };
}

/**
 * Moves the whole blocks the selection touches past the one above (or below), keeping the selection on them:
 * a passage goes where a line would, and a list item past the item beside it. Null where lines should move instead (tables, code, the notes);
 * the same text back when there is nowhere to go (the title and the end notes stay put).
 */
export function moveSelection(text: string, anchor: number, head: number, up: boolean): { text: string; anchor: number; head: number } | null {
  const blocks = parseBlocks(text);
  const low = Math.min(anchor, head), high = Math.max(anchor, head);
  let first = blocks.findIndex(block => block.to >= low);
  let last = blocks.filter(block => block.from < high || block.from === low).length - 1;
  if (first < 0 || last < first) return null;
  const chosen = blocks.slice(first, last + 1);
  if (chosen.every(block => isListKind(block.kind))) return moveItems(text, blocks, first, last, anchor, head, up);
  if (chosen.some(block => ['table', 'habits', 'code', 'math'].includes(block.kind))) return null;
  const inList = (index: number) => isListKind(blocks[index]?.kind);
  while (inList(first) && inList(first - 1)) first--;
  while (inList(last) && inList(last + 1)) last++;
  const notes = endNotes(text, blocks), end = notes < 0 ? blocks.length : notes;
  if (last >= end) return null;
  let from = up ? first - 1 : last + 1, to = from;
  const same = { text, anchor, head };
  const titled = blocks[0].kind === 'heading1';
  if (from < 0 || to >= end || (titled && (first === 0 || (up && from === 0)))) return same;
  while (inList(from) && inList(from - 1) && up) from--;
  while (inList(to) && inList(to + 1) && !up) to++;
  const [a, b, c, d] = up ? [from, to, first, last] : [first, last, from, to];
  const upper = text.slice(blocks[a].from, blocks[b].to), lower = text.slice(blocks[c].from, blocks[d].to);
  // Blocks that touched were told apart by their kinds; in their new places only an empty line is sure to.
  const loose = (gap: string) => (gap.split('\n').length > 2 ? gap : '\n\n');
  const previous = a > 0 ? text.slice(blocks[a - 1].to, blocks[a].from) : '';
  const next = d + 1 < blocks.length ? text.slice(blocks[d].to, blocks[d + 1].from) : '';
  const lead = previous && !blocks[a - 1].kind.startsWith('heading') ? loose(previous) : previous;
  const start = a > 0 ? blocks[a - 1].to : blocks[a].from;
  const gap = loose(text.slice(blocks[b].to, blocks[c].from));
  const result = text.slice(0, start) + lead + lower + gap + upper + (next ? loose(next) : '')
    + text.slice(next ? blocks[d + 1].from : blocks[d].to);
  const shift = start + lead.length + (up ? 0 : lower.length + gap.length) - blocks[first].from;
  const place = (offset: number) => Math.max(blocks[first].from, Math.min(blocks[last].to, offset)) + shift;
  return { text: result, anchor: place(anchor), head: place(head) };
}

/** Ticks or clears the to-do that starts blocks[index]. */
export function toggleTodo(text: string, index: number): BlockEdit | null {
  const block = parseBlocks(text)[index];
  if (block?.kind !== 'todo') return null;
  const match = TODO.exec(text.slice(block.from, block.to));
  if (!match) return null;
  const box = block.from + match[0].indexOf('[') + 1;
  return { text: text.slice(0, box) + (match[3] === ' ' ? 'x' : ' ') + text.slice(box + 1), caret: block.to };
}

// MARK: Swift's habit tracker and to-do list (HabitTracker.swift, TodoList.swift)

export const HABIT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface HabitRow { name: string; checked: boolean[] }
export interface HabitTracker { title: string; rows: HabitRow[] }

/** Splits a table row as Swift does: `\|` is a literal bar, `\\` a backslash, other escapes kept. */
function tableCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (trimmed.length < 2 || !trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;
  const result: string[] = [];
  let part = '', escaped = false;
  for (const character of trimmed.slice(1, -1)) {
    if (escaped) {
      if (character !== '|' && character !== '\\') part += '\\';
      part += character; escaped = false;
    } else if (character === '\\') escaped = true;
    else if (character === '|') { result.push(part.trim()); part = ''; }
    else part += character;
  }
  if (escaped) part += '\\';
  result.push(part.trim());
  return result;
}

const habitCell = (value: string) => value.replaceAll('\n', ' ').replaceAll('\\', '\\\\').replaceAll('|', '\\|');

/** The weekly table alone (no title): the habit block. */
export function habitTable(rows: HabitRow[]): string {
  const lines = ['| Habit | ' + HABIT_DAYS.join(' | ') + ' |', '| --- | --- | --- | --- | --- | --- | --- | --- |'];
  for (const row of rows) {
    const cells = HABIT_DAYS.map((_, day) => (row.checked[day] ? 'X' : ''));
    lines.push('| ' + habitCell(row.name) + ' | ' + cells.join(' | ') + ' |');
  }
  return lines.join('\n');
}

/** Reads the weekly table (Swift's exact shape only, so ordinary tables are never converted). */
export function parseHabitTable(table: string): HabitRow[] | null {
  const lines = table.split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return null;
  const header = tableCells(lines[0]);
  if (!header || header.join('\u0000') !== ['Habit', ...HABIT_DAYS].join('\u0000')) return null;
  const rule = tableCells(lines[1]);
  if (!rule || rule.length !== 8 || !rule.every(cell => cell === '---')) return null;
  const rows: HabitRow[] = [];
  for (const line of lines.slice(2)) {
    const fields = tableCells(line);
    if (!fields || fields.length !== 8 || !fields.slice(1).every(cell => !cell || cell.toLowerCase() === 'x')) return null;
    rows.push({ name: fields[0], checked: fields.slice(1).map(cell => Boolean(cell)) });
  }
  return rows;
}

export const isHabitTable = (table: string) => parseHabitTable(table) !== null;

/** Swift's HabitTracker.markdown: the title as a heading, a blank line, the table. */
export function habitMarkdown(tracker: HabitTracker): string {
  const heading = tracker.title.replaceAll('\n', ' ').trim();
  return '# ' + (heading || 'Weekly habits') + '\n\n' + habitTable(tracker.rows) + '\n';
}

/** Swift's HabitTracker.fromMarkdown: a whole card that is a heading and the weekly table. */
export function habitFromMarkdown(text: string): HabitTracker | null {
  const lines = text.split(/\r\n|\r|\n/).filter(line => line.trim());
  if (lines.length < 3 || !lines[0].trim().startsWith('# ')) return null;
  const rows = parseHabitTable(lines.slice(1).join('\n'));
  if (!rows) return null;
  return { title: lines[0].trim().slice(2), rows };
}

/** Swift's HabitTracker.typstMarkup: the title, then a grid of drawn boxes whose header repeats. */
export function habitTypst(tracker: HabitTracker): string {
  const literal = (value: string) => '"' + value.replaceAll('\n', ' ').replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
  const heading = tracker.title.replaceAll('\n', ' ').trim();
  const cells = tracker.rows.map(row => `[#text(${literal(row.name)})], ` + HABIT_DAYS.map((_, day) => `kcheck(${Boolean(row.checked[day])})`).join(', '));
  return `#block(below: 0.7em, text(size: 1.3em, weight: "bold", ${literal(heading || 'Weekly habits')}))
#set par(justify: false)
#layout(size => {
  let day = calc.min(24pt, calc.max(14pt, size.width * 0.48 / 7))
  table(
    columns: (1fr,) + (day,) * 7,
    align: (x, y) => (if x == 0 { left } else { center }) + horizon,
    inset: (x: 3pt, y: 4pt),
    table.header([], ..(${HABIT_DAYS.map(day => `"${day}"`).join(', ')}).map(d => text(size: if day < 18pt { 0.62em } else { 0.75em }, weight: "medium", d))),
    ${cells.join(',\n    ')}
  )
})`;
}

/** Ticks or clears one day of one habit in the habit block blocks[index]. */
export function toggleHabit(text: string, index: number, row: number, day: number): BlockEdit | null {
  const block = parseBlocks(text)[index];
  if (block?.kind !== 'habits') return null;
  const rows = parseHabitTable(text.slice(block.from, block.to));
  if (!rows?.[row] || day < 0 || day > 6) return null;
  rows[row].checked[day] = !rows[row].checked[day];
  const table = habitTable(rows);
  return { text: text.slice(0, block.from) + table + text.slice(block.to), caret: block.from + table.length };
}

/** Adds a habit (an empty row) to the habit block blocks[index]; the caret lands in its name cell. */
export function addHabit(text: string, index: number, name = ''): BlockEdit | null {
  const block = parseBlocks(text)[index];
  if (block?.kind !== 'habits') return null;
  const rows = parseHabitTable(text.slice(block.from, block.to));
  if (!rows) return null;
  rows.push({ name, checked: Array(7).fill(false) });
  const table = habitTable(rows);
  return { text: text.slice(0, block.from) + table + text.slice(block.to), caret: block.from + table.lastIndexOf('\n') + 2 + habitCell(name).length + 1 };
}

/** Removes one habit (row) from the habit block blocks[index]. */
export function removeHabit(text: string, index: number, row: number): BlockEdit | null {
  const block = parseBlocks(text)[index];
  if (block?.kind !== 'habits') return null;
  const rows = parseHabitTable(text.slice(block.from, block.to));
  if (!rows?.[row]) return null;
  rows.splice(row, 1);
  const table = habitTable(rows);
  return { text: text.slice(0, block.from) + table + text.slice(block.to), caret: block.from + table.length };
}

/** Renames one habit in the habit block blocks[index]. */
export function renameHabit(text: string, index: number, row: number, name: string): BlockEdit | null {
  const block = parseBlocks(text)[index];
  if (block?.kind !== 'habits') return null;
  const rows = parseHabitTable(text.slice(block.from, block.to));
  if (!rows?.[row]) return null;
  rows[row].name = name.replaceAll('\n', ' ');
  const table = habitTable(rows);
  return { text: text.slice(0, block.from) + table + text.slice(block.to), caret: block.from + table.length };
}

export interface TodoItem { text: string; done: boolean }
export interface TodoList { title: string; rows: TodoItem[] }

/** Swift's marker: a card that starts with it opens in Swift's To-Do List editor. */
export const TODO_MARKER = '<!-- cardify:todo -->';
const singleLine = (value: string) => value.split(/\r\n|\r|\n/).join(' ');

/** Swift's TodoList.printMarkdown (no marker): what is printed. */
export function todoPrintMarkdown(list: TodoList): string {
  const heading = singleLine(list.title);
  return ['# ' + (heading || 'To-do list'), '', ...list.rows.map(row => `- [${row.done ? 'x' : ' '}] ` + singleLine(row.text))].join('\n') + '\n';
}

/** Swift's TodoList.markdown: the marker, a blank line, then the printed list. */
export const todoMarkdown = (list: TodoList) => TODO_MARKER + '\n\n' + todoPrintMarkdown(list);

/** Swift's TodoList.fromMarkdown: only its exact file shape, so other Markdown is left alone. */
export function todoFromMarkdown(text: string): TodoList | null {
  const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.length < 4 || lines[0] !== TODO_MARKER || lines[1] !== '' || !lines[2].startsWith('# ') || lines[3] !== '') return null;
  const title = lines[2].slice(2);
  if (!title) return null;
  const rows: TodoItem[] = [];
  for (const line of lines.slice(4)) {
    const prefix = line.slice(0, 6);
    if (prefix !== '- [ ] ' && prefix !== '- [x] ' && prefix !== '- [X] ') return null;
    rows.push({ text: line.slice(6), done: prefix !== '- [ ] ' });
  }
  return { title, rows };
}

// MARK: Tables (GitHub-flavoured Markdown, as Obsidian and Swift's preview read them)

export type ColumnAlign = 'left' | 'center' | 'right' | null;
export interface Table { header: string[]; align: ColumnAlign[]; rows: string[][] }

/** Splits a table row as GitHub does: only `\\|` keeps a bar inside a cell (code spans too). */
function rowCells(line: string): string[] | null {
  let body = line.trim();
  if (!body.includes('|')) return null;
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map(cell => cell.trim().replace(/(?<!\\)<br\s*\/?>/gi, '\n'));
}

/** Reads a table block; null when the second line isn't a delimiter row of the same width. */
export function parseTable(markdown: string): Table | null {
  const lines = markdown.split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return null;
  const header = rowCells(lines[0]);
  const rule = rowCells(lines[1]);
  if (!header || !rule || rule.length !== header.length || !rule.every(cell => /^:?-+:?$/.test(cell))) return null;
  const align = rule.map(cell => (cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : cell.startsWith(':') ? 'left' : null));
  const rows: string[][] = [];
  for (const line of lines.slice(2)) {
    const cells = rowCells(line) ?? [line.trim()];
    if (cells.length > header.length) return null; // Never discard excess fields on edit.
    rows.push(header.map((_, index) => cells[index] ?? ''));
  }
  return { header, align, rows };
}

/** A cell's text as one Markdown line: newlines become hard breaks and bars are escaped. */
const tableCell = (value: string) => value.replace(/\r\n?|\n/g, '<br>').replace(/(?<!\\)\|/g, '\\|').trim();

/** Writes the table as Markdown with the columns padded to line up, as people format them by hand. */
export function tableMarkdown(table: Table): string {
  const columns = table.header.length;
  const cells = [table.header, ...table.rows].map(row => Array.from({ length: columns }, (_, index) => tableCell(row[index] ?? '')));
  // A long research note should not expand every row in a spreadsheet.
  const widths = table.header.map(() => 3);
  if (cells.length * columns <= 1000) {
    for (const row of cells) row.forEach((value, i) => {
      const length = [...value].length;
      if (length <= 60) widths[i] = Math.max(widths[i], length);
    });
  }
  const pad = (value: string, index: number) => {
    const length = [...value].length;
    return length > 60 ? value : value + ' '.repeat(Math.max(0, widths[index] - length));
  };
  const rule = widths.map((width, index) => {
    const align = table.align[index] ?? null;
    const dashes = '-'.repeat(Math.max(1, width - (align === 'center' ? 2 : align ? 1 : 0)));
    return align === 'center' ? `:${dashes}:` : align === 'right' ? `${dashes}:` : align === 'left' ? `:${dashes}` : dashes;
  });
  const line = (row: string[]) => '| ' + row.map(pad).join(' | ') + ' |';
  return [line(cells[0]), '| ' + rule.join(' | ') + ' |', ...cells.slice(1).map(line)].join('\n');
}

/** Applies change to the table block blocks[index] and writes it back (null if it isn't a table). */
export function editTable(text: string, index: number, change: (table: Table) => void): BlockEdit | null {
  const block = parseBlocks(text)[index];
  if (block?.kind !== 'table') return null;
  const table = parseTable(text.slice(block.from, block.to));
  if (!table) return null;
  change(table);
  if (!table.header.length) return deleteBlock(text, index);
  const markdown = tableMarkdown(table);
  return { text: text.slice(0, block.from) + markdown + text.slice(block.to), caret: block.from + markdown.length };
}

/** Row -1 is the header. */
export const setTableCell = (text: string, index: number, row: number, column: number, value: string) =>
  editTable(text, index, table => { if (row < 0) table.header[column] = value; else if (table.rows[row]) table.rows[row][column] = value; });

export const addTableRow = (text: string, index: number, at?: number) =>
  editTable(text, index, table => table.rows.splice(at ?? table.rows.length, 0, table.header.map(() => '')));

export const addTableColumn = (text: string, index: number, at?: number) =>
  editTable(text, index, table => {
    const position = at ?? table.header.length;
    table.header.splice(position, 0, '');
    table.align.splice(position, 0, null);
    for (const row of table.rows) row.splice(position, 0, '');
  });

export const removeTableRow = (text: string, index: number, row: number) =>
  editTable(text, index, table => { table.rows.splice(row, 1); });

export const removeTableColumn = (text: string, index: number, column: number) =>
  editTable(text, index, table => {
    table.header.splice(column, 1);
    table.align.splice(column, 1);
    for (const row of table.rows) row.splice(column, 1);
  });

export const alignTableColumn = (text: string, index: number, column: number, align: ColumnAlign) =>
  editTable(text, index, table => { table.align[column] = align; });

// MARK: Callouts (Obsidian's "> [!type] Title")

export const CALLOUT_NAMES: Record<string, string> = {
  note: 'Note', tip: 'Tip', hint: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution', danger: 'Danger',
  info: 'Info', todo: 'To-do', toggle: 'Toggle', question: 'Question', quote: 'Quote', example: 'Example', abstract: 'Summary', summary: 'Summary',
};

export const CALLOUT_HEADER = /^( {0,3}>[ \t]*)\[!([A-Za-z][\w-]*)\][+-]?[ \t]*(.*)$/;

/** What a callout is called: its own title if it has one, else its type's name. */
export function calloutTitle(type: string, title = ''): string {
  return title.trim() || CALLOUT_NAMES[type.toLowerCase()] || type[0].toUpperCase() + type.slice(1);
}

/** A callout's first line as printed: the marker becomes its title in bold, inside the quote. */
export function printedCalloutLine(line: string): string | null {
  const match = CALLOUT_HEADER.exec(line);
  if (!match) return null;
  return `${match[1]}**${calloutTitle(match[2], match[3]).replaceAll('*', '\\*')}**`;
}

// MARK: Toggles (Obsidian's foldable callouts: "> [!type]- Title" is folded, "+" open)

/** Whether the callout starting at `from` is folded, open, or not foldable (null). */
export function calloutFold(text: string, from: number): 'folded' | 'open' | null {
  const line = text.slice(from, text.indexOf('\n', from) < 0 ? text.length : text.indexOf('\n', from));
  const match = /^ {0,3}>[ \t]*\[![A-Za-z][\w-]*\]([+-])/.exec(line);
  return match ? (match[1] === '-' ? 'folded' : 'open') : null;
}

/** Folds or opens the callout starting at `from` by rewriting its one fold character (kept in the file, as Obsidian does). */
export function setCalloutFold(text: string, from: number, folded: boolean): BlockEdit | null {
  const end = text.indexOf('\n', from) < 0 ? text.length : text.indexOf('\n', from);
  const match = /^( {0,3}>[ \t]*\[![A-Za-z][\w-]*\])([+-]?)/.exec(text.slice(from, end));
  if (!match) return null;
  const at = from + match[1].length;
  return { text: text.slice(0, at) + (folded ? '-' : '+') + text.slice(at + match[2].length), caret: end + (match[2] ? 0 : 1) };
}
