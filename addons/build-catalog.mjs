// Run with Node from the project root. Only the requested output directory is written.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addonDigest, decodeAddonCatalog } from '../packages/core/src/addon-catalog.ts';

const output = process.argv[2];
if (!output) throw new Error('Provide a new output directory for the website add-ons.');
const addons = [];
const scripts = new Map();
for (const entry of await readdir(new URL('.', import.meta.url), { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
  const read = file => readFile(new URL('./' + entry.name + '/' + file, import.meta.url), 'utf8');
  const manifest = JSON.parse(await read('manifest.json'));
  if (entry.name !== manifest.id) throw new Error('Folder and manifest ID must match.');
  const code = await read('main.js');
  scripts.set(manifest.id, code);
  addons.push({ manifest, sha256: await addonDigest(code) });
}
const catalog = JSON.stringify({ format: 1, addons }, null, 2) + '\n';
const releases = decodeAddonCatalog(catalog);
await mkdir(output);
for (const { manifest } of releases) {
  const dir = join(output, manifest.id, manifest.version);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'main.js'), scripts.get(manifest.id));
}
await writeFile(join(output, 'catalog.json'), catalog);
console.log('Packaged', releases.length, 'add-ons.');
