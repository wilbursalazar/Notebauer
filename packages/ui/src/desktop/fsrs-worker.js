// Trains FSRS off the main thread, so studying stays smooth while it fits (a few seconds on big histories).
import { trainFlashcards } from '@notebauer/core/fsrs-optimizer.ts';

self.onmessage = event => {
  try { self.postMessage({ ok: true, ...trainFlashcards(event.data.data, event.data.now) }); }
  catch (error) { self.postMessage({ ok: false, error: String(error?.message ?? error) }); }
};
