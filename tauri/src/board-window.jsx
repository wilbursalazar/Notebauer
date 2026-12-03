import React, { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import Boards from './boards.jsx';
import { savedCardLayout } from './card-formatting.jsx';
import { cardFontSizes } from './preview.jsx';

function boardAppearance() {
  const size = Number(localStorage.getItem('card-font-size'));
  return {
    fontSize: cardFontSizes.includes(size) ? size : 9,
    color: localStorage.getItem('print-ink') === 'color',
    portrait: localStorage.getItem('card-orientation') === 'portrait',
    layout: savedCardLayout(),
  };
}

function changedCards(cards, change) {
  if (change.full) return change.full;
  if (!change.updated.length && !change.removed.length) return cards;
  const next = new Map(cards.map(card => [card.id, card]));
  for (const id of change.removed) next.delete(id);
  for (const card of change.updated) next.set(card.id, card);
  return [...next.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export default function BoardWindow() {
  const [context, setContext] = useState(null);
  const [target, setTarget] = useState(null);
  const [cards, setCards] = useState([]);
  const [revision, setRevision] = useState(0);
  const [appearance, setAppearance] = useState(boardAppearance);
  const [problem, setProblem] = useState('');
  const manuscripts = useMemo(() => cards.filter(card => card.manuscript), [cards]);

  useEffect(() => {
    const view = getCurrentWebviewWindow();
    let closed = false;
    let session;
    let selected = false;
    let queued = [];
    const stops = [];
    async function track(registration) {
      const stop = await registration;
      if (closed) stop();
      else stops.push(stop);
    }
    function apply(change) {
      if (closed || change.session !== session) return;
      if (change.error) setProblem(String(change.error));
      if (change.boards_changed) setRevision(value => value + 1);
      setCards(previous => changedCards(previous, change));
    }
    Promise.all([
      track(view.listen('board-window-select', ({ payload }) => {
        selected = true;
        if (!closed) setTarget(payload);
      })),
      track(listen('vault-changed', ({ payload }) => {
        if (session === undefined) queued.push(payload);
        else apply(payload);
      })),
    ]).then(() => invoke('board_window_context')).then(value => {
      if (closed) return;
      session = value.session;
      setCards(value.cards);
      if (!selected) setTarget(value.target);
      setContext(value);
      queued.forEach(apply);
      queued = [];
    }).catch(error => { if (!closed) setProblem(String(error)); });
    const updateAppearance = () => setAppearance(boardAppearance());
    const quit = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'q') {
        event.preventDefault();
        void invoke('request_quit').catch(error => setProblem(String(error)));
      }
    };
    window.addEventListener('storage', updateAppearance);
    window.addEventListener('keydown', quit);
    return () => {
      closed = true;
      for (const stop of stops) stop();
      window.removeEventListener('storage', updateAppearance);
      window.removeEventListener('keydown', quit);
    };
  }, []);

  return <>
    {context && <Boards vaultKey={context.vaultKey} cards={cards} boardChanges={revision} target={target}
      closeWindow={() => void getCurrentWebviewWindow().destroy().catch(error => setProblem(String(error)))}
      manuscripts={manuscripts} {...appearance}
      openCard={entry => invoke('board_window_action', { action: { type: 'open', id: entry.id } }).then(() => true)}
      onSendResearch={(board, id, group, destination, section) => invoke('board_window_action', {
        action: { type: 'send', board, id, group, destination: destination.id, section },
      })}
      onCreatedCard={entry => setCards(previous => [...previous.filter(card => card.id !== entry.id), entry])} />}
    {problem && <p role="status">{problem}</p>}
  </>;
}
