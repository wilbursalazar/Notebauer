const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { body: markdownBody } = require('./card-format');
const { cardID, newUID, newZettelID } = require('./card-identity.cjs');
const Artifacts = require('./artifacts');

const decoder = new TextDecoder('utf-8', { fatal: true });
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function pathParts(id) {
  const parts = typeof id === 'string' ? id.split('/') : [];
  if (!parts.length || parts.some(part => !part || part.startsWith('.') || /[\\:\0]/.test(part))) throw new Error('Invalid vault path.');
  return parts;
}

function groupOf(id) {
  return id.toLowerCase().startsWith('workspaces/exposition/') ? 'manuscripts' : 'cards';
}

function describePDF(id) {
  return { id, title: path.posix.basename(id, path.posix.extname(id)) };
}

function describe(id, text) {
  const body = markdownBody(text);
  const title = /^#[ \t]+([^\r\n]+)$/m.exec(body)?.[1].trim() || path.posix.basename(id).slice(0, -3);
  const excerpt = body.slice(0, 1000).replace(/^#[ \t]+[^\r\n]+/m, '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return { id, title, text, excerpt, cardID: cardID(id, text.slice(0, text.length - body.length)) };
}

async function regularPath(root, id, directory = false, extension = '.md') {
  const parts = pathParts(id);
  if (!directory && !id.toLowerCase().endsWith(extension)) throw new Error(`Select a ${extension} file.`);
  let file = root;
  for (const [index, part] of parts.entries()) {
    file = path.join(file, part);
    const stat = await fs.lstat(file);
    const valid = directory || index < parts.length - 1 ? stat.isDirectory() : stat.isFile();
    if (!valid || stat.isSymbolicLink()) {
      const error = new Error('This path is no longer a regular vault entry.');
      error.code = stat.isDirectory() ? 'EISDIR' : 'ENOTDIR';
      throw error;
    }
  }
  return file;
}

async function listCards(root, { modified = false } = {}) {
  const cards = [];
  const manuscripts = [];
  const media = [];
  let unreadable = 0;

  async function scan(folder, relative = '') {
    const entries = await fs.readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || /[\\:]/.test(entry.name)) continue;
      const id = `${relative}${entry.name}`;
      const target = path.join(folder, entry.name);
      try {
        if (entry.isDirectory()) {
          await scan(target, `${id}/`);
        } else if (entry.isFile() && id.toLowerCase().endsWith('.md')) {
          const group = groupOf(id) === 'manuscripts' ? manuscripts : cards;
          const entry = describe(id, decoder.decode(await fs.readFile(target)));
          if (modified && group === cards) entry.modified = (await fs.stat(target)).mtimeMs;
          group.push(entry);
        } else if (entry.isFile() && id.toLowerCase().endsWith('.pdf')) {
          media.push(describePDF(id));
        }
      } catch {
        unreadable++;
      }
    }
  }

  await scan(root);
  cards.sort((a, b) => collator.compare(a.id, b.id));
  manuscripts.sort((a, b) => collator.compare(a.id, b.id));
  media.sort((a, b) => collator.compare(a.id, b.id));
  return { name: path.basename(root) || root, cards, manuscripts, media, unreadable };
}

function revision(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readCardFile(file, id) {
  const bytes = await fs.readFile(file);
  return { ...describe(id, decoder.decode(bytes)), revision: revision(bytes) };
}

async function readCard(root, id) {
  return readCardFile(await regularPath(root, id), id);
}

async function readChanges(root, paths) {
  for (const id of paths) pathParts(id);
  const changes = await Promise.all(paths.map(async id => {
    const pdf = /\.pdf$/i.test(id);
    try {
      const file = await regularPath(root, id, false, pdf ? '.pdf' : '.md');
      if (await fs.realpath(file) !== file) return null;
      if (pdf) return { id, group: 'media', entry: describePDF(id) };
      return { id, group: groupOf(id), entry: await readCardFile(file, id) };
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) return { id, group: pdf ? 'media' : groupOf(id), entry: null };
      return null;
    }
  }));
  return changes.includes(null) ? { listing: await listCards(root) } : { changes };
}

