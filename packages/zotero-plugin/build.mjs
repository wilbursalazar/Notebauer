// Packs the Zotero plugin (an .xpi is a zip) into the desktop app's .build folder, which ships with it.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const from = fileURLToPath(new URL('.', import.meta.url));
const files = {};
const add = name => { files[name] = [readFileSync(path.join(from, name)), { mtime: new Date(2026, 0, 1) }]; };
for (const name of ['manifest.json', 'bootstrap.js']) add(name);
for (const folder of ['icons', 'locale/en-US']) for (const name of readdirSync(path.join(from, folder)).sort()) if (!name.startsWith('.')) add(`${folder}/${name}`);
const out = path.resolve(process.argv[2] ?? path.join(from, '../../apps/desktop/.build/zotero/Notebauer for Zotero.xpi'));
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
