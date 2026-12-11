import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSony, padName, pressedSince, BUTTON } from './gamepad.js';

test('Sony controllers are recognised by name or vendor id', () => {
  assert.ok(isSony('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'));
  assert.ok(isSony('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'));
  assert.ok(!isSony('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'));
  assert.equal(padName('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), 'DualSense');
  assert.equal(padName('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'), 'DualShock 4');
  assert.equal(padName('8BitDo Pro 2 (Vendor: 2dc8)'), '8BitDo Pro 2');
});

test('only buttons that just went down count as presses', () => {
  const up = { pressed: false, value: 0 }, down = { pressed: true, value: 1 };
  const buttons = Array(18).fill(up);
  buttons[BUTTON.cross] = down; buttons[BUTTON.l2] = { pressed: false, value: 0.9 }; buttons[BUTTON.circle] = down;
  const previous = Array(18).fill(false); previous[BUTTON.circle] = true;
  assert.deepEqual(pressedSince(previous, buttons), [BUTTON.cross, BUTTON.l2]);
});
