// Ported from tauri/vault-core drafts.rs and folders.rs tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { CARD_TEMPLATES, colorEdit, Drafts, orientationEdit, removeTagEdit, themeEdit } from './drafts.ts';
import { authoredTitle, cardId, isIndexSubject, tags } from './text.ts';
import { describe, Vault } from './vault.ts';

async function withVault(setup: (root: string) => Promise<void>, run: (drafts: Drafts, root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-drafts-'));
  try {
    await setup(root);
    await run(new Drafts(new Vault(await nodeFileSystem(root))), root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const put = async (root: string, file: string, text: string) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text);
};
const number = (text: string) => cardId(text);

test('promoted draft rechecks its branch number on first save', () => withVault(async () => {}, async (drafts, root) => {
  const quick = await drafts.beginDraft('quick', true);
  const draft = await drafts.changeCardType('zettel', quick, '21');
  assert.ok(draft.includes('card_id: "21/1"'));
  await assert.rejects(drafts.createCard('zettel', draft, null, { parent: '21' }));
  await put(root, 'Zettel/21-1-First.md', '---\ncard_id: "21/1"\n---\n# First');
  const { card, text } = await drafts.createCard('zettel', draft.replace('\n# ', '\n# Draft'), null, { parent: '21' });
  assert.equal(card.id, 'Zettel/21-2-Draft.md');
  assert.equal(card.uid, describe('', quick, null).uid);
  assert.ok(text.includes('orientation: portrait\ncard_id: "21/2"\n'));
  assert.ok(text.includes('## Related cards'));
}));

test('missing wiki link creates one quick card and reuses existing content', () => withVault(async () => {}, async (drafts, root) => {
  const card = await drafts.openOrCreateLinkedQuickCard('A new card?');
  assert.equal(card.id, 'Quick/A new card.md');
  assert.ok(card.uid);
  assert.ok((await drafts.vault.read(card.id)).endsWith('# A new card?\n\n'));
  await writeFile(path.join(root, card.id), '# Existing text\n');
  const existing = await drafts.openOrCreateLinkedQuickCard('A new card?');
  assert.equal(existing.id, card.id);
  assert.equal(await drafts.vault.read(existing.id), '# Existing text\n');
  assert.equal(readdirSync(path.join(root, 'Quick')).length, 1);
  await assert.rejects(drafts.openOrCreateLinkedQuickCard('???'));
}));

test('saves in a selected existing folder and never recreates a missing one', () => withVault(async root => {
  await mkdir(path.join(root, 'Notes/Empty'), { recursive: true });
}, async (drafts, root) => {
  assert.equal((await drafts.createCard('quick', '# Quote', 'Notes/Empty')).card.id, 'Notes/Empty/Quote.md');
  assert.equal((await drafts.createCard('quick', '# Quote', 'Notes/Empty')).card.id, 'Notes/Empty/Quote 2.md');
  await assert.rejects(drafts.createCard('quick', '# Quote', 'Notes/Missing'));
  await assert.rejects(drafts.createCard('quick', '# Quote', '../Outside'));
  assert.ok(!existsSync(path.join(root, 'Notes/Missing')));
}));

test('exposition copy preserves the original and uses the next free name', () => withVault(async root => {
  await put(root, 'Manuscripts/Book/Chapter.md', '# External revision');
  await put(root, 'Manuscripts/Book/Chapter (copy).md', '# Earlier copy');
}, async (drafts, root) => {
  const original = 'Manuscripts/Book/Chapter.md';
  const local = '# Unsaved revision\n\nContinuation.';
  const copy = await drafts.saveManuscriptCopy(original, local);
  assert.equal(copy.id, 'Manuscripts/Book/Chapter (copy) 2.md');
  assert.equal(await drafts.vault.read(copy.id), local);
  assert.equal(await drafts.vault.read(original), '# External revision');
  assert.equal(await drafts.vault.read('Manuscripts/Book/Chapter (copy).md'), '# Earlier copy');
  await rm(path.join(root, original));
  await drafts.saveManuscriptCopy(original, local);
  await assert.rejects(drafts.saveManuscriptCopy('Manuscripts/../../Outside.md', local));
}));

test('a copy kept beside a changed card has its own uid and name, and no number', () => withVault(async root => {
  await put(root, 'Notes/7-Idea.md', '---\nuid: abc\ncard_id: "7"\n---\n# Idea\n\nTheirs');
}, async (drafts, root) => {
  const made = await drafts.saveCopy('Notes/7-Idea.md', '---\nuid: abc\ncard_id: "7"\n---\n# Idea\n\nMine\n\n# Second');
  assert.equal(made.card.id, 'Notes/7-Idea (copy).md');
  assert.match(made.text, /# Idea \(copy\)\n\nMine\n\n# Second$/);
  assert.match(made.text, /^uid: (?!abc)/m);
  assert.doesNotMatch(made.text, /card_id/);
  assert.equal(await drafts.vault.read(made.card.id), made.text);
  assert.match(await drafts.vault.read('Notes/7-Idea.md'), /Theirs/);
  assert.equal((await drafts.saveCopy('Plain.md', 'no title')).card.id, 'Plain (copy).md');
}));

test('creates native cards and checks the number again on save', () => withVault(async root => {
  await put(root, '92-Branch.md', '---\ncard_id: "22/3a"\n---\n# Branch');
  await put(root, '26-11-28 Dated import.md', '# Dated');
}, async (drafts, root) => {
  const draft = await drafts.beginDraft('zettel', true);
  assert.equal(number(draft), '23');
  assert.ok(draft.includes('orientation: portrait'));
  assert.ok(draft.endsWith('# \n\n\n\n## Related cards\n\n'));
  await put(root, '23-Another card.md', '# Another card');
  const { card, text } = await drafts.createCard('zettel', draft.replace('# ', '# Card').replaceAll('\n', '\r\n'));
  assert.equal(card.id, 'Zettel/24-Card.md');
  assert.ok(text.includes('orientation: portrait\r\ncard_id: "24"\r\n'));
  assert.equal(await readFile(path.join(root, card.id), 'utf8'), text);
  const research = await drafts.beginDraft('research', false);
  assert.ok(research.endsWith('# \n\n## Quotation\n\n> \n\n## Response\n\n'));
  await assert.rejects(drafts.createCard('research', research));
  for (const name of ['Research/Evidence.md', 'Research/Evidence 2.md']) {
    assert.equal((await drafts.createCard('research', research.replace('# ', '# Evidence'))).card.id, name);
  }
  assert.equal((await drafts.createCard('quick', (await drafts.beginDraft('quick', false)) + 'Thought')).card.id, 'Quick/Thought.md');
  const manuscript = (await drafts.createCard('manuscript', 'Essay\n')).card;
  assert.equal(manuscript.id, 'Manuscripts/Essay.md');
  assert.ok(manuscript.manuscript);
}));

test('templates and unnumbered zettels use the next card id', () => withVault(async root => {
  await put(root, 'Manuscripts/900-Manuscript.md', '# A book');
  await put(root, 'Zettel/12-Evidence.md', '# Evidence');
  await put(root, 'Zettel/Legacy.md', '# Legacy Zettel\n\nOriginal text.\n');
}, async drafts => {
  const raw = '# Legacy Zettel\n\nOriginal text.\n';
  const edit = (await drafts.autoNumberEdit(raw, null))!;
  const numbered = edit.insert + raw;
  assert.equal(number(numbered), '13');
  assert.equal(await drafts.autoNumberEdit(numbered, null), null);
  await drafts.vault.save('Zettel/Legacy.md', raw, numbered);
  const idea = await drafts.beginTemplate('idea', true);
  assert.equal(number(idea), '14');
  assert.ok(idea.endsWith(CARD_TEMPLATES.idea.markdown));
  assert.equal((await drafts.createCard('zettel', '# Idea without frontmatter')).card.number, '14');
  const reading = await drafts.beginTemplate('reading', false);
  assert.ok(reading.endsWith(CARD_TEMPLATES.reading.markdown));
  assert.equal(number(reading), null);
  const index = await drafts.beginTemplate('index', false);
  assert.ok(isIndexSubject(index));
  assert.ok((await drafts.createCard('quick', index)).card.index_subject);
}));

test('dated drafts recheck collisions and keep their type outside the zettel folder', () => withVault(async root => {
  await put(root, 'Topics/02-12-26-Capture.md', '# Capture');
}, async (drafts, root) => {
  const day = await drafts.beginDraft('zettel', false, null, false, '02-12-26');
  assert.equal(number(day), '02-12-26-02');
  const minute = '02-12-26-0935';
  const draft = await drafts.beginDraft('zettel', true, null, false, minute);
  assert.equal(number(draft), minute);
  await put(root, 'Topics/02-12-26-0935-External.md', '# External');
  const saved = await drafts.createCard('zettel', draft.replace('# ', '# New thought'), 'Topics', { proposed: minute });
  assert.equal(saved.card.id, 'Topics/02-12-26-0935-02-New thought.md');
  assert.equal(saved.card.number, '02-12-26-0935-02');
  assert.ok(saved.card.zettel);
  assert.ok(saved.text.includes('card_type: zettel'));
  const parent = (await drafts.createCard('zettel', day.replace('# ', '# Parent'))).card;
  assert.equal(number(await drafts.beginDraft('zettel', false, parent.number, false)), '02-12-26-02a');
}));

test('changes orientation without rewriting body or other metadata', () => {
  let original = '﻿---\r\ntags: 🧪\r\n...\r\n# First\r\n';
  let change = orientationEdit(original, true);
  const start = '﻿---\r\ntags: 🧪\r\n'.length;
  assert.deepEqual([change.from, change.to, change.insert], [start, start, 'orientation: portrait\r\n']);
  original = '---\norientation: portrait\n---\n# First';
  change = orientationEdit(original, false);
  assert.equal(original.slice(change.from, change.to), 'orientation: portrait');
  assert.equal(change.insert, 'orientation: landscape');
  assert.equal(orientationEdit('# First', true).insert, '---\norientation: portrait\n---\n');
  assert.throws(() => orientationEdit('---\nuid: note\n# First', true));
});

test('label edits preserve utf16 positions and other lines', () => {
  const text = '﻿---\r\nuid: 🧪\r\ncolor: red\r\n...\r\n# First\r\n';
  const from = '﻿---\r\nuid: 🧪\r\n'.length;
  const set = colorEdit(text, 'blue')!;
  assert.deepEqual([set.from, set.to, set.insert], [from, from + 10, 'color: blue']);
  const clear = colorEdit(text, null)!;
  assert.deepEqual([clear.from, clear.to, clear.insert], [from, from + 12, '']);
  assert.equal(colorEdit('# Heading', null), null);
  assert.throws(() => colorEdit('---\nuid: note', 'red'));
  assert.throws(() => colorEdit('# Heading', 'red\nuid: other'));
});

test('theme edits skip metadata and code', () => {
  const header = "---\nexample: '#front'\n---\n# First 🧪\n\n`#inline`\n~~~\n#fenced\n~~~\n";
  const text = `${header}#heresy #Christology\n`;
  const change = themeEdit(text, '#councils')!;
  assert.deepEqual([change.from, change.to, change.insert], [header.length, header.length, '#councils ']);
  assert.equal(themeEdit(text, 'HERESY'), null);
  assert.equal(themeEdit('# Plain\n\nNo tags here.\n', 'quote')!.insert, '\n\n#quote\n');
  assert.throws(() => themeEdit('# Plain', 'quote #other'));
});

test('tags are removed without touching code or link destinations', () => {
  const original = "---\nexample: '#hidden'\n---\n# Card\n\n#Alpha #beta\n`#Alpha` [[#Alpha]]\n#ALPHA\n";
  assert.deepEqual(tags(original), ['Alpha', 'beta']);
  assert.equal(themeEdit(original, 'BETA'), null);
  const edit = removeTagEdit(original, 'Alpha')!;
  const next = original.slice(0, edit.from) + edit.insert + original.slice(edit.to);
  assert.ok(next.includes('#beta\n`#Alpha` [[#Alpha]]'));
  assert.deepEqual(tags(next), ['beta']);
  assert.equal(authoredTitle('# \n\n#tag\n', false), null);
});

test('zettel children and siblings allocate again on save and reject duplicate ids', () => withVault(async root => {
  for (const [id, name] of [['21', 'Parent'], ['21/1', 'First'], ['21/2', 'Second']]) await put(root, `Zettel/${name}.md`, `---\ncard_id: "${id}"\n---\n# ${name}\n`);
}, async drafts => {
  const continuation = await drafts.beginDraft('zettel', false, '21/1', true);
  assert.equal(number(continuation), '21/3');
  assert.equal(number(await drafts.beginDraft('zettel', false, '21/1', false)), '21/1a');
  const zettel = { parent: '21/1', continuation: true, proposed: '21/3' };
  assert.equal((await drafts.createCard('zettel', continuation.replace('# \n', '# Third\n'), '', zettel)).card.id, '21-3-Third.md');
  const attempted = continuation.replace('21/3', '21/2').replace('# \n', '# Duplicate\n');
  await assert.rejects(drafts.createCard('zettel', attempted, null, zettel), /already in use/);
}));

test('creates folders inside the vault only', () => withVault(async root => {
  await put(root, 'Zettel/Card.md', '# Card');
  await mkdir(path.join(root, 'Zettel/Sub'));
}, async (drafts, root) => {
  assert.equal(await drafts.createFolder('', 'Ideas'), 'Ideas');
  assert.equal(await drafts.createFolder('Zettel/Sub', 'Deep: one?'), 'Zettel/Sub/Deep one');
  assert.ok(statSync(path.join(root, 'Zettel/Sub/Deep one')).isDirectory());
  await assert.rejects(drafts.createFolder('', 'Ideas'), /already exists/);
  await assert.rejects(drafts.createFolder('', '   '));
  assert.ok(!(await drafts.createFolder('', '.hidden')).startsWith('.'));
  await assert.rejects(drafts.createFolder('../outside', 'x'));
  await assert.rejects(drafts.createFolder('Zettel/Card.md', 'x'));
  await assert.rejects(drafts.createFolder('Missing', 'x'));
}));

test('mixed project folders keep draft kind on disk without reclassifying older notes', () => withVault(async root => {
  await put(root, 'Research/Book/Legacy.md', '# Legacy');
}, async (drafts, root) => {
  for (const kind of ['quick', 'research', 'zettel', 'manuscript'] as const) {
    const { card, text } = await drafts.createCard(kind, '# Draft ' + kind, 'Research/Book');
    assert.ok(card.id.startsWith('Research/Book/'));
    assert.equal(describe(card.id, text, null).kind, kind);
    assert.equal(card.manuscript, kind === 'manuscript');
  }
  const old = await readFile(path.join(root, 'Research/Book/Legacy.md'), 'utf8');
  assert.equal(old, '# Legacy');
  assert.equal(describe('Research/Book/Legacy.md', old, null).kind, 'research');
}));

test('a new source is a source, not a Quick card; sources saved as Quick by earlier versions are recognised', () => withVault(async root => {
  await mkdir(path.join(root, 'Bibliography'));
}, async drafts => {
  const source = '---\nisbn: 9780262527132\n---\n# Umberto Eco — How to Write a Thesis\n\nSource: Umberto Eco, *How to Write a Thesis* (MIT Press, 2015).\n\n## Notes\n\n';
  const { card, text } = await drafts.createCard('quick', source, 'Bibliography');
  assert.equal(card.kind, 'bibliography');
  assert.doesNotMatch(text, /notebauer_kind/);
  assert.equal(describe('Bibliography/Old.md', source.replace('---\n', '---\nnotebauer_kind: quick\n'), null).kind, 'bibliography');
  assert.equal(describe('Quick/Old.md', source.replace('---\n', '---\nnotebauer_kind: quick\n'), null).kind, 'quick');
  // Any other card made in the folder keeps its own kind.
  assert.equal((await drafts.createCard('quick', '# A thought\n\nSource: Eco.\n', 'Bibliography')).card.kind, 'quick');
}));
