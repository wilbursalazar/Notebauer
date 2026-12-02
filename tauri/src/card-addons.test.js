import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addonTemplates, parseCardAddon, readCardAddons, replaceDraftBody } from './card-addons.js';

test('a template add-on inserts Markdown while preserving generated card metadata', () => {
  const pack = parseCardAddon({
    version: 1, id: 'writing', name: 'Writing Tools',
    templates: [{ id: 'argument', name: 'Argument', kind: 'zettel', markdown: '# Argument\r\n\r\n## Evidence' }],
  });
  const saved = readCardAddons({ getItem: () => JSON.stringify([null, pack]) });
  const [template] = addonTemplates(saved);
  assert.equal(template.key, 'addon:writing:argument');
  assert.equal(template.kind, 'zettel');
  assert.equal(replaceDraftBody('---\nuid: test\ncard_id: "24"\n---\n# \n', template.markdown),
    '---\nuid: test\ncard_id: "24"\n---\n# Argument\n\n## Evidence');
  assert.throws(() => parseCardAddon({ ...pack, templates: [{ ...pack.templates[0], markdown: '---\nuid: other\n---\n# Extra' }] }),
    /begin with a Markdown title/);
});
