import { ENABLED_ADDONS_FILE, MAX_ADDON_CODE, addonDigest, ensureAddonsFolder, parseManifest, setAddonEnabled, type AddonManifest } from './addons.ts';
import { CONFIG_FOLDER, type FileSystem } from './fs.ts';

export { addonDigest };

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

/** Read just the two package files, never neighboring settings or nested add-ons. */
export async function readAddonFolder(files: Iterable<{
  webkitRelativePath: string; size: number; arrayBuffer(): Promise<ArrayBuffer>;
}>) {
  const entries = Array.from(files);
  const find = (name: string) => entries.find(file => {
    const parts = file.webkitRelativePath.split('/');
    return parts.length === 2 && parts[1] === name;
  });
  const info = find('manifest.json'), script = find('main.js');
  const folder = info?.webkitRelativePath.split('/')[0];
  if (!info || !script || !folder || script.webkitRelativePath !== folder + '/main.js') {
    throw new Error('Choose one add-on folder containing manifest.json and main.js.');
  }
  if (info.size > 65536 || script.size > MAX_ADDON_CODE) throw new Error('The add-on manifest or script is too large.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const source = decoder.decode(await info.arrayBuffer());
  const manifest = parseManifest(source, folder);
  const code = decoder.decode(await script.arrayBuffer());
  const sha256 = await addonDigest(code);
  const expected = JSON.parse(source).sha256;
  if (expected !== undefined && expected !== sha256) throw new Error('The script does not match the manifest checksum.');
  const [release] = decodeAddonCatalog(JSON.stringify({ format: 1, addons: [{ manifest, sha256 }] }));
  return { release, code };
}

export async function installAddon(fs: FileSystem, release: AddonRelease, code: string, previous: string | null) {
  const { manifest, sha256 } = decodeAddonCatalog(JSON.stringify({ format: 1, addons: [release] }))[0];
  const { id, version } = manifest;
  if (await addonDigest(code) !== sha256) throw new Error('The download does not match the catalog.');
  const folder = (await ensureAddonsFolder(fs)) + '/' + id;
  const info = folder + '/manifest.json', script = folder + '/main.js';
  const metadata = JSON.stringify({ ...manifest, sha256 }, null, 2) + '\n';
  // A running add-on must be switched off first. An "on" entry left behind after its folder was deleted
  // runs nothing and has no switch in Settings: drop it, so the new install arrives switched off.
  if (await fs.stat(ENABLED_ADDONS_FILE)) {
    const enabled = JSON.parse(await fs.readText(ENABLED_ADDONS_FILE));
    const stale = previous === null && !(await fs.stat(folder));
    if (!Array.isArray(enabled) || (enabled.includes(id) && !stale)) throw new Error('Switch off the add-on before installing or updating.');
    if (stale && enabled.includes(id)) await setAddonEnabled(fs, id, false);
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
