// FileSystem over Node, used by Electron's main process and by tests. Every path is confined to
// the vault root: no traversal, no hidden parts, and symlinks that leave the root are refused.
import { constants } from 'node:fs';
import { chmod, link, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { checkPath, ConflictError, ExistsError, visible, type Entry, type FileSystem, type FileText, type Stat, type TreeEntry } from '../fs.ts';

let counter = 0;

/** Some disks record a change only to the nearest second or two, so a file changed this lately is read again next time. */
const SETTLED = 3000;

export async function nodeFileSystem(folder: string, trash?: (absolute: string) => Promise<void>): Promise<FileSystem> {
  const root = await realpath(folder);
  if (!(await stat(root)).isDirectory()) throw new Error('Choose a folder.');
  const resolve = (relative: string, allowRoot = false) => {
    if (allowRoot && relative === '') return root;
    checkPath(relative, 'Invalid vault path.');
    return path.join(root, ...relative.split('/'));
  };
  const inside = async (absolute: string) => {
    const real = await realpath(absolute).catch(() => null);
    if (real && real !== root && !real.startsWith(root + path.sep)) throw new Error('Invalid vault path.');
  };
  const kind = (entry: { isFile(): boolean; isDirectory(): boolean }): Entry['kind'] =>
    entry.isFile() ? 'file' : entry.isDirectory() ? 'directory' : 'other';

  async function atomicWrite(target: string, data: string | Uint8Array, expected?: string, createOnly = false) {
    await inside(path.dirname(target));
    if (createOnly) {
      // Written beside the target and hard-linked into place, so no one ever sees a half-written
      // card and an existing file is never replaced; disks without hard links write in place.
      const staged = path.join(path.dirname(target), `.notebauer-${process.pid}-${counter++}.tmp`);
      let linked = false;
      try {
        const stagedHandle = await open(staged, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
        try {
          await stagedHandle.writeFile(data);
          await stagedHandle.sync();
        } finally { await stagedHandle.close(); }
        await link(staged, target);
        linked = true;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'EEXIST') throw new ExistsError(`${path.basename(target)} already exists.`);
        if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK'].includes(code ?? '')) throw error;
      } finally {
        await unlink(staged).catch(() => {});
      }
      if (linked) return;
      let handle;
      try {
        handle = await open(target, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new ExistsError(`${path.basename(target)} already exists.`);
        throw error;
      }
      try {
        await handle.writeFile(data);
        await handle.sync();
        await handle.close();
      } catch (error) {
        await handle.close().catch(() => {});
        await unlink(target).catch(() => {});
        throw error;
      }
      return;
    }
    const temporary = path.join(path.dirname(target), `.notebauer-${process.pid}-${counter++}.tmp`);
    const handle = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
    try {
      try {
        const existing = await stat(target);
        await chmod(temporary, existing.mode & 0o7777);
      } catch { /* new file */ }
      await handle.writeFile(data);
      await handle.sync();
      await handle.close();
      if (expected !== undefined && (await readFile(target, 'utf8')) !== expected) {
        throw new ConflictError('This card changed on disk. Copy your edits before reopening it.');
      }
      await rename(temporary, target);
    } catch (error) {
      await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  return {
    name: path.basename(root),
    location: root,
    async list(relative) {
      const absolute = resolve(relative, true);
      await inside(absolute);
      return (await readdir(absolute, { withFileTypes: true })).map(entry => ({ name: entry.name, kind: kind(entry) }));
    },
    async stat(relative): Promise<Stat | null> {
      try {
        const info = await lstat(resolve(relative, true));
        return { kind: kind(info), size: info.size, modifiedAt: info.mtimeMs, createdAt: info.birthtimeMs || null, identity: `${info.dev}:${info.ino}` };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    async readText(relative) {
      const absolute = resolve(relative);
      if (!(await lstat(absolute)).isFile()) throw new Error('Invalid vault path.');
      await inside(absolute);
      return readFile(absolute, 'utf8');
    },
    async readBytes(relative) {
      const absolute = resolve(relative);
      await inside(absolute);
      return new Uint8Array(await readFile(absolute));
    },
    async tree() {
      const found: TreeEntry[] = [];
      const scan = async (folder: string): Promise<void> => {
        await Promise.all((await readdir(resolve(folder, true), { withFileTypes: true })).map(async entry => {
          if (!visible(entry.name)) return;
          const id = folder ? `${folder}/${entry.name}` : entry.name, what = kind(entry);
          if (what === 'directory') {
            // One that can't be read is still shown; one deleted meanwhile isn't.
            try { await scan(id); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; }
            found.push({ path: id, kind: what, size: 0, modifiedAt: null });
          } else if (what === 'file') {
            const info = await lstat(resolve(id)).catch(() => null);
            if (info?.isFile()) found.push({ path: id, kind: what, size: info.size, modifiedAt: info.mtimeMs });
          }
        }));
      };
      await scan('');
      return found;
    },
    readTexts: paths => Promise.all(paths.map(async (relative): Promise<FileText | null> => {
      try {
        const absolute = resolve(relative), info = await lstat(absolute);
        if (!info.isFile()) return null;
        await inside(absolute);
        const text = await readFile(absolute, 'utf8');
        return Date.now() - info.mtimeMs < SETTLED ? { text, stale: true } : { text };
      } catch { return null; }
    })),
    writeText: (relative, text, options) => atomicWrite(resolve(relative), text, options?.expected, options?.createOnly),
    writeBytes: (relative, data, options) => atomicWrite(resolve(relative), data, undefined, options?.createOnly),
    async mkdir(relative) { await mkdir(resolve(relative), { recursive: true }); },
    async rename(from, to) {
      const source = resolve(from), target = resolve(to);
      await inside(source); await inside(path.dirname(target));
      await rename(source, target);
    },
    async remove(relative) { await rm(resolve(relative), { recursive: true }); },
    async trash(relative) {
      const absolute = resolve(relative);
      await inside(absolute);
      if (!trash) throw new Error('Trash is not available.');
      await trash(absolute);
    },
  };
}

/**
 * Moves files dropped from outside the vault to the vault paths `planImport` chose (VaultImport).
 * Targets are confined to the vault and never replace anything; across disks a file or folder is
 * copied and then removed, as FileManager.moveItem does for Swift. A failed copy leaves nothing
 * half-copied in the vault. Stops at the first failure; what moved stays moved.
 * `move` is only for tests (to simulate another disk).
 */
export async function moveIntoVault(folder: string, moves: { from: string; to: string }[],
  move: (from: string, to: string) => Promise<void> = rename): Promise<void> {
  const root = await realpath(folder);
  for (const { from, to } of moves) {
    checkPath(to, 'Invalid vault path.');
    const target = path.join(root, ...to.split('/'));
    const parent = path.dirname(target);
    await mkdir(parent, { recursive: true });
    const realParent = await realpath(parent);
    if (realParent !== root && !realParent.startsWith(root + path.sep)) throw new Error('Invalid vault path.');
    if (await lstat(target).then(() => true, () => false)) throw new ExistsError(`${path.basename(target)} already exists.`);
    const source = await lstat(from);
    try {
      await move(from, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
      const { copyFile, cp } = await import('node:fs/promises');
      if (source.isFile()) {
        await copyFile(from, target, constants.COPYFILE_EXCL);
        await unlink(from);
      } else if (source.isDirectory()) {
        try {
          await cp(from, target, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true, preserveTimestamps: true });
        } catch (copyError) {
          await rm(target, { recursive: true, force: true });
          throw copyError;
        }
        await rm(from, { recursive: true });
      } else {
        throw new Error(`${path.basename(from)} can't be moved into the vault.`);
      }
    }
  }
}

/**
 * Copies PDFs chosen in Add PDFs into Attachments ("name 2.pdf"… when taken), as reader.rs's
 * copy_selected does. PDFs already in the vault are not copied; their vault paths come last.
 * A failure removes the copies made so far.
 */
export async function copyPdfsIntoVault(folder: string, paths: string[], destination?: string): Promise<string[]> {
  const root = await realpath(folder);
  const directory = destination === undefined ? 'Attachments' : checkPath(destination, 'Invalid import folder.');
  const attachments = path.join(root, directory);
  const { copyFile } = await import('node:fs/promises');
  const added: string[] = [];
  const existing: string[] = [];
  try {
    for (const chosen of paths) {
      const source = await realpath(chosen);
      const name = path.basename(source);
      if (!name || name.startsWith('.') || /[\\:]/.test(name) || !/\.(pdf|epub|png|jpe?g|gif|webp|svg)$/i.test(name)) continue;
      if (source.startsWith(root + path.sep)) {
        const id = path.relative(root, source).split(path.sep).join('/');
        checkPath(id, 'Invalid vault PDF path.');
        if (!(await stat(source)).isFile()) throw new Error('Invalid vault PDF path.');
        existing.push(id);
        continue;
      }
      if (destination === undefined) await mkdir(attachments, { recursive: true });
      if ((await realpath(attachments)) !== attachments) throw new Error('Choose a folder inside the vault.');
      if (!(await stat(source)).isFile()) throw new Error('Choose a regular PDF file.');
      const dot = name.lastIndexOf('.');
      for (let number = 1; ; number++) {
        const target = number === 1 ? name : `${name.slice(0, dot)} ${number}${name.slice(dot)}`;
        try {
          await copyFile(source, path.join(attachments, target), constants.COPYFILE_EXCL);
          added.push(`${directory}/${target}`);
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
      }
    }
  } catch (error) {
    for (const id of added) await unlink(path.join(root, ...id.split('/'))).catch(() => {});
    throw error;
  }
  return [...added, ...existing];
}
