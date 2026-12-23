// Ported from capture.rs tests (Tauri).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { createSnapshotCard, snapshotOf, validateClip, type Clip } from './capture.ts';
import { Drafts } from './drafts.ts';
import { Vault } from './vault.ts';

const base: Clip = { title: '', text: '', source: '', author: '', published: '', site: '', selection: false, pageText: '', headings: [] };

test('a selected passage and the snapshot use distinct text', () => {
  const clip = validateClip({ ...base, title: 'Article', text: 'Selected passage.', selection: true,
    pageText: 'Introduction\n\nSelected passage.\n\nOutside the selection.', source: 'https://example.com/article',
    headings: [{ text: 'Introduction', level: 2 }] });
  const snapshot = snapshotOf(clip);
  assert.equal(snapshot.paragraphs[0].heading, 2);
  assert.equal(snapshot.paragraphs[2].text, 'Outside the selection.');
  assert.equal(clip.text, 'Selected passage.');
  const legacy = { ...clip, pageText: '' };
  assert.throws(() => snapshotOf(legacy));
  assert.equal(snapshotOf({ ...legacy, selection: false }).paragraphs[0].text, 'Selected passage.');
  assert.throws(() => validateClip({ ...base, title: 'x', source: 'file:///etc/passwd' }), /Only web page URLs/);
  assert.throws(() => validateClip({ ...base, source: 'https://user:pw@example.com/' , title: 'x' }), /Only web page URLs/);
});

async function fixture(name: string) {
  const root = await mkdtemp(path.join(tmpdir(), `notebauer-ts-${name}-`));
  return { root, drafts: new Drafts(new Vault(await nodeFileSystem(root))) };
}

test('the snapshot link keeps the source and never replaces an existing attachment', async () => {
  const { root, drafts } = await fixture('capture-save');
  try {
    const clip = { ...base, title: 'A Book (Part 2)', source: 'https://example.com/article', author: 'Author', published: '2026-12-02' };
    const text = '# A Book (Part 2)\n\nAn excerpt.[^1]\n\n[^1]: [Original](https://example.com/article).';
    for (const [suffix, pdf] of [['', 'first'], [' 2', 'second']]) {
      const result = await createSnapshotCard(drafts, clip, text, new TextEncoder().encode(pdf));
      assert.ok(result.text.includes('https://example.com/article). [Read web snapshot](/Attachments/Web%20Clips/'));
      assert.equal(await readFile(path.join(root, 'Attachments', 'Web Clips', `A Book (Part 2)${suffix}.pdf`), 'utf8'), pdf);
      const notes = JSON.parse(await readFile(path.join(root, '.kaster-reader.json'), 'utf8'));
      assert.deepEqual(notes.pdfs[`Attachments/Web Clips/A Book (Part 2)${suffix}.pdf`].citation,
        { author: 'Author', title: 'A Book (Part 2)', year: '2026', url: 'https://example.com/article' });
    }
    assert.ok((await readFile(path.join(root, 'Research', 'A Book (Part 2) 2.md'), 'utf8')).includes('A%20Book%20%28Part%202%29%202%2Epdf'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a failed card save rolls back the snapshot', async () => {
  const { root, drafts } = await fixture('capture-rollback');
  try {
    await writeFile(path.join(root, 'Research'), 'not a directory');
    await assert.rejects(createSnapshotCard(drafts, { ...base, title: 'Article' }, '# Article\n\nSource.', new Uint8Array([1])));
    assert.equal((await readdir(path.join(root, 'Attachments', 'Web Clips'))).length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('failed Reader metadata rolls back the card and PDF', async () => {
  const { root, drafts } = await fixture('capture-reader');
  try {
    await writeFile(path.join(root, '.kaster-reader.json'), 'invalid Reader data');
    await assert.rejects(createSnapshotCard(drafts, { ...base, title: 'Article' }, '# Article\n\nSource.', new Uint8Array([1])));
    assert.equal((await readdir(path.join(root, 'Research'))).length, 0);
    assert.equal((await readdir(path.join(root, 'Attachments', 'Web Clips'))).length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a clip reviewed in the browser keeps what to do with it; others never do', () => {
  const page = { title: 'T', text: 'Words', source: 'https://example.org/', pageText: 'Words' };
  const direct = validateClip({ ...page, direct: true, make: 'cloze', pdf: true });
  assert.deepEqual([direct.direct, direct.make, direct.pdf], [true, 'cloze', true]);
  const other = validateClip({ ...page, make: 'cloze', pdf: true });
  assert.deepEqual([other.direct, other.make, other.pdf], [undefined, undefined, undefined]);
  assert.equal(validateClip({ ...page, direct: true, make: 'delete' as never }).make, undefined);
});
