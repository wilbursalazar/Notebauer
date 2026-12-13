// Add-ons that ship inside the app as part of a feature, run in the same sandbox as community add-ons.
// Flashcards' Anki tools began as Codex's Anki Bridge add-on (12 Dec) and were folded into Flashcards so
// there is one flashcards feature, not a feature and an add-on.
import ankiManifest from './builtin/anki/manifest.json';
import ankiCode from './builtin/anki/main.js?raw';

export const BUILTIN_ADDONS = [
  { manifest: ankiManifest, code: ankiCode, feature: 'flashcards' },
];
