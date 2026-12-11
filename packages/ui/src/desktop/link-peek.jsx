import React, { useEffect, useRef, useState } from 'react';
import { resolveCardLink } from './card-links.js';

// Resting the pointer on a card link for a moment shows that card in a small floating sheet: its title,
// the start of its text and its folder, with a button to open it beside. It waits half a second so passing
// over a link doesn't flash anything, stays while the pointer moves onto it, and never shows while a
// button is held (selecting or dragging) or while the link is being typed in.
const DELAY = 500;
const GRACE = 180;

export default function LinkPeek({ cards, sourceId, onOpen }) {
  const [peek, setPeek] = useState(null);
  const timer = useRef(null);
  const hideTimer = useRef(null);
  const over = useRef(null);
  const state = useRef({ cards, sourceId, onOpen });
  state.current = { cards, sourceId, onOpen };

  useEffect(() => {
    const cancelHide = () => clearTimeout(hideTimer.current);
    const hideSoon = () => { cancelHide(); hideTimer.current = setTimeout(() => setPeek(null), GRACE); };
    function enter(event) {
      if (event.target instanceof Element && event.target.closest('.link-peek')) { cancelHide(); return; }
      const link = event.target instanceof Element ? event.target.closest('[data-live-destination]') : null;
      if (link === over.current) return;
      over.current = link;
      clearTimeout(timer.current);
      if (!link) { hideSoon(); return; }
      if (event.buttons) return;
      timer.current = setTimeout(() => {
        const { cards: all } = state.current;
        // Links outside the editor (a flashcard's face) say which card they belong to.
        const source = link.closest('[data-live-source]')?.dataset.liveSource ?? state.current.sourceId;
        // A link being typed in has no destination attribute (live mode shows it raw), so it never peeks.
        if (!link.isConnected) return;
        let entry = null;
        try { entry = resolveCardLink(link.dataset.liveDestination, link.dataset.liveWiki === 'true', source, all ?? []).entry; }
        catch { entry = null; }
        if (!entry) return;
        const box = link.getBoundingClientRect();
        cancelHide();
        setPeek({ entry, left: box.left, top: box.bottom + 6, above: box.top });
      }, DELAY);
    }
    function down() { clearTimeout(timer.current); }
    function key() { clearTimeout(timer.current); setPeek(null); }
    document.addEventListener('pointerover', enter, true);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerover', enter, true);
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
      clearTimeout(timer.current); clearTimeout(hideTimer.current);
    };
  }, []);

  const sheet = useRef(null);
  const [placed, setPlaced] = useState(null);
  useEffect(() => {
    if (!peek || !sheet.current) { setPlaced(null); return; }
    const { width, height } = sheet.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(peek.left, innerWidth - width - 8));
    const top = peek.top + height > innerHeight - 8 ? Math.max(8, peek.above - height - 6) : peek.top;
    setPlaced({ left, top });
  }, [peek]);

  if (!peek) return null;
  const { entry } = peek;
  const path = entry.id.replace(/\.md$/i, '');
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const date = entry.modified_at ? new Date(entry.modified_at * (entry.modified_at < 1e12 ? 1000 : 1))
    .toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  return (
    <div ref={sheet} className="link-peek" role="tooltip" data-color={entry.color ?? undefined}
      style={placed ?? { left: peek.left, top: peek.top, visibility: 'hidden' }}
      onPointerLeave={() => { clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setPeek(null), GRACE); }}>
      <div className="link-peek-title">{entry.title || path.split('/').at(-1)}</div>
      {entry.preview && <p className="link-peek-text">{entry.preview}</p>}
      <div className="link-peek-foot">
        <span>{[entry.number ? `#${entry.number}` : '', folder, date].filter(Boolean).join(' · ')}</span>
        <button type="button" onClick={() => { setPeek(null); state.current.onOpen(entry); }}>Open beside</button>
      </div>
    </div>
  );
}
