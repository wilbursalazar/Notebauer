// Themes (the file format and Library checks follow Swift's ThemeCatalog.swift, ThemeFile.swift and
// CommunityLibrary.swift): notebauer's seven built-in families, the shareable `.notebauer-theme` file, retired names, and
// the notebauer Library's catalog and install links. Pure logic: where installed themes are kept is
// the platform's business (see ThemeStore).
import { swiftJSON } from './swift-json.ts';
import { BUILTIN_THEME_SNIPPETS } from './theme-snippets.ts';

export interface ThemeColors {
  background: string; gradientEnd: string; text: string; accent: string; onAccent: string;
  sidebar?: string; heading?: string; symbols?: string; selection?: string;
}
/** CSS that travels with a theme and applies only while it is chosen (on unless switched off in Settings). */
export interface ThemeSnippet { name: string; description?: string; css: string; file?: string }
export interface ThemeFile {
  format: number; id: string; name: string; author: string; description: string;
  version: string; license: string; appearance: 'light' | 'dark' | string; colors: ThemeColors;
  snippets?: ThemeSnippet[];
}
export const MAX_THEME_SNIPPETS = 6;
export const MAX_THEME_SNIPPET_BYTES = 48 * 1024;
export interface Theme { id: string; title: string; dark: boolean; colors: ThemeColors }

export const THEME_EXTENSION = 'notebauer-theme';
export const THEME_FORMAT = 1;
export const THEME_LICENSES = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'MIT'];

const theme = (id: string, title: string, dark: boolean, colors: ThemeColors): Theme => ({ id, title, dark, colors });
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
// Seven families, each light and night, chosen 11 Dec: understated palettes, small touches in their snippets.
export const BUILTIN_LIGHT: Theme[] = [
  theme('notebauer', 'Notebauer', false, { background: '#FAF7EE', gradientEnd: '#F5F1E5', text: '#232320', accent: '#A23A32', onAccent: '#FDFBF5',
    sidebar: '#F1ECDF', heading: '#232320', symbols: '#A39B8B', selection: '#F0DAD3' }),
  theme('matutine', 'Matutine', false, { background: '#F2EFF1', gradientEnd: '#EBE6EC', text: '#2A2630', accent: '#6B4E7A', onAccent: '#F8F6F9',
    sidebar: '#E7E2E8', heading: '#2E2436', symbols: '#9A90A0', selection: '#E2D8E8' }),
  theme('oxford', 'Oxford', false, { background: '#F1F0EB', gradientEnd: '#E6E5DE', text: '#1E2330', accent: '#1B3A6B', onAccent: '#F3F4F7',
    sidebar: '#E5E3DB', heading: '#0F1F3D', symbols: '#8B8E97', selection: '#D4DCEA' }),
  theme('rome', 'Rome', false, { background: '#F3EEE4', gradientEnd: '#ECE2D0', text: '#2E2823', accent: '#3E5C82', onAccent: '#F7F4EE',
    sidebar: '#E9E0CF', heading: '#3B2A20', symbols: '#A3907A', selection: '#D9E1EC' }),
  theme('tokyo', 'Tokyo', false, { background: '#F7F6F3', gradientEnd: '#F1F1F0', text: '#23262D', accent: '#FF315C', onAccent: '#FFFFFF',
    sidebar: '#E9ECF1', heading: '#181B22', symbols: '#97A1B2', selection: '#FFD6DF' }),
  theme('ito', 'Itô', false, { background: '#F4EFE6', gradientEnd: '#EEE8DE', text: '#242321', accent: '#A33129', onAccent: '#FAF7F0',
    sidebar: '#E9E3D8', symbols: '#938C80', selection: '#EAD5CC' }),
  theme('quartz', 'Quartz', false, { background: '#F2F1EF', gradientEnd: '#ECEAE8', text: '#26262A', accent: '#9C5466', onAccent: '#FAF8F8',
    sidebar: '#E8E6E3', heading: '#1F2024', symbols: '#9A9AA2', selection: '#EED9DE' }),
];
export const BUILTIN_DARK: Theme[] = [
  theme('notebauer-night', 'Notebauer Night', true, { background: '#232320', gradientEnd: '#2A2925', text: '#F1E8D5', accent: '#D2675C', onAccent: '#232320',
    sidebar: '#1B1B19', heading: '#F1E8D5', symbols: '#8A857A', selection: '#4A2A26' }),
  theme('vespertine', 'Vespertine', true, { background: '#17151D', gradientEnd: '#1C1922', text: '#E6E0D6', accent: '#C9A46A', onAccent: '#17151D',
    sidebar: '#121017', heading: '#EADBC0', symbols: '#847C92', selection: '#352C42' }),
  theme('oxford-night', 'Oxford Night', true, { background: '#0E1526', gradientEnd: '#16213A', text: '#E2E5EE', accent: '#9DB8E8', onAccent: '#0E1526',
    sidebar: '#0A1020', heading: '#DCC9A0', symbols: '#6E7C99', selection: '#29395C' }),
  theme('rome-night', 'Rome Night', true, { background: '#1B1614', gradientEnd: '#2A1A1B', text: '#EBDFCE', accent: '#E08A68', onAccent: '#1B1614',
    sidebar: '#14100F', heading: '#F1D2B6', symbols: '#8F7D6D', selection: '#4A2D27' }),
  theme('tokyo-night', 'Tokyo Night', true, { background: '#12141A', gradientEnd: '#1B2230', text: '#F3F5F8', accent: '#FF315C', onAccent: '#FFFFFF',
    sidebar: '#0D0F14', heading: '#38D8FF', symbols: '#6F7889', selection: '#3A1F33' }),
  theme('ito-night', 'Itô Night', true, { background: '#181817', gradientEnd: '#20201E', text: '#E8E3D9', accent: '#C15B50', onAccent: '#181817',
    sidebar: '#111110', symbols: '#85817A', selection: '#392623' }),
  theme('quartz-night', 'Quartz Night', true, { background: '#19191B', gradientEnd: '#1E1D20', text: '#E5E3E6', accent: '#D59AA8', onAccent: '#19191B',
    sidebar: '#131315', heading: '#F0E6E9', symbols: '#807D84', selection: '#3B2B31' }),
];
export const BUILTIN_THEMES = [...BUILTIN_LIGHT, ...BUILTIN_DARK];

