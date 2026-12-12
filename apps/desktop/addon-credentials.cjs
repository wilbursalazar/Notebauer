const { createHash, randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');

function readwiseExport(manifest, url) {
  if (manifest.id !== 'readwise' || manifest.permissions?.credential !== 'readwise') return false;
  if (url.origin !== 'https://readwise.io' || url.pathname !== '/api/v2/export/' ||
      [...url.searchParams.keys()].some(key => key !== 'pageCursor')) {
    throw new Error('Readwise access is limited to highlight exports.');
  }
  return true;
}

function readwiseToken(profile, vault, storage, platform = process.platform) {
  const scope = createHash('sha256').update(vault).digest('hex');
  const folder = path.join(profile, 'addon-credentials');
  const file = path.join(folder, 'readwise-' + scope);
  async function check() {
    if (!await storage.isAsyncEncryptionAvailable() ||
        (platform === 'linux' && ['basic_text', 'unknown'].includes(storage.getSelectedStorageBackend()))) {
      throw new Error('Secure storage is unavailable. Unlock your system keyring first.');
    }
  }
  return {
    async save(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9._~-]{1,512}$/.test(token)) throw new Error('Invalid Readwise token.');
      await check();
      const encrypted = await storage.encryptStringAsync(JSON.stringify({ scope, token }));
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const temporary = file + '.' + randomUUID();
      try {
        await writeFile(temporary, encrypted, { mode: 0o600, flag: 'wx' });
        await rename(temporary, file);
      } finally { await rm(temporary, { force: true }); }
    },
    async authorization() {
      await check();
      try {
        const { result } = await storage.decryptStringAsync(await readFile(file));
        const saved = JSON.parse(result);
        if (saved.scope !== scope || !saved.token) throw new Error();
        return 'Token ' + saved.token;
      } catch { throw new Error('Save your Readwise token in Settings → Add-ons first.'); }
    },
    clear: () => rm(file, { force: true }),
  };
}

module.exports = { readwiseExport, readwiseToken };
