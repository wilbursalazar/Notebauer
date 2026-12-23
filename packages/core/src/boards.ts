// Boards stored in .kaster-boards.json, kept as the Swift app writes them. Every write names the
// revision it replaces, so an edit made against an older file is refused. Port of boards.rs.
import { ConflictError, ExistsError, visible, type FileSystem } from './fs.ts';
import { isMissing } from './vault.ts';

export const BOARDS_FILE = '.kaster-boards.json';

/** SHA-256 of the file's bytes, as 32 numbers; null when there is no file yet. */
export type Revision = number[] | null;

export interface BoardSnapshot { boards: unknown[]; revision: Revision }
export interface BoardLibrary extends BoardSnapshot { folders: string[]; existing_pins: string[] }

const stale = () => new Error('Boards changed on disk. Refresh before editing.');

async function revision(data: Uint8Array): Promise<number[]> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource))];
}

const same = (a: Revision, b: Revision) => (a === null || b === null ? a === b : a.length === b.length && a.every((value, index) => value === b[index]));

export class Boards {
  fs: FileSystem;
  constructor(fs: FileSystem) { this.fs = fs; }

  private async read(): Promise<BoardSnapshot & { text: string | null }> {
    const info = await this.fs.stat(BOARDS_FILE);
    if (!info) return { boards: [], revision: null, text: null };
    if (info.kind !== 'file') throw new Error('The board file is not a regular file.');
    const data = await this.fs.readBytes(BOARDS_FILE);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    const boards = JSON.parse(text);
    if (!Array.isArray(boards)) throw new Error('The board file does not hold a list of boards.');
    return { boards, revision: await revision(data), text };
  }

  /** Every visible folder, sorted; folders that can't be read are listed but not entered. */
  async folders(): Promise<string[]> {
    if (this.fs.tree) {
      return (await this.fs.tree()).filter(entry => entry.kind === 'directory' && entry.path.split('/').every(visible)).map(entry => entry.path)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    }
    const result: string[] = [];
    const walk = async (folder: string) => {
      let entries;
      try { entries = await this.fs.list(folder); } catch (error) {
        if (isMissing(error)) return false;
        return true;
      }
      for (const entry of entries) {
        if (entry.kind !== 'directory' || !visible(entry.name)) continue;
        const id = folder ? `${folder}/${entry.name}` : entry.name;
        if (await walk(id)) result.push(id);
      }
      return true;
    };
    await walk('');
    return result.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  /** The boards alone, without looking through the vault's folders. */
  async boards(): Promise<unknown[]> { return (await this.read()).boards; }

  async library(): Promise<BoardLibrary> {
    const { boards, revision: current } = await this.read();
    const folders = await this.folders();
    const known = new Set(folders);
    const pins = new Set<string>();
    for (const board of boards as Array<Record<string, unknown>>) {
      if (typeof board?.sourceFolder !== 'string' || !Array.isArray(board.pins)) continue;
      for (const pin of board.pins as Array<Record<string, unknown>>) {
        const path = pin?.path;
        if (typeof path !== 'string') continue;
        const slash = path.lastIndexOf('/');
        const folder = slash >= 0 ? path.slice(0, slash) : '';
        if (!visible(path.slice(slash + 1)) || (folder && !known.has(folder))) continue;
        if ((await this.fs.stat(`${path}.md`).catch(() => null))?.kind === 'file') pins.add(path);
      }
    }
    return { boards, revision: current, folders, existing_pins: [...pins] };
  }

  /** Replaces the boards if the file is still at `expected`. */
  async write(expected: Revision, boards: unknown[]): Promise<BoardSnapshot> {
    const current = await this.read();
    if (!same(current.revision, expected)) throw stale();
    const text = JSON.stringify(boards);
    try {
      await this.fs.writeText(BOARDS_FILE, text, current.text === null ? { createOnly: true } : { expected: current.text });
    } catch (error) {
      if (error instanceof ConflictError || error instanceof ExistsError) throw stale();
      throw error;
    }
    return { boards, revision: await revision(new TextEncoder().encode(text)) };
  }
}
