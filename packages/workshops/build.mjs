import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const digests = {};
for (const id of ['writers-workshop', 'researchers-workshop', 'zotero-highlights']) {
  const out = dir + id + '/main.js';
  await build({
    absWorkingDir: dir, entryPoints: ['src/' + id + '.js'], bundle: true, format: 'iife',
    globalName: 'workshop', outfile: out, platform: 'browser', charset: 'utf8',
    footer: { js: "module.exports.onload = () => { if (!self.registerEditorProvider) throw Error('Update Notebauer to a build with editor provider support.'); self.registerEditorProvider(workshop); };" },
  });
  digests[id] = createHash('sha256').update(await readFile(out)).digest('hex');
}
await writeFile(dir + '../ui/src/desktop/editor-providers.json', JSON.stringify(digests, null, 2) + '\n');
