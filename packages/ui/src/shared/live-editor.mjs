import { defaultKeymap, history, historyKeymap, indentLess, indentMore, isolateHistory, redo, undo } from '@codemirror/commands';
import { autocompletion, pickedCompletion } from '@codemirror/autocomplete';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { codeFolding, foldedRanges, foldEffect, unfoldEffect, unfoldAll, syntaxTree } from '@codemirror/language';
import { Compartment, EditorSelection, EditorState, Facet, Prec, RangeSet, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, keymap, scrollPastEnd, showTooltip, tooltips, ViewPlugin, WidgetType } from '@codemirror/view';
import { noteDefinition, noteNumbers, notesCited, notesStart, tidyNotes } from './note-numbers.mjs';
import { blockOptionParts, blocks, slashCompletion } from './blocks-editor.mjs';
import { spellingItems } from './spelling.mjs';
import { foundField, matchAt, setFound, textMatches } from './text-find.mjs';
import { readSelectionToolbar, selectionToolbarItems, SELECTION_TOOLBAR_KEY } from './selection-toolbar.mjs';

/** Notebauer's own inline marks. Flashcard faces (card-face.jsx) read with the same ones. */
export const inlineSyntax = {
  defineNodes: ['WikiLink', 'FootnoteRef', 'MarkedText', 'StruckText', 'MathText', 'UnderlineText', 'SmallCapsText', 'SupText', 'SubText', 'VaultMark'],
  parseInline: [{
    name: 'NotebauerInline',
    before: 'HTMLTag',
    parse(context, next, position) {
      const first = String.fromCharCode(next);
      if (!'[$=~<'.includes(first)) return -1;
      const text = context.text.slice(position - context.offset);
      const paired = (type, opening, closing, inner) => {
        const end = position + opening + inner + closing;
        return context.addElement(context.elt(type, position, end, [
          context.elt('VaultMark', position, position + opening),
          context.elt('VaultMark', end - closing, end),
        ]));
      };
      if (first === '[') {
        const wiki = /^\[\[([^\]\n]+)\]\]/.exec(text);
        if (wiki) {
          const alias = wiki[1].indexOf('|');
          const path = wiki[1].split('#', 1)[0];
          const hidden = alias >= 0 ? alias + 1 : path.lastIndexOf('/') + 1;
          if (hidden < wiki[1].length) return paired('WikiLink', 2 + hidden, 2, wiki[1].length - hidden);
        }
        const note = /^\[\^([^\]\s]+)\](?!:)/.exec(text);
        if (note) {
          const prefix = /^cite-\d+$/.test(note[1]) ? 5 : 0;
          return paired('FootnoteRef', 2 + prefix, 1, note[1].length - prefix);
        }
      } else if (first === '<') {
        const match = /^<(u|sc|sup|sub)>([^\n]+?)<\/\1>/.exec(text);
        if (match) {
          const type = { u: 'UnderlineText', sc: 'SmallCapsText', sup: 'SupText', sub: 'SubText' }[match[1]];
          return paired(type, match[1].length + 2, match[1].length + 3, match[2].length);
        }
      } else {
        const match = /^(==|~~|\${1,2})(?=\S)([^\n]+?)(?<=\S)\1/.exec(text);
        if (match) {
          const type = match[1] === '==' ? 'MarkedText' : match[1] === '~~' ? 'StruckText' : 'MathText';
          return paired(type, match[1].length, match[1].length, match[2].length);
        }
      }
      return -1;
    },
  }],
};

const conceal = Decoration.replace({});
const marker = Decoration.mark({ class: 'nb-markdown-symbol' });
const styles = new Map(Object.entries({
  StrongEmphasis: 'nb-bold', Emphasis: 'nb-italic', InlineCode: 'nb-code',
  FootnoteRef: 'nb-footnote', MarkedText: 'nb-highlight',
  StruckText: 'nb-strike', MathText: 'nb-math', UnderlineText: 'nb-underline',
  SmallCapsText: 'nb-smallcaps', SupText: 'nb-sup', SubText: 'nb-sub',
}).map(([name, className]) => [name, Decoration.mark({ class: className })]));
const headings = Array.from({ length: 6 }, (_, index) => Decoration.line({ attributes: { class: `nb-heading nb-heading-${index + 1}` } }));
const quote = Decoration.line({ attributes: { class: 'nb-quote' } });
const tag = Decoration.mark({ class: 'nb-tag' });
const link = Decoration.mark({ class: 'nb-link' });
const frontBlock = Decoration.replace({ block: true });
const metadataVisible = Facet.define({ combine: values => values.includes(true) });
const listMarker = Decoration.mark({ class: 'nb-list-marker' });
const listPrefix = Decoration.mark({ class: 'nb-list-prefix' });
const listGap = Decoration.mark({ class: 'nb-list-gap' });
const listIndent = Decoration.mark({ class: 'nb-list-indent' });
const listLines = new Map();
const listLine = (columns, marker, task = false) => {
  const key = `${columns}:${marker}:${task}`;
  if (!listLines.has(key)) listLines.set(key, Decoration.line({ attributes: { class: task ? 'nb-list-line nb-list-task' : 'nb-list-line',
    style: `--nb-list-indent: ${(columns * 0.375).toFixed(3)}em; --nb-list-mark: ${marker}` } }));
  return listLines.get(key);
};
const paragraphEnd = Decoration.line({ attributes: { class: 'nb-paragraph-end' } });

function frontmatter(doc) {
  const first = doc.line(1);
  if (!/^\uFEFF?---[ \t]*$/.test(first.text)) return { ranges: Decoration.none, to: 0, scanTo: first.to };
  for (let number = 2; number <= doc.lines; number++) {
    const line = doc.line(number);
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line.text)) {
      const to = line.to < doc.length ? line.to + 1 : line.to;
      return { ranges: Decoration.set([frontBlock.range(0, line.to)]), to, scanTo: line.to };
    }
  }
  return { ranges: Decoration.none, to: 0, scanTo: doc.length };
}

const frontmatterField = StateField.define({
  create: state => frontmatter(state.doc),
  update(value, transaction) {
    if (!transaction.docChanged) return value;
    let touchesHeader = false;
    transaction.changes.iterChanges(from => { if (from <= value.scanTo) touchesHeader = true; });
    return touchesHeader ? frontmatter(transaction.newDoc) : value;
  },
  provide: field => [
    EditorView.decorations.compute([field, metadataVisible], state => state.facet(metadataVisible) ? Decoration.none : state.field(field).ranges),
    EditorView.atomicRanges.of(view => view.state.facet(metadataVisible) ? Decoration.none : view.state.field(field).ranges),
  ],
});

