const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, readdir } = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { chooseFile } = require('./addon-files.cjs');
const { pandocPath } = require('./addon-pandoc.cjs');

test('invalid formats and cancelled document requests never start conversion', async () => {
  const dialog = { showSaveDialog: async () => ({ canceled: true }) };
  const save = payload => chooseFile(dialog, null, 'pandoc', 'saveDocument', payload, assert.fail);
  await assert.rejects(save({ markdown: 'test', format: 'pdf' }), /DOCX/);
  await assert.rejects(save({ markdown: 'x'.repeat(1048577), format: 'docx' }), /1 MB/);
  assert.equal(await save({ markdown: 'test', format: 'odt' }), null);
  dialog.showSaveDialog = async () => ({ filePath: 'wrong.html' });
  await assert.rejects(save({ markdown: 'test', format: 'docx' }), /\.docx/);
});

for (const format of ['docx', 'odt']) {
  test('local Pandoc round trip and revoked write for ' + format, { skip: !pandocPath() }, async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'nb-pandoc-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const file = path.join(root, 'Résumé.' + format);
    const dialog = { showSaveDialog: async () => ({ filePath: file }), showOpenDialog: async () => ({ filePaths: [file] }) };
    const markdown = '# Résumé\n\nA **bold** word.\n';
    const save = check => chooseFile(dialog, null, 'pandoc', 'saveDocument', { markdown, format }, check);
    let checks = 0;
    await assert.rejects(save(() => { if (++checks === 2) throw Error('Revoked'); }), /Revoked/);
    assert.deepEqual(await readdir(root), []);
    assert.equal(await save(() => {}), true);
    assert.equal((await readFile(file)).subarray(0, 2).toString(), 'PK');
    await assert.rejects(save(() => {}), /new Pandoc document/);
    const result = await chooseFile(dialog, null, 'pandoc', 'openDocument', null, () => {});
    assert.equal(result.trim(), markdown.trim());
  });
}
