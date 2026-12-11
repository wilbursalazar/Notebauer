// Ported from Swift's Tests/ThemeLibrary/main.swift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_THEMES, checkedLibraryTheme, decodeCatalog, decodeThemeFile, encodeThemeFile, installedThemes, installTheme, libraryFileURL,
  libraryRequest, resolveTheme, themeCatalog, themeFileFor, themeFilename, themeProblems, themeSummary, type ThemeStore,
} from './themes.ts';

const olive = `{ "format": 1, "id": "olive-paper", "name": "Olive Paper", "author": "Someone", "description": "Warm paper, olive links",
  "version": "1.0.0", "license": "CC-BY-4.0", "appearance": "light",
  "colors": { "background": "#F3F0E6", "gradientEnd": "#ECE7DA", "text": "#2E2D22", "accent": "#5F6A1E", "onAccent": "#F7F5EE" } }`;

function memoryStore(): ThemeStore & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return { files, list: async () => [...files.values()], write: async (id, text) => { files.set(id, text); }, remove: async id => { files.delete(id); } };
}

test('every built-in theme exports to the shared format and passes the Library rules', () => {
  for (const theme of BUILTIN_THEMES) {
    const file = themeFileFor(theme.id)!;
    assert.deepEqual(themeProblems(file, new Set()), [], theme.title);
    assert.deepEqual(file.colors, theme.colors, `${theme.title} changes when written as a file`);
    assert.deepEqual(decodeThemeFile(encodeThemeFile(file)), file, `${theme.title} round trip`);
  }
  assert.equal(themeFileFor('inkwell')!.id, 'slate');
  assert.equal(themeFileFor('midnight')!.colors.background, '#0A0A0E');
  // Swift's encoder: sorted keys, " : ", two spaces, slashes as they are, a final newline.
  assert.equal(encodeThemeFile(themeFileFor('pencil')!), `{
  "appearance" : "light",
  "author" : "notebauer",
  "colors" : {
    "accent" : "#963D60",
    "background" : "#F1F0ED",
    "gradientEnd" : "#E7E5E0",
    "onAccent" : "#FAF7F8",
    "text" : "#343238"
  },
  "description" : "Neutral paper, dark ink and a muted berry accent",
  "format" : 1,
  "id" : "pencil",
  "license" : "CC0-1.0",
  "name" : "Pencil",
  "version" : "1.0.0"
}
`);
  assert.equal(themeFilename(themeFileFor('inkwell')!), 'Slate.notebauer-theme');
});

test('problems are found and explained', () => {
  const parsed = decodeThemeFile(olive);
  assert.deepEqual(themeProblems(parsed), []);
  const bad = { ...parsed, id: 'Bad ID', license: 'All rights reserved', version: 'one', colors: { ...parsed.colors, text: '#ECE7DA', accent: 'red' } };
  const problems = themeProblems(bad);
  for (const word of ['id', 'accent', 'licence', 'version']) assert.ok(problems.some(line => line.includes(word)), word);
  assert.ok(themeProblems({ ...parsed, colors: { ...parsed.colors, text: '#C8C4B8' } }).some(line => line.includes('Text is too faint')));
  assert.ok(themeProblems({ ...parsed, colors: { ...parsed.colors, background: '#FFFFFF' } }).some(line => line.includes('pure white')));
  assert.notDeepEqual(themeProblems({ ...parsed, appearance: 'dark' }), []);
  assert.ok(themeProblems({ ...parsed, id: 'midnight' }).some(line => line.includes('built-in')));
  assert.throws(() => decodeThemeFile('{}'));
  assert.throws(() => decodeThemeFile(' '.repeat(20_000)));
});

test('installing makes it a real theme everywhere; removing takes it away', async () => {
  const store = memoryStore();
  assert.equal(resolveTheme('olive-paper', await installedThemes(store)), 'system');
  assert.equal((await installTheme(store, olive)).id, 'olive-paper');
  const installed = await installedThemes(store);
  assert.equal(resolveTheme('olive-paper', installed), 'olive-paper');
  assert.equal(themeFileFor('olive-paper', installed)!.colors.accent, '#5F6A1E');
  assert.ok(themeCatalog(installed).light.some(item => item.id === 'olive-paper'));
  assert.ok(!themeCatalog(installed).dark.some(item => item.id === 'olive-paper'));
  assert.equal(themeSummary('olive-paper', installed), 'Warm paper, olive links');
  assert.equal(resolveTheme('midnight', installed), 'midnight');
  assert.equal(resolveTheme('dark', installed), 'midnight');
  await assert.rejects(installTheme(store, encodeThemeFile({ ...decodeThemeFile(olive), id: 'midnight' })));
  await store.remove('olive-paper');
  assert.equal(resolveTheme('olive-paper', await installedThemes(store)), 'system');
});