/** Names a shared theme may not use: the built-ins, retired names that map to them, and "system". */
export const RESERVED_THEME_IDS = new Set([...BUILTIN_THEMES.map(item => item.id),
  'system', 'paper', 'light', 'porcelain', 'dawn', 'cairo', 'vellum', 'pencil', 'fog', 'sage', 'corinth', 'cossack', 'aizome', 'terracotta', 'lapis', 'madder', 'dark', 'umbra', 'midnight', 'inkwell', 'slate', 'graphite', 'ink-gold', 'deep-teal', 'umber-sky', 'harbor', 'charcoal', 'vespers', 'cairo-night', 'lauds', 'andromeda', 'andromeda-night']);

const SUMMARIES: Record<string, string> = {
  'notebauer': 'The press: ivory paper, black ink and a printer’s red',
  'matutine': 'First light: lilac-grey paper, dawn ink, a quiet plum accent',
  'oxford': 'Cool college stone, Oxford-blue ink and links, a faint parchment warmth',
  'rome': 'Travertine and warm marble, ink-blue links, ink the colour of old bronze',
  'tokyo': 'Tokyo by day: clean paper under a charcoal sidebar, crimson signage, violet and cyan neon',
  'ito': 'Washi paper and sumi ink, with a single vermilion seal',
  'quartz': 'Clear stone and graphite ink, with a vein of rose quartz',
  'notebauer-night': 'The press after dark: black ink for the page, cream text and a printer’s red',
  'vespertine': 'Dusk: an indigo evening, parchment text, candle-gold links',
  'oxford-night': 'Oxford blue at midnight, pale stone text, sky-blue links and honey-stone headings',
  'rome-night': 'The Forum after dark: umber stone into wine, lamplit text, terracotta links',
  'tokyo-night': 'Tokyo after dark: night charcoal into navy, crimson signage, cyan headings, violet tags',
  'ito-night': 'Sumi-black paper, warm rice-paper text, a crimson seal',
  'quartz-night': 'Smoky quartz: graphite dark, soft white text, rose links',
};

