// The shared core's Typst jobs compiled by the same WASM build the apps use: images staged from
// the vault reach the PDF.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { stageImages } from '@notebauer/core/assets.ts';
import { nodeFileSystem } from '@notebauer/core/node/node-fs.ts';
import { buildJob, DEFAULT_LAYOUT } from '@notebauer/core/typeset.ts';
import { createPDFCompiler } from '../src/mobile/typst-compiler.mjs';

// A 2 x 2 red PNG.
function chunk(type, data) {
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
const header = Buffer.alloc(13); header.writeUInt32BE(2, 0); header.writeUInt32BE(2, 4); header[8] = 8; header[9] = 2;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header),
  chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255, 0, 0]))), chunk('IEND', Buffer.alloc(0))]);

test('images in a card are typeset into the PDF', async () => {
  const assets = new URL('../.mobile-assets/typst-mobile/', import.meta.url);
  const read = file => readFile(new URL(file, assets));
  const manifest = JSON.parse(await read('manifest.json'));
  const render = await createPDFCompiler({
    module: await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm'))),
    fonts: await Promise.all(manifest.fonts.map(file => read(`fonts/${file}`))),
    packages: new Map(await Promise.all(manifest.packages.map(async id => [id, await read(`packages/${id}.tar.gz`)]))),
  });
  const layout = await readFile(new URL('../../core/src/typst-layout.typ', import.meta.url), 'utf8');
  const darkPlot = await readFile(new URL('../../core/src/dark-plot.typ', import.meta.url), 'utf8');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-typeset-images-'));
  try {
    await mkdir(path.join(root, 'Zettel', 'Images'), { recursive: true });
    await writeFile(path.join(root, 'Zettel', 'Images', 'Red dot.png'), PNG);
    const fs = await nodeFileSystem(root);
    const card = { id: 'Zettel/21 Dots.md', text: '# Dots\n\n![A red dot](Images/Red%20dot.png)\n' };
    const images = await stageImages(fs, [card], true);
    assert.deepEqual(Object.keys(images.binary), ['image-0-0.png']);
    const job = buildJob([card], { kind: 'card', portrait: false, fontSize: 11 }, true, DEFAULT_LAYOUT, layout, darkPlot, { images });
    const { ['main.typ']: main, ...sources } = job.files;
    const pdf = Buffer.from(await render(main, sources, job.binary)).toString('latin1');
    assert.match(pdf, /\/Subtype\s*\/Image/);
    const without = buildJob([card], { kind: 'card', portrait: false, fontSize: 11 }, true, DEFAULT_LAYOUT, layout, darkPlot);
    const { ['main.typ']: main2, ...sources2 } = without.files;
    assert.doesNotMatch(Buffer.from(await render(main2, sources2, without.binary)).toString('latin1'), /\/Subtype\s*\/Image/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a web clip snapshot typesets as a searchable PDF (capture.rs, ignored there without Typst)', async () => {
  const { snapshotJob, snapshotOf, validateClip } = await import('@notebauer/core/capture.ts');
  const assets = new URL('../.mobile-assets/typst-mobile/', import.meta.url);
  const render = await createPDFCompiler({
    module: await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm'))),
    fonts: await snapshotFonts(assets),
  });
  const clip = validateClip({ title: 'Snapshot reference', text: 'An isolated excerpt.', selection: true, source: 'https://example.com/snapshot',
    pageText: `Beginning of the article.\n${'One paragraph of captured text.\n'.repeat(130)}The last line is still available.` });
  const { files: { 'main.typ': main, ...sources } } = snapshotJob(snapshotOf(clip), await readFile(new URL('../../core/src/web-snapshot.typ', import.meta.url), 'utf8'));
  const pdf = Buffer.from(await render(main, sources, {}));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length >= 2, 'the long page runs onto more pages');
});

async function snapshotFonts(assets) {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', assets)));
  return Promise.all(manifest.fonts.map(file => readFile(new URL(`fonts/${file}`, assets))));
}

test('black only: a drawing that names colors is typeset and turned gray (Swift: Gray Tone)', async () => {
  const { inflateSync } = await import('node:zlib');
  const { grayscalePdf } = await import('@notebauer/core/gray-pdf.ts');
  const assets = new URL('../.mobile-assets/typst-mobile/', import.meta.url);
  const read = file => readFile(new URL(file, assets));
  const manifest = JSON.parse(await read('manifest.json'));
  const render = await createPDFCompiler({
    module: await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm'))),
    fonts: await Promise.all(manifest.fonts.map(file => read(`fonts/${file}`))),
    packages: new Map(await Promise.all(manifest.packages.map(async id => [id, await read(`packages/${id}.tar.gz`)]))),
  });
  const layout = await readFile(new URL('../../core/src/typst-layout.typ', import.meta.url), 'utf8');
  const darkPlot = await readFile(new URL('../../core/src/dark-plot.typ', import.meta.url), 'utf8');
  const card = { id: 'Zettel/21 Drawing.md', text: '# Drawing\n\n```typst\n#rect(width: 2cm, height: 1cm, fill: red, stroke: blue)\n#text(fill: rgb("#00aa00"))[Green words]\n```\n\n[a link](https://example.com)\n' };
  const job = buildJob([card], { kind: 'card', portrait: false, fontSize: 11 }, false, DEFAULT_LAYOUT, layout, darkPlot);
  assert.equal(job.gray, true);
  const { ['main.typ']: main, ...sources } = job.files;
  const pdf = await render(main, sources, job.binary);
  const gray = Buffer.from(await grayscalePdf(pdf));
  assert.ok(gray.length > pdf.length && gray.subarray(0, pdf.length).equals(Buffer.from(pdf)));
  const streams = [...gray.toString('latin1').matchAll(/<<\/Length (\d+)\/Filter\/FlateDecode>>\nstream\n/g)]
    .filter(match => match.index >= pdf.length)
    .map(match => inflateSync(gray.subarray(match.index + match[0].length, match.index + match[0].length + Number(match[1]))).toString('latin1'));
  assert.equal(streams.length, 1);
  assert.doesNotMatch(streams[0], /scn|SCN|\brg\b|\bRG\b/);
  assert.match(streams[0], /\d g\b/);
  assert.match(gray.toString('latin1'), /\/URI\(https:\/\/example\.com\)/);
});

test('every diagram kind typesets onto one card showing its words (Swift: BoardsAndTree)', async () => {
  const { diagramKinds, diagramMarkdown } = await import('@notebauer/core/diagram.ts');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const assets = new URL('../.mobile-assets/typst-mobile/', import.meta.url);
  const read = file => readFile(new URL(file, assets));
  const manifest = JSON.parse(await read('manifest.json'));
  const render = await createPDFCompiler({
    module: await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm'))),
    fonts: await Promise.all(manifest.fonts.map(file => read(`fonts/${file}`))),
    packages: new Map(await Promise.all(manifest.packages.map(async id => [id, await read(`packages/${id}.tar.gz`)]))),
  });
  const layout = await readFile(new URL('../../core/src/typst-layout.typ', import.meta.url), 'utf8');
  const darkPlot = await readFile(new URL('../../core/src/dark-plot.typ', import.meta.url), 'utf8');
  for (const kind of diagramKinds) {
    const values = kind === 'Cartesian plane' ? ['Receipts', 'Archives', 'Memory', 'Letters'] : ['Reading', 'Evidence', 'Writing'];
    const job = buildJob([{ id: 'Zettel/Diagram.md', text: diagramMarkdown({ kind, values }) }], { kind: 'card', portrait: false, fontSize: 9 }, false, DEFAULT_LAYOUT, layout, darkPlot);
    const { ['main.typ']: main, ...sources } = job.files;
    const task = getDocument({ data: new Uint8Array(await render(main, sources, job.binary)), disableFontFace: true });
    const pdf = await task.promise;
    assert.equal(pdf.numPages, 1, kind);
    const text = (await (await pdf.getPage(1)).getTextContent()).items.map(item => item.str).join(' ');
    for (const value of values) assert.ok(text.includes(value), `${kind}: ${text}`);
    await task.destroy();
  }
});

test('a habit tracker card typesets as Swift’s weekly grid; a long one continues with the header (QuickCapture/main.swift)', async () => {
  const { habitMarkdown } = await import('@notebauer/core/blocks.ts');
  const assets = new URL('../.mobile-assets/typst-mobile/', import.meta.url);
  const read = file => readFile(new URL(file, assets));
  const manifest = JSON.parse(await read('manifest.json'));
  const render = await createPDFCompiler({
    module: await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm'))),
    fonts: await Promise.all(manifest.fonts.map(file => read(`fonts/${file}`))),
    packages: new Map(await Promise.all(manifest.packages.map(async id => [id, await read(`packages/${id}.tar.gz`)]))),
  });
  const layout = await readFile(new URL('../../core/src/typst-layout.typ', import.meta.url), 'utf8');
  const darkPlot = await readFile(new URL('../../core/src/dark-plot.typ', import.meta.url), 'utf8');
  const rows = [{ name: 'Write one card', checked: [true, false, true, false, false, false, false] },
    ...Array.from({ length: 30 }, (_, n) => ({ name: `Habit number ${n} with a longer name`, checked: Array(7).fill(n % 2 === 0) }))];
  for (const portrait of [false, true]) {
    const card = { id: 'Workspaces/Habits/Weekly habits.md', text: habitMarkdown({ title: 'Daily "writing" #1', rows }) };
    const job = buildJob([card], { kind: 'card', portrait, fontSize: 9 }, false, { ...DEFAULT_LAYOUT, dotGrid: true }, layout, darkPlot);
    assert.ok(job.files['card-0.md'].startsWith('<!--raw-typst\n#block('), 'the card is the grid, not a Markdown table');
    const { ['main.typ']: main, ...sources } = job.files;
    const pdf = Buffer.from(await render(main, sources, job.binary)).toString('latin1');
    assert.ok((pdf.match(/\/Type\s*\/Page\b/g) ?? []).length >= 2, 'a long tracker continues onto more cards');
  }
});

test('an equation typesets on its own small transparent page, in LaTeX or Typst math (editor math blocks)', async () => {
  const assets = new URL('../.mobile-assets/typst-mobile/', import.meta.url);
  const read = file => readFile(new URL(file, assets));
  const manifest = JSON.parse(await read('manifest.json'));
  const render = await createPDFCompiler({
    module: await readFile(new URL(import.meta.resolve('@myriaddreamin/typst-ts-web-compiler/wasm'))),
    fonts: await Promise.all(manifest.fonts.map(file => read(`fonts/${file}`))),
    packages: new Map(await Promise.all(manifest.packages.map(async id => [id, await read(`packages/${id}.tar.gz`)]))),
  });
  const layout = await readFile(new URL('../../core/src/typst-layout.typ', import.meta.url), 'utf8');
  const darkPlot = await readFile(new URL('../../core/src/dark-plot.typ', import.meta.url), 'utf8');
  for (const text of ['$$\n\\frac{a}{b} + \\sqrt{x}\n$$', '$$\nsum_(i=1)^n i^2\n$$']) {
    const job = buildJob([{ id: '', text }], { kind: 'snippet' }, false, DEFAULT_LAYOUT, layout, darkPlot);
    const { ['main.typ']: main, ...sources } = job.files;
    const pdf = Buffer.from(await render(main, sources, job.binary)).toString('latin1');
    const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf);
    assert.ok(box, 'one page');
    assert.ok(Number(box[1]) < 200 && Number(box[2]) < 80, `the page fits the equation (${box[1]} × ${box[2]})`);
  }
});
