// Coming back to the same card or chapter, at the same line, after iOS dropped the app or it was closed. Only the
// place is kept here (on this device); unsaved words have their own store (unsaved.js).
const KEY = 'mobile-place', TRYING = 'mobile-place-trying';

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

/** What of a kept place still exists in the vault that opened: { selection, screen, open, writing, line }, or null. */
export function placeIn(kept, key, cards, folders) {
  if (!kept || kept.key !== key) return null;
  const has = (id, manuscript) => (cards.some(card => card.id === id && Boolean(card.manuscript) === manuscript) ? id : null);
  const { kind, path } = kept.selection ?? {};
  const selection = kind === 'exposition' ? { kind } : kind === 'folder' && folders.includes(path) ? { kind, path } : { kind: 'all' };
  const open = has(kept.open, false), writing = has(kept.writing, true);
  const shown = selection.kind === 'exposition' ? writing : open;
  return { selection, open, writing, screen: kept.screen === 'card' && !shown ? 'cards' : ['cards', 'card', 'library'].includes(kept.screen) ? kept.screen : 'cards',
    line: shown && kept.line?.id === shown ? kept.line : null };
}

let line = null; // the line to show once, when its card opens

/** The place to open at. If the app went down while coming back to one, it starts at the list instead. */
export function resumePlace({ key, cards, folders }) {
  if (localStorage.getItem(TRYING)) { forgetPlace(); return null; }
  const place = placeIn(read(), key, cards, folders);
  if (!place) return null;
  localStorage.setItem(TRYING, '1');
  setTimeout(() => localStorage.removeItem(TRYING), 3000);
  line = place.line;
  return place;
}

export function keepPlace(place) {
  const kept = read();
  localStorage.setItem(KEY, JSON.stringify({ ...place, line: kept?.key === place.key ? kept.line : null }));
}
export function forgetPlace() { localStorage.removeItem(KEY); localStorage.removeItem(TRYING); }

/** The app is being left: the place in the text at the top of this editor. */
export function keepLine(id, editor, host) {
  const kept = read();
  if (!id || !host || !kept || (kept.selection?.kind === 'exposition' ? kept.writing : kept.open) !== id) return;
  editor.flashcard(view => {
    const box = host.getBoundingClientRect(), at = view.posAtCoords({ x: box.left + box.width / 2, y: box.top + 4 }, false);
    localStorage.setItem(KEY, JSON.stringify({ ...kept, line: { id, top: Math.max(host.scrollTop, view.scrollDOM.scrollTop) > 4 ? at : 0 } }));
  });
}
export function showLine(id, editor) {
  if (!line || line.id !== id) return;
  const { top } = line;
  line = null;
  if (top > 0) requestAnimationFrame(() => editor.flashcard(view => view.dispatch({
    effects: view.constructor.scrollIntoView(Math.min(top, view.state.doc.length), { y: 'start', yMargin: 0 }) })));
}
