// The small pieces every mobile screen uses: a menu at the finger, a sheet, and a sheet that asks for a name.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * A tap beside a menu or sheet closes it, and the whole tap is spent on that: gone on touch-down, the rest of the tap would land in the
 * card beneath and raise the keyboard. A finger still held from the long press that opened a menu didn't press here, so lifting it does nothing.
 */
function useTapOutside(close) {
  const pressed = useRef(false);
  return {
    onPointerDown: event => { pressed.current = event.target === event.currentTarget; },
    onClick: event => { if (pressed.current && event.target === event.currentTarget) close(); pressed.current = false; },
  };
}

/** `items`: [label, run, destructive?]. It closes before it runs, so an item may open another menu or sheet. */
export function ActionMenu({ at, items, close }) {
  const menu = useRef(null);
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  // Kept on the screen by its real size (long names, large text, a phone held sideways); taller than that, it scrolls.
  useLayoutEffect(() => {
    const { offsetWidth, offsetHeight } = menu.current;
    setPlace({ left: Math.max(8, Math.min(at.x, window.innerWidth - offsetWidth - 10)), top: Math.max(8, Math.min(at.y, window.innerHeight - offsetHeight - 16)) });
  }, [at.x, at.y, items.length]);
  // Turned or resized (Split View), what it points at has moved: it closes, as iOS's own menus do. The keyboard changes only the height.
  useEffect(() => {
    const width = window.innerWidth, resized = () => { if (window.innerWidth !== width) close(); };
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  return <div className="m-scrim m-scrim-clear" {...useTapOutside(close)}>
    <ul ref={menu} className="m-menu" role="menu" style={place}>
      {items.map(([label, run, destructive, mark]) => <li key={label}><button role="menuitem" className={destructive ? 'm-destructive' : undefined}
        onClick={() => { close(); run(); }}>{mark?.color && <span className="m-row-color m-menu-color" data-color={mark.color} />}{label}{mark?.checked && <span className="m-menu-check" aria-label="chosen">✓</span>}</button></li>)}
    </ul>
  </div>;
}

export function Sheet({ title, close, children, done }) {
  useEffect(() => {
    const escape = event => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [close]);
  return <div className="m-scrim" {...useTapOutside(close)}>
    <section className="m-sheet" role="dialog" aria-modal="true" aria-label={title}>
      <header className="m-sheet-bar"><span /><h2>{title}</h2><button className="m-text-button" onClick={close}>{done ?? 'Done'}</button></header>
      <div className="m-scroll">{children}</div>
    </section>
  </div>;
}

/** Asks for one name. `done` may refuse by throwing; what it says is shown and the name stays. */
export function NameSheet({ title, label, hint, initial = '', action, done, close }) {
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async event => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    try { await done(name.trim()); close(); }
    catch (error) { setProblem(String(error?.message ?? error).replace(/^Error: /, '')); setBusy(false); }
  };
  return <Sheet title={title} close={close} done="Cancel">
    <form className="m-name" onSubmit={submit}>
      <input autoFocus aria-label={label} placeholder={hint ?? label} value={name} maxLength={160} onFocus={event => event.target.select()}
        onChange={event => { setName(event.target.value); setProblem(''); }} />
      {problem && <p className="m-problem">{problem}</p>}
      <button type="submit" className="m-prominent" disabled={busy || !name.trim()}>{action}</button>
    </form>
  </Sheet>;
}
