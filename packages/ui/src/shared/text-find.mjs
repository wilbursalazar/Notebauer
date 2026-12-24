// Find in the open card or chapter: every match marked, the current one stronger. Used by the iPhone and iPad find bar,
// where the field keeps the keyboard (the page's own selection shows only while the text itself has it).
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';

/** Where `query` stands in `text`, as [from, to] offsets: letter case ignored, everything else literal. */
export function textMatches(text, query, start = 0) {
  if (!query) return [];
  const expression = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  expression.lastIndex = start;
  return Array.from(text.matchAll(expression), match => [match.index, match.index + match[0].length]);
}

/** The match a step lands on, by index: `step` 0 is the first at or after `at` (typing), 1 and -1 the next and previous; past the end it goes round. */
export function matchAt(matches, step, from, to = from) {
  if (!matches.length) return -1;
  const index = step < 0 ? matches.findLastIndex(match => match[0] < from)
    : matches.findIndex(match => match[0] >= (step > 0 ? to : from));
  return index >= 0 ? index : step < 0 ? matches.length - 1 : 0;
}

const mark = Decoration.mark({ class: 'nb-found' }), currentMark = Decoration.mark({ class: 'nb-found nb-found-current' });
export const setFound = StateEffect.define();
export const foundField = StateField.define({
  create: () => Decoration.none,
  update(found, transaction) {
    found = found.map(transaction.changes);
    for (const effect of transaction.effects) if (effect.is(setFound)) {
      const { matches, current } = effect.value;
      // A common letter in a book-length chapter: the ones near the current match are enough to draw.
      const first = Math.max(0, current - 1000);
      found = Decoration.set(matches.slice(first, first + 2000).map(([from, to], index) => (first + index === current ? currentMark : mark).range(from, to)));
    }
    return found;
  },
  provide: field => EditorView.decorations.from(field),
});
