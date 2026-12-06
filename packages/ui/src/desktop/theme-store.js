// Installed themes (Swift's InstalledThemes): `.notebauer-theme` files kept in app storage, so the
// appearance can be applied synchronously before the first paint, on desktop and mobile alike.
import { decodeThemeFile, encodeThemeFile, installedThemes, themeProblems } from '@notebauer/core/themes.ts';

export const INSTALLED_THEMES_KEY = 'notebauer-installed-themes';

const readMap = storage => {
  try {
    const value = JSON.parse(storage?.getItem(INSTALLED_THEMES_KEY) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
};

/** The core's ThemeStore over localStorage-like storage: { id: file text }. */
export function localThemeStore(storage) {
  return {
    list: async () => Object.values(readMap(storage)).filter(text => typeof text === 'string'),
    write: async (id, text) => storage.setItem(INSTALLED_THEMES_KEY, JSON.stringify({ ...readMap(storage), [id]: text })),
    remove: async id => { const map = readMap(storage); delete map[id]; storage.setItem(INSTALLED_THEMES_KEY, JSON.stringify(map)); },
  };
}

/** Every valid installed theme, sorted by name (synchronous, for applying the appearance). */
export function readInstalledThemes(storage) {
  const themes = [];
  for (const text of Object.values(readMap(storage))) {
    try { const file = decodeThemeFile(String(text)); if (!themeProblems(file).length) themes.push(file); } catch { /* skipped */ }
  }
  themes.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const seen = new Set();
  return themes.filter(item => !seen.has(item.id) && seen.add(item.id));
}

export { encodeThemeFile, installedThemes };
