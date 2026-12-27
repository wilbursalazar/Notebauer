import React, { useLayoutEffect, useRef, useState } from 'react';
import { canMakeFlashcards, flashcardFromEditor } from './flashcard-box.jsx';
import { Text } from '@codemirror/state';
import { invoke } from './backend.js';
import { savedHeaderEdit } from './saved-header.js';
import { create as createEditor } from '../shared/live-editor.mjs';
import { selectionGlyph } from './icons.jsx';
import { PopupMenu } from './card-library.jsx';
import { imageUrl, mathImage, pickImage } from './math-image.js';

const normalized = text => Text.of(text.replace(/^\uFEFF/, '').split(/\r\n?|\n/));

/** The card open in a side editor or card window, by the element its text is in: for what is dropped or pasted there. */
const bodies = new WeakMap();
export const sideCardAt = element => bodies.get(element?.closest?.('.side-card-body')) ?? null;

export function sideDocument(id, initial, actions) {
  const views = new Map();
  let open = true;
  let raw = initial;
  let baseline = normalized(initial);
  let draft = baseline;
  let status = '';
  let timer;
  let pending;
  let primary;
  let failed;
  let revision = 0;
  let refreshAfterSave;

  function publish() {
    const dirty = !draft.eq(baseline);
    for (const { update } of views.values()) update(dirty, status);
    return dirty;
  }

  function schedule() {
    clearTimeout(timer);
    if (open && publish() && !primary && !pending && !failed?.eq(draft)) timer = setTimeout(() => void save(), 800);
  }

  function save(manual = false) {
    if (primary) return actions.current.savePrimaryFromMirror(manual);
    clearTimeout(timer);
    if (pending) return pending;
    if (draft.eq(baseline)) return Promise.resolve(true);
    const snapshot = draft;
    const text = snapshot.toString();
    pending = invoke('save_card', { id, expected: raw, text }).then(result => {
      if (!open) return true;
      raw = result.text;
      baseline = raw === text ? snapshot : normalized(raw);
      const header = savedHeaderEdit(text, baseline.toString(), draft.toString());
      if (header) {
        const current = draft.toString();
        draft = normalized(header.insert + current.slice(header.to));
        for (const { editor } of views.values()) editor.syncChanges(header);
      }
      failed = null;
      status = manual ? 'Saved' : 'Autosaved';
      actions.current.sideSaved(result.card, result.text);
      return true;
    }).catch(error => {
      failed = snapshot;
      status = String(error);
      return false;
    }).finally(() => {
      pending = null;
      schedule();
      if (open && refreshAfterSave !== undefined) {
        const exists = refreshAfterSave;
        refreshAfterSave = undefined;
        void refresh(exists);
      }
    });
    return pending;
  }

  async function refresh(exists) {
    const current = ++revision;
    if (pending) {
      refreshAfterSave = exists;
      return;
    }
    if (!exists) {
      status = 'This file was removed from the vault. The open text is still available.';
      publish();
      return;
    }
    if (!draft.eq(baseline)) return;
    try {
      const result = await invoke('read_card', { id });
      if (!open || current !== revision || pending || !draft.eq(baseline) || result === raw) return;
      raw = result;
      baseline = normalized(raw);
      failed = null;
      status = 'Updated from disk';
      replaceDraft(baseline);
      publish();
      actions.current.sideRefreshed(id, raw);
      actions.current.schedulePreviewFor(id);
    } catch (error) {
      if (open && current === revision) {
        status = String(error);
        publish();
      }
    }
  }

  function replaceDraft(snapshot) {
    if (draft.eq(snapshot)) return;
    draft = snapshot;
    const text = draft.toString();
    for (const { editor } of views.values()) editor.load(text);
  }

  return {
    text: () => draft.toString(),
    savedText: () => raw,
    replaceSaved(text) {
      revision++;
      raw = text;
      baseline = normalized(text);
      failed = null;
      status = '';
      replaceDraft(baseline);
      publish();
    },
    view: group => views.get(group)?.editor,
    attach(group, editor, update) {
      views.set(group, { editor, update });
      editor.load(draft.toString());
      update(!draft.eq(baseline), status);
      return () => views.delete(group);
    },
    change(group, changes, snapshot) {
      draft = snapshot;
      for (const [key, { editor }] of views) if (key !== group) editor.syncChanges(changes);
      if (primary) {
        if (group !== 'primary') {
          primary.syncChanges(changes);
          actions.current.primaryChanged();
        }
      } else actions.current.schedulePreviewFor(id);
      schedule();
    },
    bindPrimary(editor, disk, saved, snapshot) {
      primary = editor;
      clearTimeout(timer);
      raw = disk;
      baseline = saved;
      failed = null;
      replaceDraft(snapshot);
      publish();
    },
    detachPrimary() {
      primary = null;
      status = '';
      replaceDraft(baseline);
      publish();
    },
    primaryStatus(message) {
      status = message;
      publish();
    },
    save,
    async flush(manual = false) {
      for (const { editor } of views.values()) editor.flushInput?.();
      if (pending && !(await pending)) return false;
      return save(manual);
    },
    refresh,
    dispose() {
      open = false;
      clearTimeout(timer);
      views.clear();
    },
  };
}