const RETIRED: Record<string, string> = {
  'paper': 'rome', 'light': 'rome', 'porcelain': 'rome', 'dawn': 'rome', 'cairo': 'rome', 'vellum': 'rome', 'pencil': 'quartz', 'fog': 'quartz', 'sage': 'quartz', 'corinth': 'quartz', 'cossack': 'quartz', 'aizome': 'ito', 'terracotta': 'rome', 'lapis': 'notebauer', 'madder': 'quartz', 'dark': 'notebauer-night', 'umbra': 'notebauer-night', 'midnight': 'notebauer-night', 'inkwell': 'quartz-night', 'slate': 'quartz-night', 'graphite': 'quartz-night', 'ink-gold': 'vespertine', 'deep-teal': 'oxford-night', 'umber-sky': 'rome-night', 'harbor': 'oxford-night', 'charcoal': 'quartz-night', 'vespers': 'vespertine', 'cairo-night': 'rome-night', 'lauds': 'matutine', 'andromeda': 'notebauer', 'andromeda-night': 'notebauer-night',
};

/** The stored choice with retired names mapped forward; unknown (or uninstalled) is "system". */
export function resolveTheme(stored: string, installed: ThemeFile[] = []): string {
  if (Object.hasOwn(RETIRED, stored)) return RETIRED[stored];
  if (BUILTIN_THEMES.some(item => item.id === stored)) return stored;
  return installed.some(item => item.id === stored) ? stored : 'system';
}

/** Built-in and installed themes, light then dark (Swift's ThemeCatalog.light and .dark). */
export function themeCatalog(installed: ThemeFile[] = []) {
  const extra = installed.map(file => theme(file.id, file.name, file.appearance === 'dark', file.colors));
  return { light: [...BUILTIN_LIGHT, ...extra.filter(item => !item.dark)], dark: [...BUILTIN_DARK, ...extra.filter(item => item.dark)] };
}

export function themeSummary(id: string, installed: ThemeFile[] = []): string {
  return SUMMARIES[id] ?? installed.find(item => item.id === id)?.description ?? '';
}

/** Any theme, built-in or installed, as a shareable file . */
export function themeFileFor(stored: string, installed: ThemeFile[] = []): ThemeFile | null {
  const id = resolveTheme(stored, installed);
  const own = installed.find(item => item.id === id);
  if (own) return own;
  const builtIn = BUILTIN_THEMES.find(item => item.id === id);
  if (!builtIn) return null;
  return { format: THEME_FORMAT, id, name: builtIn.title, author: 'notebauer', description: SUMMARIES[id],
    version: '1.0.0', license: 'CC0-1.0', appearance: builtIn.dark ? 'dark' : 'light', colors: { ...builtIn.colors },
    ...(BUILTIN_THEME_SNIPPETS[id] ? { snippets: BUILTIN_THEME_SNIPPETS[id].map(({ name, description, css }) => ({ name, description, css })) } : {}) };
}

export class ThemeFileError extends Error {
  problems: string[];
  constructor(problems: string[]) { super(problems.join('\n')); this.problems = problems; }
}

const KEYS: Array<keyof ThemeFile> = ['format', 'id', 'name', 'author', 'description', 'version', 'license', 'appearance', 'colors'];
const COLOR_KEYS: Array<keyof ThemeColors> = ['background', 'gradientEnd', 'text', 'accent', 'onAccent', 'sidebar', 'heading', 'symbols', 'selection'];
const REQUIRED_COLORS = new Set(['background', 'gradientEnd', 'text', 'accent', 'onAccent']);

