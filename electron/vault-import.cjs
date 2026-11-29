const fs = require('node:fs/promises');
const { COPYFILE_EXCL } = require('node:fs').constants;
const path = require('node:path');
const { regularPath } = require('./vault.cjs');

const notes = new Set(['.md', '.markdown', '.txt']);
const media = new Set(['.pdf', '.epub', '.png', '.jpg', '.jpeg', '.gif', '.heic', '.tif', '.tiff', '.webp', '.svg']);
const bundles = new Set(['.app', '.bundle', '.pkg', '.framework']);

function within(root, file) {
  const relative = path.relative(root, file);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

function vaultID(root, file) {
  return path.relative(root, file).split(path.sep).join('/');
}

async function attachments(root) {
  await fs.mkdir(path.join(root, 'Attachments'), { recursive: true });
  return regularPath(root, 'Attachments', true);
}

function attachmentPath(root, id) {
  const extension = path.posix.extname(id).toLowerCase();
  if (!media.has(extension)) throw new Error('This attachment type is unsupported.');
  return regularPath(root, id, false, extension);
}

async function place(source, folder, basename, extension, operation) {
  const stem = basename.replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ').replace(/^[. ]+|[. ]+$/g, '') || 'Untitled';
  const safe = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem) ? `Imported ${stem}` : stem;
  const occupied = new Set((await fs.readdir(folder)).map(name => name.toLowerCase()));
  for (let number = 1; ; number++) {
    const name = `${safe}${number === 1 ? '' : ` ${number}`}${extension}`;
    if (occupied.has(name.toLowerCase())) continue;
    const target = path.join(folder, name);
    try {
      await operation(source, target);
      return target;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

async function addPDFs(root, chosen) {
  root = await fs.realpath(root);
  const imported = [];
  const existing = [];
  for (const item of chosen) {
    const file = await fs.realpath(item);
    if (!/\.pdf$/i.test(file)) throw new Error('Select a PDF file.');
    if (within(root, file)) {
      const id = vaultID(root, file);
      await regularPath(root, id, false, '.pdf');
      existing.push(id);
      continue;
    }
    const target = await place(file, await attachments(root), path.basename(file, path.extname(file)), '.pdf',
      (source, destination) => fs.copyFile(source, destination, COPYFILE_EXCL));
    imported.push(vaultID(root, target));
  }
  return [...imported, ...existing];
}

async function moveFile(source, target) {
  const original = await fs.lstat(source, { bigint: true });
  let copy = false;
  try { await fs.link(source, target); }
  catch (error) {
    if (!['EXDEV', 'EOPNOTSUPP', 'EPERM'].includes(error.code)) throw error;
    await fs.copyFile(source, target, COPYFILE_EXCL);
    copy = true;
  }
  try {
    const current = await fs.lstat(source, { bigint: true });
    if (current.dev !== original.dev || current.ino !== original.ino || (copy && (current.size !== original.size || current.mtimeNs !== original.mtimeNs))) {
      throw new Error('The source changed while it was being moved.');
    }
    await fs.unlink(source);
  }
  catch (error) {
    if (error.code === 'ENOENT') return;
    await fs.unlink(target);
    throw error;
  }
}

async function moveFolder(source, target) {
  const existing = await fs.lstat(target).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing) throw Object.assign(new Error('The folder already exists.'), { code: 'EEXIST' });
  await fs.rename(source, target);
}

async function moveDropped(root, folder, chosen) {
  root = await fs.realpath(root);
  const destination = folder ? await regularPath(root, folder, true) : root;
  const items = [];
  const skipped = [];
  const failed = [];
  for (const item of new Set(chosen)) {
    const name = path.basename(item);
    try {
      const stat = await fs.lstat(item);
      const source = await fs.realpath(item);
      const extension = path.extname(name);
      const ext = extension.toLowerCase();
      const kind = stat.isDirectory() && !bundles.has(ext) ? 'folder' : stat.isFile() && notes.has(ext) ? 'note'
        : stat.isFile() && media.has(ext) ? 'attachment' : null;
      if (!kind || name.startsWith('.') || (kind === 'folder' && within(source, root))) { skipped.push(name); continue; }
      if (within(root, source)) {
        if (kind === 'attachment' || (kind === 'note' && ext === '.md')) items.push({ id: vaultID(root, source), kind, moved: false });
        continue;
      }
      const target = kind === 'folder' ? await place(source, destination, name, '', moveFolder)
        : await place(source, kind === 'attachment' ? await attachments(root) : destination,
          path.basename(name, extension), kind === 'note' ? '.md' : extension, moveFile);
      items.push({ id: vaultID(root, target), kind, moved: true });
    } catch (error) { failed.push({ name, message: error.message }); }
  }
  return { items, skipped, failed };
}

module.exports = { addPDFs, attachmentPath, moveDropped };
