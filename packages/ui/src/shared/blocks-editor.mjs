// Notion-style blocks in the live editor (new: Swift has none), over core/blocks.ts. The card stays
// Markdown: every action here is an ordinary edit of its lines, so undo, autosave and Swift work
// as before. What the writer gets:
//   • "/" at the start of a line: a menu of blocks to insert (text, headings, lists, to-do, quote,
//     callout, code, math, divider, table, habit tracker);
//   • a handle beside the block under the pointer: + inserts a block below, ⋮⋮ opens the block's
//     menu (turn into, duplicate, delete, move) or drags the block (with its nested items) elsewhere;
//   • to-do boxes that tick with a click, and Swift's habit table drawn as a weekly grid.
// Only hover, clicks and drags parse the whole card; typing costs one cheap scan for habit tables.
import { startCompletion, pickedCompletion } from '@codemirror/autocomplete';
import { isolateHistory } from '@codemirror/commands';
import { EditorSelection, EditorState, Prec, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType } from '@codemirror/view';

import {
  calloutFold, setCalloutFold,
  addHabit, bodyStart, cardChunk, calloutTitle as calloutName, addTableColumn, addTableRow, alignTableColumn, blockAt, parseTable, removeTableColumn, removeTableRow, setTableCell, blockTemplate, deleteBlock, duplicateBlock, HABIT_DAYS, insertBlock, moveBlock, moveSelection, parseBlocks,
  parseHabitTable, removeHabit, renameHabit, subtreeEnd, toggleHabit, toggleTodo, turnInto, TURNABLE,
} from '@notebauer/core/blocks.ts';
import { wordsNow } from './spelling.mjs';

export const BLOCK_CHOICES = [
  { kind: 'paragraph', label: 'Text', keywords: 'text paragraph plain', icon: 'T', section: 'Basic', description: 'Plain writing' },
  { kind: 'heading1', label: 'Heading 1', keywords: 'heading title h1', icon: 'H1', section: 'Basic', description: 'Large section heading', hint: '#' },
  { kind: 'heading2', label: 'Heading 2', keywords: 'heading subtitle h2', icon: 'H2', section: 'Basic', description: 'Medium section heading', hint: '##' },
  { kind: 'heading3', label: 'Heading 3', keywords: 'heading h3', icon: 'H3', section: 'Basic', description: 'Small section heading', hint: '###' },
  { kind: 'bullet', label: 'Bulleted list', keywords: 'bullet bulleted list unordered', icon: '•', section: 'Lists', description: 'A simple list', hint: '-' },
  { kind: 'numbered', label: 'Numbered list', keywords: 'numbered list ordered', icon: '1.', section: 'Lists', description: 'A list in order', hint: '1.' },
  { kind: 'todo', label: 'To-do', keywords: 'todo to-do task check checkbox', icon: '☐', section: 'Lists', description: 'Tasks to tick off', hint: '- [ ]' },
  { kind: 'toggle', label: 'Toggle', keywords: 'toggle fold collapse details', icon: '▸', section: 'Lists', description: 'Hide details under a line' },
  { kind: 'quote', label: 'Quote', keywords: 'quote blockquote citation', icon: '❝', section: 'Blocks', description: 'A passage set apart', hint: '>' },
  { kind: 'callout', label: 'Callout', keywords: 'callout note tip warning admonition', icon: '!', section: 'Blocks', description: 'A note that stands out' },
  { kind: 'code', label: 'Code', keywords: 'code fence typst', icon: '{}', section: 'Blocks', description: 'Code or Typst, as written', hint: '```' },
  { kind: 'math', label: 'Math', keywords: 'math equation latex formula', icon: '∑', section: 'Blocks', description: 'An equation, typeset', hint: '$$' },
  { kind: 'divider', label: 'Divider', keywords: 'divider rule line separator hr', icon: '—', section: 'Blocks', description: 'A line between parts', hint: '---' },
  { kind: 'table', label: 'Table', keywords: 'table grid rows columns', icon: '▦', section: 'Insert', description: 'Rows and columns' },
  { kind: 'habits', label: 'Habit tracker', keywords: 'habit habits tracker weekly week', icon: '✓', section: 'Insert', description: 'A week of habits to tick' },
  { kind: 'image', label: 'Image', keywords: 'image picture photo figure', icon: '▣', section: 'Insert', description: 'A picture from a file' },
  // Opens the app's Insert or Edit Diagram sheet (flowchart, timeline, plane, Venn) at this line.
  { kind: 'diagram', label: 'Diagram', keywords: 'diagram flowchart timeline venn chart plane', icon: '◇', section: 'Insert', description: 'Flowchart, timeline, Venn…' },
];
const SECTIONS = ['Basic', 'Lists', 'Blocks', 'Insert'].map((name, rank) => ({ name, rank }));

/**
 * Which choices a query finds, best first: every word of the query must start a word of the name or its
 * keywords ("head 2", "to-do", "h1"); names that start with the query come first. Exported for tests.
 */
export function matchBlockChoices(query, choices = BLOCK_CHOICES) {
  const words = query.toLowerCase().split(/[\s]+/).filter(Boolean);
  if (!words.length) return choices.map(choice => ({ choice, score: 0 }));
  const found = [];
  for (const choice of choices) {
    const label = choice.label.toLowerCase();
    const terms = `${label} ${choice.keywords}`.split(/[\s-]+/).concat(label, choice.keywords.split(' '));
    if (!words.every(word => terms.some(term => term.startsWith(word) || term.startsWith(word.replace(/-/g, ''))))) continue;
    const whole = words.join(' ');
    found.push({ choice, score: label.startsWith(whole) ? 2 : label.split(/[\s-]+/).some(part => part.startsWith(words[0])) ? 1 : 0 });
  }
  return found.sort((a, b) => b.score - a.score);
}
const LABELS = Object.fromEntries(BLOCK_CHOICES.map(choice => [choice.kind, choice.label]));

/** Replaces the whole text with next by its smallest differing span, so marks and undo stay local. */
function change(view, next, caret, userEvent = 'input.block') {
  const current = view.state.doc.toString();
  if (current === next) return false;
  let start = 0;
  const max = Math.min(current.length, next.length);
  while (start < max && current.charCodeAt(start) === next.charCodeAt(start)) start++;
  let end = 0;
  while (end < max - start && current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)) end++;
  view.dispatch({
    changes: { from: start, to: current.length - end, insert: next.slice(start, next.length - end) },
    selection: caret == null ? undefined : { anchor: Math.min(caret, next.length) },
    scrollIntoView: caret != null, userEvent,
  });
  return true;
}

// ⌥↑ and ⌥↓ move the paragraph, quotation or heading (or all that are selected), not one line of it.
const moveBlocks = up => view => {
  const { anchor, head } = view.state.selection.main;
  if (view.state.selection.ranges.length > 1) return false;
  const text = view.state.doc.toString();
  const moved = moveSelection(text, anchor, head, up);
  if (!moved) return false;
  if (moved.text === text) return true;
  let start = 0, end = 0;
  while (text[start] === moved.text[start]) start++;
  while (end < Math.min(text.length, moved.text.length) - start && text.at(-1 - end) === moved.text.at(-1 - end)) end++;
  view.dispatch({ changes: { from: start, to: text.length - end, insert: moved.text.slice(start, moved.text.length - end) },
    selection: { anchor: moved.anchor, head: moved.head }, scrollIntoView: true,
    annotations: isolateHistory.of('full'), userEvent: 'move.line' });
  return true;
};

const apply = (view, edit, focus = true) => {
  if (!edit) return false;
  const changed = change(view, edit.text, edit.caret);
  if (focus) view.focus();
  return changed;
};

/**
 * "/" at the start of a line (after any indent), or after a space mid-line: the block menu as completions.
 * The query may hold spaces ("/heading 2"); the menu closes once nothing matches a query with a space, so
 * an ordinary slash in prose ("and/or", "1/2") never gets in the way. Mid-line, the block goes on its own
 * line below the current one.
 */
