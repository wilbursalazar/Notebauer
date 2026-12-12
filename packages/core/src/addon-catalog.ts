import { ENABLED_ADDONS_FILE, MAX_ADDON_CODE, ensureAddonsFolder, parseManifest, type AddonManifest } from './addons.ts';
import { CONFIG_FOLDER, type FileSystem } from './fs.ts';

export interface AddonRelease { manifest: AddonManifest; sha256: string }

export function decodeAddonCatalog(text: string): AddonRelease[] {
  const catalog = JSON.parse(text);
  if (catalog?.format !== 1 || !Array.isArray(catalog.addons) || catalog.addons.length > 500) throw new Error('Invalid add-on catalog.');
  const ids = new Set<string>();
  return catalog.addons.map((item: AddonRelease) => {
    const manifest = parseManifest(JSON.stringify(item?.manifest), item?.manifest?.id);
    if (ids.has(manifest.id) || !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(manifest.version) ||
        typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256)) throw new Error('Invalid add-on release.');
    ids.add(manifest.id);
    return { manifest, sha256: item.sha256 };
  });
}

export function newerAddon(version: string, installed: string) {
  if (!/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(installed)) return false;
  const a = version.split('.').map(Number), b = installed.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

export async function addonDigest(code: string) {
  const bytes = new TextEncoder().encode(code);
  if (!code.trim() || bytes.length > MAX_ADDON_CODE) throw new Error('Invalid add-on code size.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function installAddon(fs: FileSystem, release: AddonRelease, code: string, previous: string | null) {
  const { manifest, sha256 } = decodeAddonCatalog(JSON.stringify({ format: 1, addons: [release] }))[0];
  const { id, version } = manifest;
  if (await addonDigest(code) !== sha256) throw new Error('The download does not match the catalog.');
  const folder = (await ensureAddonsFolder(fs)) + '/' + id;
  const info = folder + '/manifest.json', script = folder + '/main.js';
  const metadata = JSON.stringify({ ...manifest, sha256 }, null, 2) + '\n';
  if (await fs.stat(ENABLED_ADDONS_FILE)) {
    const enabled = JSON.parse(await fs.readText(ENABLED_ADDONS_FILE));
    if (!Array.isArray(enabled) || enabled.includes(id)) throw new Error('Switch off the add-on before installing or updating.');
  }
  if (previous === null) {
    if (await fs.stat(folder)) throw new Error('This add-on folder already exists.');
    const config = await fs.stat(CONFIG_FOLDER);
    if (config && config.kind !== 'directory') throw new Error('Invalid settings folder.');
    if (!config) await fs.mkdir(CONFIG_FOLDER);
    const stage = CONFIG_FOLDER + '/install-' + crypto.randomUUID();
    await fs.mkdir(stage);
    try {
      await fs.writeText(stage + '/manifest.json', metadata, { createOnly: true });
      await fs.writeText(stage + '/main.js', code, { createOnly: true });
      await fs.rename(stage, folder);
    } catch (error) { await fs.remove(stage); throw error; }
    return;
  }
  const oldInfo = await fs.readText(info);
  const current = parseManifest(oldInfo, id);
  if (current.version !== previous || !newerAddon(version, previous)) throw new Error('Refresh the catalog to check the installed version.');
  const oldCode = await fs.readText(script);
  const digest = await addonDigest(oldCode);
  if (oldInfo !== JSON.stringify({ ...current, sha256: digest }, null, 2) + '\n') {
    throw new Error('This add-on was installed manually or edited locally. Its files were left unchanged.');
  }
  await fs.writeText(script, code, { expected: oldCode });
  try { await fs.writeText(info, metadata, { expected: oldInfo }); }
  catch (error) {
    await fs.writeText(script, oldCode, { expected: code });
    throw error;
  }
}
