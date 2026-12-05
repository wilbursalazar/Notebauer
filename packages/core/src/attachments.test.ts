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