export function slashCompletion(context, openNewSource) {
  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.sliceDoc(line.from, context.pos);
  const match = /^([ \t]*)\/([\w-]+(?: [\w-]*){0,3}|)$/.exec(before)
    ?? /^(.*\S[ \t]+)\/([\w-]+(?: [\w-]*){0,3}|)$/.exec(before);
  if (!match || context.state.readOnly) return null;
  const inline = Boolean(match[1].trim());
  if (!inline && context.state.sliceDoc(context.pos, line.to).trim()) return null;
  if (inline && /^\s*(```|~~~|\$\$|\|)/.test(line.text)) return null; // not inside code, math or table source
  const query = match[2];
  const choices = BLOCK_CHOICES
    .filter(choice => choice.kind !== 'image' || imagePickers.has(context.view))
    .filter(choice => choice.kind !== 'diagram' || diagramOpeners.has(context.view));
  if (openNewSource) choices.push({ kind: 'citation', label: 'Citation', keywords: 'cite new source bibliography', icon: '§', section: 'Insert', description: 'Open New Source' });
  if (cardQuoters.get(context.view)?.available()) choices.push({ kind: 'card', label: 'Card', keywords: 'card quote passage research', icon: '❝', section: 'Insert', description: 'A passage from your cards' });
  const found = matchBlockChoices(query, choices);
  if (!found.length && /\s/.test(query)) return null;
  const slash = line.from + match[1].length;
  const from = slash;
  return {
    from, to: inline ? context.pos : line.to, filter: false,
    options: found.map(({ choice }, index) => ({
        label: choice.label, type: 'notebauer-block', boost: -index, detail: choice.icon,
        notebauerBlock: choice,
        section: query ? undefined : SECTIONS.find(section => section.name === choice.section),
        apply(view, completion, applyFrom, applyTo) {
          if (choice.kind === 'citation' || choice.kind === 'card') {
            view.dispatch({ changes: { from: applyFrom, to: context.pos, insert: '' }, selection: { anchor: applyFrom },
              annotations: pickedCompletion.of(completion), userEvent: 'input.complete' });
            if (choice.kind === 'card') cardQuoters.get(view)?.open(); else openNewSource();
            return;
          }
          if (inline) {
            // Mid-line: the "/query" goes, and the block starts on a new line after this one.
            const { doc } = view.state;
            const current = doc.lineAt(applyFrom);
            const kept = (doc.sliceString(current.from, applyFrom).replace(/[ \t]+$/, '') + doc.sliceString(applyTo, current.to));
            const template = slashTemplate(choice.kind);
            const nests = ['bullet', 'numbered', 'todo'].includes(choice.kind);
            const listLine = /^[ \t]*([-*+]|\d{1,9}[.)])([ \t]|$)/.test(kept);
            const gap = nests && listLine ? '\n' : '\n\n';
            const next = current.number < doc.lines ? doc.line(current.number + 1).text : '';
            const tail = next.trim() ? '\n' : '';
            if (choice.kind === 'table') pendingCell = { row: -1, col: 0 };
            if (choice.kind === 'image' || choice.kind === 'diagram') {
              view.dispatch({ changes: { from: current.from, to: current.to, insert: kept + '\n\n' },
                selection: { anchor: current.from + kept.length + 2 }, annotations: pickedCompletion.of(completion), userEvent: 'input.complete' });
              if (choice.kind === 'diagram') diagramOpeners.get(view)?.();
              else void imagePickers.get(view)?.().then(markdown => {
                if (!markdown) return;
                const at = view.state.selection.main.head;
                view.dispatch({ changes: { from: at, insert: markdown }, selection: { anchor: at + markdown.length }, userEvent: 'input.block' });
                view.focus();
              }, () => {});
              return;
            }
            const insert = kept + gap + template.markdown + tail;
            view.dispatch({ changes: { from: current.from, to: current.to, insert },
              selection: { anchor: current.from + kept.length + gap.length + template.caret },
              annotations: pickedCompletion.of(completion), userEvent: 'input.complete' });
            return;
          }
          // A list keeps the line's indent (it nests); any other block starts at the margin.
          const nests = ['bullet', 'numbered', 'todo'].includes(choice.kind);
          const start = nests ? applyFrom : line.from;
          const template = slashTemplate(choice.kind);
          // A block typed against other text gets blank lines around it, so Markdown keeps it apart
          // (a table or fence right under a paragraph would otherwise join it; so would plain text).
          // Lists stay tight.
          const { doc } = view.state;
          const near = number => (number >= 1 && number <= doc.lines ? doc.line(number).text : '');
          const listLine = text => /^[ \t]*([-*+]|\d{1,9}[.)])([ \t]|$)/.test(text);
          const apart = text => Boolean(text.trim()) && !(nests && listLine(text));
          const before = apart(near(line.number - 1)) ? '\n' : '';
          const after = apart(near(line.number + 1)) ? '\n' : '';
          if (choice.kind === 'table') pendingCell = { row: -1, col: 0 }; // straight into the first cell
          if (choice.kind === 'diagram') {
            // The "/diagram" goes; the sheet inserts the diagram block at the caret when applied.
            view.dispatch({ changes: { from: start, to: applyTo, insert: '' }, selection: { anchor: start },
              annotations: pickedCompletion.of(completion), userEvent: 'input.complete' });
            diagramOpeners.get(view)?.();
            return;
          }
          if (choice.kind === 'image') {
            // The "/image" goes; the picked file is copied into Attachments and its Markdown put here.
            view.dispatch({ changes: { from: start, to: applyTo, insert: '' }, selection: { anchor: start },
              annotations: pickedCompletion.of(completion), userEvent: 'input.complete' });
            void imagePickers.get(view)?.().then(markdown => {
              if (!markdown) return;
              const { doc } = view.state;
              const at = start <= doc.length && !doc.lineAt(start).text.trim() ? doc.lineAt(start).from : view.state.selection.main.head;
              const line = doc.lineAt(at);
              const pad = number => (number >= 1 && number <= doc.lines && doc.line(number).text.trim() ? '\n' : '');
              const insert = pad(line.number - 1) + markdown + pad(line.number + 1);
              view.dispatch({ changes: { from: line.from, to: line.to, insert }, selection: { anchor: line.from + insert.length }, userEvent: 'input.block' });
              view.focus();
            }, () => {});
            return;
          }
          view.dispatch({
            changes: { from: start, to: applyTo, insert: before + template.markdown + after },
            selection: { anchor: start + before.length + template.caret },
            annotations: pickedCompletion.of(completion), userEvent: 'input.complete',
          });
        },
      })),
  };
}

/** A block as the / menu puts it in: a divider leaves the caret on a fresh line below it (typing on the "---"
 * line would turn the rule back into text). */
function slashTemplate(kind) {
  return kind === 'divider' ? { markdown: '---\n', caret: 4 } : blockTemplate(kind);
}

/** The / menu's rows: the name with a line of description under it, and the Markdown shortcut at the right. */
export const blockOptionParts = [
  { position: 55, render(completion) {
    const choice = completion.notebauerBlock;
    if (!choice) return null;
    const box = document.createElement('span');
    box.className = 'nb-slash-description';
    box.textContent = choice.description ?? '';
    return box;
  } },
  { position: 90, render(completion) {
    const choice = completion.notebauerBlock;
    if (!choice?.hint) return null;
    const hint = document.createElement('kbd');
    hint.className = 'nb-slash-hint';
    hint.textContent = choice.hint;
    hint.title = `Or type ${choice.hint} at the start of a line`;
    return hint;
  } },
];

// MARK: Handles

function blocksOf(view, cache) {
  if (cache.doc !== view.state.doc) { cache.doc = view.state.doc; cache.blocks = parseBlocks(view.state.doc.toString()); }
  return cache.blocks;
}

// Drawn icons, so the dots and the plus keep their proportions at any text size (the ⋮⋮ characters
// were tiny beside large writing and their spacing depended on the font).
const ICONS = {
  '+': '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>',
  grip: '<svg viewBox="0 0 16 16" aria-hidden="true">' + [5.5, 10.5].flatMap(x => [3.5, 8, 12.5].map(y =>
    `<circle cx="${x}" cy="${y}" r="1.5" fill="currentColor"/>`)).join('') + '</svg>',
};
function button(className, label, text) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.setAttribute('aria-label', label);
  element.title = label;
  // Drawn icons for the block handle; every other button (the habit grid's) keeps its own text.
  if (ICONS[text]) element.innerHTML = ICONS[text]; else element.textContent = text;
  element.tabIndex = -1;
  return element;
}

/** Turn Into ▸ Card: the block (or the selection that holds it) becomes a card, and a link to it stays here. */
function turnIntoCard(view, index) {
  const text = view.state.doc.toString(), { anchor, head } = view.state.selection.main;
  const chunk = cardChunk(text, index, anchor, head);
  if (!chunk?.words.trim()) return null;
  return () => cardMakers.get(view).run(chunk, text, link => {
    const from = wordsNow(view.state, text, chunk.from, text.slice(chunk.from, chunk.to));
    if (from < 0) return false;
    view.dispatch({ changes: { from, to: from + chunk.to - chunk.from, insert: link }, selection: { anchor: from + link.length },
      annotations: isolateHistory.of('full'), userEvent: 'input' });
    view.focus();
    return true;
  });
}

function menuItems(view, index) {
  const text = view.state.doc.toString();
  const blocks = parseBlocks(text);
  const block = blocks[index];
  if (!block) return [];
  const last = subtreeEnd(blocks, index);
  const turnable = TURNABLE.includes(block.kind) || ['heading4', 'heading5', 'heading6', 'math', 'divider'].includes(block.kind);
  const card = cardMakers.get(view)?.available() ? turnIntoCard(view, index) : null;
  const items = [
    { label: 'Turn Into', disabled: !turnable && !card, children: (turnable ? TURNABLE : []).filter(kind => kind !== block.kind)
      .map(kind => ({ label: LABELS[kind], run: () => apply(view, turnInto(view.state.doc.toString(), index, kind)) })).concat(card ? { label: 'Card', run: card } : []) },
    { label: 'Duplicate', run: () => apply(view, duplicateBlock(view.state.doc.toString(), index)) },
    { label: 'Move Up', disabled: index === 0, run: () => apply(view, moveBlock(view.state.doc.toString(), index, index - 1)) },
    { label: 'Move Down', disabled: last + 1 >= blocks.length, run: () => apply(view, moveBlock(view.state.doc.toString(), index, subtreeEnd(blocks, last + 1) + 1)) },
    '-',
    ...(block.kind === 'habits' ? [{ label: 'Add Habit', run: () => apply(view, addHabit(view.state.doc.toString(), index)) }, '-'] : []),
    { label: 'Delete', run: () => apply(view, deleteBlock(view.state.doc.toString(), index)) },
  ];
  return items;
}

/** A small DOM menu for editors whose page supplies no menu of its own (side editors, mobile). */
export function fallbackMenu(event, items) {
  document.querySelector('.nb-block-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'nb-block-menu';
  menu.setAttribute('role', 'menu');
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside, true); };
  const outside = pointer => { if (!menu.contains(pointer.target)) close(); };
  const add = (item, depth = 0) => {
    if (item === '-') { menu.append(Object.assign(document.createElement('hr'), { className: 'nb-block-menu-separator' })); return; }
    if (item.children) { for (const child of item.children) add({ ...child, label: `${item.label}: ${child.label}` }, depth + 1); return; }
    const entry = button('nb-block-menu-item', item.label, item.label);
    entry.disabled = Boolean(item.disabled);
    entry.setAttribute('role', 'menuitem');
    entry.addEventListener('click', () => { close(); item.run(); });
    menu.append(entry);
  };
  items.forEach(item => add(item));
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;
  document.body.append(menu);
  document.addEventListener('pointerdown', outside, true);
}

const blockHandles = blockMenu => ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.cache = {};
    this.index = -1;
    this.dom = document.createElement('div');
    this.dom.className = 'nb-block-handle';
    this.dom.hidden = true;
    this.add = button('nb-block-add', 'Add a block below', '+');
    this.grip = button('nb-block-grip', 'Drag to move, click for block actions', 'grip');
    this.dom.append(this.add, this.grip);
    this.indicator = document.createElement('div');
    this.indicator.className = 'nb-block-drop';
    this.indicator.hidden = true;
    view.dom.append(this.dom, this.indicator);
    this.move = event => this.hover(event);
    this.leave = event => { if (!this.dragging && !this.dom.contains(event.relatedTarget)) this.dom.hidden = true; };
    view.dom.addEventListener('pointermove', this.move);
    view.dom.addEventListener('pointerleave', this.leave);
    this.add.addEventListener('mousedown', event => event.preventDefault());
    this.add.addEventListener('click', () => this.insertBelow());
    this.grip.addEventListener('mousedown', event => event.preventDefault());
    this.grip.addEventListener('pointerdown', event => this.press(event));
  }

  usable() { return !this.view.state.readOnly && this.view.dom.classList.contains('nb-live-mode'); }

  hover(event) {
    if (this.dragging || !this.usable()) return;
    // A finger has no hover: the handle is for a mouse, trackpad or Pencil hovering (iPad).
    if (event.pointerType === 'touch') { this.dom.hidden = true; return; }
    if (this.dom.contains(event.target)) return;
    const content = this.view.contentDOM.getBoundingClientRect();
    if (event.clientY < content.top || event.clientY > content.bottom) { this.dom.hidden = true; return; }
    const line = this.view.lineBlockAtHeight(event.clientY - this.view.documentTop);
    const blocks = blocksOf(this.view, this.cache);
    const index = blockAt(blocks, line.from);
    const block = blocks[index];
    if (!block || line.from > block.to) { this.dom.hidden = true; this.index = -1; return; }
    this.index = index;
    this.place(block);
  }

  place(block) {
    // Aligned with the block's first line of text (a line box can start above its glyphs).
    const coords = this.view.coordsAtPos(block.from, 1) ?? this.view.coordsAtPos(block.from, -1);
    if (!coords) { this.dom.hidden = true; return; }
    this.dom.hidden = false;
    const content = this.view.contentDOM.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(this.view.contentDOM).paddingLeft) || 0;
    const indent = block.depth ? this.view.defaultCharacterWidth * block.depth : 0;
    // Sized from the writing's text size (not the block's: a heading keeps the same handle), centred on the first line.
    const body = this.view.contentDOM.querySelector('.cm-line:not(.nb-heading)') ?? this.view.contentDOM;
    const size = parseFloat(getComputedStyle(body).fontSize) || 16;
    this.dom.style.fontSize = `${Math.min(Math.max(size, 13), 26)}px`;
    const height = this.dom.offsetHeight;
    const width = this.dom.offsetWidth;
    const origin = this.origin(this.dom);
    // Kept inside the visible writing: a block whose first line is scrolled away put the handle above the editor,
    // over the tab bar (Wilbur, 17 Dec). It stays at the top of the view while the rest of that block shows.
    const visible = this.view.scrollDOM.getBoundingClientRect();
    const blockBottom = this.view.coordsAtPos(Math.min(block.to, this.view.state.doc.length), -1)?.bottom ?? coords.bottom;
    const wanted = coords.top + ((coords.bottom - coords.top) - height) / 2;
    const top = Math.min(Math.max(wanted, visible.top + 2), Math.min(visible.bottom, blockBottom) - height);
    if (top < visible.top || top + height > visible.bottom) { this.dom.hidden = true; return; }
    this.dom.style.top = `${top - origin.top}px`;
    const edge = this.view.dom.getBoundingClientRect().left + 2; // the handle may sit in the margin outside the text column
    this.dom.style.left = `${Math.max(edge, content.left + padding + indent - width - size * 0.35) - origin.left}px`;
  }

  /** Screen position of left: 0, top: 0 for an absolutely placed element of the editor. */
  origin(element) {
    element.style.left = '0px';
    element.style.top = '0px';
    const box = element.getBoundingClientRect();
    return { left: box.left, top: box.top };
  }

  insertBelow() {
    if (this.index < 0) return;
    const edit = insertBlock(this.view.state.doc.toString(), this.index, 'paragraph');
    change(this.view, edit.text.slice(0, edit.caret) + '/' + edit.text.slice(edit.caret), edit.caret + 1);
    this.view.focus();
    startCompletion(this.view);
  }

  press(event) {
    if (event.button !== 0 || this.index < 0) return;
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY };
    const index = this.index;
    let target = null, lastY = start.y, scrolling = 0;
    const handles = this, view = this.view;
    const moved = pointer => {
      if (!this.dragging && Math.hypot(pointer.clientX - start.x, pointer.clientY - start.y) < 4) return;
      this.dragging = true;
      this.view.dom.classList.add('nb-block-dragging');
      lastY = pointer.clientY;
      target = this.dropTarget(lastY);
      // Near the top or bottom edge the card scrolls, so a block can go anywhere in it.
      if (!scrolling) scrolling = requestAnimationFrame(function step() {
        const box = view.scrollDOM.getBoundingClientRect();
        const speed = lastY < box.top + 36 ? -(box.top + 36 - lastY) / 3 : lastY > box.bottom - 36 ? (lastY - box.bottom + 36) / 3 : 0;
        if (speed && handles.dragging) { view.scrollDOM.scrollTop += Math.max(-24, Math.min(24, speed)); target = handles.dropTarget(lastY); }
        scrolling = handles.dragging ? requestAnimationFrame(step) : 0;
      });
    };
    const up = pointer => {
      cancelAnimationFrame(scrolling); scrolling = 0;
      window.removeEventListener('pointermove', moved, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      this.indicator.hidden = true;
      this.view.dom.classList.remove('nb-block-dragging');
      if (this.dragging) {
        this.dragging = false;
        if (target != null && pointer.type === 'pointerup') apply(this.view, moveBlock(this.view.state.doc.toString(), index, target));
        return;
      }
      const items = menuItems(this.view, index);
      const box = this.grip.getBoundingClientRect();
      (blockMenu ?? fallbackMenu)({ currentTarget: this.grip, clientX: box.left, clientY: box.bottom + 2 }, items);
    };
    // Window listeners rather than pointer capture, which the editor's own focus handling can drop.
    window.addEventListener('pointermove', moved, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  }

  /** The block the dragged one would land before (blocks.length: the end), with the line drawn there. */
  dropTarget(y) {
    const blocks = blocksOf(this.view, this.cache);
    if (!blocks.length) return null;
    this.indicator.hidden = false;
    const origin = this.origin(this.indicator);
    const content = this.view.contentDOM.getBoundingClientRect();
    let target = blocks.length;
    let edge = this.view.lineBlockAt(blocks.at(-1).to).bottom;
    for (let index = 0; index < blocks.length; index++) {
      const top = this.view.lineBlockAt(blocks[index].from).top;
      const bottom = this.view.lineBlockAt(blocks[index].to).bottom;
      if (y - this.view.documentTop < (top + bottom) / 2) { target = index; edge = top; break; }
    }
    this.indicator.style.top = `${edge + this.view.documentTop - origin.top - 1}px`;
    this.indicator.style.left = `${content.left - origin.left}px`;
    this.indicator.style.width = `${content.width}px`;
    return target;
  }

  update(update) {
    if (update.docChanged || update.geometryChanged) {
      if (!this.dragging) this.dom.hidden = true;
    }
  }

  destroy() {
    this.view.dom.removeEventListener('pointermove', this.move);
    this.view.dom.removeEventListener('pointerleave', this.leave);
    this.dom.remove();
    this.indicator.remove();
  }
});

// MARK: To-do boxes, callouts and the habit grid

const TODO_LINE = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\](?=[ \t]|$)/;
const CALLOUT_LINE = /^ {0,3}>[ \t]*\[!([A-Za-z][\w-]*)\][+-]?/;

/** The triangle on a foldable callout ("> [!type]- " folded, "+" open): a click flips it in the file. */
class FoldWidget extends WidgetType {
  constructor(folded) { super(); this.folded = folded; }
  eq(other) { return other.folded === this.folded; }
  toDOM(view) {
    const button = document.createElement('span');
    button.className = `nb-fold${this.folded ? ' nb-folded' : ''}`;
    button.setAttribute('role', 'button');
    button.setAttribute('aria-label', this.folded ? 'Open' : 'Fold');
    button.setAttribute('aria-expanded', String(!this.folded));
    button.addEventListener('mousedown', event => {
      event.preventDefault();
      if (view.state.readOnly) return;
      const from = view.state.doc.lineAt(view.posAtDOM(button)).from;
      const edit = setCalloutFold(view.state.doc.toString(), from, !this.folded);
      if (edit) change(view, edit.text, null, 'input.fold');
    });
    return button;
  }
  ignoreEvent() { return true; }
}

class CheckboxWidget extends WidgetType {
  constructor(checked, at) { super(); this.checked = checked; this.at = at; }
  eq(other) { return other.checked === this.checked && other.at === this.at; }
  toDOM(view) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'nb-todo-box';
    box.checked = this.checked;
    box.setAttribute('aria-label', this.checked ? 'Mark not done' : 'Mark done');
    box.addEventListener('mousedown', event => event.preventDefault());
    box.addEventListener('click', event => {
      event.preventDefault();
      if (view.state.readOnly) return;
      const text = view.state.doc.toString();
      const blocks = parseBlocks(text);
      const index = blockAt(blocks, this.at);
      const edit = toggleTodo(text, index);
      if (edit) change(view, edit.text, null, 'input.toggle');
    });
    return box;
  }
  ignoreEvent() { return true; }
}

const todoDone = Decoration.line({ attributes: { class: 'nb-todo-done' } });
const calloutLines = new Map();
const calloutLine = type => {
  if (!calloutLines.has(type)) calloutLines.set(type, Decoration.line({ attributes: { class: 'nb-callout', 'data-callout': type } }));
  return calloutLines.get(type);
};
const calloutTitle = type => Decoration.line({ attributes: { class: 'nb-callout nb-callout-title', 'data-callout': type.toLowerCase() } });

class LabelWidget extends WidgetType {
  constructor(text, className) { super(); this.text = text; this.className = className; }
  eq(other) { return other.text === this.text && other.className === this.className; }
  toDOM() { const label = document.createElement('span'); label.className = this.className; label.textContent = this.text; return label; }
}

class RuleWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const rule = document.createElement('span'); rule.className = 'nb-divider'; return rule; }
}


/** The last line of YAML frontmatter (0 when there is none): lines up to it are never blocks. */
function frontmatterEnd(doc) {
  if (!/^\uFEFF?---[ \t]*$/.test(doc.line(1).text)) return 0;
  for (let number = 2; number <= Math.min(doc.lines, 400); number++) if (/^(---|\.\.\.)[ \t]*$/.test(doc.line(number).text)) return number;
  return 0;
}

function lineDecorations(view) {
  const ranges = [];
  const { state } = view;
  const cursorLines = new Set(state.selection.ranges.map(range => state.doc.lineAt(range.head).number));
  const metadata = frontmatterEnd(state.doc);
  for (const visible of view.visibleRanges) {
    let line = state.doc.lineAt(visible.from);
    let inCallout = false;
    let fence = null;
    while (true) {
      const text = line.text;
      const editing = cursorLines.has(line.number);
      if (line.number <= metadata) {
        if (line.to >= visible.to || line.number === state.doc.lines) break;
        line = state.doc.line(line.number + 1);
        continue;
      }
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(text);
      if (marker) fence = fence ? (marker[1][0] === fence[0] && marker[1].length >= fence.length ? null : fence) : marker[1];
      else if (!fence) {
        const todo = TODO_LINE.exec(text);
        if (todo) {
          const checked = todo[3] !== ' ';
          if (checked) ranges.push(todoDone.range(line.from));
          // The checkbox stays while the caret is on the line (Wilbur, 18 Dec: a to-do that turned into "- [ ]"
          // text whenever you clicked into it looked like it had vanished). It covers the marker, the box and the
          // space after it, as one step for the caret; Backspace just after it turns the line back into text.
          const from = line.from + todo[1].length;
          const to = line.from + todo[0].length + /^[ \t]*/.exec(text.slice(todo[0].length))[0].length;
          ranges.push(Decoration.replace({ widget: new CheckboxWidget(checked, line.from) }).range(from, to));
        }
        const callout = CALLOUT_LINE.exec(text);
        const quoted = /^ {0,3}>[ \t]?/.exec(text);
        if (callout) {
          if (/[+-]$/.test(callout[0])) ranges.push(Decoration.widget({ widget: new FoldWidget(callout[0].endsWith('-')), side: -1 }).range(line.from));
          ranges.push(calloutTitle(callout[1]).range(line.from));
          inCallout = callout[1].toLowerCase();
          // "> [!tip] Title" shows as the callout's name (or its own title) unless the caret is on it.
          if (!editing) {
            const end = line.from + callout[0].length + (/^[ \t]/.test(text.slice(callout[0].length)) ? 1 : 0);
            const titled = Boolean(text.slice(callout[0].length).trim());
            const name = calloutName(callout[1]);
            ranges.push(Decoration.replace({ widget: new LabelWidget(titled ? '' : name, 'nb-callout-label') }).range(line.from, end));
          }
        } else {
          if (inCallout && quoted) ranges.push(calloutLine(inCallout).range(line.from));
          else inCallout = false;
          // Quote marks are hidden, as headings' # are, except on the line being edited.
          if (quoted && !editing) ranges.push(Decoration.replace({}).range(line.from, line.from + quoted[0].length));
        }
        // A rule ("---" with a blank line above, so not a heading underline) is drawn as a line.
        const previous = line.number > 1 ? state.doc.line(line.number - 1).text : '';
        if (!editing && /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(text) && (!previous.trim() || line.number === metadata + 1))
          ranges.push(Decoration.replace({ widget: new RuleWidget() }).range(line.from, line.to));
      }
      if (line.to >= visible.to || line.number === state.doc.lines) break;
      line = state.doc.line(line.number + 1);
    }
  }
  return Decoration.set(ranges, true);
}

// Only the checkboxes, as one unit for the caret: it can't stop inside the hidden "- [ ]".
function checkboxes(decorations) {
  const boxes = [];
  for (const cursor = decorations.iter(); cursor.value; cursor.next()) {
    if (cursor.value.spec.widget instanceof CheckboxWidget) boxes.push(cursor.value.range(cursor.from, cursor.to));
  }
  return Decoration.set(boxes);
}

const lineMarks = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = lineDecorations(view); this.boxes = checkboxes(this.decorations); }
  update(update) {
    if (update.docChanged || update.viewportChanged || update.selectionSet) {
      this.decorations = lineDecorations(update.view);
      this.boxes = checkboxes(this.decorations);
    }
  }
}, {
  decorations: value => value.decorations,
  provide: plugin => EditorView.atomicRanges.of(view => view.plugin(plugin)?.boxes ?? Decoration.none),
});

const TODO_PREFIX = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])[ \t]+\[[ xX]\][ \t]*/;

/** The to-do prefix of a line that draws a checkbox: none in frontmatter or inside a fenced code block. */
function todoPrefix(doc, line) {
  const todo = TODO_PREFIX.exec(line.text);
  if (!todo || line.number <= frontmatterEnd(doc)) return null;
  let fence = null;
  for (let number = frontmatterEnd(doc) + 1; number < line.number; number++) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(doc.line(number).text);
    if (marker) fence = fence ? (marker[1][0] === fence[0] && marker[1].length >= fence.length ? null : fence) : marker[1];
  }
  return fence ? null : todo;
}

/**
 * The caret never rests in front of a to-do's checkbox (Home, or a click left of the box, put it there, and
 * typing or Backspace then went before the box). It moves to the start of the item's text; moving left from
 * there goes on to the line above.
 */
export const caretAfterCheckbox = EditorState.transactionFilter.of(transaction => {
  if (!transaction.selection || transaction.selection.ranges.length !== 1 || !transaction.selection.main.empty) return transaction;
  const { head } = transaction.selection.main;
  const doc = transaction.newDoc;
  const line = doc.lineAt(head);
  const todo = TODO_PREFIX.exec(line.text);
  if (!todo || head < line.from + todo[1].length || head >= line.from + todo[0].length || !todoPrefix(doc, line)) return transaction;
  const before = transaction.startState.selection.main;
  const after = line.from + todo[0].length;
  const leaving = !transaction.docChanged && before.empty && before.head === after && line.number > 1;
  return [transaction, { selection: EditorSelection.cursor(leaving ? line.from - 1 : after), sequential: true }];
});

/** Backspace just after a to-do's checkbox removes the checkbox and its marker, leaving the line as text. */
export function removeTodoMarker(view) {
  const { state } = view;
  const range = state.selection.main;
  if (!range.empty || state.readOnly) return false;
  const line = state.doc.lineAt(range.head);
  const todo = todoPrefix(state.doc, line);
  if (!todo || range.head !== line.from + todo[0].length) return false;
  view.dispatch({ changes: { from: line.from + todo[1].length, to: range.head }, selection: { anchor: line.from + todo[1].length }, userEvent: 'delete.backward' });
  return true;
}

class HabitWidget extends WidgetType {
  constructor(table, from) { super(); this.table = table; this.from = from; }
  eq(other) { return other.table === this.table; }
  toDOM(view) {
    const rows = parseHabitTable(this.table) ?? [];
    const index = () => { const text = view.state.doc.toString(); return [text, blockAt(parseBlocks(text), view.posAtDOM(root))]; };
    const run = make => { if (view.state.readOnly) return; const [text, at] = index(); const edit = make(text, at); if (edit) change(view, edit.text, null, 'input.habit'); };
    const root = document.createElement('div');
    root.className = 'nb-habits';
    const grid = document.createElement('table');
    const head = grid.createTHead().insertRow();
    head.insertCell().textContent = 'Habit';
    for (const day of HABIT_DAYS) head.insertCell().textContent = day;
    head.insertCell();
    const body = grid.createTBody();
    rows.forEach((row, rowIndex) => {
      const tr = body.insertRow();
      const name = document.createElement('input');
      name.className = 'nb-habit-name';
      name.value = row.name;
      name.placeholder = 'Name';
      name.setAttribute('aria-label', 'Habit name');
      const commit = () => { if (name.value !== row.name) run((text, at) => renameHabit(text, at, rowIndex, name.value)); };
      name.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); commit(); view.focus(); }
        else if (event.key === 'Escape') { name.value = row.name; view.focus(); }
      });
      name.addEventListener('blur', commit);
      tr.insertCell().append(name);
      row.checked.forEach((checked, day) => {
        const cell = button('nb-habit-day', `${HABIT_DAYS[day]}: ${checked ? 'Done' : 'Not done'}`, checked ? '✕' : '');
        cell.setAttribute('aria-pressed', String(checked));
        cell.addEventListener('mousedown', event => event.preventDefault());
        cell.addEventListener('click', () => run((text, at) => toggleHabit(text, at, rowIndex, day)));
        tr.insertCell().append(cell);
      });
      const remove = button('nb-habit-remove', 'Remove habit', '−');
      remove.addEventListener('mousedown', event => event.preventDefault());
      remove.addEventListener('click', () => run((text, at) => removeHabit(text, at, rowIndex)));
      tr.insertCell().append(remove);
    });
    const add = button('nb-habit-add', 'Add habit', '+ Add habit');
    add.addEventListener('mousedown', event => event.preventDefault());
    add.addEventListener('click', () => {
      run((text, at) => addHabit(text, at));
      requestAnimationFrame(() => [...view.dom.querySelectorAll('.nb-habit-name')].at(-1)?.focus());
    });
    root.append(grid, add);
    return root;
  }
  ignoreEvent() { return true; }
}

/** Where focus goes when a table is drawn again after a change of shape (a row or column added). */
let pendingCell = null;
/** Each editor's diagram sheet (blocks({ openDiagram })); without one "/" offers no Diagram. */
const diagramOpeners = new WeakMap();
/** Each editor's Quote a Card box (blocks({ quoteCard: { available, open } })); "/" offers Card while it is available. */
const cardQuoters = new WeakMap();
const cardMakers = new WeakMap();
/** Each editor's way to pick an image (set by blocks({ pickImage })); without one "/" offers no Image. */
const imagePickers = new WeakMap();

/** A cell's text box grows with its text. */
const sizesItself = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
function fit(area) { if (sizesItself || !area.isConnected) return; area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; }

export function tableLinks(text) {
  const links = [];
  const tokens = /\\.|(\x60+).*?\1|(?<![!\\])(?:\[\[([^\]]+)\]\]|\[([^\]]+)\]\(((?:[^()\s]|\([^()]*\))+)\)|\b(?:notebauer:\/\/card[/?]|https?:\/\/)[^\s<>\]]+)/gi;
  for (const match of text.matchAll(tokens)) {
    const [raw, code, inner, title, url] = match;
    if (code || raw.startsWith('\\')) continue;
    const [name, alias] = inner?.replace('\\|', '|').split('|') ?? [];
    const target = (name ?? url ?? raw.replace(/[.,;!?]+$/, '')).trim();
    if (!target) continue;
    links.push({ from: match.index, to: match.index + (inner || url ? raw : target).length,
      target, label: alias || title || target, wiki: Boolean(inner) });
  }
  return links;
}

export function cellContinuation(line) {
  const match = /^(\s*)(?:(\d+)([.)])|([-*+•]))[ \t]+(\[[ xX]\][ \t]+)?(.*)$/.exec(line);
  if (!match) return null;
  const [, indent, number, delimiter, bullet, task, body] = match;
  if (!body.trim()) return '';
  return indent + (bullet || (Number(number) + 1) + delimiter) + (task ? ' [ ] ' : ' ');
}

function insertCellText(cell, text, from = cell.selectionStart, to = cell.selectionEnd) {
  cell.setRangeText(text, from, to, 'end');
  cell.dispatchEvent(new Event('input', { bubbles: true }));
}

function startCellList(cell, marker) {
  cell.focus();
  const from = cell.value.slice(0, cell.selectionStart).lastIndexOf('\n') + 1;
  const next = cell.value.indexOf('\n', cell.selectionEnd);
  const to = next < 0 ? cell.value.length : next;
  const lines = cell.value.slice(from, to).split('\n');
  insertCellText(cell, lines.map((line, i) => (marker === '1. ' ? (i + 1) + '. ' : marker) +
    line.replace(/^(?:[-*+•]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')).join('\n'), from, to);
}

function cellLinks(cell, holder, { follow, candidates, linkTitle }, commit) {
  const preview = document.createElement('div');
  preview.className = 'nb-cell-preview';
  const picker = document.createElement('div');
  picker.className = 'nb-cell-picker';
  holder.append(preview, picker);
  const action = (parent, label, title, run) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.title = title;
    item.addEventListener('mousedown', event => event.preventDefault());
    item.addEventListener('click', run);
    parent.append(item);
  };
  let rendered;
  const render = () => {
    picker.replaceChildren();
    if (rendered === cell.value && preview.style.textAlign === cell.style.textAlign) return;
    rendered = cell.value;
    preview.replaceChildren();
    const lines = cell.value.split('\n');
    let offset = 0;
    for (const line of lines) {
      const marker = /^(\s*)([-*+•]|\d+[.)])[ \t]+(?:\[([ xX])\][ \t]+)?/.exec(line);
      const links = tableLinks(line);
      if (lines.length === 1 && !marker && !links.length) break;
      const row = document.createElement('div');
      row.className = 'nb-cell-line';
      let at = 0;
      if (marker) {
        at = marker[0].length;
        if (marker[3] !== undefined) {
          const check = document.createElement('input');
          check.type = 'checkbox';
          check.checked = marker[3] !== ' ';
          check.disabled = cell.readOnly;
          check.setAttribute('aria-label', line.slice(at) || 'Task');
          const pos = offset + marker[0].indexOf('[') + 1;
          check.addEventListener('change', () => {
            insertCellText(cell, check.checked ? 'x' : ' ', pos, pos + 1);
            commit(cell);
          });
          row.append(check);
        } else row.append(marker[1] + (marker[2].length === 1 ? '• ' : marker[2] + ' '));
      }
      for (const { from, to, target, label, wiki } of links) {
        row.append(line.slice(at, from));
        const title = wiki && label === target ? linkTitle?.(target) : null;
        action(row, title || label, target, () => follow(target, wiki));
        at = to;
      }
      row.append(line.slice(at));
      preview.append(row);
      offset += line.length + 1;
    }
    holder.classList.toggle('has-links', Boolean(preview.childElementCount));
    if (!preview.childElementCount) return;
    preview.style.textAlign = cell.style.textAlign;
    action(preview, '✎', 'Edit cell', () => cell.focus());
  };
  preview.addEventListener('click', event => { if (!event.target.closest('button, input')) cell.focus(); });
  const suggest = () => {
    picker.replaceChildren();
    const pos = cell.selectionStart;
    const match = /(?<![!\\])\[\[([^\[\]|\n]*)$/.exec(cell.value.slice(0, pos));
    if (!match || pos !== cell.selectionEnd) return;
    const query = match[1].normalize('NFC').toLowerCase();
    for (const item of candidates()) {
      if (!item.search.includes(query)) continue;
      const label = item.label + (item.detail ? ' · ' + item.detail : '');
      action(picker, label, label, () => {
        const end = pos + (/^\]{1,2}/.exec(cell.value.slice(pos))?.[0].length ?? 0);
        cell.setRangeText(item.insert ?? '[[' + item.destination + ']]', match.index, end, 'end');
        cell.dispatchEvent(new Event('input', { bubbles: true }));
        cell.focus();
      });
      if (picker.childElementCount === 5) break;
    }
    picker.firstElementChild?.classList.add('selected');
  };
  cell.addEventListener('keydown', event => {
    const selected = picker.querySelector('.selected');
    if (!selected || event.shiftKey || event.metaKey || event.ctrlKey || event.isComposing || !['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === 'Enter') selected.click();
    else if (event.key === 'Escape') picker.replaceChildren();
    else {
      selected.classList.remove('selected');
      const next = event.key === 'ArrowDown' ? selected.nextElementSibling ?? picker.firstElementChild
        : selected.previousElementSibling ?? picker.lastElementChild;
      next.classList.add('selected');
    }
  });
  cell.addEventListener('input', suggest);
  cell.addEventListener('click', suggest);
  cell.addEventListener('blur', render);
  cell.addEventListener('focus', () => fit(cell));
  cell.refreshLinks = render;
  render();
}

class TableWidget extends WidgetType {
  constructor(markdown, menu, links) { super(); this.links = links; this.markdown = markdown; this.menu = menu; this.table = parseTable(markdown); }
  eq(other) { return other.markdown === this.markdown; }

  /** Same shape: the cells are refreshed in place, so the one being typed in keeps focus. */
  updateDOM(dom) {
    const table = this.table;
    const cells = dom.querySelectorAll('textarea[data-col]');
    if (!table || dom.dataset.shape !== `${table.header.length}x${table.rows.length}`) return false;
    for (const cell of cells) {
      const row = Number(cell.dataset.row), col = Number(cell.dataset.col);
      const value = row < 0 ? table.header[col] : table.rows[row][col];
      if (cell !== document.activeElement && cell.value !== value) { cell.value = value; fit(cell); }
      cell.style.textAlign = table.align[col] ?? '';
      if (cell !== document.activeElement) cell.refreshLinks?.();
    }
    dom.widget = this;
    return true;
  }

  toDOM(view) {
    const root = document.createElement('div');
    root.className = 'nb-table';
    root.widget = this;
    const table = this.table;
    if (!table) return root;
    root.dataset.shape = `${table.header.length}x${table.rows.length}`;
    const locate = () => { const text = view.state.doc.toString(); return [text, blockAt(parseBlocks(text), view.posAtDOM(root))]; };
    const run = (make, focus) => {
      if (view.state.readOnly) return;
      const [text, at] = locate();
      const edit = make(text, at);
      if (!edit) return;
      pendingCell = focus ?? null;
      change(view, edit.text, null, 'input.table');
    };
    const timers = new Map();
    const commit = cell => {
      clearTimeout(timers.get(cell)); timers.delete(cell);
      const row = Number(cell.dataset.row), col = Number(cell.dataset.col);
      const current = root.widget.table;
      const stored = row < 0 ? current.header[col] : current.rows[row]?.[col];
      if (stored !== undefined && cell.value !== stored) run((text, at) => setTableCell(text, at, row, col, cell.value));
    };
    const cellAt = (row, col) => root.querySelector(`textarea[data-row="${row}"][data-col="${col}"]`);
    const focusCell = (cell, atEnd = true) => {
      if (!cell) return;
      cell.focus();
      const at = atEnd ? cell.value.length : 0;
      cell.setSelectionRange(at, at);
    };
    const grid = document.createElement('table');
    const rows = [table.header, ...table.rows];
    rows.forEach((values, rowIndex) => {
      const row = rowIndex - 1;
      const tr = (row < 0 ? grid.createTHead() : grid.tBodies[0] ?? grid.createTBody()).insertRow();
      values.forEach((value, col) => {
        // A text box per cell (not contenteditable): it keeps its own caret, which CodeMirror leaves alone.
        const holder = document.createElement(row < 0 ? 'th' : 'td');
        const cell = document.createElement('textarea');
        cell.className = 'nb-table-input';
        cell.rows = 1;
        cell.readOnly = view.state.readOnly;
        cell.title = 'Shift+Enter for a new line. Right-click for lists.';
        cell.spellcheck = true;
        cell.dataset.row = String(row);
        cell.dataset.col = String(col);
        cell.placeholder = row < 0 ? 'Column' : '';
        cell.setAttribute('aria-label', row < 0 ? `Column ${col + 1} heading` : `Row ${row + 1}, column ${col + 1}`);
        cell.value = value;
        cell.style.textAlign = table.align[col] ?? '';
        holder.append(cell);
        if (this.links) cellLinks(cell, holder, this.links, commit);
        requestAnimationFrame(() => fit(cell));
        cell.addEventListener('input', () => {
          fit(cell);
          clearTimeout(timers.get(cell)); timers.set(cell, setTimeout(() => commit(cell), 350));
        });
        cell.addEventListener('blur', () => commit(cell));
        cell.addEventListener('keydown', event => {
          if (event.isComposing) return;
          if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !cell.readOnly) {
            const start = cell.value.slice(0, cell.selectionStart).lastIndexOf('\n') + 1;
            const marker = cellContinuation(cell.value.slice(start, cell.selectionStart));
            if (event.shiftKey || marker !== null) {
              event.preventDefault();
              if (event.shiftKey || (!marker && cell.value[cell.selectionEnd] && cell.value[cell.selectionEnd] !== '\n')) insertCellText(cell, '\n');
              else if (!marker) insertCellText(cell, '', start);
              else insertCellText(cell, '\n' + marker);
              return;
            }
          }
          const shape = root.widget.table;
          const last = shape.rows.length - 1, width = shape.header.length;
          if (event.key === 'Tab') {
            event.preventDefault(); commit(cell);
            let r = row, c = col + (event.shiftKey ? -1 : 1);
            if (c >= width) { c = 0; r++; } else if (c < 0) { c = width - 1; r--; }
            if (r > last) run((text, at) => addTableRow(text, at), { row: r, col: c });
            else focusCell(cellAt(Math.max(-1, r), c));
          } else if (event.key === 'Enter') {
            event.preventDefault(); commit(cell);
            if (row >= last) run((text, at) => addTableRow(text, at), { row: row + 1, col });
            else focusCell(cellAt(row + 1, col));
          } else if ((event.key === 'ArrowUp' && cell.selectionStart === 0) || (event.key === 'ArrowDown' && cell.selectionEnd === cell.value.length)) {
            const next = cellAt(row + (event.key === 'ArrowUp' ? -1 : 1), col);
            if (next) { event.preventDefault(); commit(cell); focusCell(next); }
          } else if (event.key === 'Escape') {
            event.preventDefault(); commit(cell);
            const after = view.posAtDOM(root) + root.widget.markdown.length;
            view.dispatch({ selection: { anchor: Math.min(after, view.state.doc.length) } }); view.focus();
          }
        });
        holder.addEventListener('contextmenu', event => {
          event.preventDefault(); commit(cell);
          const box = { currentTarget: cell, clientX: event.clientX, clientY: event.clientY };
          const at = (make, focus) => () => run(make, focus);
          const body = row >= 0;
          (this.menu ?? fallbackMenu)(box, [
            { label: 'List in Cell', disabled: cell.readOnly, children: [
              { label: 'Bulleted List', run: () => startCellList(cell, '- ') },
              { label: 'Numbered List', run: () => startCellList(cell, '1. ') },
              { label: 'Checklist', run: () => startCellList(cell, '- [ ] ') },
            ] },
            '-',
            { label: 'Insert Row Above', disabled: !body, run: at((text, i) => addTableRow(text, i, row), { row, col }) },
            { label: 'Insert Row Below', run: at((text, i) => addTableRow(text, i, row + 1), { row: row + 1, col }) },
            { label: 'Insert Column Left', run: at((text, i) => addTableColumn(text, i, col), { row, col }) },
            { label: 'Insert Column Right', run: at((text, i) => addTableColumn(text, i, col + 1), { row, col: col + 1 }) },
            '-',
            { label: 'Align', children: [['Left', 'left'], ['Center', 'center'], ['Right', 'right'], ['Default', null]]
              .map(([label, align]) => ({ label, run: at((text, i) => alignTableColumn(text, i, col, align)) })) },
            '-',
            { label: 'Delete Row', disabled: !body, run: at((text, i) => removeTableRow(text, i, row)) },
            { label: 'Delete Column', run: at((text, i) => removeTableColumn(text, i, col)) },
            { label: 'Delete Table', run: at((text, i) => deleteBlock(text, i)) },
          ]);
        });
        tr.append(holder);
      });
    });
    const addColumn = button('nb-table-add nb-table-add-column', 'Add a column', '+');
    const addRow = button('nb-table-add nb-table-add-row', 'Add a row', '+');
    for (const control of [addColumn, addRow]) control.addEventListener('mousedown', event => event.preventDefault());
    addColumn.addEventListener('click', () => run((text, at) => addTableColumn(text, at), { row: -1, col: root.widget.table.header.length }));
    addRow.addEventListener('click', () => run((text, at) => addTableRow(text, at), { row: root.widget.table.rows.length, col: 0 }));
    const frame = document.createElement('div');
    frame.className = 'nb-table-frame';
    frame.append(grid, addColumn);
    root.append(frame, addRow);
    if (pendingCell) {
      const target = pendingCell;
      requestAnimationFrame(() => {
        if (pendingCell !== target) return;
        pendingCell = null;
        focusCell(cellAt(target.row, target.col), false);
      });
    }
    return root;
  }
  ignoreEvent() { return true; }
}

/** Tables and habit trackers are drawn as grids whenever the editor isn't showing source. */
function gridDecorations(state, menu, links) {
  const text = state.doc.toString();
  if (!text.includes('|')) return Decoration.none;
  const ranges = [];
  for (const block of parseBlocks(text)) {
    if (block.kind !== 'habits' && block.kind !== 'table') continue;
    const markdown = text.slice(block.from, block.to);
    if (block.kind === 'table' && !parseTable(markdown)) continue;
    const widget = block.kind === 'habits' ? new HabitWidget(markdown, block.from) : new TableWidget(markdown, menu, links);
    ranges.push(Decoration.replace({ widget, block: true }).range(block.from, block.to));
  }
  return Decoration.set(ranges);
}

const gridBlocks = (menu, links) => StateField.define({
  create: state => gridDecorations(state, menu, links),
  update(value, transaction) {
    if (!transaction.docChanged) return value;
    return gridDecorations(transaction.state, menu, links);
  },
  // The grid is one unit for the caret: it can't wander into the hidden Markdown.
  provide: field => [EditorView.decorations.from(field), EditorView.atomicRanges.of(view => view.state.field(field))],
});

// MARK: Math, drawn as it prints

/** Rendered equations by their Markdown, shared by every editor on the page (oldest dropped past 300). */
const mathCache = new Map();

class MathWidget extends WidgetType {
  constructor(markdown, display, render) { super(); this.markdown = markdown; this.display = display; this.render = render; }
  eq(other) { return other.markdown === this.markdown && other.display === this.display; }
  toDOM(view) {
    const element = document.createElement(this.display ? 'div' : 'span');
    element.className = this.display ? 'nb-math-block' : 'nb-math-inline';
    element.title = 'Click to edit the equation';
    const image = document.createElement('span');
    image.className = 'nb-math-image';
    element.append(image);
    const show = drawn => {
      if (drawn.error) { element.classList.add('nb-math-error'); element.title = drawn.error; image.textContent = this.markdown; return; }
      image.style.width = `${drawn.width}px`;
      image.style.height = `${drawn.height}px`;
      image.style.maskImage = `url("${drawn.url}")`;
      image.style.webkitMaskImage = `url("${drawn.url}")`;
    };
    let pending = mathCache.get(this.markdown);
    if (!pending) {
      pending = this.render(this.markdown).catch(error => ({ error: String(error?.message ?? error) }));
      mathCache.set(this.markdown, pending);
      if (mathCache.size > 300) mathCache.delete(mathCache.keys().next().value);
    }
    element.classList.add('nb-math-loading');
    void pending.then(drawn => { element.classList.remove('nb-math-loading'); show(drawn); view.requestMeasure(); });
    // A click puts the caret in the equation, which shows its source for editing.
    element.addEventListener('mousedown', event => {
      event.preventDefault();
      const from = view.posAtDOM(element);
      view.dispatch({ selection: { anchor: from + (this.display ? 3 : 1) } });
      view.focus();
    });
    return element;
  }
  ignoreEvent(event) { return event.type !== 'mousedown'; }
}

const INLINE_MATH = /(?<![$\\\w])\$(?=[^\s$])([^$\n]+?)(?<=[^\s\\$])\$(?![$\w])/g;

function mathDecorations(state, render) {
  const text = state.doc.toString();
  if (!text.includes('$')) return Decoration.none;
  const heads = state.selection.ranges.map(range => range.head);
  const editing = (from, to) => heads.some(head => head >= from && head <= to);
  const ranges = [];
  const start = bodyStart(text);
  for (const block of parseBlocks(text)) {
    if (block.kind === 'math') {
      const markdown = text.slice(block.from, block.to);
      if (!editing(block.from, block.to) && /\n\s*\$\$\s*$/.test(markdown))
        ranges.push(Decoration.replace({ widget: new MathWidget(markdown, true, render), block: true }).range(block.from, block.to));
      continue;
    }
    if (['code', 'table', 'habits', 'divider', 'image'].includes(block.kind) || block.to < start) continue;
    const slice = text.slice(block.from, block.to);
    for (const match of slice.matchAll(INLINE_MATH)) {
      const from = block.from + match.index, to = from + match[0].length;
      // Not inside `code`: an odd number of backticks before it on the line means it is.
      const lineStart = text.lastIndexOf('\n', from - 1) + 1;
      if ((text.slice(lineStart, from).match(/`/g) ?? []).length % 2) continue;
      // "$5 and $10" is money, not math.
      if (/^\$\d/.test(match[0]) && /\d\$$/.test(match[0]) && !/[\\^_{}=]/.test(match[1])) continue;
      if (!editing(from, to)) ranges.push(Decoration.replace({ widget: new MathWidget(match[0], false, render) }).range(from, to));
    }
  }
  return Decoration.set(ranges, true);
}

