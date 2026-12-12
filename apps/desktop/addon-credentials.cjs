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

function instapaperList(manifest, url) {
  if (manifest.id !== 'instapaper' || manifest.permissions?.credential !== 'instapaper') return false;
  if (url.origin !== 'https://www.instapaper.com' || url.pathname !== '/api/2/bookmarks' ||
      !/^\?since=[1-9]\d{0,10}&limit=25&offset=\d{1,10}$/.test(url.search)) {
    throw new Error('Instapaper access is limited to bookmark sync.');
  }
  return true;
}

function notionPage(manifest, url) {
  if (manifest.id !== 'notion-excel' || manifest.permissions?.credential !== 'notion') return false;
  if (url.origin !== 'https://api.notion.com' || url.search ||
      !/^\/v1\/pages\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/markdown$/.test(url.pathname)) {
    throw new Error('Notion access is limited to reading a page as Markdown.');
  }
  return true;
}

function addonToken(profile, vault, storage, service, platform = process.platform) {
  if (!['readwise', 'instapaper', 'notion-excel'].includes(service)) throw new Error('Unknown credential service.');
  const name = { readwise: 'Readwise', instapaper: 'Instapaper', 'notion-excel': 'Notion' }[service];
  const scope = createHash('sha256').update(service === 'readwise' ? vault : service + '\0' + vault).digest('hex');
  const folder = path.join(profile, 'addon-credentials');
  const file = path.join(folder, service + '-' + scope);
  async function check() {
    if (!await storage.isAsyncEncryptionAvailable() ||
        (platform === 'linux' && ['basic_text', 'unknown'].includes(storage.getSelectedStorageBackend()))) {
      throw new Error('Secure storage is unavailable. Unlock your system keyring first.');
    }
  }
  return {
    async save(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/-]{1,512}={0,2}$/.test(token)) throw new Error('Invalid ' + name + ' token.');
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
        return (service === 'readwise' ? 'Token ' : 'Bearer ') + saved.token;
      } catch { throw new Error('Save your ' + name + ' token in Settings → Add-ons first.'); }
    },
    clear: () => rm(file, { force: true }),
  };
}

module.exports = { readwiseExport, instapaperList, notionPage, addonToken };