// The number each footnote shows; counted again only when an edit touches a line with a note (or a code fence) on it.
const noteField = StateField.define({
  create: state => noteNumbers(state.doc.iterLines()),
  update(value, transaction) {
    if (!transaction.docChanged) return value;
    const { startState: { doc: before }, newDoc: after } = transaction;
    let touched = false;
    transaction.changes.iterChanges((from, to, start, end) => {
      touched ||= [[before, from, to], [after, start, end]].some(([doc, a, b]) => /\[\^|```|~~~/.test(doc.sliceString(doc.lineAt(a).from, doc.lineAt(b).to)));
    });
    return touched ? noteNumbers(after.iterLines()) : value;
  },
});
// The writer's own edits keep the end notes in the order they are cited, and a deleted passage takes its note
// with it (one undo brings both back). What is cut keeps its note, since it is likely on its way elsewhere.
const tidyEndNotes = EditorState.transactionFilter.of(tr => {
  const event = tr.annotation(Transaction.userEvent);
  if (!tr.docChanged || !event || /^(?:undo|redo)/.test(event)) return tr;
  let marked = false, gone = '', touched = false;
  const before = tr.startState.doc;
  tr.changes.iterChanges((from, to, start, end, inserted) => {
    const removed = before.sliceString(from, to);
    marked ||= removed.includes('[^') || (inserted.length > 1 && inserted.toString().includes('[^'));
    gone += removed + '\n';
  });
  if (!marked) return tr;
  const old = before.toString(), notes = notesStart(old);
  // Someone editing the notes themselves is left to it; a passage arriving with its note at the end is not that.
  if (notes >= 0) tr.changes.iterChanges((from, to, start, end, inserted) => {
    touched ||= (to > from && to > notes) || (from >= notes && !/^\s*\[\^[^\]\s]+\]:/.test(inserted.toString()));
  });
  if (touched) return tr;
  const edit = tidyNotes(tr.newDoc.toString(), tr.isUserEvent('delete.cut') ? new Set() : notesCited(gone));
  if (!edit || tr.newSelection.ranges.some(range => range.to > edit.from)) return tr;
  return [tr, { changes: edit, sequential: true }];
});
class NoteNumber extends WidgetType {
  constructor(text, own) { super(); this.text = text; this.own = own; }
  eq(other) { return other.text === this.text && other.own === this.own; }
  toDOM() { const span = document.createElement('span'); if (this.own) span.className = 'nb-note-number'; span.textContent = this.own ? `${this.text}.\u2002` : this.text; return span; }
  ignoreEvent() { return false; }
}

/** An empty title ("# " as a new card starts) shows a faint "Title", as native editors do; it's only drawn. */
class TitlePlaceholder extends WidgetType {
  eq() { return true; }
  toDOM() { const hint = document.createElement('span'); hint.className = 'nb-title-placeholder'; hint.textContent = 'Title'; hint.setAttribute('aria-hidden', 'true'); return hint; }
  ignoreEvent() { return true; }
}
const titlePlaceholder = EditorView.decorations.compute(['doc', frontmatterField], state => {
  const start = state.field(frontmatterField).to;
  if (start > state.doc.length) return Decoration.none;
  const line = state.doc.lineAt(start);
  if (!/^#[ \t]*$/.test(line.text)) return Decoration.none;
  return Decoration.set([Decoration.widget({ widget: new TitlePlaceholder(), side: 1 }).range(line.to)]);
});

function editingLines(view) {
  if (!view.hasFocus) return [];
  const { doc } = view.state;
  return view.state.selection.ranges.map(range => [doc.lineAt(range.from).from, doc.lineAt(range.to).to]);
}

function atNode(tree, position, names) {
  for (const side of [1, -1]) {
    let node = tree.resolveInner(position, side);
    for (; node; node = node.parent) if (names.includes(node.name)) return node;
  }
  return null;
}

function linkAt(event) {
  // ⌘-click (Ctrl elsewhere) opens any link, its address or a picture, even on the line being written; a plain click opens
  // a finished link, and the address of a file in the vault. ⌥-click puts the cursor there instead.
  const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
  const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (event.button !== 0 || event.detail !== 1 || event.shiftKey || event.altKey || !command && (event.metaKey || event.ctrlKey)) return null;
  if (!(event.target instanceof Element)) return null;
  const link = event.target.closest('[data-live-destination]') ?? (command ? event.target.closest('[data-open-destination], .nb-image-block[data-location]') : null);
  if (!link) return null;
  const { liveDestination, liveWiki, openDestination, openWiki, location } = link.dataset;
  return { target: liveDestination ?? openDestination ?? location, wiki: (liveWiki ?? openWiki) === 'true' };
}

export function sourceCompletion(context, sources) {
  if (!sources?.items || context.state.readOnly || !context.state.selection.main.empty) return null;
  const match = context.matchBefore(/(?:^|\s)@[\p{L}\p{M}\d .’'-]*$/u);
  if (!match || atNode(syntaxTree(context.state), context.pos, ['FencedCode', 'CodeBlock', 'InlineCode'])) return null;
  const from = match.from + match.text.indexOf('@');
  const query = match.text.trimStart().slice(1).toLowerCase();
  const { items, choose } = sources;
  const options = items.filter(item => item.title.toLowerCase().includes(query)).slice(0, 50).map(item => ({
    label: item.title, detail: 'Source Library',
    apply(view, completion, start, end) { choose(item, start, end); },
  }));
  return options.length ? { from, filter: false, options } : null;
}

function linkCompletion(candidates, search) {
  return context => {
    const { state, pos } = context;
    if (!state.selection.main.empty) return null;
    const line = state.doc.lineAt(pos);
    const before = state.sliceDoc(line.from, pos);
    const index = before.lastIndexOf('[[');
    if (index < 0 || /[![]/.test(before.charAt(index - 1)) || /[\[\]]/.test(before.slice(index + 2))) return null;
    const prefix = before.slice(0, index);
    if ((/\\+$/.exec(prefix)?.[0].length ?? 0) % 2) return null;
    const from = line.from + index;
    if (atNode(syntaxTree(state), from, ['FencedCode', 'CodeBlock', 'InlineCode'])) return null;
    if ((prefix.match(/`/g)?.length ?? 0) % 2) return null;
    const query = before.slice(index + 2).normalize('NFC').toLowerCase();
    const to = pos + (/^\]{1,2}/.exec(state.sliceDoc(pos, Math.min(pos + 2, line.to)))?.[0].length ?? 0);
    const items = candidates();
    const options = [];
    const offer = item => options.push({
        label: item.label,
        detail: item.detail,
        type: 'notebauer-card',
        apply(view, completion, start, end) {
          const insert = item.insert ?? `[[${item.destination}]]`;
          view.dispatch({ changes: { from: start, to: end, insert }, selection: { anchor: start + insert.length },
            annotations: [pickedCompletion.of(completion), isolateHistory.of('full')], userEvent: 'input.complete' });
        },
      });
    const named = new Set();
    for (const item of items) {
      if (query && !item.search.includes(query)) continue;
      offer(item);
      named.add(item.id);
      if (options.length >= 30) break;
    }
    const result = () => (options.length ? { from, to, options, filter: false } : null);
    // Few titles match: the words may be ones inside a card.
    if (!search || query.trim().length < 3 || options.length >= 8) return result();
    return search(query.trim()).then(ids => {
      const byId = new Map(items.map(item => [item.id, item]));
      for (const id of ids) if (byId.has(id) && !named.has(id) && options.length < 12) offer(byId.get(id));
      return result();
    }, result);
  };
}

// Card links read as the card's title (no card number, no folder) unless the cursor is in them.
// `linkTitle(target)` comes from the app: the card's title, or null when the link finds no single card.
export const linkTitles = Facet.define({ combine: values => values.find(Boolean) ?? (() => null) });
class LinkTitleWidget extends WidgetType {
  constructor(title) { super(); this.title = title; }
  eq(other) { return other.title === this.title; }
  toDOM() { const span = document.createElement('span'); span.className = 'nb-link-title'; span.textContent = this.title; return span; }
  ignoreEvent() { return false; }
}

/** A flashcard's "%% back %%" line drawn as a rule with a small label; the text itself is there when the cursor is. */
class BackDivider extends WidgetType {
  constructor(label) { super(); this.label = label; }
  eq(other) { return other.label === this.label; }
  toDOM() { const rule = document.createElement('span'); rule.className = 'nb-card-back'; rule.textContent = this.label; return rule; }
  ignoreEvent() { return false; }
}
const dividers = Object.fromEntries(['Back', 'Source'].map(label => [label.toLowerCase(), Decoration.replace({ widget: new BackDivider(label) })]));

function createDecorations(view, active) {
  const { state } = view;
  const source = state.field(frontmatterField).to;
  const notes = state.field(noteField);
  const ranges = [];
  const lineStarts = new Set();
  const seen = new Set();
  const isEditing = (from, to) => active.some(([start, end]) => from <= end && to > start);
  const markerRange = (from, to) => {
    if (to <= from) return;
    ranges.push((isEditing(from, to) ? marker : conceal).range(from, to));
  };
  const styledLink = (target, wiki, from, to) => {
    if (isEditing(from, to)) return Decoration.mark({ class: 'nb-link', attributes: { 'data-open-destination': target, 'data-open-wiki': String(wiki) } });
    return Decoration.mark({ class: 'nb-link', attributes: { 'data-live-destination': target, 'data-live-wiki': String(wiki) } });
  };
  // The address of a link or picture, there to see while its line is written: a file in the vault opens from it.
  const address = (url, from, to) => {
    if (!isEditing(from, to)) return;
    const target = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
    const local = !/^[a-z][a-z\d+.-]*:|^#/i.test(target);
    ranges.push(Decoration.mark({ class: local ? 'nb-link-address' : '', attributes: local ? { 'data-live-destination': target, 'data-live-wiki': 'false' }
      : { 'data-open-destination': target, 'data-open-wiki': 'false' } }).range(url.from, url.to));
  };
  const tags = /(?<![\p{L}\p{N}_#&])#[A-Za-z][\w/-]*/gu;
  const tree = syntaxTree(state);
  for (const visible of view.visibleRanges) {
    if (visible.to < source) continue;
    tree.iterate({ from: Math.max(source, visible.from), to: visible.to, enter(node) {
      if (node.to <= source) return false;
      const { name, from, to } = node;
      const key = `${name}:${from}:${to}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (name === 'FencedCode' || name === 'CodeBlock') return false;
      if (name === 'ListMark') {
        ranges.push(listMarker.range(from, to));
        // Lists sit indented with a hanging indent (Wilbur, 17 Dec): the marker a step in from the margin and
        // wrapped lines under the text, not under the marker. The prefix is the line's indent, marker and space.
        const line = state.doc.lineAt(from);
        const lead = state.sliceDoc(line.from, from);
        if (/^[ \t]*$/.test(lead) && !lineStarts.has(-line.from - 1)) {
          lineStarts.add(-line.from - 1);
          const after = /^[ \t]*/.exec(state.sliceDoc(to, line.to))[0].length;
          const columns = [...lead].reduce((sum, char) => sum + (char === '\t' ? 4 : 1), 0);
          // A to-do's "[ ] " is drawn as a checkbox (blocks-editor), so its box holds the checkbox and its space.
          const task = /^\[[ xX]\][ \t]+/.exec(state.sliceDoc(to + after, line.to))?.[0].length ?? 0;
          const width = Math.max(to - from + after, to - from > 1 ? 4 : 0);
          ranges.push(listLine(columns, task ? '1.55em' : `${width}ch`, Boolean(task)).range(line.from));
          // Nesting is a fixed step per level and the marker with its space one box, each drawn at an exact width,
          // so wrapped lines align with the item's text whatever the font.
          if (lead) ranges.push(listIndent.range(line.from, from));
          ranges.push(listPrefix.range(from, to + after + task));
          // The room left after the marker lies before its space, so the caret stands at the item's first letter
          // whichever side it came from.
          if (after && !task) ranges.push(listGap.range(to, to + after));
        }
      }
      if (name === 'Paragraph' && node.node.parent?.name === 'Document') {
        ranges.push(paragraphEnd.range(state.doc.lineAt(to).from));
      }
      if (name.startsWith('ATXHeading')) {
        const level = Number(name.at(-1));
        const line = state.doc.lineAt(from);
        ranges.push(headings[level - 1].range(line.from));
      } else if (name === 'HeaderMark') {
        const line = state.doc.lineAt(from);
        const trailing = /\S/.test(state.sliceDoc(line.from, from));
        const whitespace = trailing ? /[ \t]+$/.exec(state.sliceDoc(line.from, from))?.[0].length ?? 0 : /^[ \t]*/.exec(state.sliceDoc(to, line.to))[0].length;
        markerRange(trailing ? from - whitespace : from, trailing ? to : to + whitespace);
      } else if (name === 'CodeMark' || name === 'EmphasisMark' || (name === 'VaultMark' && node.node.parent?.name !== 'MathText')) {
        markerRange(from, to);
      } else if (name === 'ListMark') {
        ranges.push(tag.range(from, to));
      } else if (name === 'WikiLink') {
        const inner = state.sliceDoc(from + 2, to - 2);
        const target = inner.split('|', 1)[0];
        ranges.push(styledLink(target, true, from, to).range(from, to));
        if (!inner.includes('|') && !inner.includes('#') && !isEditing(from, to)) {
          const title = state.facet(linkTitles)(target)?.replace(/(?<!\.)\.$/, '');
          const shown = from + 2 + target.lastIndexOf('/') + 1;
          if (title && title !== state.sliceDoc(shown, to - 2)) ranges.push(Decoration.replace({ widget: new LinkTitleWidget(title) }).range(shown, to - 2));
        }
      } else if (name === 'Link') {
        const syntax = node.node;
        const url = syntax.getChild('URL');
        const marks = syntax.getChildren('LinkMark');
        if (url && marks.length >= 3 && marks[1].from > from + 1) {
          markerRange(marks[0].from, marks[0].to);
          markerRange(marks[1].from, to);
          const target = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
          ranges.push(styledLink(target, false, from, to).range(marks[0].to, marks[1].from));
          address(url, from, to);
        }
      } else if (name === 'Image') {
        const url = node.node.getChild('URL');
        if (url) address(url, from, to);
      } else if (name === 'QuoteMark') {
        const position = state.doc.lineAt(from).from;
        if (!lineStarts.has(position)) ranges.push(quote.range(position));
        lineStarts.add(position);
      } else if (styles.has(name)) {
        ranges.push(styles.get(name).range(from, to));
        if (name === 'FootnoteRef' && !isEditing(from, to)) {
          const label = state.sliceDoc(from + 2, to - 1);
          const number = notes.get(label);
          const shown = from + 2 + (/^cite-\d+$/.test(label) ? 5 : 0);
          if (number && number !== state.sliceDoc(shown, to - 1)) ranges.push(Decoration.replace({ widget: new NoteNumber(number, false) }).range(shown, to - 1));
        }
      }
    } });
    let line = state.doc.lineAt(Math.max(source, visible.from));
    while (line.from < visible.to) {
      if (!/^ {4}|^\t/.test(line.text)) {
        const passage = / \^nb-[\w-]+$/.exec(line.text);
        if (passage && !atNode(tree, line.from, ['FencedCode', 'CodeBlock'])) markerRange(line.from + passage.index, line.to);
        const divider = /^[ \t]*%%[ \t]*(back|source)[ \t]*%%[ \t]*$/i.exec(line.text);
        if (divider && !isEditing(line.from, line.to) && !atNode(tree, line.from, ['FencedCode', 'CodeBlock'])) ranges.push(dividers[divider[1].toLowerCase()].range(line.from, line.to));
        const own = noteDefinition(line.text);
        if (own && notes.has(own.label) && !isEditing(line.from, line.to) && !atNode(tree, line.from, ['FencedCode', 'CodeBlock'])) {
          ranges.push(Decoration.replace({ widget: new NoteNumber(notes.get(own.label), true) }).range(line.from, line.from + own.length));
        }
        const comment = /^<!-- cardify:[^\r\n]*-->[ \t]*$/.exec(line.text);
        if (comment) markerRange(line.from, line.to);
        for (const mark of line.text.matchAll(/<!--(?:nb-(?:target|ref):[\w-]+| \/?notebauer-zotero-bibliography | nb-auto:\w+ )-->/g)) {
          const pos = line.from + mark.index;
          if (!atNode(tree, pos, ['FencedCode', 'CodeBlock', 'InlineCode'])) ranges.push(conceal.range(pos, pos + mark[0].length));
        }
        for (const match of line.text.matchAll(tags)) {
          const from = line.from + match.index;
          let enclosed = tree.resolveInner(from, 1);
          while (enclosed.parent && !['InlineCode', 'FencedCode', 'CodeBlock', 'Link', 'WikiLink', 'MathText'].includes(enclosed.name)) enclosed = enclosed.parent;
          if (!enclosed.parent) ranges.push(tag.range(from, from + match[0].length));
        }
      }
      if (line.number === state.doc.lines) break;
      line = state.doc.line(line.number + 1);
    }
  }
  return RangeSet.of(ranges, true);
}

const liveDecorations = ViewPlugin.fromClass(class {
  constructor(view) {
    this.active = editingLines(view);
    this.decorations = createDecorations(view, this.active);
  }
  update(update) {
    const active = editingLines(update.view);
    const moved = active.length !== this.active.length || active.some(([from, to], i) => from !== this.active[i][0] || to !== this.active[i][1]);
    this.active = active;
    if (moved || update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
      this.decorations = createDecorations(update.view, active);
    }
  }
}, { decorations: value => value.decorations });

const protectMetadata = EditorState.changeFilter.of(transaction => {
  if (transaction.startState.facet(metadataVisible)) return true;
  const start = transaction.startState.field(frontmatterField).to;
  if (!start || transaction.isUserEvent('undo') || transaction.isUserEvent('redo')) return true;
  let touchesMetadata = false;
  transaction.changes.iterChangedRanges(from => { if (from < start) touchesMetadata = true; });
  return !touchesMetadata;
});
const liveMode = options => [titlePlaceholder, tidyEndNotes, tidyMarks, liveDecorations, blocks(options), keymap.of(markdownKeymap), EditorView.editorAttributes.of({ class: 'nb-live-mode' })];
const sourceMode = [
  EditorView.editorAttributes.of({ class: 'nb-source-mode' }),
  EditorView.contentAttributes.of({ autocorrect: 'off', spellcheck: 'false', writingsuggestions: 'false' }),
];

// The marks a format key has just put around the caret, for as long as the caret stays between them.
const markPair = StateEffect.define();
const openPair = StateField.define({
  create: () => null,
  update(pair, transaction) {
    for (const effect of transaction.effects) if (effect.is(markPair)) return effect.value;
    if (!pair) return null;
    const from = transaction.changes.mapPos(pair.from, -1), to = transaction.changes.mapPos(pair.to, 1);
    const { head } = transaction.newSelection.main;
    return head < from || head >= to + pair.close.length ? null : { from, to, close: pair.close };
  },
});
/** Marks closed on a space ("*Guard, *") are no marks at all in Markdown: the space goes outside as the caret leaves. */
export const tidyMarks = [openPair, EditorState.transactionFilter.of(transaction => {
  const pair = transaction.startState.field(openPair);
  if (!pair || transaction.docChanged || !transaction.selection) return transaction;
  const { from, to, close } = pair, { head, empty } = transaction.selection.main;
  if (!empty || (head >= from && head < to + close.length)) return transaction;
  const { doc } = transaction.startState;
  const inner = doc.sliceString(from, to), words = inner.trimEnd();
  if (!words || words === inner || doc.sliceString(to, to + close.length) !== close) return transaction;
  return [transaction, { changes: { from: from + words.length, to: to + close.length, insert: close + inner.slice(words.length) }, sequential: true }];
})];

/** Whether the caret stands at the end of words between `open` and `close`, so that their key ends them rather than starts anew. */
function atMarkEnd(state, position, open, close) {
  const line = state.doc.lineAt(position);
  const before = line.text.slice(0, position - line.from), after = line.text.slice(position - line.from);
  if (!after.startsWith(close) || before.endsWith(open)) return false;
  if (open !== close) return before.lastIndexOf(open) > before.lastIndexOf(close);
  if (!/^\*+$/.test(open)) return before.split(open).length % 2 === 0;
  // * and ** share their sign: read what is open so far, and which of the two the signs after the caret close.
  let italic = false, bold = false;
  for (const [run] of before.replace(/^\s*\*(?=\s)/, '').matchAll(/\*+/g)) {
    if (run.length % 2) italic = !italic;
    if (run.length % 4 > 1) bold = !bold;
  }
  const run = /^\*+/.exec(after)[0].length;
  return open.length === 1 ? italic && run % 2 === 1 : bold && run >= 2;
}

function wrap(open, close = open) {
  return view => {
    if (view.state.readOnly || view.composing) return false;
    const { state } = view;
    const caret = state.selection.main;
    if (caret.empty && state.selection.ranges.length === 1 && atMarkEnd(state, caret.head, open, close)) {
      const line = state.doc.lineAt(caret.head), before = state.sliceDoc(line.from, caret.head);
      const space = before.length - before.trimEnd().length;
      view.dispatch({ changes: space ? { from: caret.head - space, to: caret.head + close.length, insert: close + before.slice(-space) } : [],
        selection: { anchor: caret.head + close.length }, effects: markPair.of(null), scrollIntoView: true, userEvent: 'input.format' });
      return true;
    }
    const edit = state.changeByRange(range => {
      // Markers go inside spaces at the edges of a selection (a double-click or a drag often takes them):
      // " 3 + 4 " becomes " $3 + 4$ ", since "$ 3 + 4 $" isn't math (nor "** a **" bold).
      let { from, to } = range;
      if (to > from) {
        const raw = state.sliceDoc(from, to);
        if (raw.trim()) { from += raw.length - raw.trimStart().length; to -= raw.length - raw.trimEnd().length; }
      }
      const selected = state.sliceDoc(from, to);
      const positioned = (start, end) => EditorSelection.range(range.anchor <= range.head ? start : end, range.anchor <= range.head ? end : start);
      if (selected.length >= open.length + close.length && selected.startsWith(open) && selected.endsWith(close)) {
        const inner = selected.slice(open.length, selected.length - close.length);
        return { changes: { from, to, insert: inner }, range: positioned(from, from + inner.length) };
      }
      if (from >= open.length && to + close.length <= state.doc.length && state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + close.length) === close) {
        const start = from - open.length;
        return { changes: { from: start, to: to + close.length, insert: selected }, range: positioned(start, start + selected.length) };
      }
      return { changes: { from, to, insert: open + selected + close }, range: positioned(from + open.length, to + open.length) };
    });
    const inside = edit.selection.main.head;
    const begun = caret.empty && state.selection.ranges.length === 1 && edit.changes.newLength > state.doc.length && !/\n/.test(open);
    view.dispatch({ ...edit, effects: begun ? [edit.effects ?? [], markPair.of({ from: inside, to: inside, close })].flat() : edit.effects,
      annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.format' });
    return true;
  };
}

function heading(number) {
  return view => {
    if (view.state.readOnly || view.composing) return false;
    const { state } = view;
    const range = state.selection.main;
    const line = state.doc.lineAt(range.from);
    const prefix = /^#{1,6}[ \t]+/.exec(line.text)?.[0] ?? '';
    const insert = number ? `${'#'.repeat(number)} ` : '';
    if (prefix === insert) return true;
    const shift = insert.length - prefix.length;
    const map = position => Math.max(line.from + insert.length, position + shift);
    view.dispatch({ changes: { from: line.from, to: line.from + prefix.length, insert },
      selection: { anchor: map(range.anchor), head: map(range.head) }, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
    return true;
  };
}

function prefixLines(pattern, prefix) {
  return view => {
    const { state } = view;
    if (state.readOnly || view.composing) return false;
    const { from, to } = state.selection.main;
    const first = state.doc.lineAt(from);
    const last = state.doc.lineAt(to > from ? to - 1 : to);
    const lines = Array.from({ length: last.number - first.number + 1 }, (_, index) => state.doc.line(first.number + index));
    const remove = lines.every(line => pattern.test(line.text));
    const changes = state.changes(lines.map((line, index) => ({
      from: line.from,
      to: line.from + (pattern.exec(line.text)?.[0].length ?? 0),
      insert: remove ? '' : prefix(index),
    })));
    view.dispatch({ changes, selection: state.selection.map(changes),
      annotations: isolateHistory.of('full'), userEvent: 'input.format' });
    return true;
  };
}

/** Anki's cloze shortcut: wrap the selection as {{cN::…}}, N one past the highest in the card (or, with
 * `same`, the highest itself, for several gaps revealed together). With nothing selected the gap is empty and
 * the cursor goes inside it. Pure, for tests: returns the change and where the selection ends up. */
export function clozeEdit(text, from, to, same = false) {
  const numbers = [...text.matchAll(/\{\{c(\d+)::/g)].map(match => Number(match[1]));
  const highest = numbers.length ? Math.max(...numbers) : 0;
  const n = same ? Math.max(highest, 1) : highest + 1;
  const open = `{{c${n}::`, inner = text.slice(from, to);
  return { from, to, insert: `${open}${inner}}}`, anchor: from + open.length, head: from + open.length + inner.length };
}
/** Where Flashcards is on, a passage chosen in a note becomes a flashcard of its own; the note keeps its words. */
const clozeElsewhere = Facet.define({ combine: values => values[0] ?? null });
const cloze = same => view => {
  if (view.state.facet(clozeElsewhere)?.(view)) return true;
  if (view.state.readOnly) return false;
  const { from, to } = view.state.selection.main;
  const edit = clozeEdit(view.state.doc.toString(), from, to, same);
  view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert },
    selection: { anchor: edit.anchor, head: edit.head }, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
  return true;
};

/** Formatting by name, for toolbars outside the editor (the phone's keyboard bar). */
const cycleHeading = view => {
  const line = view.state.doc.lineAt(view.state.selection.main.from);
  const level = /^(#{1,6})[ \t]/.exec(line.text)?.[1].length ?? 0;
  return heading(level >= 3 ? 0 : level + 1)(view);
};
export const NAMED_FORMATS = {
  bold: wrap('**'), italic: wrap('*'), strike: wrap('~~'), highlight: wrap('=='), code: wrap('`'), math: wrap('$'), link: wrap('[[', ']]'),
  heading: cycleHeading,
  bullet: prefixLines(/^[-+*] +(?!\[[ xX]\])/, () => '- '),
  numbered: prefixLines(/^\d+\. +/, index => `${index + 1}. `),
  task: prefixLines(/^[-+*] \[[ xX]\] +/, () => '- [ ] '),
  quote: prefixLines(/^> ?/, () => '> '),
  indent: indentMore, outdent: indentLess, undo, redo, cloze: cloze(false),
};

const inlineFormats = [
  { key: 'Mod-b', title: 'Bold', label: 'B', style: 'bold', run: wrap('**') },
  { key: 'Mod-i', title: 'Italic', label: 'I', style: 'italic', run: wrap('*') },
  { key: 'Mod-u', title: 'Underline', label: 'U', style: 'underline', run: wrap('<u>', '</u>') },
  { key: 'Mod-Shift-x', title: 'Strikethrough', label: 'S', style: 'strike', run: wrap('~~') },
  { key: 'Mod-Shift-h', title: 'Highlight', label: 'Mark', run: wrap('==') },
  { key: 'Mod-Alt-c', title: 'Inline Code', label: 'Code', run: wrap('`') },
  { title: 'Wiki Link', label: 'Link', run: wrap('[[', ']]') },
];
const blockFormats = [
  { title: 'Paragraph', run: heading(0) },
  ...[1, 2, 3, 4, 5, 6].map(level => ({ title: `Heading ${level}`, run: heading(level) })),
  { title: 'Block quote', run: prefixLines(/^> ?/, () => '> ') },
  { title: 'Bulleted list', run: prefixLines(/^[-+*] +/, () => '- ') },
  { title: 'Numbered list', run: prefixLines(/^\d+\. +/, index => `${index + 1}. `) },
  { title: 'Code block', run: wrap('\n```\n', '\n```\n') },
];
const moreInlineFormats = [
  { title: 'Cloze', run: cloze(false) },
  { title: 'Superscript', run: wrap('<sup>', '</sup>') },
  { title: 'Subscript', run: wrap('<sub>', '</sub>') },
  { title: 'Small Caps', run: wrap('<sc>', '</sc>') },
  { title: 'Inline Math', run: wrap('$') },
  { title: 'Display Math', run: wrap('\n$$\n', '\n$$\n') },
];
const extraFormats = [
  { title: 'Checkbox list', run: prefixLines(/^[-+*] \[[ xX]\] /, () => '- [ ] ') },
  { title: 'Web link', run(view) {
    const { from, to } = view.state.selection.main;
    const text = view.state.sliceDoc(from, to);
    const address = /^https?:\/\//.test(text) ? text : 'https://';
    const label = text.replace(/[\[\]]/g, '\\$&');
    const offset = from + label.length + 3;
    view.dispatch({ changes: { from, to, insert: `[${label}](${address})` },
      selection: { anchor: offset, head: offset + address.length }, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
  } },
  { title: 'Footnote', run(view) {
    const { doc, selection } = view.state;
    const text = doc.toString();
    let number = 0;
    for (const [, id] of text.matchAll(/\[\^(\d+)\]/g)) {
      if (Number.isSafeInteger(Number(id))) number = Math.max(number, Number(id));
    }
    const ref = `[^${number + 1}]`;
    const definition = (text.endsWith('\n') ? '\n' : '\n\n') + ref + ': ';
    view.dispatch({ changes: [{ from: selection.main.to, insert: ref }, { from: doc.length, insert: definition }],
      selection: { anchor: doc.length + ref.length + definition.length }, scrollIntoView: true,
      annotations: isolateHistory.of('full'), userEvent: 'input.format' });
  } },
];
const allFormats = [...inlineFormats, ...blockFormats, ...moreInlineFormats, ...extraFormats];
const dismissFormat = StateEffect.define();
const formatDismissed = StateField.define({
  create: () => false,
  update(value, transaction) {
    if (transaction.effects.some(effect => effect.is(dismissFormat))) return true;
    return !transaction.docChanged && transaction.startState.selection.eq(transaction.newSelection) && value;
  },
});
// On iPhone and iPad the card's own frame scrolls and cuts off what sticks out of it, and a bar lies over its foot:
// menus keep inside what is left (above the words if they fit there, else below), not merely inside the window.
const cardSpace = tooltips({ tooltipSpace(view) {
  const page = view.dom.ownerDocument;
  const space = { top: 0, left: 0, right: page.documentElement.clientWidth, bottom: page.documentElement.clientHeight };
  const frame = view.dom.closest('.m-editor')?.getBoundingClientRect();
  if (frame) {
    space.top = Math.max(space.top, frame.top); space.bottom = Math.min(space.bottom, frame.bottom);
    space.left = Math.max(space.left, frame.left + 4); space.right = Math.min(space.right, frame.right - 4);
  }
  const bar = page.querySelector('.m-keybar')?.getBoundingClientRect();
  if (bar?.height && bar.left < space.right && bar.right > space.left) space.bottom = Math.min(space.bottom, bar.top);
  return space;
} });
const selectionTools = (extraActions, options, icon) => showTooltip.compute(['selection', 'doc', EditorState.readOnly, formatDismissed], state => {
  const { from, to, empty } = state.selection.main;
  if (state.readOnly || empty || state.field(formatDismissed) || from < (state.field(frontmatterField, false)?.to ?? 0)) return null;
  const doc = state.doc;
  const text = doc.sliceString(from, to);
  const line = doc.lineAt(from);
  const wikiAllowed = doc.lineAt(from).number === doc.lineAt(to).number && !/[\[\]]/.test(doc.sliceString(from, to));
  const extras = extraActions?.({ text, line: line.number }) ?? [];
  const available = options && new Map([...allFormats, ...extras].map(item => [item.title, item]));
  if (!extras.some(item => item.title === 'Flashcard')) available?.delete('Cloze');
  const ordered = options?.filter(({ title, visible }) => visible && available.has(title)).map(({ title }) => available.get(title));
  if (ordered && !ordered.length) return null;
  return {
    pos: from, above: true,
    create(view) {
      const dom = document.createElement('div');
      dom.className = ordered ? 'nb-format-tooltip nb-format-custom' : 'nb-format-tooltip';
      if (ordered) dom.style.maxWidth = Math.max(58, Math.min(430, view.dom.clientWidth - 16)) + 'px';
      dom.setAttribute('role', 'toolbar');
      dom.setAttribute('aria-label', 'Selection formatting');
      dom.addEventListener('mousedown', event => event.preventDefault());
      const apply = item => {
        if (view.state.doc !== doc || view.state.selection.main.from !== from || view.state.selection.main.to !== to) return;
        item.run(view);
      };
      const actionButton = item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.title = item.title;
        const face = ordered && selectionToolbarItems.get(item.title)?.face;
        const artwork = face && icon?.(face);
        if (artwork) button.append(artwork);
        else button.textContent = face || item.label || item.title;
        button.setAttribute('aria-label', item.title);
        if (item.style) button.classList.add(`nb-${item.style}`);
        button.disabled = item.title === 'Wiki Link' && !wikiAllowed
          || item.title === 'Web link' && text.includes('\n')
          || /^Heading \d$/.test(item.title) && /^\s*(?:[-+*]|\d+[.)])\s/.test(line.text);
        button.addEventListener('click', () => {
          view.focus();
          apply(item);
        });
        return button;
      };
      if (ordered) {
        dom.append(...ordered.map(actionButton));
        return { dom };
      }
      dom.append(...inlineFormats.map(actionButton));
      if (extras.length) dom.append(actionButton(extras[0]));
      const more = document.createElement('button');
      more.type = 'button';
      more.textContent = '⋯';
      more.title = 'More selection actions';
      more.setAttribute('aria-label', more.title);
      more.setAttribute('aria-expanded', 'false');
      const menu = document.createElement('div');
      menu.className = 'nb-format-more';
      menu.hidden = true;
      menu.append(...[...blockFormats, ...moreInlineFormats, ...extras.slice(1)].map(actionButton));
      let space = null;
      more.addEventListener('click', () => {
        menu.hidden = !menu.hidden;
        menu.classList.remove('nb-up');
        if (!menu.hidden && space) {
          const bar = dom.getBoundingClientRect(), { height } = menu.getBoundingClientRect();
          menu.classList.toggle('nb-up', bar.bottom + 4 + height > space.bottom && bar.top - 4 - height >= space.top);
        }
        more.setAttribute('aria-expanded', String(!menu.hidden));
      });
      menu.addEventListener('click', () => { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); });
      dom.append(more, menu);
      return { dom, positioned(room) { space = room; } };
    },
  };
});

// The editor's own ⌥⌘↑ and ⌥⌘↓ add a second cursor, which notes don't have; ⌥⌘↓ continues a Zettel. On a Mac its keys
// also take ⌃ and the arrows (page up and down, by syntax); here they walk the numbered cards.
const isMac = typeof navigator !== 'undefined' && /^Mac/.test(navigator.platform ?? '');
export const editorKeys = defaultKeymap.filter(({ key, mac }) => !/^Mod-Alt-Arrow(Up|Down)$/.test(key ?? '') &&
  !(isMac && /^Ctrl-Arrow(Up|Down|Left|Right)$/.test(mac ?? '')));

const formatKeys = [
  ...inlineFormats.filter(item => item.key).map(({ key, run }) => ({ key, run })),
  { key: 'Mod-Shift-c', run: cloze(false) }, { key: 'Mod-Alt-Shift-c', run: cloze(true) },
  { key: 'Mod-1', run: heading(1) }, { key: 'Mod-2', run: heading(2) },
  { key: 'Mod-3', run: heading(3) }, { key: 'Mod-Alt-0', run: heading(0) },
  { key: 'Mod-a', run: view => {
    if (view.state.facet(metadataVisible)) return false;
    const start = view.state.field(frontmatterField, false)?.to;
    if (!start) return false;
    view.dispatch({ selection: { anchor: start, head: view.state.doc.length }, userEvent: 'select' });
    return true;
  } },
  { key: 'Escape', run: view => {
    if (view.state.selection.main.empty || view.state.field(formatDismissed)) return false;
    view.dispatch({ effects: dismissFormat.of(null) });
    return true;
  } },
];

/**
 * iOS (seen in 27.2, in Safari too) takes everything typed over a selection for one word: "Template by" is then
 * "corrected" to "template", and what followed is gone. A correction that only drops words, or a capital, is refused.
 */
export const losesWords = (typed, correction) => {
  const words = text => text.trim().split(/\s+/), joined = text => words(text).join('').toLowerCase();
  if (words(correction).length < words(typed).length) return joined(typed) !== joined(correction); // "in to" may become "into"
  return typed !== correction && correction === typed.toLowerCase();
};
const keepTypedWords = Prec.highest(EditorView.domEventHandlers({
  beforeinput(event, view) {
    if (event.inputType !== 'insertReplacementText') return false;
    const range = event.getTargetRanges?.()[0];
    const correction = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
    if (!range || !correction) return false;
    let from, to;
    try { from = view.posAtDOM(range.startContainer, range.startOffset); to = view.posAtDOM(range.endContainer, range.endOffset); }
    catch { return false; }
    if (!losesWords(view.state.sliceDoc(from, to), correction)) return false;
    event.preventDefault();
    // iOS has selected those words by now; the space being typed comes next and must not replace them.
    getSelection().collapse(range.endContainer, range.endOffset);
    view.dispatch({ selection: { anchor: to } });
    return true;
  },
}));

export function create(parent, { nonce, changed, follow, candidates, searchCards, linkTitle, initialSource = false, selectionActions, selectionContext, onCloze, onSelectionLine, onCaret, onFolds,
  customizeSelectionToolbar = false, selectionIcon, blockMenu, renderMath, loadImage, pickImage, openDiagram, quoteCard, blockCard, researchTools, nativeTyping = false }) {
  const live = liveMode({ links: { follow, candidates, linkTitle }, blockMenu, renderMath, loadImage, pickImage, openDiagram, quoteCard, blockCard });
  const mode = new Compartment();
  const editable = new Compartment();
  const metadata = new Compartment();
  const writingScroll = new Compartment();
  const selectionToolbar = new Compartment();
  // Card-size hard stop: while on, typing and pasting that lengthen the text are refused (deleting is not).
  const growth = new Compartment();
  // Typed text is swallowed through the input handler (so the view puts the DOM back itself); pasting
  // and dropping are cancelled. Replacing a selection with shorter text still goes through.
  const refuseGrowth = [
    EditorView.inputHandler.of((view, from, to, text) => text.length > to - from),
    Prec.highest(keymap.of([{ key: 'Enter', run: () => true }, { key: 'Shift-Enter', run: () => true }])),
    EditorView.domEventHandlers({ paste: event => { event.preventDefault(); return true; }, drop: event => { event.preventDefault(); return true; } }),
  ];
  let growthBlocked = false;
  let source = initialSource;
  let disabled = false;
  let synchronizing = false;
  let showMetadata = false;
  let typewriter = false;
  let scrollFrame;
  const toolbarExtension = () => selectionTools(selectionActions,
    customizeSelectionToolbar ? readSelectionToolbar(window.localStorage) : null, selectionIcon);
  const extensions = () => [
    mode.of(source ? sourceMode : live), editable.of([EditorState.readOnly.of(disabled), EditorView.editable.of(!disabled)]),
    frontmatterField, noteField, protectMetadata, metadata.of(metadataVisible.of(showMetadata)),
    writingScroll.of(typewriter ? scrollPastEnd() : []),
    EditorView.cspNonce.of(nonce), EditorView.lineWrapping, history(),
    EditorView.contentAttributes.of({ 'aria-label': 'Card Markdown', spellcheck: 'true', tabindex: '0' }),
    // On iPhone and iPad the keyboard's own help: capitals after a full stop, autocorrect, inline
    // predictions and Writing Tools (CodeMirror turns them off by default). Source mode keeps them off.
    nativeTyping ? [cardSpace, keepTypedWords, EditorView.contentAttributes.of({ autocorrect: 'on', autocapitalize: 'sentences', writingsuggestions: 'true' }),
      // The caret stays clear of the formatting bar above the keyboard (about 52 points) as you type.
      EditorView.scrollMargins.of(() => ({ top: 12, bottom: 72 }))] : [],
    // Manuscripts (desktop and mobile): while typing, the caret stays a quarter of the view above the bottom edge
    // instead of riding it, as in long-form writing apps. Cards keep CodeMirror's default.
    EditorView.scrollMargins.of(view => view.dom.closest('#writing-pane[data-manuscript], .m-manuscript')
      ? { top: 40, bottom: Math.round(view.scrollDOM.clientHeight * 0.25) } : null),
    clozeElsewhere.of(onCloze ?? null), formatDismissed, selectionToolbar.of(toolbarExtension()), growth.of([]),
    EditorView.domEventHandlers({
      contextmenu(event, view) {
        const figure = event.target.closest?.('.nb-image-block[data-location]');
        if (figure && selectionContext) return selectionContext(event, { text: '', picture: figure.dataset.location }, view.contentDOM, []);
        const { from, to, empty } = view.state.selection.main;
        if (!selectionContext || view.state.readOnly) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        const spelling = spellingItems(event, view);
        if (empty || (pos != null && (pos < from || pos > to))) {
          return spelling.length ? selectionContext(event, { text: '', line: view.state.doc.lineAt(pos).number }, view.contentDOM, [], spelling) : false;
        }
        const selection = { text: view.state.sliceDoc(from, to), line: view.state.doc.lineAt(from).number };
        const copy = async (cut = false) => {
          const doc = view.state.doc;
          await navigator.clipboard.writeText(selection.text);
          if (cut && doc === view.state.doc) {
            view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: 'delete.cut' });
          }
          view.focus();
        };
        const paste = async () => {
          const doc = view.state.doc;
          const insert = await navigator.clipboard.readText();
          if (insert && doc === view.state.doc) {
            view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.paste' });
          }
          view.focus();
        };
        return selectionContext(event, selection, view.contentDOM, [
          ['Cut', () => copy(true)], ['Copy', copy], ['Paste', paste],
        ], spelling);
      },
    }),
    // Before CodeMirror's own ⇧⌘K, which deletes the line.
    ...(quoteCard ? [Prec.high(keymap.of([{ key: 'Shift-Mod-k', run: () => { if (!quoteCard.available()) return false; quoteCard.open(); return true; } }]))] : []),
    keymap.of([...formatKeys, ...editorKeys, ...historyKeymap]),
    foundField,
    markdown({ extensions: inlineSyntax }),
    linkTitles.of(linkTitle ?? null),
    autocompletion({ override: [linkCompletion(candidates, searchCards), context => sourceCompletion(context, researchTools?.()), context => slashCompletion(context, researchTools?.()?.openNewSource)], activateOnTypingDelay: 80, interactionDelay: 0, maxRenderedOptions: 40,
      addToOptions: blockOptionParts }),
    onFolds ? codeFolding() : [],
    EditorView.updateListener.of(update => {
      if (onFolds && foldedRanges(update.startState) !== foldedRanges(update.state)) {
        const lines = [];
        foldedRanges(update.state).between(0, update.state.doc.length, from => {
          lines.push(update.state.doc.lineAt(from).number);
        });
        onFolds(lines);
      }
      if (update.docChanged && !synchronizing) changed(update.changes, update.state.doc, update.startState.doc);
      if (onCaret && (update.selectionSet || update.docChanged)) onCaret(update.state.selection.main.head);
      if (onSelectionLine && (update.docChanged || update.selectionSet)) {
        onSelectionLine(update.state.doc.lineAt(update.state.selection.main.head).number, update.state.doc);
      }
      if (typewriter && update.view.hasFocus && update.transactions.some(transaction => transaction.isUserEvent('input') || transaction.isUserEvent('delete'))) {
        cancelAnimationFrame(scrollFrame);
        scrollFrame = requestAnimationFrame(() => {
          if (typewriter && view.hasFocus) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }) });
        });
      }
    }),
  ];
  const view = new EditorView({ parent, state: EditorState.create({ extensions: extensions() }) });
  function updateToolbar(event) {
    if (event.type === 'storage' && event.key !== SELECTION_TOOLBAR_KEY && event.key != null) return;
    view.dispatch({ effects: selectionToolbar.reconfigure(toolbarExtension()) });
  }
  if (customizeSelectionToolbar) {
    window.addEventListener(SELECTION_TOOLBAR_KEY, updateToolbar);
    window.addEventListener('storage', updateToolbar);
  }
  view.dom.addEventListener('mousedown', event => {
    const target = linkAt(event);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    follow(target.target, target.wiki);
  }, { capture: true });
  return {
    /** Runs a flashcard command on the editor's own view (its selection and where it is on screen). */
    flashcard: run => run(view),
    /** Reads typed input CodeMirror is holding until the next frame (it waits for animation
     * frames, which stop while the window isn't painted), so a save never misses it. */
    flushInput() {
      try { view.observer?.forceFlush?.(); } catch { /* internal API; nothing pending to read */ }
    },
    load(doc, caret) {
      onFolds?.([]);
      const normalized = doc.replace(/\r\n?/g, '\n');
      view.setState(EditorState.create({ doc: normalized, extensions: extensions(), selection: { anchor: normalized.length } }));
      if (Number.isInteger(caret) && caret >= 0 && caret <= normalized.length) {
        const anchor = Math.max(frontmatter(view.state.doc).to, caret);
        view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
      }
      onSelectionLine?.(view.state.doc.lineAt(view.state.selection.main.head).number, view.state.doc);
      return view.state.doc;
    },
    syncChanges(changes) {
      synchronizing = true;
      try { view.dispatch({ changes, filter: false, annotations: Transaction.addToHistory.of(false) }); }
      finally { synchronizing = false; }
    },
    updateGenerated(changes) {
      view.dispatch({ changes, annotations: Transaction.addToHistory.of(false) });
    },
    changeMetadata(change) {
      if (view.state.sliceDoc(change.from, change.to) !== change.insert) view.dispatch({ changes: change, filter: false });
    },
    positionAt(x, y) { return view.posAtCoords({ x, y }, false); },
    insertText(text, position = view.state.selection.main.head) {
      const from = Math.max(frontmatter(view.state.doc).to, position);
      view.dispatch({ changes: { from, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.drop' });
    },
    editAtCursor(edit) {
      const at = Math.max(frontmatter(view.state.doc).to, view.state.selection.main.head);
      const update = edit(view.state.doc.toString(), at);
      if (!update) return false;
      view.dispatch({ changes: update.changes, selection: { anchor: update.caret }, scrollIntoView: true, userEvent: 'input' });
      view.focus();
      return true;
    },
    selectedText() {
      const { from, to } = view.state.selection.main;
      return view.state.sliceDoc(from, to);
    },
    selectionRange() {
      const { from, to } = view.state.selection.main;
      return { from, to };
    },
    restoreBody(from, insert) {
      view.dispatch({ changes: { from, to: view.state.doc.length, insert }, selection: { anchor: from },
        annotations: isolateHistory.of('full'), filter: false, scrollIntoView: true });
    },
    /** Replaces from..to (offsets into text()) and puts the caret after the new text. */
    replaceRange(from, to, insert) {
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: 'input' });
      view.focus();
    },
    replaceSelection(insert) {
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input' });
      view.focus();
    },
    findText(query, direction = 1, replacement) {
      if (!query) return false;
      const { state } = view;
      const expression = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
      const start = state.facet(metadataVisible) ? 0 : frontmatter(state.doc).to;
      const matches = [...state.sliceDoc(start).matchAll(expression)];
      if (!matches.length) return false;
      const { from, to } = state.selection.main;
      if (replacement != null && matches.some(match => match.index + start === from && from + match[0].length === to)) {
        view.dispatch({ changes: { from, to, insert: replacement }, selection: { anchor: from + replacement.length }, userEvent: 'input.replace' });
        return true;
      }
      const match = direction < 0 ? matches.findLast(match => match.index + start < from) ?? matches.at(-1)
        : matches.find(match => match.index + start >= to) ?? matches[0];
      const anchor = match.index + start;
      view.dispatch({ selection: { anchor, head: anchor + match[0].length }, scrollIntoView: true });
      view.focus();
      return true;
    },
    /** Marks every match and brings one into view without taking the keyboard: step 0 the match at the caret or after it, 1 the
     * next, -1 the previous. A `replacement` first replaces the match that is current. Answers { count, index }. */
    find(query, step = 0, replacement = null) {
      const search = () => {
        const { state } = view;
        return textMatches(state.doc.toString(), query, state.facet(metadataVisible) ? 0 : frontmatter(state.doc).to);
      };
      let matches = search(), { from, to } = view.state.selection.main;
      if (replacement != null) {
        if (!matches.some(match => match[0] === from && match[1] === to)) step = 0; // nothing chosen yet: show it first
        else {
          view.dispatch({ changes: { from, to, insert: replacement }, selection: { anchor: from + replacement.length }, userEvent: 'input.replace' });
          matches = search();
          from = to = view.state.selection.main.head;
        }
      }
      const index = matchAt(matches, step, from, to);
      if (index < 0) { view.dispatch({ effects: setFound.of({ matches: [], current: 0 }) }); return { count: 0, index: -1 }; }
      const [anchor, head] = matches[index], unfolded = [];
      foldedRanges(view.state).between(anchor, head, (start, end) => { unfolded.push(unfoldEffect.of({ from: start, to: end })); });
      view.dispatch({ selection: { anchor, head }, effects: [setFound.of({ matches, current: index }), ...unfolded, EditorView.scrollIntoView(anchor, { y: 'center' })] });
      return { count: matches.length, index };
    },
    endFind() { if (view.state.field(foundField).size) view.dispatch({ effects: setFound.of({ matches: [], current: 0 }) }); },
    text() { return view.state.doc.toString(); },
    snapshot() { return view.state.doc; },
    expandSections() { unfoldAll(view); },
    toggleSection(number, next) {
      const { doc } = view.state;
      const from = doc.line(number).to;
      const to = next ? doc.line(next).from - 1 : doc.length;
      if (to <= from) return;
      let existing;
      foldedRanges(view.state).between(from, from, (start, end) => {
        if (start === from) existing = { from, to: end };
      });
      view.dispatch({ selection: { anchor: from }, scrollIntoView: true,
        effects: existing ? unfoldEffect.of(existing) : foldEffect.of({ from, to }) });
      view.focus();
    },
    revealLine(number, atEnd = false, selectTitle = false) {
      const line = view.state.doc.line(number);
      const marker = /^\s*#{1,6}\s+/.exec(line.text)?.[0].length ?? 0;
      if (selectTitle) view.focus();
      view.dispatch({
        selection: { anchor: atEnd ? line.to : line.from + marker, head: selectTitle ? line.to : undefined },
        effects: EditorView.scrollIntoView(line.from, atEnd ? { y: 'start', yMargin: 60 } : { y: 'center' }),
      });
      if (!selectTitle) view.focus();
    },
    /** Whether the writing is on screen: a hidden editor can't take the keyboard. */
    shown() { return view.dom.getClientRects().length > 0; },
    placeCaret(position) {
      const anchor = Math.max(frontmatter(view.state.doc).to, Math.min(position, view.state.doc.length));
      view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'nearest', yMargin: 40 }) });
      view.focus();
    },
    setSource(value) {
      if (source === value) return;
      source = value;
      const { doc, selection } = view.state;
      const start = showMetadata ? 0 : frontmatter(doc).to;
      const visible = selection.ranges.map(range => EditorSelection.range(Math.max(start, range.anchor), Math.max(start, range.head)));
      view.dispatch({ effects: mode.reconfigure(source ? sourceMode : live), selection: EditorSelection.create(visible, selection.mainIndex) });
    },
    hasMetadata() { return frontmatter(view.state.doc).to > 0; },
    setMetadataVisible(value) {
      if (showMetadata === value) return;
      showMetadata = value;
      const { doc, selection } = view.state;
      const start = value ? 0 : frontmatter(doc).to;
      const visible = selection.ranges.map(range => EditorSelection.range(Math.max(start, range.anchor), Math.max(start, range.head)));
      view.dispatch({ effects: metadata.reconfigure(metadataVisible.of(value)), selection: EditorSelection.create(visible, selection.mainIndex) });
    },
    setTypewriter(value) {
      if (typewriter === value) return;
      typewriter = value;
      view.dispatch({ effects: writingScroll.reconfigure(value ? scrollPastEnd() : []) });
    },
    setGrowthBlocked(value) {
      if (value === growthBlocked) return;
      growthBlocked = value;
      view.dispatch({ effects: growth.reconfigure(value ? refuseGrowth : []) });
    },
    setDisabled(value) {
      if (value === disabled) return;
      disabled = value;
      view.dispatch({ effects: editable.reconfigure([EditorState.readOnly.of(value), EditorView.editable.of(!value)]) });
      // CodeMirror reuses table widgets when a card finishes loading.
      for (const cell of view.contentDOM.querySelectorAll('.nb-table-input')) cell.readOnly = view.state.readOnly;
      for (const task of view.contentDOM.querySelectorAll('.nb-cell-line input')) task.disabled = view.state.readOnly;
    },
    focus() { view.focus(); },
    format(name) { const run = NAMED_FORMATS[name]; return run ? run(view) : false; },
    destroy() {
      window.removeEventListener(SELECTION_TOOLBAR_KEY, updateToolbar);
      window.removeEventListener('storage', updateToolbar);
      cancelAnimationFrame(scrollFrame);
      view.destroy();
    },
  };
}
