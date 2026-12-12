import { addonDigest, decodeAddonCatalog } from '@notebauer/core/addon-catalog.ts';

// Only ship the mobile integrations. Load their scripts as text, never as app code.
const files = import.meta.glob('../../../../addons/{instapaper,notion-excel,open-library,readwise,wikipedia}/{manifest.json,main.js}', {
  query: '?raw', import: 'default', eager: true,
});

export async function bundledAddons() {
  const releases = [];
  const scripts = new Map();
  for (const [path, source] of Object.entries(files)) {
    if (!path.endsWith('/manifest.json')) continue;
    const manifest = JSON.parse(source);
    if (path.split('/').at(-2) !== manifest.id) throw new Error('Invalid bundled add-on ID.');
    const code = files[path.replace(/manifest\.json$/, 'main.js')];
    scripts.set(manifest.id, code);
    releases.push({ manifest, sha256: await addonDigest(code) });
  }
  return decodeAddonCatalog(JSON.stringify({ format: 1, addons: releases }))
    .map(release => ({ release, localCode: scripts.get(release.manifest.id) }));
}
