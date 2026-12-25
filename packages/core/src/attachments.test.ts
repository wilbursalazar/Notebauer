// Ported from vault-core attachment_rename.rs tests (claude/card-library).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { renameAttachment, retargetAttachmentLinks } from './attachments.ts';
import { Vault } from './vault.ts';

test('links follow in their own style', () => {
  const text = '[Report](../Attachments/My%20report.pdf#page=3) ![](/Attachments/My%20report.pdf) '
    + '[x](<../Attachments/My report.pdf>) [[My report.pdf]] [[Attachments/My report.pdf#p]] '
    + '[web](https://a.b/My%20report.pdf) [other](../Attachments/Other.pdf)';
  assert.equal(retargetAttachmentLinks(text, 'Research/Card.md', 'Attachments/My report.pdf', 'Attachments/Final (v2).pdf'),
    '[Report](../Attachments/Final%20%28v2%29.pdf#page=3) ![](/Attachments/Final%20%28v2%29.pdf) '
    + '[x](<../Attachments/Final (v2).pdf>) [[Final (v2).pdf]] [[Attachments/Final (v2).pdf#p]] '
    + '[web](https://a.b/My%20report.pdf) [other](../Attachments/Other.pdf)');
});

test('renaming moves the file, links and Reader record', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-attachment-'));
  try {
    await mkdir(path.join(root, 'Attachments'));
    await mkdir(path.join(root, 'Research'));
    await writeFile(path.join(root, 'Attachments', 'Book.pdf'), '%PDF');
    await writeFile(path.join(root, 'Research', 'Card.md'), '# Card\n\n[Book](../Attachments/Book.pdf#page=2)\n');
    await writeFile(path.join(root, '.kaster-reader.json'), '{"pdfs":{"Attachments/Book.pdf":{"highlights":[1]}}}');
    const vault = new Vault(await nodeFileSystem(root));
    const renamed = await renameAttachment(vault, 'Attachments/Book.pdf', 'Better Book');
    assert.equal(renamed.id, 'Attachments/Better Book.pdf');
    assert.deepEqual(renamed.cards.map(card => card.id), ['Research/Card.md']);
    assert.ok((await stat(path.join(root, 'Attachments', 'Better Book.pdf'))).isFile());
    assert.equal(await readFile(path.join(root, 'Research', 'Card.md'), 'utf8'), '# Card\n\n[Book](../Attachments/Better%20Book.pdf#page=2)\n');
    const reader = JSON.parse(await readFile(path.join(root, '.kaster-reader.json'), 'utf8'));
    assert.equal(reader.pdfs['Attachments/Better Book.pdf'].highlights[0], 1);
    assert.equal(reader.pdfs['Attachments/Book.pdf'], undefined);
    await writeFile(path.join(root, 'Attachments', 'Taken.pdf'), '%PDF');
    await assert.rejects(renameAttachment(vault, 'Attachments/Better Book.pdf', 'Taken'), /already a file/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an image picked from the "/" menu is copied into Attachments and linked from the card', async () => {
  const { saveImage, imageMarkdown } = await import('./attachments.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'nb-image-'));
  try {
    const fs = await nodeFileSystem(root);
    const bytes = new Uint8Array([1, 2, 3]);
    assert.equal(await saveImage(fs, 'My photo.PNG', bytes), 'Attachments/My photo.png');
    assert.equal(await saveImage(fs, 'My photo.png', new Uint8Array([4, 5])), 'Attachments/My photo 2.png', 'never replaces a file');
    assert.equal(await saveImage(fs, 'My photo.png', bytes), 'Attachments/My photo.png', 'the same picture is kept once');
    assert.deepEqual([...await readFile(path.join(root, 'Attachments/My photo.png'))], [1, 2, 3]);
    assert.equal(await saveImage(fs, '../x/.hidden.jpg', bytes), 'Attachments/hidden.jpg');
    await assert.rejects(saveImage(fs, 'notes.txt', bytes), /not an image/);
    assert.equal(imageMarkdown('Attachments/My photo 2.png', 'Research/Card.md'), '![My photo 2](../Attachments/My%20photo%202.png)');
    assert.equal(imageMarkdown('Attachments/a[1].png', 'Card.md'), '![a\\[1\\]](Attachments/a%5B1%5D.png)');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a PDF or book added from Files is copied into Attachments once', async () => {
  const { saveReading } = await import('./attachments.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'nb-book-'));
  try {
    const fs = await nodeFileSystem(root);
    const bytes = new Uint8Array([80, 75, 3]);
    assert.equal(await saveReading(fs, 'Two Boxes.EPUB', bytes), 'Attachments/Two Boxes.epub');
    assert.equal(await saveReading(fs, 'Two Boxes.epub', bytes), 'Attachments/Two Boxes.epub');
    assert.equal(await saveReading(fs, 'Two Boxes.epub', new Uint8Array([1])), 'Attachments/Two Boxes 2.epub', 'never replaces a file');
    await assert.rejects(saveReading(fs, 'photo.png', bytes), /not a PDF or an EPUB book/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
