import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapPrintJob, mapPrintSvg, wrapLines } from './map-print.js';

const measure = text => text.length * 7;

test('wrapLines wraps at the width and ends a cut text with an ellipsis', () => {
  assert.deepEqual(wrapLines('one two three four', 70, measure), ['one two', 'three four']);
  assert.deepEqual(wrapLines('one two three four five six', 70, measure, 2), ['one two', 'three…']);
  assert.deepEqual(wrapLines('', 70, measure), ['']);
});

test('a map prints as a vector drawing of its cards, ideas and labelled connections', () => {
  const printed = mapPrintSvg({ measure, nodes: [
    { kind: 'card', x: 0, y: 0, w: 220, h: 96, title: 'Faith & works', text: 'James 2', color: 'green' },
    { kind: 'idea', x: 400, y: 200, w: 200, h: 44, text: '<grace>' },
  ], links: [{ x1: 220, y1: 48, x2: 400, y2: 222, label: 'answers' }] });
  assert.equal(printed.width, 600 + 48);
  assert.equal(printed.height, 244 + 48);
  assert.match(printed.svg, /^<svg [^>]*viewBox="-24 -24 648 292"/);
  assert.match(printed.svg, /Faith &amp; works/);
  assert.match(printed.svg, /&lt;grace&gt;/);
  assert.match(printed.svg, /fill="#34c759"/);
  assert.match(printed.svg, />answers<\/text>/);
  assert.equal(mapPrintSvg({ measure, nodes: [], links: [] }), null);
});

test('a wide map prints landscape and a tall one portrait, on the printer paper', () => {
  const wide = mapPrintJob({ svg: '<svg/>', width: 900, height: 300 }, 'My "map"', [612, 792]);
  assert.match(wide.files['main.typ'], /width: 792pt, height: 612pt/);
  assert.match(wide.files['main.typ'], /My \\"map\\"/);
  assert.equal(wide.files['map.svg'], '<svg/>');
  assert.match(mapPrintJob({ svg: '<svg/>', width: 300, height: 900 }, 'Tall', [612, 792]).files['main.typ'], /width: 612pt, height: 792pt/);
});

test('map proof includes styled titles, dividers and bends outside the nodes', () => {
  const { svg, height } = mapPrintSvg({ measure, nodes: [
    { kind:'idea', shape:'title', fontSize:28, fill:'charcoal', text:'Chapter', x:0,y:0,w:200,h:60 },
    { kind:'idea', shape:'vertical', text:'—', x:300,y:0,w:16,h:100 },
  ], links:[{ d:'M200,30 Q250,-100 300,30', controls:[[250,-100]], dotted:true, arrowPath:'M290,27 L300,30 L290,33 Z' }] });
  assert.equal(height,248);
  assert.match(svg,/font-size="28" fill="#ffffff"/);
  assert.match(svg,/stroke-dasharray="1 5"/);
  assert.match(svg,/M290,27 L300,30/);
  assert.match(svg,/x1="308"/);
  assert.doesNotMatch(svg,/—/);
});
