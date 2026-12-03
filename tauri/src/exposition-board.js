import { invoke } from '@tauri-apps/api/core';
import { syncLinkedFolders } from './board-folders.js';
import { manuscriptSections, syncManuscriptBoard, syncResearchGroups } from './exposition-stacks.js';

export async function saveExpositionBoard(vaultKey, manuscript, cards, isCurrent, change, { createEmpty = false } = {}) {
  const sections = manuscriptSections(manuscript.raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const snapshot = await invoke('read_boards', { vaultKey });
      if (!isCurrent()) return null;
      if (!change && !createEmpty && !sections.length && !snapshot.boards.some(board => board.manuscript === manuscript.id)) return null;
      const synced = syncManuscriptBoard(snapshot.boards, manuscript.id, manuscript.title, sections);
      syncLinkedFolders(synced.boards.find(board => board.id === synced.boardId), cards);
      const boards = change ? change(synced) : synced.boards;
      syncResearchGroups(boards, boards.find(board => board.id === synced.boardId), cards);
      if (JSON.stringify(boards) !== JSON.stringify(snapshot.boards)) {
        await invoke('write_boards', { vaultKey, boards, revision: snapshot.revision });
        window.dispatchEvent(new Event('notebauer-boards-changed'));
      }
      return isCurrent() ? { boards, boardId: synced.boardId, piles: synced.piles } : null;
    } catch (error) {
      if (!isCurrent()) return null;
      if (attempt) throw error;
    }
  }
  return null;
}
