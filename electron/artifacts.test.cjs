const assert = require('node:assert/strict');
const { test } = require('node:test');
const Artifacts = require('./artifacts');

test('round-trips native habits and to-do Markdown and leaves unsupported notes in source mode', () => {
  const todo = '<!-- cardify:todo -->\n\n# Tasks\n\n- [x] Done\n- [ ] Write\n';
  assert.equal(Artifacts.serialize(Artifacts.parse(todo)), todo);
  assert.equal(Artifacts.parse(`${todo}\nAn unrelated paragraph.`), null);
  const habits = { kind: 'habits', title: 'Practice', rows: [{ text: 'Notes | Reading \\ Piano', checked: [true, false, false, false, true, false, true] }] };
  assert.deepEqual(Artifacts.parse(Artifacts.serialize(habits)), habits);
});
