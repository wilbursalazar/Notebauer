import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import SideEditor, { sideDocument } from './side-editor.jsx';
import { headingLine } from './card-links.js';
import { savedCardLayout } from './card-formatting.jsx';
import { cardFontSizes, initialPortrait } from './preview.jsx';

export default function EditorWindow() {
  const [card, setCard] = useState(null);
  const [source, setSource] = useState(() => localStorage.getItem('editor-source-mode') === 'source');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [printSupported, setPrintSupported] = useState(false);
  const current = useRef(null);
  const currentId = useRef(null);
  const fileRequest = useRef(null);
  const working = useRef(false);
  const actions = useRef({
    sideSaved: setCard,
    sideRefreshed: () => {},
    schedulePreviewFor: () => {},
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
      const size = Number(localStorage.getItem('card-font-size'));
      const completed = await invoke(command, {
        id: card.id,
        text,
        portrait: initialPortrait({ raw: text }, localStorage.getItem('card-orientation') === 'portrait'),
        fontSize: cardFontSizes.includes(size) ? size : 9,
        color: localStorage.getItem('print-ink') === 'color',
        layout: savedCardLayout(),
        document: card.manuscript || localStorage.getItem('card-output-mode') === 'document',
      });
      if (completed) {
        if (command === 'print_card' && !card.manuscript) await invoke('editor_window_printed');
        setStatus(command === 'print_card' ? 'Print job completed' : 'PDF exported');
      }
      return completed;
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
      })),
    ]).then(() => invoke('editor_window_context')).then(result => {
      if (!live) return;
      currentId.current = result.card.id;
      current.current = sideDocument(currentId.current, result.text, actions);
      setCard(result.card);
    }).catch(error => { if (live) setStatus(String(error)); });
    invoke('can_print').then(value => { if (live) setPrintSupported(value); }).catch(() => {});
    return () => {
      live = false;
      stops.forEach(stop => stop());
      current.current?.dispose();
    };
  }, []);

  return <section className="work-area detached-editor" aria-label="Detached card editor" onKeyDown={event => {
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
  }}>
    <header className="card-header">
      <div className="card-heading"><p id="card-path">{card?.id}</p><h1 id="card-title">{card?.title ?? 'Notebauer'}</h1></div>
      <div className="actions">
        <button disabled={!card || busy} onClick={() => setSource(value => !value)}>{source ? 'Live' : 'Source'}</button>
        <button disabled={!card || busy} onClick={() => output('export_pdf')}>Export PDF</button>
        {printSupported && <button disabled={!card || busy} onClick={() => output('print_card')}>Print</button>}
        <button disabled={!card || busy} onClick={returnToMain}>Move to Main Window</button>
      </div>
    </header>
    {card && <SideEditor tab={card} group="detached" active busy={busy} source={source} document={current.current}
      actions={actions} saveLabel="Save" />}
    {status && <p className="workspace-status" role="status">{status}</p>}
  </section>;
}
