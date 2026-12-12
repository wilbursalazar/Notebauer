import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appearanceOptions, parseThemePack, readThemePacks, resolveAppearance } from './appearance.js';

test('Swift theme names migrate and imported palettes survive alongside built-ins', () => {
  const pack = parseThemePack({
    version: 1, id: 'field-notes', name: 'Field Notes',
    themes: [{ id: 'pine', name: 'Pine', dark: true, colors: {
      background: '#101b16', text: '#eef4ef', accent: '#a3d1aa', sidebar: '#152921', ignored: 'value',
    } }],
  });
  const packs = readThemePacks({ getItem: () => JSON.stringify([null, pack]) });
  assert.deepEqual(packs, [pack]);
  assert.equal(pack.themes[0].colors.accent, '#A3D1AA');
  assert.equal(pack.themes[0].colors.ignored, undefined);
  assert.deepEqual(appearanceOptions(packs).at(-1), ['pack:field-notes:pine', 'Pine']);
  assert.equal(resolveAppearance('pack:field-notes:pine', packs), 'pack:field-notes:pine');
  assert.equal(resolveAppearance('pack:field-notes:pine'), 'system');
  assert.equal(resolveAppearance('dawn'), 'oxford');
  assert.equal(resolveAppearance('paper'), 'oxford');  // Rome, Paper's successor, retired for Oxford on 12 Dec
  assert.equal(resolveAppearance('tokyo-night'), 'quartz-night');
  assert.equal(resolveAppearance('slate'), 'quartz-night');
  assert.equal(resolveAppearance('vespers'), 'oxford-night');
  assert.equal(resolveAppearance('ito'), 'ito');
  assert.throws(() => parseThemePack({ ...pack, themes: [...pack.themes, ...pack.themes] }), /unique ID/);
  assert.throws(() => parseThemePack({
    ...pack, themes: [{ ...pack.themes[0], colors: { ...pack.themes[0].colors, accent: 'red' } }],
  }), /hex colour/);
});