const mathBlocks = render => StateField.define({
  create: state => mathDecorations(state, render),
  update(value, transaction) {
    if (!transaction.docChanged && !transaction.selection) return value;
    if (!transaction.docChanged && value === Decoration.none) return value;
    return mathDecorations(transaction.state, render);
  },
  provide: field => EditorView.decorations.from(field),
});

// MARK: Folded toggles

function foldDecorations(state) {
  const text = state.doc.toString();
  if (!text.includes(']-')) return Decoration.none;
  const ranges = [];
  for (const block of parseBlocks(text)) {
    if ((block.kind !== 'callout' && block.kind !== 'toggle') || calloutFold(text, block.from) !== 'folded') continue;
    const header = state.doc.lineAt(block.from);
    if (block.to > header.to) ranges.push(Decoration.replace({ block: true }).range(header.to + 1, block.to));
  }
  return Decoration.set(ranges);
}

const foldedBlocks = StateField.define({
  create: foldDecorations,
  update: (value, transaction) => (transaction.docChanged ? foldDecorations(transaction.state) : value),
  provide: field => [EditorView.decorations.from(field), EditorView.atomicRanges.of(view => view.state.field(field))],
});

// MARK: Images

class ImageWidget extends WidgetType {
  constructor(location, alt, load) { super(); this.location = location; this.alt = alt; this.load = load; }
  eq(other) { return other.location === this.location && other.alt === this.alt; }
  toDOM(view) {
    const figure = document.createElement('div');
    figure.className = 'nb-image-block';
    const image = document.createElement('img');
    image.alt = this.alt;
    image.draggable = false;
    figure.append(image);
    void this.load(this.location).then(url => {
      if (url) { image.src = url; image.onload = () => view.requestMeasure(); }
      else { figure.classList.add('nb-image-missing'); figure.textContent = `Image not found: ${this.location}`; }
    });
    // A click shows the image's Markdown, for changing its address or caption.
    figure.dataset.location = this.location;
    figure.addEventListener('mousedown', event => {
      event.preventDefault();
      if (event.button !== 0 || event.ctrlKey) return; // a right click has its menu
      view.dispatch({ selection: { anchor: view.posAtDOM(figure) + 2 } });
      view.focus();
    });
    return figure;
  }
  ignoreEvent(event) { return event.type !== 'mousedown' && event.type !== 'contextmenu'; }
}

