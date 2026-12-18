import { readInstalledThemes } from './theme-store.js';
// Palette roles and retired names follow the shared Swift ThemeCatalog.
export const BUILTIN_THEMES = [
  ['system', 'System'], ['notebauer', 'Notebauer'], ['oxford', 'Moscow'], ['quartz', 'Athens'], ['ito', 'Tokyo'], ['new-york', 'New York'],
  ['notebauer-night', 'Notebauer Night'], ['oxford-night', 'Moscow Night'], ['quartz-night', 'Athens Night'], ['ito-night', 'Tokyo Night'], ['new-york-night', 'New York Night'],
];

const aliases = {
  'atelier-obsidian-glass': 'notebauer-night', // Obsidian Glass became Notebauer Night (17 Dec)
  paper: 'oxford', light: 'oxford', porcelain: 'oxford', dawn: 'oxford', cairo: 'oxford', vellum: 'oxford', pencil: 'quartz', fog: 'quartz', sage: 'quartz', corinth: 'quartz', cossack: 'quartz', aizome: 'ito', terracotta: 'oxford', lapis: 'notebauer', madder: 'quartz', dark: 'notebauer-night', umbra: 'notebauer-night', midnight: 'notebauer-night', inkwell: 'quartz-night', slate: 'quartz-night', graphite: 'quartz-night', 'ink-gold': 'oxford-night', 'deep-teal': 'oxford-night', 'umber-sky': 'oxford-night', harbor: 'oxford-night', charcoal: 'quartz-night', vespers: 'oxford-night', 'cairo-night': 'oxford-night', lauds: 'quartz', andromeda: 'notebauer', 'andromeda-night': 'notebauer-night', matutine: 'quartz', vespertine: 'oxford-night', rome: 'oxford', 'rome-night': 'oxford-night', tokyo: 'ito', 'tokyo-night': 'ito-night',
};
const colorRoles = {
  background: '--paper', gradientEnd: '--gradient', text: '--ink', accent: '--accent', onAccent: '--on-accent',
  sidebar: '--sidebar', heading: '--heading', symbols: '--symbols', selection: '--selection',
};
const required = new Set(['background', 'text', 'accent']);
export const THEME_PACKS_KEY = 'notebauer-theme-packs';

export const accentColor = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toUpperCase() : '';
const name = value => typeof value === 'string' ? value.trim().slice(0, 80) : '';
const slug = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(value);

export function parseThemePack(value) {
  if (value?.version !== 1 || !slug(value.id) || !name(value.name) ||
      !Array.isArray(value.themes) || !value.themes.length || value.themes.length > 32) {
    throw new Error('Choose a version 1 Notebauer theme pack.');
  }
  const ids = new Set();
  const themes = value.themes.map(theme => {
    if (!slug(theme?.id) || !name(theme.name) || typeof theme.dark !== 'boolean' || ids.has(theme.id)) {
      throw new Error('Each theme needs a unique ID, a name, and a light or dark setting.');
    }
    ids.add(theme.id);
    const colors = {};
    for (const role of Object.keys(colorRoles)) {
      if (!required.has(role) && !Object.hasOwn(theme.colors ?? {}, role)) continue;
      const hex = accentColor(theme.colors?.[role]);
      if (!hex) throw new Error(`“${theme.name}” needs a six-digit hex colour for ${role}.`);
      colors[role] = hex;
    }
    return { id: theme.id, name: name(theme.name), dark: theme.dark, colors };
  });
  return { version: 1, id: value.id, name: name(value.name), themes };
}

export function readThemePacks(storage) {
  try {
    const value = JSON.parse(storage?.getItem(THEME_PACKS_KEY) ?? '[]');
    if (!Array.isArray(value)) return [];
    const packs = new Map();
    for (const item of value) {
      try { const pack = parseThemePack(item); packs.set(pack.id, pack); }
      catch { /* A bad pack does not prevent loading other themes or opening settings. */ }
    }
    return [...packs.values()];
  } catch { return []; }
}

export const importedThemeId = (pack, theme) => `pack:${pack.id}:${theme.id}`;
const storedInstalled = () => { try { return globalThis.localStorage ? readInstalledThemes(globalThis.localStorage) : []; } catch { return []; } };

/** System, the built-in themes, themes installed from files or the Library (Swift's), then older theme packs. */
export const appearanceOptions = (packs, installed = storedInstalled()) => BUILTIN_THEMES
  .concat(installed.filter(theme => !Object.hasOwn(aliases, theme.id)).map(theme => [theme.id, theme.name]))
  .concat(packs.flatMap(pack => pack.themes.map(theme => [importedThemeId(pack, theme), theme.name])));

export function resolveAppearance(value, packs = [], installed = storedInstalled()) {
  const id = Object.hasOwn(aliases, value) ? aliases[value] : value;
  return appearanceOptions(packs, installed).some(([key]) => key === id) ? id : 'system';
}

export function applyAppearance(root, selected, accent, packs, installed = storedInstalled()) {
  const appearance = resolveAppearance(selected, packs, installed);
  root.dataset.appearance = appearance;
  for (const property of Object.values(colorRoles)) root.style.removeProperty(property);
  delete root.dataset.packTone;
  const [, packId, themeId] = appearance.split(':');
  const file = installed.find(item => item.id === appearance);
  const theme = file ? { dark: file.appearance === 'dark', colors: file.colors }
    : packs.find(pack => pack.id === packId)?.themes.find(theme => theme.id === themeId);
  if (theme) {
    const colors = {
      gradientEnd: theme.colors.background,
      sidebar: theme.colors.background,
      onAccent: theme.dark ? '#151419' : '#FFFFFF',
      ...theme.colors,
    };
    root.dataset.packTone = theme.dark ? 'dark' : 'light';
    for (const [role, color] of Object.entries(colors)) root.style.setProperty(colorRoles[role], color);
  }
  root.style.setProperty('--theme-accent', getComputedStyle(root).getPropertyValue('--accent').trim());
  if (accent) root.style.setProperty('--accent', accent);
}
