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

test('updating a Zettelkasten map adds new cards and links and keeps arranged cards where they are', async () => {
  const { updateZettelMap, isZettelMap } = await import('./map-zettel.js');
  const first = ['1', '1a'].map(number => ({ id: `Zettel/${number}.md`, number, zettel: true }));
  const made = zettelLayout(first, {});
  const board = { id: 'b', name: 'Zettelkasten', pins: made.pins.map(pin => ({ ...pin, position: [pin.position[0] + 5, 900] })), links: made.links };
  assert.ok(isZettelMap(board) && isZettelMap({ name: 'Zettelkasten 2' }) && !isZettelMap({ name: 'Thesis map' }));
  const cards = [...first, { id: 'Zettel/1b.md', number: '1b', zettel: true }, { id: 'Zettel/2.md', number: '2', zettel: true }];
  const { board: next, added } = updateZettelMap(board, cards, { 'Zettel/2.md': ['Zettel/1.md'] });
  assert.equal(added, 2);
  assert.deepEqual(next.pins.slice(0, 2).map(pin => pin.position), board.pins.map(pin => pin.position), 'arranged cards stay put');
  assert.ok(next.pins.slice(2).every(pin => pin.position[1] > 900), 'new cards go below');
  const id = path => next.pins.find(pin => pin.path === path).id;
  const pairs = next.links.map(link => [link.from, link.to]);
  assert.ok(pairs.some(([a, b]) => a === id(first[0].id.replace(/\.md$/, '')) || a === id('Zettel/1')), 'links use the existing pins');
  assert.equal(next.links.length, 3, 'one existing link, a new branch link and the new citation');
  assert.equal(updateZettelMap(next, cards, { 'Zettel/2.md': ['Zettel/1.md'] }).added, 0, 'a second update adds nothing');
});

test('refresh keeps a renamed card and a replacement at its old path distinct', async () => {
  const { updateZettelMap } = await import('./map-zettel.js');
  const original = { id: 'A.md', uid: 'one', zettel: true };
  const board = zettelLayout([original], {});
  const cards = [{ ...original, id: 'B.md' }, { ...original, uid: 'two' }];
  const next = updateZettelMap(board, cards, { 'B.md': ['A.md'] });
  assert.equal(next.added, 1);
  assert.deepEqual(next.board.pins.map(pin => pin.path), ['B', 'A']);
  assert.equal(next.board.pins[0].id, board.pins[0].id);
  assert.notEqual(next.board.links[0].from, next.board.links[0].to);
  assert.equal(updateZettelMap(next.board, cards, {}).added, 0);
});

test('refresh matches equivalent Mac accent spellings without duplicating the card', async () => {
  const { updateZettelMap } = await import('./map-zettel.js');
  const card = { id: 'Café.md', zettel: true };
  const board = zettelLayout([{ ...card, id: card.id.normalize('NFD') }], {});
  assert.equal(updateZettelMap(board, [card], {}).added, 0);
});

test('refresh keeps both hierarchy and explicit links without moving edited cards', async () => {
  const { updateZettelMap } = await import('./map-zettel.js');
  const cards = ['1','1a'].map(number => ({ id:number+'.md', number, zettel:true }));
  const outgoing = { '1.md':['1a.md'] };
  const board = zettelLayout(cards, {});
  board.pins[0].position = [123,456];
  board.links[0].label = 'Custom';
  const next = updateZettelMap(board, cards, outgoing);
  assert.deepEqual(next.board.links.map(l => l.dotted), [false,true]);
  assert.deepEqual(next.board.pins, board.pins);
  assert.deepEqual(next.board.links[0], board.links[0]);
  assert.equal(updateZettelMap(next.board, cards, outgoing).linked, 0);
  board.links[0].dotted = true;
  assert.equal(updateZettelMap(board, cards, {}).linked, 0);
  assert.deepEqual(updateZettelMap(board, cards, outgoing).board.links.map(l => l.dotted), [true,false]);
});

test('refresh leaves a pasted copy detached and connects new descendants to the original', async () => {
  const { updateZettelMap } = await import('./map-zettel.js');
  const cards = ['1','1a','1b'].map(number => ({ id:number+'.md', number, zettel:true }));
  const board = zettelLayout(cards.slice(0, 2), {});
  const original = board.pins[0];
  board.pins.push({ ...original, id:'copy', position:[28,28] });
  const next = updateZettelMap(board, cards, {});
  assert.equal(next.linked, 1);
  assert.deepEqual(next.board.links.map(link => link.from), [original.id, original.id]);
  assert.equal(updateZettelMap(next.board, cards, {}).linked, 0);
});
