// The black-only gray pass (Swift's Gray Tone filter on the Mac): no Rust tests to port, so these
// cover the color operators, graphics-state nesting, and the incremental update.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import { grayContent, grayOf, grayscalePdf } from './gray-pdf.ts';

const rgbSpace = (name: string) => (name === 'c0' ? 'rgb' as const : name === 'k0' ? 'cmyk' as const : null);

test('turns RGB and CMYK colors into DeviceGray of the same luminance', () => {
  assert.ok(Math.abs(grayOf(1, 1, 1) - 1) < 1e-9);
  assert.equal(grayOf(0, 0, 0), 0);
  assert.ok(grayOf(0, 1, 0) > grayOf(1, 0, 0) && grayOf(1, 0, 0) > grayOf(0, 0, 1), 'green is lightest, blue darkest');
  assert.equal(grayContent('1 0 0 rg 0 0 1 RG 0 0 m S', rgbSpace), '0.509 g 0.2731 G 0 0 m S');
  assert.equal(grayContent('/c0 cs 1 0 0 scn /c0 CS 1 0 0 SCN', rgbSpace), '/c0 cs 0.509 g /c0 CS 0.509 G');
  // Pure black ink (the black-only text color) and gray stay as they are.
  assert.equal(grayContent('0 0 0 1 k 0.5 g (x) Tj', rgbSpace), null);
  assert.equal(grayContent('0 1 1 0 k', rgbSpace), '0.509 g');
});

test('follows the graphics state and leaves patterns, strings and unknown spaces alone', () => {
  // After Q the fill space is gray again, so "1 sc" is not an RGB color.
  assert.equal(grayContent('q /c0 cs 0 1 0 scn Q 1 sc', rgbSpace), 'q /c0 cs 0.8634 g Q 1 sc');
  assert.equal(grayContent('/P0 cs /Pat1 scn /Lab cs 50 10 10 sc', rgbSpace), null);
  assert.equal(grayContent('BT (1 0 0 rg) Tj ET /Span<</MCID 0>>BDC EMC', rgbSpace), null);
  // Inline images can't be read safely: the stream is left unchanged.
  assert.equal(grayContent('1 0 0 rg BI /W 1 /H 1 ID x EI', rgbSpace), null);
});

/** A one-page PDF with an ICC-based RGB space, a link annotation and a string in the trailer. */
function samplePdf(content: string): Buffer {
  const stream = deflateSync(Buffer.from(content, 'latin1'));
  const icc = deflateSync(Buffer.from('profile'));
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Count 1/Kids[3 0 R]>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Resources<</ColorSpace<</c0[/ICCBased 5 0 R]>>>>/Contents 4 0 R/Annots[6 0 R]>>',
    Buffer.concat([Buffer.from(`<</Length ${stream.length}/Filter/FlateDecode>>\nstream\n`), stream, Buffer.from('\nendstream')]),
    Buffer.concat([Buffer.from(`<</Length ${icc.length}/N 3/Filter/FlateDecode>>\nstream\n`), icc, Buffer.from('\nendstream')]),
    '<</Type/Annot/Subtype/Link/Rect[0 0 10 10]/A<</S/URI/URI(https://example.com)>>>>',
  ];
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n')];
  const offsets: number[] = [];
  let length = parts[0].length;
  objects.forEach((body, index) => {
    offsets.push(length);
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), Buffer.isBuffer(body) ? body : Buffer.from(body), Buffer.from('\nendobj\n')]);
    parts.push(part);
    length += part.length;
  });
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f\r\n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n\r\n`).join('')}`;
  parts.push(Buffer.from(`${xref}trailer\n<</Size ${objects.length + 1}/Root 1 0 R/ID[(abc)(abc)]>>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

test('appends the gray content as an incremental update, keeping the rest of the file', async () => {
  const original = samplePdf('q /c0 cs 1 0 0 scn 0 0 10 10 re f Q 0 0 0 1 k');
  const gray = Buffer.from(await grayscalePdf(new Uint8Array(original)));
  assert.ok(gray.subarray(0, original.length).equals(original), 'the original bytes are untouched');
  const update = gray.subarray(original.length).toString('latin1');
  const header = /^\n?4 0 obj\n<<\/Length (\d+)\/Filter\/FlateDecode>>\nstream\n/.exec(update);
  assert.ok(header, update.slice(0, 80));
  const start = original.length + header.index + header[0].length;
  assert.equal(inflateSync(gray.subarray(start, start + Number(header[1]))).toString('latin1'), 'q /c0 cs 0.509 g 0 0 10 10 re f Q 0 0 0 1 k');
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(update)![1]);
  const table = gray.subarray(startxref).toString('latin1');
  assert.match(table, /^xref\n4 1\n(\d{10}) 00000 n\r\ntrailer\n<<\/Size 7 \/Root 1 0 R \/ID \[\(abc\)\(abc\)\] \/Prev \d+>>/);
  const objectAt = Number(/^xref\n4 1\n(\d{10})/.exec(table)![1]);
  assert.equal(gray.subarray(objectAt, objectAt + 8).toString(), '4 0 obj\n');
});

test('leaves a PDF without colors, or one it cannot read, unchanged', async () => {
  const plain = new Uint8Array(samplePdf('0 0 0 1 k 0 0 10 10 re f'));
  assert.equal(await grayscalePdf(plain), plain);
  const broken = new Uint8Array(Buffer.from('%PDF-1.7\nnot really\n'));
  assert.equal(await grayscalePdf(broken), broken);
});
