// What was shared to Notebauer from Safari and other apps (apps/mobile/ios/App/Share), as cards.
import { validateClip } from '@notebauer/core/capture.ts';
import { captureMarkdown, heading } from '../desktop/capture-text.js';

/** A shared clip's card: a web page or passage is a Research card with its source, as the browser clipper's; words alone a Quick card. */
export function sharedCard(raw) {
  const given = JSON.parse(raw);
  let clip = null;
  try { clip = validateClip({ ...given, title: given.title || heading(String(given.text ?? '')).slice(0, 80) || given.source, direct: true }); } catch { /* no web address: the words alone */ }
  if (clip) return { kind: 'research', text: captureMarkdown({ title: clip.title, text: clip.text, clip }) };
  const text = String(given.text ?? '').trim(), title = heading(String(given.title ?? '')) || heading(text).slice(0, 80);
  return title ? { kind: 'quick', text: `# ${title}\n\n${text === title ? '' : `${text}\n`}` } : null;
}

/** Makes a card of each waiting clip, oldest first. One goes only once its card is saved, so nothing shared is lost. */
export async function takeShared({ bridge, create }) {
  const cards = [];
  for (const { id, clip } of await bridge.sharedClips()) {
    const wanted = sharedCard(clip);
    if (wanted) {
      const made = await create(wanted);
      if (made) cards.push(made.card);
    }
    await bridge.removeShared(id);
  }
  return cards;
}
