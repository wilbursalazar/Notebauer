import assert from 'node:assert/strict';
import test from 'node:test';
import { losesWords } from '../shared/live-editor.mjs';

test('a correction that only drops typed words or a capital is refused; real corrections are not', () => {
  for (const [typed, correction] of [['Template by', 'template'], ['Template by', 'Template'], ['Template', 'template'], ['Tempalte by', 'template']]) assert.equal(losesWords(typed, correction), true, typed);
  for (const [typed, correction] of [['teh', 'the'], ['i', 'I'], ['monday', 'Monday'], ['THe', 'The'], ['dont', "don't"], ['in to', 'into'], ['a lto', 'a lot'], ['helloo', 'hello']]) assert.equal(losesWords(typed, correction), false, typed);
});
