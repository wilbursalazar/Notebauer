// Official add-ons that ship with notebauer and stay hidden until switched on in Settings ▸ Add-ons.
// Whether one is on is kept per device (localStorage), like Swift's Workspaces toggles.
import { useEffect, useState } from 'react';

export const OFFICIAL_ADDONS = [
  { id: 'cross-references', name: 'Cross-references',
    summary: 'Insert numbered references to manuscript headings, figures and tables. Numbers follow their order in the document.' },
  { id: 'writing-history', name: 'Writing History',
    summary: 'Track manuscript writing sessions and net words by day in a calendar on this device. Open from Manuscript actions.' },
  { id: 'debate', name: 'Debate',
    summary: 'Build an argument map: a resolution, AFF and DEF points, and the objections, evidence and replies under each.' },
  { id: 'flashcards', name: 'Flashcards',
    summary: 'Spaced repetition like Anki on your own cards: decks, front and back, reverse, typed answers and cloze, scheduled with FSRS, with stats and double-sided printing. Anki… imports and exports Anki CSV and makes cards from tables, Q: and A: lines or {{hide:answer}} blanks.' },
];

const key = id => `addon-on:${id}`;
const EVENT = 'notebauer-official-addons';

export const addonOn = id => localStorage.getItem(key(id)) === '1';
export function setAddonOn(id, on) {
  if (on) localStorage.setItem(key(id), '1'); else localStorage.removeItem(key(id));
  window.dispatchEvent(new Event(EVENT));
}

/** Whether an official add-on is on, kept current when Settings switches it. */
export function useAddonOn(id) {
  const [on, setOn] = useState(() => addonOn(id));
  useEffect(() => {
    const update = () => setOn(addonOn(id));
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('storage', update); };
  }, [id]);
  return on;
}
