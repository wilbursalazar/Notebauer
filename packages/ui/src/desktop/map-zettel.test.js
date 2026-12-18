import test from 'node:test';
import assert from 'node:assert/strict';
import { zettelLayout } from './map-zettel.js';

test('Zettel map keeps explicit cycles, address gaps and isolated cards without creating false parents', () => {
  const cards = ['1','10','1a2','2','3'].map(number => ({ id:number+'.md', number, zettel:true }));
  const { pins, links } = zettelLayout([...cards,{id:'other.md'}], {
    '1.md':['2.md','other.md','2.md'], '2.md':['1.md','2.md'],
  });
  assert.equal(new Set(pins.map(p=>p.position.join())).size,5);
  const path = id => pins.find(p=>p.id===id).path;
  assert.deepEqual(links.map(l=>[path(l.from),path(l.to),l.dotted]),[['1','1a2',false],['1','2',true],['2','1',true]]);
});

test('a thousand cards with disconnected trees fit in distinct rows and columns', () => {
  const cards = Array.from({ length:500 }, (_, i) => [String(i+1), (i+1)+'a']).flat()
    .map(number => ({ number, id:number+'.md', kind:'zettel' }));
  const { pins, links } = zettelLayout(cards, {});
  assert.equal(links.length,500);
  assert.equal(new Set(pins.map(p=>p.position.join())).size,1000);
  assert.ok(Math.max(...pins.map(p=>p.position[1])) < 10000);
});
