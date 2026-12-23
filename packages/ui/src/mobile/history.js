// File History on iPhone and iPad. The Mac reads its daily copies of the whole vault (core/node/snapshots.ts); making those
// here would fetch every picture from iCloud, so the text of each card changed on this device is kept instead: as it was
// before a change, at most once in ten minutes. It stays in the app's own storage, never in the vault.
import { headerOf } from '../desktop/saved-header.js';
import { textEdit } from './text-edit.js';

export const EVERY = 10 * 60 * 1000;
export const KEEP = 40;
const plain = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
export const bodyOf = text => { const value = plain(text); return value.slice(headerOf(value).length); };

/** A card keeps its history when it is renamed or moved: by its uid, or by its path when it has none. */
async function place(vault, id, text) {
  const card = /^uid:[ \t]*["']?([\w-]+)/m.exec(headerOf(plain(text)))?.[1] ?? id;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`history\n${vault}\n${card}`));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** `versions` ([{ at, text }], newest first) with `text` added, or the same list when there is nothing to add. */
export function withVersion(versions, text, at, always = false) {
  if (!bodyOf(text).trim() || versions.some((version, index) => (index === 0 || always) && bodyOf(version.text) === bodyOf(text))) return versions;
  if (!always && versions.length && at - versions[0].at < EVERY) return versions;
  return [{ at, text }, ...versions].slice(0, KEEP);
}

/** `store`: { readRecovery, writeRecovery }, the app's own storage. */
export function createHistory(store, now = Date.now) {
  const kept = new Map(); // place → when a version was last added, so most saves read nothing
  let queue = Promise.resolve();
  const read = async key => { try { const found = JSON.parse(await store().readRecovery(key) ?? 'null'); return Array.isArray(found?.versions) ? found.versions : []; } catch { return []; } };
  return {
    /** Keeps `text`, a card as it was before a change. Never fails: saving a card must not depend on it. */
    keep(vault, id, text, always = false) {
      if (!vault || !id || typeof text !== 'string') return queue;
      queue = queue.then(async () => {
        const key = await place(vault, id, text), at = now();
        if (!always && at - (kept.get(key) ?? -Infinity) < EVERY) return;
        const versions = await read(key), next = withVersion(versions, text, at, always);
        if (next !== versions) await store().writeRecovery(key, JSON.stringify({ versions: next }));
        kept.set(key, next[0]?.at ?? at);
      }).catch(() => {});
      return queue;
    },
    /** Newest first, without those that read as the card does now. */
    async versions(vault, id, text) {
      await queue;
      const now = bodyOf(text);
      return (await read(await place(vault, id, text))).filter(version => bodyOf(version.text) !== now);
    },
  };
}
export const history = createHistory(() => window.notebauer.universal);

/** What a version has that the card now doesn't, in a line. */
export function difference(version, text) {
  const edit = textEdit(bodyOf(text), bodyOf(version.text));
  const words = edit?.insert.replace(/\s+/g, ' ').trim() ?? '';
  return words ? words.slice(0, 120) : 'Before words were added';
}
