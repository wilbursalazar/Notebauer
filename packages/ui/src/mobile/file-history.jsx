// File History on iPhone and iPad: a card's earlier texts (history.js), one read in full, and put back.
import React, { useEffect, useState } from 'react';
import { Sheet } from './parts.jsx';
import { bodyOf, difference, history } from './history.js';

const when = at => {
  const date = new Date(at), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString([], { day: 'numeric', month: 'long', ...(days > 300 ? { year: 'numeric' } : {}) })}, ${time}`;
};

/** `text()`: the card as it is now. `restore(body)` resolves true once it is saved. */
export function HistorySheet({ vault, id, text, restore, close }) {
  const [versions, setVersions] = useState(null);
  const [shown, setShown] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { history.versions(vault, id, text()).then(setVersions, () => setVersions([])); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function putBack() {
    setBusy(true);
    if (await restore(bodyOf(shown.text)).catch(() => false)) { close(); return; }
    setProblem('The earlier text is in the card, but it isn’t saved yet. Your words are kept on this device.');
    setBusy(false);
  }
  if (shown) return <Sheet title={when(shown.at)} close={() => { setShown(null); setProblem(''); }} done="Back">
    <button className="m-prominent m-history-restore" disabled={busy} onClick={() => void putBack()}>Restore This Text</button>
    {problem && <p className="m-problem" role="alert">{problem}</p>}
    <pre className="m-history-text">{bodyOf(shown.text).trim()}</pre>
  </Sheet>;
  return <Sheet title="File History" close={close}>
    {versions?.length > 0 && <ul className="m-list m-inset m-history">
      {versions.map(version => <li key={version.at}><button onClick={() => setShown(version)}>
        <span>{when(version.at)}<small>{difference(version, text())}</small></span></button></li>)}
    </ul>}
    {versions && <p className="m-footnote">{versions.length ? 'The text as it was before you changed it here, kept on this device only. Restoring keeps what you have now as a version too.'
      : 'No earlier versions yet. When you change this on this device, the text it had before is kept here.'}</p>}
  </Sheet>;
}
