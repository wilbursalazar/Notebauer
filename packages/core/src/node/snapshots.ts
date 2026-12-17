// Daily vault snapshots (Swift's VaultSnapshots): once a day a compressed copy of the whole vault
// goes to the app's data folder, the newest 30 are kept, and a snapshot can be restored after the
// current vault is set aside beside it. Node implementation for the desktop; zips are standard
// (deflate, UTF-8 names, the vault as the top folder) so the system's tools open them too.
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rename, rm, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { deflateRaw as deflateRawCallback, inflateRaw as inflateRawCallback, crc32 } from 'node:zlib';

const deflateRaw = promisify(deflateRawCallback);
const inflateRaw = promisify(inflateRawCallback);

export interface Snapshot { file: string; name: string; date: string; bytes: number }
export type Outcome = { taken: string } | { notDue: true } | { failed: string };

const pad = (value: number) => String(value).padStart(2, '0');
const day = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const snapshotName = (date: Date) => `Vault ${day(date)}.zip`;
const LIMIT = 0xffffffff;

export class VaultSnapshots {
  readonly root: string;
  readonly base: string;
  readonly keep: number;
  /** `root` should already be resolved (realpath), as Swift resolves symlinks. */
  constructor(root: string, base: string, keep = 30) {
    this.root = path.resolve(root);
    this.base = base;
    this.keep = keep;
  }

  /** This vault's own folder: its name plus a short hash of its path, so two vaults never mix. */
  get folder(): string {
    const digest = createHash('sha256').update(this.root).digest('hex').slice(0, 8);
    return path.join(this.base, `${path.basename(this.root)}-${digest}`);
  }

