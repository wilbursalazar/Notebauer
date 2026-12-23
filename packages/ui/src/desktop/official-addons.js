// Official add-ons that ship with notebauer and stay hidden until switched on in Settings ▸ Add-ons.
// Whether one is on is kept per device (localStorage), like Swift's Workspaces toggles.
import { useEffect, useState } from 'react';

export const OFFICIAL_ADDONS = [
  { id: 'writing-history', name: 'Writing History',
    summary: 'Record exposition writing sessions on this device. Open the calendar in the title bar from any workspace to see daily word counts.' },
  { id: 'debate', name: 'Debate',
    summary: 'Build an argument map: a resolution, AFF and DEF points, and the objections, evidence and replies under each.' },
  { id: 'flashcards', name: 'Flashcards',
    summary: 'Spaced repetition on your own cards: write a front and back, or hide words, and review them on an FSRS schedule. A deck is a folder. Imports Anki decks with their pictures, recordings and progress.' },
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
