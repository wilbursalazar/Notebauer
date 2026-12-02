import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import SideEditor, { sideDocument } from './side-editor.jsx';
import { headingLine } from './card-links.js';
import { savedCardLayout } from './card-formatting.jsx';
import CardPreview, { cardFontSizes, initialPortrait } from './preview.jsx';
import WorkspaceSplit, { arrangements } from './workspace-split.jsx';
import { DETACHED_TAB_TYPE } from './editor-tabs.jsx';

const paperOrientation = raw => initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait');

export default function EditorWindow() {
  const [card, setCard] = useState(null);
  const [source, setSource] = useState(() => localStorage.getItem('editor-source-mode') === 'source');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [printSupported, setPrintSupported] = useState(false);
  const [inspector, setInspector] = useState(false);
  const [vaultKey, setVaultKey] = useState(null);
  const [linkRevision, setLinkRevision] = useState(0);
  const [portrait, setPortrait] = useState(false);
  const [fontSize, setFontSize] = useState(() => {
    const size = Number(localStorage.getItem('card-font-size'));
    return cardFontSizes.includes(size) ? size : 9;
  });
  const [layout, setLayout] = useState(savedCardLayout);
  const [documentOutput, setDocumentOutput] = useState(() => localStorage.getItem('card-output-mode') === 'document');
  const [arrangement] = useState(() => {
    const stored = localStorage.getItem('workspace-arrangement');
    return arrangements.some(([mode]) => mode === stored) ? stored : 'editor-left';
  });
  const current = useRef(null);
  const currentId = useRef(null);
  const fileRequest = useRef(null);
  const working = useRef(false);
  const workspaceMenu = useRef(null);
  const previewSchedule = useRef(null);
  const getText = useCallback(() => current.current?.text() ?? '', []);
  const color = localStorage.getItem('print-ink') === 'color';
  const documentOutputSelected = Boolean(card?.manuscript || documentOutput);
  const actions = useRef({
    sideSaved(entry) {
      setCard(entry);
      setLinkRevision(revision => revision + 1);
      setPortrait(paperOrientation(current.current.savedText()));
    },
    sideRefreshed: (_id, raw) => setPortrait(paperOrientation(raw)),
    schedulePreviewFor: () => previewSchedule.current?.(),
    linkCandidates: () => [],
    followLink(value, wiki) {
      if (value.startsWith('#')) {
        try {
          const line = headingLine(current.current?.text() ?? '', value.slice(1));
          if (line) current.current.view('detached')?.revealLine(line);
        } catch (error) {
          setStatus(error.message);
        }
      } else if (!wiki && /^[a-z][a-z\d+.-]*:/i.test(value.trim())) {
        void invoke('open_external_card_link', { value }).catch(error => setStatus(String(error)));
      } else {
        void invoke('editor_window_link', { value, wiki }).catch(error => setStatus(String(error)));
      }
    },
  });

  async function run(action) {
    if (!current.current || working.current) return false;
    working.current = true;
    setBusy(true);
    setStatus('');
    try {
      return await action(current.current);
    } catch (error) {
      setStatus(String(error));
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function returnToMain() {
    if (!(await run(document => document.flush(true)))) return;
    working.current = true;
    setBusy(true);
    try {
      await invoke('editor_window_return');
    } catch (error) {
      working.current = false;
      setBusy(false);
      setStatus(String(error));
    }
  }

  function output(command) {
    return run(async document => {
      const text = document.text();
      const completed = await invoke(command, {
        id: card.id, text, portrait, fontSize, color, layout, document: documentOutputSelected,
      });
      if (completed) {
        if (command === 'print_card' && !card.manuscript) await invoke('editor_window_printed');
        setStatus(command === 'print_card' ? 'Print job completed' : 'PDF exported');
      }
      return completed;
    });
  }

  workspaceMenu.current = command => {
    if (!card) return;
    if (command === 'workspace-print' && printSupported) return output('print_card');
    if (command === 'workspace-save-pdf') return run(async document => {
      if (!(await document.flush(true))) return;
      const name = await invoke('save_pdf_beside', {
        id: card.id, text: document.text(), portrait, fontSize, color, layout, document: documentOutputSelected,
      });
      setStatus(`Saved ${name}.`);
    });
  };

  function changePortrait(value) {
    return run(async document => {
      const edit = await invoke('change_orientation', { text: document.text(), portrait: value });
      document.view('detached')?.changeMetadata(edit);
      setPortrait(value);
      localStorage.setItem('card-orientation', value ? 'portrait' : 'landscape');
    });
  }

  useLayoutEffect(() => {
    current.current?.view('detached')?.focus();
  }, [card?.id]);

  useEffect(() => {
    let live = true;
    const stops = [];
    const track = listener => listener.then(stop => {
      if (live) stops.push(stop);
      else stop();
    });
    const view = getCurrentWebviewWindow();
    Promise.all([
      track(view.listen('workspace-menu-command', ({ payload }) => workspaceMenu.current(payload))),
      track(view.listen('editor-window-request-return', returnToMain)),
      track(view.listen('editor-window-prepare-file', async ({ payload: request }) => {
        let expected = null;
        if (current.current && !working.current) {
          working.current = true;
          fileRequest.current = request;
          setBusy(true);
          if (await current.current.flush(true)) expected = current.current.savedText();
        }
        await invoke('editor_window_file_prepared', { request, expected });
      })),
      track(view.listen('editor-window-finish-file', ({ payload: { request, update } }) => {
        if (fileRequest.current !== request) return;
        if (update) {
          if (currentId.current !== update.card.id) {
            current.current.dispose();
            currentId.current = update.card.id;
            current.current = sideDocument(update.card.id, update.text, actions);
          } else current.current.replaceSaved(update.text);
          setCard(update.card);
          setPortrait(paperOrientation(update.text));
          setLinkRevision(revision => revision + 1);
          previewSchedule.current?.();
        }
        fileRequest.current = null;
        working.current = false;
        setBusy(false);
      })),
      track(view.listen('editor-window-return-blocked', () => {
        working.current = false;
        setBusy(false);
        setStatus('The main editor could not open this card.');
      })),
      track(view.onCloseRequested(async event => {
        if (working.current || (current.current && !(await run(document => document.flush(true))))) {
          event.preventDefault();
        }
      })),
      track(listen('vault-changed', ({ payload }) => {
        const id = currentId.current;
        if (!id || fileRequest.current != null) return;
        const entry = (payload.full ?? payload.updated).find(card => card.id === id);
        if (entry) setCard(entry);
        if (entry || payload.full || payload.removed.includes(id)) void current.current?.refresh(Boolean(entry));
        if (payload.full || payload.updated.length || payload.removed.length) setLinkRevision(revision => revision + 1);
      })),
    ]).then(() => invoke('editor_window_context')).then(result => {
      if (!live) return;
      currentId.current = result.card.id;
      current.current = sideDocument(currentId.current, result.text, actions);
      setCard(result.card);
      setVaultKey(result.vaultKey);
      setPortrait(paperOrientation(result.text));
    }).catch(error => { if (live) setStatus(String(error)); });
    invoke('can_print').then(value => { if (live) setPrintSupported(value); }).catch(() => {});
    return () => {
      live = false;
      stops.forEach(stop => stop());
      current.current?.dispose();
    };
  }, []);

  function shortcut(event) {
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      if (!busy) void run(document => document.flush(true));
    } else if (key === 'p' && printSupported) {
      event.preventDefault();
      if (card) void output('print_card');
    } else if (key === 'q') {
      event.preventDefault();
      void invoke('request_quit').catch(error => setStatus(String(error)));
    }
  }

  return <div style={{ height: '100%', display: 'grid' }} onKeyDown={shortcut}>
    <WorkspaceSplit arrangement={arrangement} writingOnly={!inspector}>
      <div className="writing-panes"><div className="writing-pane-slot">
        <section id="writing-pane" className="work-area detached-editor" aria-label="Detached card editor">
          <header className="card-header">
            <div className="card-heading" draggable={Boolean(card && !busy)}
              title={card ? 'Drag to the main tab bar to return this card' : undefined}
              onDragStart={event => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData(DETACHED_TAB_TYPE, getCurrentWebviewWindow().label);
              }}><p id="card-path">{card?.id}</p><h1 id="card-title">{card?.title ?? 'Notebauer'}</h1></div>
            <div className="actions">
              <button disabled={!card || busy} onClick={() => setSource(value => !value)}>{source ? 'Live' : 'Source'}</button>
              <button disabled={!card} aria-pressed={inspector} onClick={() => setInspector(value => !value)}>
                {inspector ? 'Hide Inspector' : 'Show Inspector'}
              </button>
              <button disabled={!card || busy} onClick={() => output('export_pdf')}>Export PDF</button>
              {printSupported && <button disabled={!card || busy} onClick={() => output('print_card')}>Print</button>}
              <button disabled={!card || busy} onClick={returnToMain}>Move to Main Window</button>
            </div>
          </header>
          {card && <SideEditor tab={card} group="detached" active busy={busy} source={source} document={current.current}
            actions={actions} saveLabel="Save" />}
          {status && <p className="workspace-status" role="status">{status}</p>}
        </section>
      </div></div>
      <CardPreview key={card?.id} card={card} getText={getText} schedule={previewSchedule} enabled={inspector}
        portrait={portrait} setPortrait={changePortrait} fontSize={fontSize} setFontSize={value => {
          setFontSize(value);
          localStorage.setItem('card-font-size', String(value));
        }} color={color} busy={busy} layout={layout} changeLayout={value => {
          setLayout(value);
          localStorage.setItem('card-layout', JSON.stringify(value));
        }} document={documentOutputSelected} documentOnly={Boolean(card?.manuscript)} changeDocument={value => {
          setDocumentOutput(value);
          localStorage.setItem('card-output-mode', value ? 'document' : 'card');
        }} vaultKey={vaultKey} linkRevision={linkRevision}
        openCard={({ id }) => actions.current.followLink('/' + id.replace(/\.md$/i, ''), true)}
        followLink={actions.current.followLink} />
    </WorkspaceSplit>
  </div>;
}