async function saveCard(root, id, text, expectedRevision) {
  if (typeof text !== 'string') throw new Error('Card text must be a string.');
  const file = await regularPath(root, id);
  const original = await fs.readFile(file);
  const conflict = () => new Error('This card changed on disk. Copy your edits before reopening it.');
  if (revision(original) !== expectedRevision) throw conflict();
  const current = decoder.decode(original);
  const hasBOM = original.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]));
  const normalized = text.replace(/\r\n/g, '\n');
  if (normalized === current.replace(/\r\n/g, '\n')) return { ...describe(id, current), revision: expectedRevision };
  const lineEndings = current.includes('\r\n') && !current.replace(/\r\n/g, '').includes('\n')
    ? normalized.replace(/\n/g, '\r\n') : normalized;
  const bytes = Buffer.from((hasBOM ? '\uFEFF' : '') + lineEndings);
  const temporary = path.join(path.dirname(file), `.notebauer-${randomUUID()}.tmp`);
  const { mode } = await fs.stat(file);
  try {
    await fs.writeFile(temporary, bytes, { flag: 'wx', mode });
    if (revision(await fs.readFile(await regularPath(root, id))) !== expectedRevision) throw conflict();
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return { ...describe(id, lineEndings), revision: revision(bytes) };
}

async function createCard(root, { title: name, kind = 'quick', direction, source, orientation } = {}, bodyOverride) {
  if (typeof name !== 'string' || !name.trim() || /[\r\n]/.test(name)) throw new Error('Enter a card title.');
  const title = name.trim();
  let stem = Array.from(title.replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ').replace(/\s+/g, ' ')).slice(0, 60).join('').replace(/^[. ]+|[. ]+$/g, '');
  if (!stem || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem)) stem = stem ? `Card ${stem}` : 'Untitled';
  const folders = new Map([['quick', 'Quick'], ['research', 'Research'], ['zettel', 'Zettel'], ['manuscript', 'Workspaces/Exposition'], ['todo', 'Workspaces/To-Dos'], ['habits', 'Workspaces/Habits']]);
  let destination = folders.get(kind);
  if (!destination) throw new Error('Unsupported card type.');
  const artifact = kind === 'todo' || kind === 'habits';
  if (artifact) {
    const legacy = destination.replace(/^Workspaces\//, 'Artifacts/');
    try {
      await regularPath(root, legacy, true);
      destination = legacy;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  let id;
  if (kind === 'zettel') {
    const parent = direction ? await readCard(root, source) : null;
    const { cards, unreadable } = await listCards(root);
    if (unreadable) throw new Error('Some vault entries are unreadable, so a unique card ID cannot be assigned.');
    id = newZettelID(cards.map(card => card.cardID), parent?.cardID, direction);
    stem = `${id.replace(/[/,]/g, '-')}-${stem}`;
  }
  let folder = root;
  const components = [];
  for (const part of destination.split('/')) {
    components.push(part);
    await fs.mkdir(path.join(folder, part), { recursive: true });
    folder = await regularPath(root, components.join('/'), true);
  }
  const sections = kind === 'research' ? '## Quotation\n\n> \n\n## Response\n\n' : kind === 'zettel' ? '## Related cards\n\n' : '';
  const paper = ['portrait', 'landscape'].includes(orientation) ? `orientation: ${orientation}\n` : '';
  const metadata = kind === 'manuscript' ? '' : `---\nuid: ${newUID()}\n${id ? `card_id: ${JSON.stringify(id)}\n` : ''}${paper}---\n`;
  const related = kind === 'zettel' && direction ? `- [[${source.replace(/\.md$/i, '')}]]\n` : '';
  const text = artifact ? Artifacts.serialize({ kind, title, rows: [{ text: '', checked: Array(kind === 'habits' ? 7 : 1).fill(false) }] }) : `${metadata}# ${title}\n\n${bodyOverride ?? sections + related}`;

  for (let number = 1; ; number++) {
    const filename = `${stem}${number === 1 ? '' : ` ${number}`}.md`;
    try {
      const file = await fs.open(path.join(folder, filename), 'wx');
      try {
        await file.writeFile(text);
      } catch (error) {
        await file.close();
        await fs.rm(path.join(folder, filename), { force: true });
        throw error;
      }
      await file.close();
      return { ...describe(`${destination}/${filename}`, text), revision: revision(Buffer.from(text)) };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

module.exports = { listCards, readCard, readChanges, saveCard, createCard, regularPath };
