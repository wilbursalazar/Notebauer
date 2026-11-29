const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { listCards, readCard, saveCard, createCard } = require('./vault.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notebauer-vault-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('reads native Markdown cards while skipping manuscripts and hidden files', async t => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'Research'));
  await fs.mkdir(path.join(root, 'Workspaces/Exposition'), { recursive: true });
  await fs.writeFile(path.join(root, 'Research/Reading.MD'), '---\r\nid: 3\r\n---\r\n# Reading title\r\n\r\n[[Other card]]\r\n');
  await fs.writeFile(path.join(root, 'Workspaces/Exposition/Draft.md'), '# Draft');
  await fs.writeFile(path.join(root, '.hidden.md'), '# Hidden');
  await fs.writeFile(path.join(root, 'Invalid.md'), Buffer.from([0xff]));

  const { cards, manuscripts, unreadable } = await listCards(root);
  assert.deepEqual(cards.map(({ id, title }) => [id, title]), [['Research/Reading.MD', 'Reading title']]);
  assert.match(cards[0].text, /\[\[Other card\]\]/);
  assert.equal(manuscripts[0].id, 'Workspaces/Exposition/Draft.md');
  assert.equal(unreadable, 1);
  await assert.rejects(readCard(root, '../Outside.md'), /Invalid vault path/);
});

test('preserves CRLF and BOM and detects an outside edit before saving', async t => {
  const root = await fixture(t);
  const file = path.join(root, 'Source.md');
  await fs.writeFile(file, '\uFEFF# Source\r\n\r\nBody\r\n');
  const original = await readCard(root, 'Source.md');
  const saved = await saveCard(root, original.id, '# Edited\n\nBody\n', original.revision);
  assert.equal(saved.title, 'Edited');
  assert.equal(await fs.readFile(file, 'utf8'), '\uFEFF# Edited\r\n\r\nBody\r\n');
  await fs.writeFile(file, '# Outside edit\n');
  await assert.rejects(saveCard(root, saved.id, '# Draft', saved.revision), /changed on disk/);
  assert.equal(await fs.readFile(file, 'utf8'), '# Outside edit\n');
});

test('creates distinct Quick files for the same title', async t => {
  const root = await fixture(t);
  const drafts = await Promise.all([createCard(root, { title: 'A / B' }), createCard(root, { title: 'A / B' })]);
  assert.deepEqual(drafts.map(card => card.id).sort(), ['Quick/A B 2.md', 'Quick/A B.md']);
  const reserved = await createCard(root, { title: 'CON' });
  assert.equal(reserved.id, 'Quick/Card CON.md');
  assert.match((await readCard(root, drafts[0].id)).text, /^---\nuid: [a-z2-9]{8}\n---\n# A \/ B\n\n$/);
});

test('creates native Research, Zettel, and Exposition files', async t => {
  const root = await fixture(t);
  const research = await createCard(root, { title: 'Book notes', kind: 'research' });
  assert.equal(research.id, 'Research/Book notes.md');
  assert.match(research.text, /## Quotation[\s\S]+## Response/);
  const first = await createCard(root, { title: 'Idea', kind: 'zettel' });
  const branch = await createCard(root, { title: 'Branch', kind: 'zettel', direction: 'branch', source: first.id });
  const next = await createCard(root, { title: 'Next', kind: 'zettel', direction: 'continue', source: branch.id });
  assert.deepEqual([first.cardID, branch.cardID, next.cardID], ['1', '1a', '1b']);
  assert.match(next.text, /\[\[Zettel\/1a-Branch\]\]/);
  const draft = await createCard(root, { title: 'Draft', kind: 'manuscript' });
  assert.equal(draft.id, 'Workspaces/Exposition/Draft.md');
  assert.deepEqual((await listCards(root)).manuscripts.map(card => card.id), [draft.id]);
});
