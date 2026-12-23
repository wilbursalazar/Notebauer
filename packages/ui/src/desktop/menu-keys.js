// The native menu bar (Swift's NotebauerCommands) replays its shortcut into the focused window, so a
// menu click runs the same handler as the keystroke. Item ids look like "key:cmd+shift+e".

const CODES = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', space: 'Space',
  '[': 'BracketLeft', ']': 'BracketRight', '=': 'Equal', '-': 'Minus', ',': 'Comma' };
const KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', space: ' ' };

// The editor tells ⇧⌘B from ⌘B by the key code, as it must with a real key press on a Mac.
const KEY_CODES = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Space: 32,
  BracketLeft: 219, BracketRight: 221, Equal: 187, Minus: 189, Comma: 188 };

export function menuKeyEvent(id) {
  if (typeof id !== 'string' || !id.startsWith('key:')) return null;
  const parts = id.slice(4).split('+');
  const name = parts.pop();
  if (!name) return null;
  const has = modifier => parts.includes(modifier);
  const code = CODES[name] ?? (/^[a-z]$/.test(name) ? `Key${name.toUpperCase()}` : /^[0-9]$/.test(name) ? `Digit${name}` : name);
  const keyCode = KEY_CODES[code] ?? (/^[a-z\d]$/.test(name) ? name.toUpperCase().charCodeAt(0) : 0);
  return { key: KEYS[name] ?? name, code, keyCode, metaKey: has('cmd'), ctrlKey: has('ctrl'), altKey: has('alt'), shiftKey: has('shift'),
    bubbles: true, cancelable: true };
}

export function replayMenuKey(id, target = document.activeElement ?? document.body) {
  const init = menuKeyEvent(id);
  if (!init) return false;
  (target ?? document.body).dispatchEvent(new KeyboardEvent('keydown', init));
  return true;
}