export default function SideEditor({ tab, group, active, busy, source, color = null, typewriter = false, document, actions, saveLabel = 'Save beside card', onFolds, onSelectionLine, window: inWindow = false }) {
  const parent = useRef(null);
  const [dirty, setDirty] = useState(false);
  // In a card window (Swift's torn-off window): the Show Metadata bar on top, as in the main editor, and no Save footer.
  const [hasMeta, setHasMeta] = useState(false);
  const [showMeta, setShowMeta] = useState(() => localStorage.getItem('show-card-metadata') === 'true');
  const [status, setStatus] = useState('');
  const [blockMenu, setBlockMenu] = useState(null);

  useLayoutEffect(() => {
    const editor = createEditor(parent.current, {
      // Blocks as in the main editor: the app's menu for a block's handle, math and images drawn.
      blockMenu: (event, items) => setBlockMenu({ x: event.clientX, y: event.clientY, items, trigger: event.currentTarget }),
      renderMath: mathImage,
      loadImage: location => imageUrl(tab.id, location),
      pickImage: () => (tab.external ? Promise.resolve(null) : pickImage(tab.id, setStatus)),
      nonce: '',
      changed: (changes, snapshot) => { document.change(group, changes, snapshot); if (inWindow) setHasMeta(editor.hasMetadata()); },
      follow: (value, wiki) => actions.current.followLink(value, wiki, tab.id, group),
      candidates: () => actions.current.linkCandidates(),
      linkTitle: target => actions.current.linkTitle?.(target) ?? null,
      customizeSelectionToolbar: true,
      selectionIcon: selectionGlyph,
      blockCard: { available: () => Boolean(actions.current.cardFromChunk && !tab.external && !tab.manuscript),
        run: (chunk, note, leave) => actions.current.cardFromChunk(chunk, note, leave, tab) },
      // Beside, only a misspelled word has a menu of its own: its fixes, and the clipboard's.
      selectionContext: (event, _selection, trigger, clipboard, spelling = []) => {
        if (!spelling.length) return false;
        event.preventDefault();
        setBlockMenu({ x: event.clientX, y: event.clientY, trigger, items: [...spelling, ...(clipboard.length ? ['-', ...clipboard.map(([label, run]) => ({ label, run }))] : [])] });
        return true;
      },
      onCloze: view => flashcardFromEditor(view, 'cloze', () => tab),
      selectionActions: () => [...(actions.current.cardFromPassage && !tab.external && !tab.manuscript ? [{ title: 'Card', run: view => actions.current.cardFromPassage(view, tab, group) }] : []),
        ...(canMakeFlashcards() ? [{ title: 'Flashcard', run: view => flashcardFromEditor(view, 'basic', () => tab) }] : []),
        { title: 'Zotero source', run: () => actions.current.selectionZotero?.(tab.id, group) }],
      onFolds, onSelectionLine,
    });
    const body = parent.current;
    bodies.set(body, { id: tab.id, external: Boolean(tab.external), editor, current: () => bodies.get(body)?.editor === editor });
    const detach = document.attach(group, editor, (modified, message) => {
      setDirty(modified);
      setStatus(message);
      if (inWindow) setHasMeta(editor.hasMetadata());
    });
    if (inWindow) setHasMeta(editor.hasMetadata());
    return () => { bodies.delete(body); detach(); editor.destroy(); };
  }, [tab.id, group, document, actions, onFolds, onSelectionLine]);

  useLayoutEffect(() => { document.view(group)?.setDisabled(busy); }, [busy, document, group]);
  useLayoutEffect(() => { document.view(group)?.setSource(source); }, [source, document, group]);
  useLayoutEffect(() => { document.view(group)?.setTypewriter(typewriter); }, [typewriter, document, group]);
  useLayoutEffect(() => { if (inWindow) document.view(group)?.setMetadataVisible?.(showMeta); }, [inWindow, showMeta, document, group, tab.id]);
  const problem = status && !/^(Saved|Autosaved|Draft)$/.test(status) ? status : '';

  return <div className="side-card-editor" id={active ? `${group}-panel` : undefined} hidden={!active} aria-label={`Beside editor for ${tab.title}`}>
    {inWindow && ((hasMeta && !source) || problem) && <div className="editor-metadata-bar">
      {hasMeta && !source && <button type="button" disabled={busy} onClick={() => {
        localStorage.setItem('show-card-metadata', String(!showMeta));
        setShowMeta(!showMeta);
      }}>{showMeta ? 'Hide Metadata' : 'Show Metadata'}</button>}
      {problem && <span role="status">{problem}</span>}
    </div>}
    {color && <div className="editor-color-bar side-color-bar" data-color={color} aria-hidden="true" />}
    <div className="side-card-body" ref={parent} />
    {!inWindow && <div className="side-card-footer">
      <span role="status">{dirty && (!status || status === 'Saved' || status === 'Autosaved') ? 'Draft' : status}</span>
      <button disabled={!dirty || busy} onClick={() => document.save(true)}>{saveLabel}</button>
    </div>}
    {blockMenu && <PopupMenu x={blockMenu.x} y={blockMenu.y} items={blockMenu.items} close={focus => {
      setBlockMenu(null);
      if (focus) blockMenu.trigger.focus();
    }} />}
  </div>;
}