  /** Snapshots, newest first. */
  async list(): Promise<Snapshot[]> {
    let names: string[];
    try { names = await readdir(this.folder); } catch { return []; }
    const found: Snapshot[] = [];
    for (const name of names) {
      const match = /^Vault (\d{4}-\d{2}-\d{2})\.zip$/.exec(name);
      if (!match) continue;
      const file = path.join(this.folder, name);
      const info = await stat(file).catch(() => null);
      if (info?.isFile()) found.push({ file, name, date: match[1], bytes: info.size });
    }
    return found.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  async isDue(now = new Date()): Promise<boolean> {
    return !(await lstat(path.join(this.folder, snapshotName(now))).then(() => true, () => false));
  }

  /** Takes today's snapshot if there isn't one, then keeps only the newest `keep`. */
  async takeIfDue(now = new Date()): Promise<Outcome> {
    if (!(await this.isDue(now))) return { notDue: true };
    if (!(await stat(this.root).then(info => info.isDirectory(), () => false))) return { failed: 'The vault folder is missing.' };
    try {
      await mkdir(this.folder, { recursive: true });
      const destination = path.join(this.folder, snapshotName(now));
      // Written under a temporary name so a half-written zip is never mistaken for a snapshot.
      const partial = path.join(this.folder, `.partial-${randomUUID()}.zip`);
      try { await zipFolder(this.root, partial); } catch (error) {
        await rm(partial, { force: true });
        return { failed: error instanceof SnapshotError ? error.message : 'Could not compress the vault.' };
      }
      await rename(partial, destination);
      await this.prune();
      return { taken: destination };
    } catch (error) {
      return { failed: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Removes all but the newest `keep` snapshots. */
  async readMarkdown(archive: string, id: string): Promise<string | null> {
    if (!/\.md$/i.test(id) || id.includes('\\') || id.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Choose a Markdown file inside the vault.');
    }
    const entry = path.basename(this.root) + '/' + id;
    const bytes = await readArchive(archive, null, entry);
    return bytes ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : null;
  }

  async prune(): Promise<void> {
    for (const old of (await this.list()).slice(this.keep)) await rm(old.file, { force: true });
  }

  /** Restores a snapshot in place of the vault. The current vault is moved aside first, to
   * "<name> (before restore yyyy-MM-dd HH.mm)" in the same folder, and that path is returned. */
  async restore(snapshotFile: string, now = new Date()): Promise<string> {
    const work = path.join(this.base, `.restore-${randomUUID()}`);
    try {
      await mkdir(work, { recursive: true });
      try { await unzipInto(snapshotFile, work); } catch { throw new SnapshotError('The snapshot could not be unpacked.'); }
      const unpacked = path.join(work, path.basename(this.root));
      if (!(await stat(unpacked).then(info => info.isDirectory(), () => false))) throw new SnapshotError("The snapshot doesn't contain this vault.");
      const stamp = `${day(now)} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
      const aside = await uniquePath(path.dirname(this.root), `${path.basename(this.root)} (before restore ${stamp})`);
      const existed = await lstat(this.root).then(() => true, () => false);
      try {
        if (existed) await rename(this.root, aside);
        try { await rename(unpacked, this.root); } catch (error) {
          // Put the vault back exactly as it was.
          if (existed && await lstat(aside).then(() => true, () => false)) await rename(aside, this.root).catch(() => {});
          throw error;
        }
      } catch (error) {
        throw new SnapshotError(`Restore failed; your vault is unchanged. ${error instanceof Error ? error.message : error}`);
      }
      return aside;
    } catch (error) {
      if (error instanceof SnapshotError) throw error;
      throw new SnapshotError(`Restore failed; your vault is unchanged. ${error instanceof Error ? error.message : error}`);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
}

export class SnapshotError extends Error {}

/** Swift's NotebauerVault.uniqueURL: the name, then "<base> 2.<ext>"… (NSString's path extension). */
async function uniquePath(folder: string, filename: string): Promise<string> {
  const dot = filename.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [filename.slice(0, dot), filename.slice(dot + 1)] : [filename, ''];
  let candidate = path.join(folder, filename);
  for (let counter = 2; await lstat(candidate).then(() => true, () => false); counter++) {
    candidate = path.join(folder, ext ? `${stem} ${counter}.${ext}` : `${stem} ${counter}`);
  }
  return candidate;
}

// ---- zip writing ----

function dosTime(date: Date): [number, number] {
  const year = Math.max(1980, date.getFullYear());
  return [(date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()];
}

interface Written { name: Buffer; crc: number; method: number; compressed: number; size: number; offset: number; time: [number, number]; mode: number; directory: boolean }

/** Zips `folder` with the folder itself as the archive's top level (ditto's --keepParent). */
export async function zipFolder(folder: string, archive: string): Promise<void> {
  const handle = await open(archive, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
  const entries: Written[] = [];
  let offset = 0;
  const write = async (buffer: Buffer) => {
    await handle.write(buffer, 0, buffer.length, offset);
    offset += buffer.length;
    if (offset > LIMIT) throw new SnapshotError('The vault is too large for a snapshot (over 4 GB).');
  };
  const add = async (name: string, data: Buffer | null, info: { mtime: Date; mode: number }) => {
    const nameBytes = Buffer.from(name, 'utf8');
    const directory = data == null;
    const raw = data ?? Buffer.alloc(0);
    const packed = raw.length ? await deflateRaw(raw) : raw;
    const method = packed.length < raw.length ? 8 : 0;
    const body = method === 8 ? packed : raw;
    const entry: Written = { name: nameBytes, crc: raw.length ? crc32(raw) : 0, method, compressed: body.length, size: raw.length,
      offset, time: dosTime(info.mtime), mode: info.mode, directory };
    if (entries.length >= 0xffff) throw new SnapshotError('The vault has too many files for a snapshot.');
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(method, 8); header.writeUInt16LE(entry.time[0], 10); header.writeUInt16LE(entry.time[1], 12);
    header.writeUInt32LE(entry.crc >>> 0, 14); header.writeUInt32LE(entry.compressed, 18); header.writeUInt32LE(entry.size, 22);
    header.writeUInt16LE(nameBytes.length, 26); header.writeUInt16LE(0, 28);
    await write(header); await write(nameBytes); if (body.length) await write(body);
    entries.push(entry);
  };
  try {
    const top = path.basename(folder);
    const walk = async (absolute: string, relative: string) => {
      const info = await stat(absolute);
      await add(`${relative}/`, null, info);
      for (const name of (await readdir(absolute)).sort()) {
        const child = path.join(absolute, name);
        const childInfo = await lstat(child);
        if (childInfo.isSymbolicLink()) continue;
        if (childInfo.isDirectory()) await walk(child, `${relative}/${name}`);
        else if (childInfo.isFile()) {
          if (childInfo.size > LIMIT) throw new SnapshotError('The vault is too large for a snapshot (over 4 GB).');
          const handleIn = await open(child, 'r');
          try { await add(`${relative}/${name}`, await handleIn.readFile(), childInfo); } finally { await handleIn.close(); }
        }
      }
    };
    await walk(folder, top);
    const start = offset;
    for (const entry of entries) {
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE((3 << 8) | 20, 4); central.writeUInt16LE(20, 6);
      central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(entry.method, 10); central.writeUInt16LE(entry.time[0], 12);
      central.writeUInt16LE(entry.time[1], 14); central.writeUInt32LE(entry.crc >>> 0, 16); central.writeUInt32LE(entry.compressed, 20);
      central.writeUInt32LE(entry.size, 24); central.writeUInt16LE(entry.name.length, 28);
      const mode = entry.directory ? (0o040000 | (entry.mode & 0o7777)) : (0o100000 | (entry.mode & 0o7777));
      central.writeUInt32LE(((mode << 16) | (entry.directory ? 0x10 : 0)) >>> 0, 38); central.writeUInt32LE(entry.offset, 42);
      await write(central); await write(entry.name);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(offset - start, 12); end.writeUInt32LE(start, 16);
    await write(end);
  } finally {
    await handle.close();
  }
}

// ---- zip reading ----

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error('The archive is truncated.');
  return buffer;
}

/** Unpacks a zip (this app's or the system's, e.g. ditto's) into `destination`, which must exist.
 * Entries that would land outside it, and macOS resource-fork folders, are skipped. */
export async function unzipInto(archive: string, destination: string): Promise<void> {
  await readArchive(archive, destination);
}

async function readArchive(archive: string, destination: string | null, entry?: string): Promise<Buffer | null> {
  const handle = await open(archive, 'r');
  try {
    const size = (await handle.stat()).size;
    const tail = await readAt(handle, Math.max(0, size - 65_557), Math.min(size, 65_557));
    const at = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (at < 0) throw new Error('Not a zip archive.');
    const count = tail.readUInt16LE(at + 10);
    let cursor = tail.readUInt32LE(at + 16);
    const target = destination === null ? null : await realpath(destination);
    for (let index = 0; index < count; index++) {
      const central = await readAt(handle, cursor, 46);
      if (central.readUInt32LE(0) !== 0x02014b50) throw new Error('The archive is damaged.');
      const method = central.readUInt16LE(10), crc = central.readUInt32LE(16);
      const compressed = central.readUInt32LE(20), length = central.readUInt32LE(24);
      const nameLength = central.readUInt16LE(28), extraLength = central.readUInt16LE(30), commentLength = central.readUInt16LE(32);
      const external = central.readUInt32LE(38), local = central.readUInt32LE(42);
      const name = (await readAt(handle, cursor + 46, nameLength)).toString('utf8');
      cursor += 46 + nameLength + extraLength + commentLength;
      if (target === null) {
        if (name !== entry) continue;
        if (length > 32 * 1024 * 1024 || compressed > 34 * 1024 * 1024) throw new Error('Too large to preview.');
      }
      if (compressed === LIMIT || length === LIMIT || local === LIMIT) throw new Error('Zip64 archives are not supported.');
      const parts = name.split('/').filter(Boolean);
      if (!parts.length || parts[0] === '__MACOSX' || parts.some(part => part === '..' || part === '.') || name.startsWith('/') || name.includes('\\')) continue;
      const output = target === null ? null : path.join(target, ...parts);
      if (output && !output.startsWith(target + path.sep)) continue;
      const mode = external >>> 16;
      if ((mode & 0o170000) === 0o120000) continue; // symbolic links are not restored
      if (name.endsWith('/')) { if (output) await mkdir(output, { recursive: true }); continue; }
      const header = await readAt(handle, local, 30);
      if (header.readUInt32LE(0) !== 0x04034b50) throw new Error('The archive is damaged.');
      const start = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      const body = compressed ? await readAt(handle, start, compressed) : Buffer.alloc(0);
      const data = method === 0 ? body : method === 8 ? await inflateRaw(body, { maxOutputLength: Math.max(1, length) }) : null;
      if (!data) throw new Error('The archive uses an unsupported compression method.');
      if (data.length !== length || ((crc32(data) >>> 0) !== crc && length > 0)) throw new Error('The archive is damaged.');
      if (output === null) return data;
      await mkdir(path.dirname(output), { recursive: true });
      const file = await open(output, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, (mode & 0o777) || 0o644);
      try { await file.writeFile(data); } finally { await file.close(); }
    }
    return null;
  } finally {
    await handle.close();
  }
}