/** Reads a theme file's text (Swift's ThemeFile.decode: at most 16 KB, every field of the right kind). */
export function decodeThemeFile(text: string): ThemeFile {
  // Swift's limit is 16 KB; a theme carrying snippets may be larger.
  const size = new TextEncoder().encode(text).length;
  if (size > 16_384 && (size > 320 * 1024 || !text.includes('"snippets"'))) throw new ThemeFileError(['The file is too large to be a theme.']);
  let value: any;
  try { value = JSON.parse(text); } catch { throw new ThemeFileError(["This isn't a notebauer theme file (not valid JSON)."]); }
  const fail = (detail: string) => new ThemeFileError([`This isn't a notebauer theme file (${detail}).`]);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('not valid JSON');
  for (const key of KEYS) {
    if (key === 'format' && value.format === undefined) continue; // Swift's default
    if (!(key in value) || value[key] === null) throw fail(`missing "${key}"`);
  }
  if (value.format !== undefined && !Number.isInteger(value.format)) throw fail('"format" has the wrong kind of value');
  for (const key of KEYS.slice(1, -1)) if (typeof value[key] !== 'string') throw fail(`"${key}" has the wrong kind of value`);
  if (typeof value.colors !== 'object' || Array.isArray(value.colors)) throw fail('"colors" has the wrong kind of value');
  const colors: Record<string, string> = {};
  for (const key of COLOR_KEYS) {
    const color = value.colors[key];
    if (color === undefined || color === null) {
      if (REQUIRED_COLORS.has(key)) throw fail(`missing "${key}"`);
      continue;
    }
    if (typeof color !== 'string') throw fail(`"colors.${key}" has the wrong kind of value`);
    colors[key] = color;
  }
  let snippets: ThemeSnippet[] | undefined;
  if (value.snippets !== undefined && value.snippets !== null) {
    if (!Array.isArray(value.snippets)) throw fail('"snippets" has the wrong kind of value');
    snippets = value.snippets.map((item: any, index: number) => {
      if (!item || typeof item !== 'object' || typeof item.name !== 'string' || typeof item.css !== 'string'
        || (item.description !== undefined && typeof item.description !== 'string')) throw fail(`snippet ${index + 1} needs a "name" and "css"`);
      return { name: item.name, css: item.css, ...(item.description ? { description: item.description } : {}) };
    });
  }
  return { format: value.format ?? THEME_FORMAT, id: value.id, name: value.name, author: value.author, description: value.description,
    version: value.version, license: value.license, appearance: value.appearance, colors: colors as unknown as ThemeColors,
    ...(snippets?.length ? { snippets } : {}) };
}

/** The file as Swift writes it: pretty-printed, sorted keys, slashes unescaped, a final newline. */
export function encodeThemeFile(file: ThemeFile): string {
  return `${swiftJSON(file, '', false)}\n`;
}

