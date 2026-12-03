import React, { useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { sectionAtLine } from './app-layout.js';
import { linkFolder, unlinkFolder } from './board-folders.js';
import { cardLink } from './card-links.js';
import { PopupMenu } from './card-library.jsx';
import { saveExpositionBoard } from './exposition-board.js';
import { ManuscriptResearch } from './exposition-panes.jsx';
import {
  changeStackMembership, manuscriptSections, moveCardsBetweenPiles, pileCards, placeCards,
  planSectionMove, resolveManuscriptSection,
} from './exposition-stacks.js';
import { insertCitation, manuscriptInsertion } from './manuscript-insertion.js';
import ResearchPicker from './research-picker.jsx';
import { formatZoteroCitation, researchCitations } from './zotero-citations.js';
import ZoteroPicker, { CitationChoice } from './zotero-dialog.jsx';

export default function DetachedResearch({ card, document, cards, folders, vaultKey, boardChanges, cursor, busy, visible,
  printChosenRef, commandsRef, run, openCard, printCards, setStatus }) {
  const [stacks, setStacks] = useState(null);
  const [folded, setFolded] = useState(new Set());
  const [reveal, setReveal] = useState(null);
  const [picker, setPicker] = useState(null);
  const [menu, setMenu] = useState(null);
  const [citation, setCitation] = useState(null);
  const byId = useMemo(() => new Map(cards.map(entry => [entry.id, entry])), [cards]);
  const researchCards = useMemo(() => cards.filter(entry => !entry.manuscript), [cards]);
  const editor = () => document.view('detached');
  const draft = document.text();
  const saved = document.savedText();
  const sections = useMemo(() => manuscriptSections(draft), [draft]);
  const active = sectionAtLine(sections, cursor)?.key;
  const board = stacks?.boards.find(item => item.id === stacks.boardId);
  const pile = key => board?.piles.find(item => item.id === stacks?.piles[key]);
  const members = key => pileCards(stacks?.boards, stacks?.boardId, stacks?.piles[key], researchCards);
  const zoteroStyle = localStorage.getItem('zotero-style') ?? 'chicago-notes-bibliography';

  useEffect(() => {
    if (!vaultKey) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const disk = await invoke('read_card', { id: card.id });
        if (!current || disk !== saved) return;
        const result = await saveExpositionBoard(vaultKey, { ...card, raw: saved }, researchCards,
          () => current && document.savedText() === saved);
        if (current && document.savedText() === saved) setStacks(result);
      } catch (error) {
        if (current) setStatus(String(error));
      }
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [card.id, card.title, saved, vaultKey, researchCards, boardChanges, document, setStatus]);

  function revealStack(key, focusHeading = false) {
    setFolded(previous => {
      if (!previous.has(key)) return previous;
      const next = new Set(previous);
      next.delete(key);
      return next;
    });
    setReveal({ key, focusHeading });
  }

  useEffect(() => {
    if (active && visible) revealStack(active);
  }, [active, visible]);

  function goToSection(section) {
    editor()?.revealLine(section.line, true);
    revealStack(section.key);
  }

  function updateStack(section, change, onSaved) {
    return run(async model => {
      if (!(await model.flush(true))) throw new Error('Save the manuscript before changing its research stack.');
      const raw = await invoke('read_card', { id: card.id });
      if (raw !== model.savedText()) throw new Error('The manuscript changed on disk. Reopen the stack and try again.');
      const current = resolveManuscriptSection(manuscriptSections(model.text()), section);
      if (!current) throw new Error('The section changed. Choose it again in Research.');
      const result = await saveExpositionBoard(vaultKey, { ...card, raw }, researchCards,
        () => model.savedText() === raw, snapshot => change(snapshot, snapshot.piles[current.key]));
      if (!result) throw new Error('The manuscript changed before the stack could be saved.');
      setStacks(result);
      onSaved?.(current.key);
      return true;
    }, error => { throw error; });
  }

  function changeSection(section, change, onSaved) {
    if (!section) return;
    void updateStack(section, change, onSaved).catch(error => setStatus(String(error)));
  }

  function placeResearch(key, { ids, section: from, folder }, beforeId, move) {
    const section = sections.find(item => item.key === key);
    const entries = ids.map(id => byId.get(id)).filter(entry => entry && !entry.manuscript);
    const folderToLink = folder && folders.includes(folder) && !/^Workspaces\/Exposition(?:\/|$)/i.test(folder) ? folder : null;
    if (!section || (!entries.length && !folderToLink)) return;
    changeSection(section, ({ boards, boardId, piles }, pileId) => {
      if (folderToLink) {
        const target = boards.find(item => item.id === boardId);
        linkFolder(target, target.piles.find(item => item.id === pileId), folderToLink, researchCards);
        return boards;
      }
      const before = byId.get(beforeId);
      return move && from !== key && Object.hasOwn(piles, from)
        ? moveCardsBetweenPiles(boards, boardId, piles[from], pileId, entries, before)
        : placeCards(boards, boardId, pileId, entries, before);
    });
  }

  function moveResearch(entry, from, target) {
    const expected = stacks?.piles[from];
    if (!expected || from === target.key) return;
    changeSection(target, ({ boards, boardId, piles }, pileId) => {
      if (boardId !== stacks.boardId || piles[from] !== expected || !pileCards(boards, boardId, expected, researchCards).some(card => card.id === entry.id)) {
        throw new Error('The research stacks have changed. Choose the card again.');
      }
      return moveCardsBetweenPiles(boards, boardId, expected, pileId, [entry]);
    }, key => revealStack(key, true));
  }

  function moveSection(from, before) {
    if (busy) return;
    const next = planSectionMove(draft, from, before);
    if (!next) return;
    editor()?.changeMetadata({ from: 0, to: draft.length, insert: next.text });
    const section = manuscriptSections(next.text).find(item => item.line === next.line);
    if (section) goToSection(section);
  }

  function showMenu(event, items) {
    if (busy) return;
    event.preventDefault();
    event.stopPropagation();
    const trigger = event.currentTarget;
    const bounds = trigger.getBoundingClientRect();
    setMenu({ trigger, x: event.clientX || bounds.left, y: event.clientY || bounds.bottom,
      items: items.map(item => Array.isArray(item) ? { label: item[0], run: item[1] } : item) });
  }

  function citationTarget() {
    return { editor: editor(), snapshot: editor()?.snapshot() };
  }

  function writeCitation(target, text) {
    const view = editor();
    if (!view || target.editor !== view || !view.snapshot().eq(target.snapshot)) {
      throw new Error('The manuscript changed. Place the cursor again and retry the citation.');
    }
    if (view.editAtCursor((raw, at) => insertCitation(raw, at, text))) {
      setCitation(null);
      setStatus('Inserted citation.');
    }
  }

  async function citationText(source) {
    if (source.action !== 'open-pdf') return source.text;
    try {
      const parent = await invoke('zotero_source', { library: source.library, key: source.key, style: zoteroStyle, attachmentOnly: true });
      return `${formatZoteroCitation(parent)} ${source.text}`;
    } catch { return source.text; }
  }

  function insertCard(entry, cite = false) {
    return run(async () => {
      const target = citationTarget();
      const raw = await invoke('read_card', { id: entry.id });
      if (!cite) {
        target.editor?.editAtCursor((text, at) => manuscriptInsertion(raw, text, at));
        return;
      }
      const sources = researchCitations(raw);
      if (sources.length > 1) setCitation({ ...target, title: entry.title, sources });
      else writeCitation(target, sources.length ? await citationText(sources[0]) : cardLink(entry.id, cards));
    });
  }

  useImperativeHandle(commandsRef, () => ({
    cite() { if (editor()) setCitation(citationTarget()); },
    link() { editor()?.replaceSelection('[['); },
  }));

  return <>
    {visible && <ManuscriptResearch sections={sections} active={active} allCards={cards} cardsFor={members}
      foldersFor={key => pile(key)?.folders ?? []} groupsFor={key => pile(key)?.boardGroups ?? []}
      folded={folded} setFolded={setFolded} reveal={reveal} showColors busy={busy}
      select={goToSection} open={openCard} insert={entry => insertCard(entry)} cite={entry => insertCard(entry, true)}
      add={key => setPicker(sections.find(section => section.key === key))}
      remove={(key, entry) => changeSection(sections.find(section => section.key === key), ({ boards, boardId }, id) =>
        changeStackMembership(boards, boardId, id, [], [entry]))}
      unlink={(key, folder) => changeSection(sections.find(section => section.key === key), ({ boards, boardId }, id) => {
        const target = boards.find(item => item.id === boardId);
        unlinkFolder(target, target.piles.find(item => item.id === id), folder);
        return boards;
      })}
      unlinkGroup={(key, reference) => changeSection(sections.find(section => section.key === key), ({ boards, boardId }, id) => {
        const target = boards.find(item => item.id === boardId).piles.find(item => item.id === id);
        target.boardGroups = (target.boardGroups ?? []).filter(group => group.board !== reference.board || group.id !== reference.id);
        return boards;
      })}
      context={showMenu} place={busy ? null : placeResearch} moveSection={busy ? null : moveSection}
      moveCard={stacks && !busy ? moveResearch : null}
      moveTargets={stacks ? sections.filter(section => Object.hasOwn(stacks.piles, section.key)) : []}
      printCards={printCards} printChosenRef={printChosenRef} />}
    {createPortal(<>
    {picker && <ResearchPicker title={picker.title} cards={researchCards} byId={byId} boards={stacks?.boards ?? []}
      destination={stacks && { boardId: stacks.boardId, pileId: stacks.piles[picker.key] }} members={members(picker.key)}
      colourMark={localStorage.getItem('colour-mark')} close={() => setPicker(null)}
      save={async (add, remove) => {
        const entries = ids => ids.map(id => byId.get(id)).filter(entry => entry && !entry.manuscript);
        const additions = entries(add);
        if (additions.length !== add.length) throw new Error('A selected card is no longer available.');
        const done = await updateStack(picker, ({ boards, boardId }, id) =>
          changeStackMembership(boards, boardId, id, additions, entries(remove)), revealStack);
        if (!done) throw new Error('The editor is busy. Try again.');
      }} />}
    {menu && <PopupMenu {...menu} close={focus => {
      setMenu(null);
      if (focus) menu.trigger.focus();
    }} />}
    {citation?.sources && <CitationChoice title={citation.title} sources={citation.sources} close={() => setCitation(null)}
      choose={source => run(async () => writeCitation(citation, await citationText(source)))} />}
    {citation && !citation.sources && <ZoteroPicker style={zoteroStyle} close={() => setCitation(null)}
      choose={(source, locator, pdfPage) => writeCitation(citation, formatZoteroCitation(source, locator, pdfPage))} />}
    </>, globalThis.document.body)}
  </>;
}
