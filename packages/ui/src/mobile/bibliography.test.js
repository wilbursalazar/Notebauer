import test from 'node:test';
import assert from 'node:assert/strict';
import { bibliographyUpdate } from './bibliography.js';
import { autoBibliography, bibliographyEdit } from '../desktop/zotero-citations.js';

const apply = (text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
const mac = [{ key: 'ECO1', library: 'personal', bib: '<div>Eco, Umberto. <i>How to Write a Thesis</i>. MIT Press, 2015.</div>' }];
const essay = 'Cards.[^1] Memory.[^2]\n\n[^1]: [Eco, *How to Write a Thesis*, 2015](zotero://select/library/items/ECO1), p. 12.\n[^2]: Yates, *The Art of Memory*, 40.\n';

test('what the Mac wrote for a Zotero source is kept to the letter', () => {
  const onMac = apply(essay, bibliographyEdit(essay, mac, ['Yates, *The Art of Memory*.']));
  assert.ok(autoBibliography(onMac));
  assert.equal(bibliographyUpdate(onMac), null);
});

test('a Zotero source the Mac has not seen goes in as its footnote names it, and stays the kind the Mac refreshes', () => {
  const made = apply(essay, bibliographyUpdate(essay));
  assert.match(made, /# Bibliography\n\n\[Eco, \*How to Write a Thesis\*, 2015\]\(zotero:\/\/select\/library\/items\/ECO1\)\n\nYates, \*The Art of Memory\*\./);
  assert.ok(autoBibliography(made));
  assert.equal(bibliographyUpdate(made), null);
});

test('a source no longer cited leaves, a new one joins, and nothing cited changes nothing', () => {
  const made = apply(essay, bibliographyUpdate(essay));
  const less = made.replace(' Memory.[^2]', '');
  const after = apply(less, bibliographyUpdate(less));
  assert.doesNotMatch(/<!-- nb-auto[\s\S]*?<!-- \//.exec(after)[0], /Yates/);
  assert.equal(bibliographyUpdate('# Plain\n\nWords.'), null);
});
