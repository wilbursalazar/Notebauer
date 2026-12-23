import assert from 'node:assert/strict';
import test from 'node:test';
import { bookFor, cardTemplates, templatedDraft } from './new-cards.js';

const storage = entries => ({ getItem: key => entries[key] ?? null });

test('templates: built in, card packs and add-ons, each once', () => {
  const pack = JSON.stringify([{ version: 1, id: 'reading', name: 'Reading', templates: [{ id: 'claim', name: 'Claim', kind: 'zettel', markdown: '# Claim\n' }] }]);
  const all = cardTemplates([{ key: 'x:y', kind: 'quick', name: 'Meeting', markdown: '# Meeting\n' }, { key: 'idea', kind: 'quick', name: 'Again' }], storage({ 'notebauer-card-addons': pack }));
  assert.deepEqual(all.map(item => item.title), ['Idea', 'Reading', 'Index', 'Claim', 'Meeting']);
});

test('a draft takes its template’s words and keeps its number', () => {
  const raw = "---\ncard_id: '7'\n---\n# \n";
  assert.equal(templatedDraft(raw, 'zettel', { key: 'a', markdown: '# Claim\n\nWhy?\n' }, storage({})), "---\ncard_id: '7'\n---\n# Claim\n\nWhy?\n");
  assert.equal(templatedDraft(raw, 'zettel', null, storage({})), raw);
  assert.equal(templatedDraft(raw, 'zettel', null, storage({ 'notebauer-card-template-edits': '{"zettel":"# Mine\\n"}' })), "---\ncard_id: '7'\n---\n# Mine\n");
});

test('Same Book goes by the open card’s source, without its page', async () => {
  const read = async () => '# Eco\n\nSource: Umberto Eco, *How to Write a Thesis*.\n';
  const cards = [{ id: 'Bibliography/Eco.md', title: 'Eco', kind: 'bibliography' }];
  const quote = await bookFor({ id: 'Research/Q.md', kind: 'research', text: '# Q\n\n> Words\n\nSource: Umberto Eco, *How to Write a Thesis*, p. 12.\nSource card: [[Eco]]\n' }, cards, read);
  assert.equal(quote.source.base, 'Umberto Eco, *How to Write a Thesis*');
  assert.equal(quote.sourceId, 'Bibliography/Eco.md');
  const chosen = await bookFor(null, cards, read);
  assert.equal(chosen.sourceId, 'Bibliography/Eco.md');
  assert.equal(chosen.source.link, quote.source.link);
  assert.equal(await bookFor(null, [], read), null);
});
