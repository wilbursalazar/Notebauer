// What you install lives in the vault's visible Notebauer folder: Notebauer/Themes (.notebauer-theme
// files), Notebauer/Add-ons and Notebauer/Snippets. Before 1.0.4 add-ons and snippets were in the hidden
// .notebauer folder and themes in the app's own storage; moveInstalledFolders brings the folders over.
import { NOTEBAUER_FOLDER, THEMES_FOLDER, type FileSystem } from './fs.ts';
import { ADDONS_FOLDER, LEGACY_ADDONS_FOLDER } from './addons.ts';
import { LEGACY_SNIPPETS_FOLDER, SNIPPETS_FOLDER } from './snippets.ts';
import { decodeThemeFile, THEME_EXTENSION, themeFilename, type ThemeFile, type ThemeStore } from './themes.ts';

export { NOTEBAUER_FOLDER, THEMES_FOLDER };

async function ensure(fs: FileSystem, path: string) {
  const parts = path.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const prefix = parts.slice(0, i).join('/');
    if (!(await fs.stat(prefix))) await fs.mkdir(prefix);
  }
}

/** Moves the old hidden add-on and snippet folders into Notebauer/; names already there stay put. */
export async function moveInstalledFolders(fs: FileSystem): Promise<string[]> {
  const left: string[] = [];
  for (const [from, to] of [[LEGACY_ADDONS_FOLDER, ADDONS_FOLDER], [LEGACY_SNIPPETS_FOLDER, SNIPPETS_FOLDER]]) {
    if ((await fs.stat(from))?.kind !== 'directory') continue;
    if (!(await fs.stat(to))) {
      await ensure(fs, NOTEBAUER_FOLDER);
      await fs.rename(from, to);
      continue;
    }
    for (const entry of await fs.list(from)) {
      if (await fs.stat(`${to}/${entry.name}`)) { left.push(`${from}/${entry.name}`); continue; }
      await fs.rename(`${from}/${entry.name}`, `${to}/${entry.name}`);
    }
    if (!(await fs.list(from)).length) await fs.remove(from).catch(() => {});
  }
  return left;
}

/** The vault's Notebauer/Themes folder as a ThemeStore; each theme is "<Name>.notebauer-theme". */
export function vaultThemeStore(fs: FileSystem): ThemeStore & { files(): Promise<Array<{ path: string; file: ThemeFile | null }>> } {
  const files = async () => {
    if ((await fs.stat(THEMES_FOLDER))?.kind !== 'directory') return [];
    const found: Array<{ path: string; file: ThemeFile | null; text: string }> = [];
    for (const entry of await fs.list(THEMES_FOLDER)) {
      if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith(`.${THEME_EXTENSION}`)) continue;
      const path = `${THEMES_FOLDER}/${entry.name}`;
      let text = '';
      try { text = await fs.readText(path); } catch { continue; }
      let file: ThemeFile | null = null;
      try { file = decodeThemeFile(text); } catch { /* listed, not used */ }
      found.push({ path, file, text });
    }
    return found;
  };
  return {
    files,
    list: async () => (await files()).map(entry => entry.text),
    async write(id, text) {
      await ensure(fs, THEMES_FOLDER);
      const file = decodeThemeFile(text);
      for (const entry of await files()) if (entry.file?.id === id) await fs.remove(entry.path);
      let path = `${THEMES_FOLDER}/${themeFilename(file)}`;
      if (await fs.stat(path)) path = `${THEMES_FOLDER}/${id}.${THEME_EXTENSION}`;
      await fs.writeText(path, text);
    },
    async remove(id) {
      for (const entry of await files()) if (entry.file?.id === id) await fs.remove(entry.path);
    },
  };
}
