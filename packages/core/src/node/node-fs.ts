// FileSystem over Node, used by Electron's main process and by tests. Every path is confined to
// the vault root: no traversal, no hidden parts, and symlinks that leave the root are refused.
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { checkPath, ConflictError, ExistsError, type Entry, type FileSystem, type Stat } from '../fs.ts';

let counter = 0;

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
 * Targets are confined to the vault and never replace anything; across disks a file is copied and
 * then removed, and a folder is refused. Stops at the first failure; what moved stays moved.
 */
export async function moveIntoVault(folder: string, moves: { from: string; to: string }[]): Promise<void> {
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
      await rename(from, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
      if (!source.isFile()) throw new Error('Folders can only be moved in from the same disk. Copy it into your notes folder first.');
      const { copyFile } = await import('node:fs/promises');
      await copyFile(from, target, constants.COPYFILE_EXCL);
      await unlink(from);
    }
  }
}
