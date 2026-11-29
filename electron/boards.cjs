const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readBoards(root) {
  const file = path.join(root, '.kaster-boards.json');
  let data;
  try {
    const info = await fs.lstat(file);
    if (!info.isFile()) throw new Error('The board file is not a regular file.');
    data = await fs.readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT') return { boards: [], revision: null };
    throw error;
  }
  const boards = JSON.parse(data);
  if (!Array.isArray(boards)) throw new Error('The board file is invalid.');
  return { boards, revision: hash(data) };
}

async function writeBoards(root, boards, revision) {
  if (!Array.isArray(boards)) throw new Error('Invalid board data.');
  const file = path.join(root, '.kaster-boards.json');
  const temporary = path.join(root, `.notebauer-${randomUUID()}.tmp`);
  const data = JSON.stringify(boards);
  try {
    await fs.writeFile(temporary, data, { flag: 'wx' });
    if ((await readBoards(root)).revision !== revision) throw new Error('Boards changed on disk. Reopen Boards before editing.');
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return { boards, revision: hash(data) };
}

module.exports = { readBoards, writeBoards };