test('the Library catalog and its links', () => {
  const catalog = decodeCatalog(`{ "format": 1, "updated": "2026-11-28",
    "themes": [ { "theme": ${olive}, "file": "themes/olive-paper.notebauer-theme", "builtIn": false } ],
    "addons": [ { "id": "study", "name": "Study", "summary": "Spaced repetition", "status": "in-development" } ],
    "decks": [] }`);
  assert.equal(catalog.themes[0].theme.id, 'olive-paper');
  assert.equal(catalog.addons[0].status === 'available', false);
  assert.equal(libraryFileURL('themes/olive-paper.notebauer-theme'), 'https://raw.githubusercontent.com/wilbursalazar/notebauer-library/main/themes/olive-paper.notebauer-theme');
  for (const path of ['../secret', 'themes/../../x', '/etc/passwd', 'https://evil.example/x', 'themes//x', 'a b', '']) assert.equal(libraryFileURL(path), null, path);
  assert.deepEqual(libraryRequest('notebauer://install?theme=olive-paper'), { kind: 'theme', id: 'olive-paper' });
  assert.deepEqual(libraryRequest('notebauer://install?addon=study'), { kind: 'addon', id: 'study' });
  assert.deepEqual(libraryRequest('notebauer://install?deck=latin-verbs'), { kind: 'deck', id: 'latin-verbs' });
  assert.equal(libraryRequest('notebauer://install?theme=../x'), null);
  assert.equal(libraryRequest('notebauer://install?theme=a&addon=b'), null);
  assert.equal(libraryRequest('https://install?theme=x'), null);
  assert.throws(() => checkedLibraryTheme(catalog.themes[0], olive.replace('olive-paper', 'other-paper')));
  assert.equal(checkedLibraryTheme(catalog.themes[0], olive).id, 'olive-paper');
});

// Swift's ThemeCatalog.swift is the reference for the five themes they share (Paper was retired for Rome on 11 Dec). Skipped where the Swift repo isn't checked out.
const SWIFT_CATALOG = `${process.env.HOME}/Developer/Kaster/Sources/Core/ThemeCatalog.swift`;
test('the five built-in themes shared with Swift have exactly its colours', { skip: !(await import('node:fs')).existsSync(SWIFT_CATALOG) && 'no Swift checkout' }, async () => {
  const swift = (await import('node:fs')).readFileSync(SWIFT_CATALOG, 'utf8');
  const shared = BUILTIN_THEMES.filter(theme => ['pencil', 'fog', 'midnight', 'inkwell', 'harbor'].includes(theme.id));
  assert.equal(shared.length, 5);
  for (const theme of shared) {
    const block = new RegExp(`Theme\\(id: "${theme.id}"[\\s\\S]*?\\)\\),`).exec(swift)?.[0];
    assert.ok(block, `${theme.id} is in Swift's catalog`);
    const swiftColours = Object.fromEntries([...block.matchAll(/(\w+): 0x([0-9A-Fa-f]{6})/g)].map(([, key, hex]) => [key, `#${hex.toUpperCase()}`]));
    const ours = Object.fromEntries(Object.entries((theme as any).colors ?? {}).filter(([, v]) => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v as string))
      .map(([key, v]) => [key, (v as string).toUpperCase()]));
    assert.deepEqual(ours, swiftColours, theme.id);
    assert.equal(/dark: true/.test(block), (theme as any).dark ?? (theme as any).colors?.dark, `${theme.id} light/dark`);
  }
});

test('the 11 Dec themes: Rome replaces Paper, and every built-in is in the CSS and the Settings list', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../../ui/src/shared/styles.css', import.meta.url), 'utf8');
  const menu = fs.readFileSync(new URL('../../ui/src/desktop/appearance.js', import.meta.url), 'utf8');
  for (const id of ['rome', 'rome-night', 'cairo', 'cairo-night', 'oxford', 'oxford-night', 'tokyo-night']) assert.ok(BUILTIN_THEMES.some(t => t.id === id), id);
  assert.ok(!BUILTIN_THEMES.some(t => t.id === 'paper'));
  assert.equal(resolveTheme('paper'), 'rome');
  assert.equal(resolveTheme('light'), 'rome');
  for (const t of BUILTIN_THEMES) {
    const rule = new RegExp(`:root\\[data-appearance="${t.id}"\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    if (!['pencil', 'midnight'].includes(t.id)) assert.match(rule, new RegExp(`--paper: ${t.colors.background.toLowerCase()};`), `${t.id} CSS background`);
    assert.match(rule, new RegExp(`--accent: ${t.colors.accent.toLowerCase()};`), `${t.id} CSS accent`);
    assert.ok(menu.includes(`['${t.id}', '${t.title}']`), `${t.id} in Settings`);
    if (t.dark) assert.ok(css.includes(`[data-appearance="${t.id}"], [data-`) || css.includes(`[data-appearance="${t.id}"],`), `${t.id} uses dark controls`);
  }
});