/** "Olive Paper.notebauer-theme". */
export function themeFilename(file: ThemeFile): string {
  const cleaned = file.name.split(/[/\\:?*"<>|]/).join(' ').trim();
  return `${cleaned || file.id}.${THEME_EXTENSION}`;
}

export const validThemeId = (id: string) => /^[a-z][a-z0-9-]{1,39}$/.test(id);
export const hexColor = (value: string): number | null => (/^#[0-9A-Fa-f]{6}$/.test(value) ? parseInt(value.slice(1), 16) : null);
export function luminance(hex: number) {
  const channel = (byte: number) => { const v = (byte & 0xff) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(hex >> 16) + 0.7152 * channel(hex >> 8) + 0.0722 * channel(hex);
}
export function contrast(a: number, b: number) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Everything wrong with a theme, in plain words (the Library robot's rules). Empty means it's fine. */
export function themeProblems(file: ThemeFile, reserved: Set<string> = RESERVED_THEME_IDS): string[] {
  const found: string[] = [];
  if (file.format !== THEME_FORMAT) found.push(`Format ${file.format} isn't supported (use ${THEME_FORMAT}).`);
  if (!validThemeId(file.id)) found.push(`The id "${file.id}" must be 2–40 lowercase letters, digits or dashes, starting with a letter.`);
  else if (reserved.has(file.id)) found.push(`The id "${file.id}" belongs to a built-in theme; choose another.`);
  const name = file.name.trim();
  if (!name || [...name].length > 40) found.push('The name must be 1–40 characters.');
  if (!file.author.trim() || [...file.author].length > 60) found.push('The author must be 1–60 characters.');
  if ([...file.description].length > 200) found.push('The description must be at most 200 characters.');
  if (!/^\d+\.\d+(\.\d+)?$/.test(file.version)) found.push('The version must look like 1.0 or 1.0.0.');
  if (!THEME_LICENSES.includes(file.license)) found.push(`The licence must be one of ${THEME_LICENSES.join(', ')}.`);
  if (file.appearance !== 'light' && file.appearance !== 'dark') found.push('Appearance must be "light" or "dark".');
  for (const key of COLOR_KEYS) {
    const value = file.colors[key];
    if (value !== undefined && hexColor(value) === null) found.push(`${key} "${value}" must be a colour like #2F80ED.`);
  }
  const snippets = file.snippets ?? [];
  if (snippets.length > MAX_THEME_SNIPPETS) found.push(`A theme can carry at most ${MAX_THEME_SNIPPETS} snippets.`);
  const names = new Set<string>();
  for (const snippet of snippets) {
    const name = snippet.name.trim();
    if (!name || [...name].length > 40) found.push('Each snippet needs a name of 1–40 characters.');
    else if (names.has(name.toLowerCase())) found.push(`Two snippets are called "${name}".`);
    names.add(name.toLowerCase());
    if (new TextEncoder().encode(snippet.css).length > MAX_THEME_SNIPPET_BYTES) found.push(`The snippet "${name}" is larger than 48 KB.`);
    if (/@import|url\(\s*['"]?\s*(https?:|\/\/)/i.test(snippet.css)) found.push(`The snippet "${name}" loads something from the web; snippets must be self-contained.`);
    if ([...(snippet.description ?? '')].length > 200) found.push(`The description of "${name}" must be at most 200 characters.`);
  }
  const [background, text, accent, onAccent] = [file.colors.background, file.colors.text, file.colors.accent, file.colors.onAccent].map(hexColor);
  if (background === null || text === null || accent === null || onAccent === null) return found;
  const one = (value: number) => (Math.round(value * 10) / 10).toFixed(1);
  if (contrast(text, background) < 4.5) found.push(`Text is too faint on the background (contrast ${one(contrast(text, background))}, needs 4.5).`);
  if (contrast(accent, background) < 3) found.push(`The accent is too faint on the background (contrast ${one(contrast(accent, background))}, needs 3).`);
  if (contrast(onAccent, accent) < 3) found.push(`onAccent is too faint on the accent (contrast ${one(contrast(onAccent, accent))}, needs 3).`);
  const heading = file.colors.heading ? hexColor(file.colors.heading) : null;
  if (heading !== null && contrast(heading, background) < 4.5) found.push('Headings are too faint on the background (needs contrast 4.5).');
  const light = luminance(background);
  if (file.appearance === 'light' && (background === 0xffffff || light < 0.4)) found.push("A light theme's background must be light, and not pure white.");
  if (file.appearance === 'dark' && light > 0.2) found.push("A dark theme's background must be dark.");
  return found;
}

/** Checks a theme file's text for installing (Swift's InstalledThemes.install, before writing). */
export function checkedThemeFile(text: string): ThemeFile {
  const file = decodeThemeFile(text);
  const problems = themeProblems(file);
  if (problems.length) throw new ThemeFileError(problems);
  return file;
}

/**
 * Installed themes, kept by the platform (Swift: Application Support/<app>/Themes/<id>.notebauer-theme).
 * The desktop keeps the same files in its user data folder; mobile keeps them in app storage.
 */
export interface ThemeStore {
  list(): Promise<string[]>; // file texts
  write(id: string, text: string): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Every valid installed theme, sorted by name, one per id (Swift's InstalledThemes.all). */
export async function installedThemes(store: ThemeStore): Promise<ThemeFile[]> {
  const themes: ThemeFile[] = [];
  for (const text of await store.list()) {
    try { const file = decodeThemeFile(text); if (!themeProblems(file).length) themes.push(file); } catch { /* skipped, as Swift does */ }
  }
  themes.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const seen = new Set<string>();
  return themes.filter(item => !seen.has(item.id) && seen.add(item.id));
}

export async function installTheme(store: ThemeStore, text: string): Promise<ThemeFile> {
  const file = checkedThemeFile(text);
  await store.write(file.id, encodeThemeFile(file));
  return file;
}

// ---- the notebauer Library (CommunityLibrary.swift) ----

export const LIBRARY_REPOSITORY = 'wilbursalazar/notebauer-library';
export const LIBRARY_BASE = `https://raw.githubusercontent.com/${LIBRARY_REPOSITORY}/main/`;
export const LIBRARY_CATALOG = `${LIBRARY_BASE}catalog.json`;
export const LIBRARY_WEBSITE = 'https://notebauer.com/library.html';

export interface LibraryCatalog {
  format: number; updated?: string;
  themes: Array<{ theme: ThemeFile; file: string; builtIn: boolean }>;
  addons: Array<{ id: string; name: string; summary: string; details?: string; status: string; minimumVersion?: string }>;
  decks: Array<{ id: string; name: string; author: string; description: string; license: string; cards: number; folder: string }>;
}

export function decodeCatalog(text: string): LibraryCatalog {
  const value = JSON.parse(text);
  if (!Number.isInteger(value?.format) || !Array.isArray(value.themes) || !Array.isArray(value.addons) || !Array.isArray(value.decks)) {
    throw new Error("The library's catalog couldn't be read.");
  }
  const themes = value.themes.map((entry: any) => {
    if (typeof entry?.file !== 'string' || typeof entry.builtIn !== 'boolean') throw new Error("The library's catalog couldn't be read.");
    return { theme: decodeThemeFile(JSON.stringify(entry.theme)), file: entry.file, builtIn: entry.builtIn };
  });
  const addons = value.addons.map((entry: any) => {
    if (!['id', 'name', 'summary', 'status'].every(key => typeof entry?.[key] === 'string')) throw new Error("The library's catalog couldn't be read.");
    return { id: entry.id, name: entry.name, summary: entry.summary, details: entry.details, status: entry.status, minimumVersion: entry.minimumVersion };
  });
  const decks = value.decks.map((entry: any) => {
    if (!['id', 'name', 'author', 'description', 'license', 'folder'].every(key => typeof entry?.[key] === 'string') || !Number.isInteger(entry.cards)) {
      throw new Error("The library's catalog couldn't be read.");
    }
    return { id: entry.id, name: entry.name, author: entry.author, description: entry.description, license: entry.license, cards: entry.cards, folder: entry.folder };
  });
  return { format: value.format, updated: value.updated, themes, addons, decks };
}

/** Only files inside the library may be fetched: no other hosts, no "..". */
export function libraryFileURL(path: string): string | null {
  const parts = path.split('/');
  if (!path || path.startsWith('/') || parts.some(part => !part || part === '.' || part === '..') || !/^[A-Za-z0-9._/-]+$/.test(path)) return null;
  return LIBRARY_BASE + path;
}

export type LibraryRequest = { kind: 'theme' | 'addon' | 'deck'; id: string };

/** What an Install button on the website asks for: notebauer://install?theme=olive-paper (one thing). */
export function libraryRequest(link: string): LibraryRequest | null {
  let url: URL;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol.toLowerCase() !== 'notebauer:' || url.host.toLowerCase() !== 'install') return null;
  const items = [...url.searchParams.entries()];
  if (items.length !== 1) return null;
  const [name, id] = items[0];
  if (!validThemeId(id) || !['theme', 'addon', 'deck'].includes(name)) return null;
  return { kind: name as LibraryRequest['kind'], id };
}

/** A downloaded library theme, checked again here and matched to its listing. */
export function checkedLibraryTheme(entry: { theme: ThemeFile }, text: string): ThemeFile {
  const file = decodeThemeFile(text);
  if (file.id !== entry.theme.id) throw new Error("The downloaded file doesn't match the library's listing.");
  return checkedThemeFile(text);
}

/** Every snippet that comes with a theme (built-in, then installed), keyed "theme/Name" for switching off. */
export function themeSnippets(installed: ThemeFile[] = []) {
  const entries: Array<{ key: string; theme: string; themeName: string; name: string; description: string; css: string; builtIn: boolean }> = [];
  for (const builtIn of BUILTIN_THEMES) for (const snippet of BUILTIN_THEME_SNIPPETS[builtIn.id] ?? [])
    entries.push({ key: `${builtIn.id}/${snippet.name}`, theme: builtIn.id, themeName: builtIn.title, name: snippet.name, description: snippet.description ?? '', css: snippet.css, builtIn: true });
  for (const file of installed) for (const snippet of file.snippets ?? [])
    entries.push({ key: `${file.id}/${snippet.name}`, theme: file.id, themeName: file.name, name: snippet.name, description: snippet.description ?? '',
      // An installed theme's CSS is kept to its own theme, whatever its selectors say.
      css: `@scope (:root[data-appearance="${file.id}"]) {\n${snippet.css}\n}`, builtIn: false });
  return entries;
}

/** The theme snippets to apply: all of them except those switched off (each only matches its own theme). */
export function themeSnippetStyles(installed: ThemeFile[], disabled: string[]): Array<{ name: string; css: string }> {
  const off = new Set(disabled);
  return themeSnippets(installed).filter(entry => !off.has(entry.key)).map(entry => ({ name: `theme:${entry.key}`, css: entry.css }));
}
