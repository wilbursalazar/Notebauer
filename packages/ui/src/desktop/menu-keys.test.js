import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menuKeyEvent } from './menu-keys.js';

test('menu items replay their shortcut as a keydown', () => {
  assert.deepEqual(menuKeyEvent('key:cmd+shift+e'), { key: 'e', code: 'KeyE', keyCode: 69, metaKey: true, ctrlKey: false, altKey: false,
    shiftKey: true, bubbles: true, cancelable: true });
  assert.equal(menuKeyEvent('key:ctrl+up').key, 'ArrowUp');
  assert.equal(menuKeyEvent('key:ctrl+up').keyCode, 38);
  assert.equal(menuKeyEvent('key:cmd+,').keyCode, 188);
  assert.equal(menuKeyEvent('key:ctrl+cmd+1').code, 'Digit1');
  assert.equal(menuKeyEvent('key:ctrl+alt+space').key, ' ');
  assert.equal(menuKeyEvent('key:cmd+[').code, 'BracketLeft');
  assert.equal(menuKeyEvent('notebauer-settings'), null);
});
