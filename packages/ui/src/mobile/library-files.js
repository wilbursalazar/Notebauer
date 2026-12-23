// The notebauer Library's files, asked for by name only: the catalogs, a theme, or one add-on release.
import { LIBRARY_CATALOG, libraryFileURL } from '@notebauer/core/themes.ts';
import { newerAddon } from '@notebauer/core/addon-catalog.ts';
import { addonAccessText } from './mobile-model.js';

const LIMIT = 2 * 1024 * 1024;

/** `get(url)` → { status, text }. Add-on code is checked against the catalog's checksum by the install itself. */
export function libraryFiles(get) {
  const read = async (url, what) => {
    const { status, text } = await get(url);
    if (status !== 200) throw new Error(`${what} couldn't be reached (error ${status}).`);
    if (text.length > LIMIT) throw new Error("The Library's answer was too large.");
    return text;
  };
  return {
    library: async file => {
      const url = file == null ? LIBRARY_CATALOG : libraryFileURL(String(file));
      if (!url) throw new Error("The Library listed a file in a place notebauer won't download from.");
      return read(url, 'The Library');
    },
    addonDownload: async (id, version) => {
      if (id !== null && (!/^[a-z][a-z0-9-]{0,47}$/.test(id) || !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(version))) throw new Error('Invalid add-on release.');
      return read(libraryFileURL(id === null ? 'addons/catalog.json' : `addons/${id}/main.js`), 'The add-on');
    },
  };
}

// The Workshops are part of the app here; Zotero Highlights needs the Zotero app beside it.
const BUILT_IN = ['writers-workshop', 'researchers-workshop'];
const NEEDS_MAC = ['zotero-highlights'];

/** The Library beside what the vault has: { updates: [{ release, local }], available: [release], mac: [name] }. */
export function sortReleases(releases, addons, capabilities) {
  const sorted = { updates: [], available: [], mac: [] };
  for (const release of releases) {
    const { id, name, version, permissions } = release.manifest;
    const local = addons.find(addon => addon.manifest.id === id);
    if (local) {
      if (newerAddon(version, local.manifest.version ?? '')) sorted.updates.push({ release, local });
    } else if (BUILT_IN.includes(id)) continue;
    else if (NEEDS_MAC.includes(id) || addonAccessText(permissions, capabilities, id).includes('unavailable on this device')) sorted.mac.push(name);
    else sorted.available.push(release);
  }
  return sorted;
}
