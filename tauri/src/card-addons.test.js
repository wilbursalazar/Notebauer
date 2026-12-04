import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addonTemplates, parseCardAddon, readCardAddons, readTemplateEdits, replaceDraftBody, templateBody } from './card-addons.js';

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

test('custom templates preserve native draft metadata and reject injected frontmatter', () => {
  const generated = '---\nuid: example\norientation: portrait\ncardify_index: true\n---\n# Index\n';
  const edits = readTemplateEdits({ getItem: () => JSON.stringify({
    index: '## Subjects\r\n\r\n- ', zettel: '---\nuid: second', research: '',
  }) });
  assert.deepEqual(edits, { index: '# \n\n## Subjects\n\n- ', research: '# ' });
  assert.equal(replaceDraftBody(generated, edits.index), generated.replace('# Index\n', edits.index));
  assert.equal(templateBody('# Updated title\n\nText\n'), '# Updated title\n\nText\n');
});
