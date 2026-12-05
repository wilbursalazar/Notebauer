// Ported from src-tauri typeset_images.rs and typeset.rs image tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { grayPixel, locateAsset, stageImages } from './assets.ts';
import { prepare } from './typeset.ts';

test('resolves relative links and confines images to the vault', async () => {
  const parent = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-assets-'));
  try {
    const vault = path.join(parent, 'Vault');
    await mkdir(path.join(vault, 'Deck'), { recursive: true });
    await mkdir(path.join(vault, 'Images'));
    await writeFile(path.join(vault, 'Images', 'Photo space.png'), 'fixture');
    await writeFile(path.join(parent, 'outside.png'), 'outside');
    const fs = await nodeFileSystem(vault);
    assert.equal(locateAsset('Deck/Card.md', '../Images/Photo%20space.png', fs.location), 'Images/Photo space.png');
    assert.equal(locateAsset('Deck/Card.md', '<../Images/Photo space.png>', fs.location), 'Images/Photo space.png');
    assert.equal(locateAsset('Deck/Card.md', `file://${fs.location}/Images/Photo%20space.png`, fs.location), 'Images/Photo space.png');
    assert.equal(locateAsset('Deck/Card.md', '../../outside.png', fs.location), null);
    assert.equal(locateAsset('Deck/Card.md', 'https://example.test/photo.png', fs.location), null);
    const card = { id: 'Deck/Card.md', text: '# Card\n\n![Photo](../Images/Photo%20space.png) ![Gone](missing.png) ![Out](../../outside.png)\n' };
    const staged = await stageImages(fs, [card], true);
    assert.deepEqual([...staged.names[0]], [['../Images/Photo%20space.png', 'image-0-0.png']]);
    assert.equal(new TextDecoder().decode(staged.binary['image-0-0.png']), 'fixture');
    // Black-only output needs a grayscaler for raster images; without one the image is left out.
    assert.deepEqual([...(await stageImages(fs, [card], false)).names[0]], []);
    const grayed = await stageImages(fs, [card], false, async () => new Uint8Array([1, 2, 3]));
    assert.deepEqual([...grayed.binary['image-0-0.png']], [1, 2, 3]);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('stages images and preserves literal examples', () => {
  const [source] = prepare('![Local](<path space.png>) ![Missing](bad.png) `![Literal](code.png)`', 'Card.md', false, [],
    location => (location === '<path space.png>' ? 'image-0-0.png' : null));
  assert.equal(source, '![Local](image-0-0.png) *[Missing]* `![Literal](code.png)`');
});

test('gray pixels use D50 luminance over white', () => {
  assert.equal(grayPixel(0, 0, 0, 255), 0);
  assert.equal(grayPixel(255, 255, 255, 255), 255);
  assert.equal(grayPixel(0, 0, 0, 0), 255);
  assert.ok(grayPixel(0, 255, 0, 255) > grayPixel(255, 0, 0, 255));
  assert.ok(grayPixel(255, 0, 0, 255) > grayPixel(0, 0, 255, 255));
});