const IMAGE_LINE = /^[ \t]*!\[([^\]\n]*)\]\(([^)\n]*?)(?:[ \t]+"[^"\n]*")?\)[ \t]*$/;

function imageDecorations(state, load) {
  const text = state.doc.toString();
  if (!text.includes('![')) return Decoration.none;
  const heads = state.selection.ranges.map(range => range.head);
  const ranges = [];
  for (const block of parseBlocks(text)) {
    if (block.kind !== 'image' || heads.some(head => head >= block.from && head <= block.to)) continue;
    const match = IMAGE_LINE.exec(text.slice(block.from, block.to));
    if (!match || /^[a-z][\w+.-]*:\/\//i.test(match[2])) continue; // remote images stay as text (no network)
    ranges.push(Decoration.replace({ widget: new ImageWidget(match[2], match[1], load), block: true }).range(block.from, block.to));
  }
  return Decoration.set(ranges);
}

const imageBlocks = load => StateField.define({
  create: state => imageDecorations(state, load),
  update(value, transaction) {
    if (!transaction.docChanged && !transaction.selection) return value;
    if (!transaction.docChanged && value === Decoration.none) return value;
    return imageDecorations(transaction.state, load);
  },
  provide: field => EditorView.decorations.from(field),
});

/**
 * Return on an empty list item leaves the list, as in Notion: a nested item moves out one level;
 * a top-level one becomes a blank line after the list (so the next paragraph isn't joined to it).
 */
export function leaveEmptyItem(view) {
  const { state } = view;
  const range = state.selection.main;
  if (!range.empty || state.readOnly) return false;
  const line = state.doc.lineAt(range.head);
  if (range.head !== line.to) return false;
  // An empty quote or callout line: Return leaves the quote, as it leaves a list.
  if (/^[ \t]*>[ \t]*$/.test(line.text) && line.number > 1 && /^[ \t]*>/.test(state.doc.line(line.number - 1).text)) {
    view.dispatch({ changes: { from: line.from, to: line.to, insert: '\n' }, selection: { anchor: line.from + 1 }, userEvent: 'input' });
    return true;
  }
  const empty = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?[ \t]*$/.exec(line.text);
  if (!empty) return false;
  const indent = empty[1].replace(/\t/g, '    ');
  if (indent.length >= 2) { // less than two spaces doesn't nest in Markdown
    const outdented = line.text.replace(/^[ \t]+/, ' '.repeat(Math.max(0, indent.length - (indent.length % 2 ? 1 : 2))));
    view.dispatch({ changes: { from: line.from, to: line.to, insert: outdented }, selection: { anchor: line.from + outdented.length }, userEvent: 'input' });
    return true;
  }
  const previous = line.number > 1 ? state.doc.line(line.number - 1).text : '';
  const insert = previous.trim() ? '\n' : '';
  view.dispatch({ changes: { from: line.from, to: line.to, insert }, selection: { anchor: line.from + insert.length }, userEvent: 'input' });
  return true;
}

/** The block layer for the live mode. blockMenu(event, items) shows the page's own menu, if any. */
export function blocks({ links, blockMenu, renderMath, loadImage, pickImage, openDiagram, quoteCard, blockCard } = {}) {
  const picker = pickImage ? [ViewPlugin.define(view => { imagePickers.set(view, pickImage); return { destroy: () => imagePickers.delete(view) }; })] : [];
  if (openDiagram) picker.push(ViewPlugin.define(view => { diagramOpeners.set(view, openDiagram); return { destroy: () => diagramOpeners.delete(view) }; }));
  if (quoteCard) picker.push(ViewPlugin.define(view => { cardQuoters.set(view, quoteCard); return { destroy: () => cardQuoters.delete(view) }; }));
  if (blockCard) picker.push(ViewPlugin.define(view => { cardMakers.set(view, blockCard); return { destroy: () => cardMakers.delete(view) }; }));
  return [Prec.high(keymap.of([{ key: 'Enter', run: leaveEmptyItem }, { key: 'Backspace', run: removeTodoMarker },
    { key: 'Alt-ArrowUp', run: moveBlocks(true) }, { key: 'Alt-ArrowDown', run: moveBlocks(false) }])), caretAfterCheckbox, blockHandles(blockMenu), lineMarks, gridBlocks(blockMenu, links), foldedBlocks, ...picker,
    ...(renderMath ? [mathBlocks(renderMath)] : []), ...(loadImage ? [imageBlocks(loadImage)] : [])];
}
