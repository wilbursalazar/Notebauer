import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { typstJob } from '../src/shared/typst-job.mjs';
import { createPDFCompiler } from '../src/mobile/typst-compiler.mjs';

test('offline Typst renders Letter and both card orientations in the same compiler', async () => {
  const assets = new URL('../.mobile-assets/typst-mobile/', import.meta.url);
  const read = path => readFile(new URL(path, assets));
  const manifest = JSON.parse(await read('manifest.json'));
  const wasm = await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm')));
  const render = await createPDFCompiler({
    module: wasm,
    fonts: await Promise.all(manifest.fonts.map(file => read(`fonts/${file}`))),
    packages: new Map(await Promise.all(manifest.packages.map(async id => [id, await read(`packages/${id}.tar.gz`)]))),
  });
  const layout = await readFile(new URL('../../core/src/typst-layout.typ', import.meta.url), 'utf8');
  const card = { id: 'Research/27 Evidence.md', text: '# Evidence\n\nA **source** with inline math $x^2$.[^1]\n\n[^1]: Field notes.' };
  const graphics = { ...card, text: `${card.text}\n\n\`\`\`typst\n#circle(radius: 10pt)\n\`\`\`\n` };
  for (const [paper, width, height, source] of [
    ['portrait', 216, 360, card],
    ['landscape', 360, 216, graphics],
    ['document', 612, 792, card],
  ]) {
    const pdf = Buffer.from(await render(layout, typstJob([source], paper, { dotGrid: true }))).toString('latin1');
    assert.match(pdf, /^%PDF-/);
    assert.match(pdf, new RegExp(`/MediaBox\\s*\\[0(?:\\.0+)?\\s+0(?:\\.0+)?\\s+${width}(?:\\.0+)?\\s+${height}(?:\\.0+)?\\s*\\]`));
  }
});
