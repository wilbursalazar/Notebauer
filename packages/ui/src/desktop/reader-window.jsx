import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { getCurrentWebviewWindow } from './backend.js';
import { FlashcardBoxHost } from './flashcard-box.jsx';
import PdfReader from './reader.jsx';

export default function ReaderWindow() {
  const [context, setContext] = useState(null);
  const [destination, setDestination] = useState(null);
  const [status, setStatus] = useState('');
  const lastPage = useRef(null);

  const act = useCallback(action => {
    return invoke('reader_window_action', { action }).catch(error => setStatus(String(error)));
  }, []);
  const rememberPage = useCallback((_id, page) => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    void act({ type: 'page', page });
  }, [act]);

  useEffect(() => {
    let disposed = false;
    let unlisten;
    getCurrentWebviewWindow().listen('reader-window-reveal', ({ payload }) => setDestination(payload))
      .then(stop => {
        if (disposed) stop();
        else {
          unlisten = stop;
          return invoke('reader_window_context').then(value => { if (!disposed) setContext(value); });
        }
      }).catch(error => { if (!disposed) setStatus(String(error)); });
    const quit = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'q') {
        event.preventDefault();
        void invoke('request_quit').catch(error => setStatus(String(error)));
      }
    };
    window.addEventListener('keydown', quit);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('keydown', quit);
    };
  }, []);

  return <>
    {context && <PdfReader source={context.source} destination={destination}
      vaultKey={context.vaultKey} expanded parentCard={context.parentCard}
      rememberPage={rememberPage} close={() => act({ type: 'close' })}
      returnToEditor={({ page, highlight }) => act({ type: 'return', page, highlight })}
      showReaderCard={(card, open, { made = false } = {}) => act({ type: 'card', id: card.id, open, made })} />}
    {context && <FlashcardBoxHost vaultKey={context.vaultKey} openCard={card => act({ type: 'card', id: card.id, open: true })} />}
    {status && <p role="status">{status}</p>}
  </>;
}
