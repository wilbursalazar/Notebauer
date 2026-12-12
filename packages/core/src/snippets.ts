// CSS snippets in the Obsidian manner: `.css` files in the vault's `Notebauer/Snippets` folder, each
// switched on or off in Settings ▸ Themes; which are on is kept in `.notebauer/appearance.json`
// (`enabledCssSnippets`, Obsidian's key), so the Mac and the iPad share them through the vault.
// A snippet is only CSS: nothing in it runs, and the window's security policy keeps it from loading
// anything outside the app.
import { CONFIG_FOLDER, NOTEBAUER_FOLDER, type FileSystem } from './fs.ts';

export const SNIPPETS_FOLDER = `${NOTEBAUER_FOLDER}/Snippets`;
/** Where snippets were kept before 1.0.4 (hidden in Finder); moved to SNIPPETS_FOLDER when the vault opens. */
export const LEGACY_SNIPPETS_FOLDER = `${CONFIG_FOLDER}/snippets`;
export const APPEARANCE_FILE = `${CONFIG_FOLDER}/appearance.json`;
export const MAX_SNIPPET = 256 * 1024;

export interface Snippet { name: string; css: string; enabled: boolean; problem?: string }

const snippetName = (file: string) => /^[^/\\:]+\.css$/i.test(file) && !file.startsWith('.');

async function readSettings(fs: FileSystem): Promise<Record<string, unknown>> {
  if (!(await fs.stat(APPEARANCE_FILE))) return {};
  try {
    const value = JSON.parse(await fs.readText(APPEARANCE_FILE));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

/** The snippets in the folder, sorted by name, with whether each is on. A missing folder is none. */
export async function listSnippets(fs: FileSystem): Promise<Snippet[]> {
  const info = await fs.stat(SNIPPETS_FOLDER);
  if (info?.kind !== 'directory') return [];
  const settings = await readSettings(fs);
  const enabled = new Set(Array.isArray(settings.enabledCssSnippets) ? settings.enabledCssSnippets.filter(item => typeof item === 'string') : []);
  const snippets: Snippet[] = [];
  for (const entry of await fs.list(SNIPPETS_FOLDER)) {
    if (entry.kind !== 'file' || !snippetName(entry.name)) continue;
    const name = entry.name.replace(/\.css$/i, '');
    const bytes = await fs.readBytes(`${SNIPPETS_FOLDER}/${entry.name}`);
    if (bytes.length > MAX_SNIPPET) { snippets.push({ name, css: '', enabled: false, problem: 'Larger than 256 KB, so it is not used.' }); continue; }
    snippets.push({ name, css: new TextDecoder().decode(bytes), enabled: enabled.has(name) });
  }
  return snippets.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/** Switches one snippet on or off, keeping any other settings in appearance.json. */
export async function setSnippetEnabled(fs: FileSystem, name: string, on: boolean): Promise<string[]> {
  const settings = await readSettings(fs);
  const current = Array.isArray(settings.enabledCssSnippets) ? settings.enabledCssSnippets.filter((item): item is string => typeof item === 'string') : [];
  const next = on ? [...new Set([...current, name])] : current.filter(item => item !== name);
  if (!(await fs.stat(CONFIG_FOLDER))) await fs.mkdir(CONFIG_FOLDER);
  const text = JSON.stringify({ ...settings, enabledCssSnippets: next }, null, 2) + '\n';
  await fs.writeText(APPEARANCE_FILE, text);
  return next;
}

/** Makes the snippets folder if it isn't there (for "Open Snippets Folder"). */
export async function ensureSnippetsFolder(fs: FileSystem): Promise<string> {
  if (!(await fs.stat(NOTEBAUER_FOLDER))) await fs.mkdir(NOTEBAUER_FOLDER);
  if (!(await fs.stat(SNIPPETS_FOLDER))) await fs.mkdir(SNIPPETS_FOLDER);
  return SNIPPETS_FOLDER;
}

/** The CSS the window applies: the enabled snippets in name order, each marked with its name. */
export function snippetStyles(snippets: Snippet[]): Array<{ name: string; css: string }> {
  return snippets.filter(item => item.enabled && !item.problem).map(item => ({ name: item.name, css: item.css }));
}


/** Theme snippets switched off, as "theme/Name" (kept with the other snippet settings, so devices agree). */
export async function disabledThemeSnippets(fs: FileSystem): Promise<string[]> {
  const settings = await readSettings(fs);
  return Array.isArray(settings.disabledThemeSnippets) ? settings.disabledThemeSnippets.filter((item): item is string => typeof item === 'string') : [];
}

export async function setThemeSnippetEnabled(fs: FileSystem, key: string, on: boolean): Promise<string[]> {
  const settings = await readSettings(fs);
  const current = await disabledThemeSnippets(fs);
  const next = on ? current.filter(item => item !== key) : [...new Set([...current, key])];
  if (!(await fs.stat(CONFIG_FOLDER))) await fs.mkdir(CONFIG_FOLDER);
  await fs.writeText(APPEARANCE_FILE, JSON.stringify({ ...settings, disabledThemeSnippets: next }, null, 2) + '\n');
  return next;
}
