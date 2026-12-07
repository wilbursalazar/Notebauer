// Version order and feed checking for updates.cjs, kept free of Electron so they can be unit tested.
const DOWNLOAD = 'https://notebauer.com/#download';

/** Compares two versions like 2.1.0 and 2.1.0-prebeta.3 (semver order: a pre-release sorts before its release). */
function compareVersions(a, b) {
  const parse = value => {
    const [main, pre] = String(value).trim().replace(/^v/, '').split('-', 2);
    return { main: main.split('.').map(part => Number(part) || 0), pre: pre ? pre.split('.') : [] };
  };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if ((x.main[i] ?? 0) !== (y.main[i] ?? 0)) return (x.main[i] ?? 0) < (y.main[i] ?? 0) ? -1 : 1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const numeric = /^\d+$/.test(p) && /^\d+$/.test(q);
    return numeric ? (Number(p) < Number(q) ? -1 : 1) : (p < q ? -1 : 1);
  }
  return 0;
}

/** A feed's update for this version, or null (bad feeds are ignored). */
function newerRelease(feed, current) {
  if (!feed || typeof feed.version !== 'string' || !/^v?\d+\.\d+\.\d+(-[\w.]+)?$/.test(feed.version.trim())) return null;
  if (compareVersions(feed.version, current) <= 0) return null;
  const url = typeof feed.url === 'string' && /^https:\/\/(?:[\w-]+\.)*notebauer\.com\//.test(feed.url) ? feed.url : DOWNLOAD;
  return { version: feed.version.trim().replace(/^v/, ''), notes: typeof feed.notes === 'string' ? feed.notes.slice(0, 600) : '', url };
}

module.exports = { compareVersions, newerRelease, DOWNLOAD };
