import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { Library, Note, OpenNote, Vault } from '../mobile/vault';
import type { BoardSnapshot } from '../mobile/exposition';

const directory = Directory.Data;
const root = 'Notebauer';
const firstManuscript = 'Workspaces/Exposition/First Manuscript.md';
const boardsPath = `${root}/.kaster-boards.json`;

function filePath(id: string) {
  if (!/\.md$/i.test(id) || id.split('/').some(part => !part || part.startsWith('.') || /[\\:\0]/.test(part))) {
    throw new Error('Invalid manuscript or card path.');
  }
  return `${root}/${id}`;
}

function missing(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'OS-PLUG-FILE-0008';
}

function title(id: string) {
  return id.split('/').at(-1)!.slice(0, -3);
}

export async function savePDFBesideNote(id: string, data: string) {
  const path = filePath(id).replace(/\.md$/i, '.pdf');
  await Filesystem.writeFile({ path, directory, data });
  return path.split('/').at(-1)!;
}

async function read(id: string): Promise<OpenNote> {
  const { data } = await Filesystem.readFile({ path: filePath(id), directory, encoding: Encoding.UTF8 });
  if (typeof data !== 'string') throw new Error('Could not read this Markdown file.');
  return { id, title: title(id), text: data, revision: data };
}

async function restore(): Promise<Library> {
  try {
    await Filesystem.stat({ path: root, directory });
  } catch (error) {
    if (!missing(error)) throw error;
    await Filesystem.writeFile({ path: filePath(firstManuscript), directory, encoding: Encoding.UTF8,
      data: '# First Manuscript\n\n', recursive: true });
  }
  const cards: Note[] = [], manuscripts: Note[] = [];
  async function visit(folder: string) {
    const { files } = await Filesystem.readdir({ path: folder ? `${root}/${folder}` : root, directory });
    for (const file of files) {
      if (file.name.startsWith('.') || /[\\:/\0]/.test(file.name)) continue;
      const id = folder ? `${folder}/${file.name}` : file.name;
      if (file.type === 'directory') await visit(id);
      else if (/\.md$/i.test(id)) (manuscriptPath(id) ? manuscripts : cards).push({ id, title: title(id) });
    }
  }
  await visit('');
  const sort = (a: Note, b: Note) => a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: 'base' });
  return { name: 'On this device', cards: cards.sort(sort), manuscripts: manuscripts.sort(sort) };
}

const manuscriptPath = (id: string) => id.toLowerCase().startsWith('workspaces/exposition/');

async function readBoards(): Promise<BoardSnapshot> {
  try {
    const { data } = await Filesystem.readFile({ path: boardsPath, directory, encoding: Encoding.UTF8 });
    if (typeof data !== 'string') throw new Error('Could not read the research stacks.');
    const boards = JSON.parse(data);
    if (!Array.isArray(boards)) throw new Error('The research stack file is invalid.');
    return { boards, revision: data };
  } catch (error) {
    if (!missing(error)) throw error;
    return { boards: [], revision: null };
  }
}

export const capacitorVault: Vault = {
  restore,
  read,
  readBoards,
  async saveBoards(boards, revision) {
    if ((await readBoards()).revision !== revision) throw new Error('Research stacks changed on disk. Try adding the card again.');
    const data = JSON.stringify(boards);
    await Filesystem.writeFile({ path: boardsPath, directory, encoding: Encoding.UTF8, data });
    return { boards, revision: data };
  },
  async save(id, text, revision) {
    const { text: original } = await read(id);
    if (original !== revision) throw new Error('This file changed. Your draft is still open.');
    const previous = original.replace(/^\uFEFF/, '');
    const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    const lines = previous.includes('\r\n') && !previous.replace(/\r\n/g, '').includes('\n')
      ? normalized.replace(/\n/g, '\r\n') : normalized;
    const data = original.startsWith('\uFEFF') ? '\uFEFF' + lines : lines;
    if (data !== original) await Filesystem.writeFile({ path: filePath(id), directory, encoding: Encoding.UTF8, data });
    return { id, title: title(id), text: data, revision: data };
  },
};
