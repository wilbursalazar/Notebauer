// The map under a finger or Pencil (iPad, iPhone). Its own handlers in map-view.jsx take pointers as they come and
// know one at a time; this sits in front of them and adds what a mouse does with a wheel, a second button and a
// double click: two fingers move and zoom, a held finger opens the menu, two taps are a double click.
import { useEffect } from 'react';

const HOLD = 450; // ms a finger rests before the menu
const STILL = 9; // points it may wander and still count as resting
const AGAIN = 340; // ms between two taps

/** `api.current`: { cancel(), pinch(factor, from, to), zoom(factor, x, y), edited() } */
export function useMapTouch(canvas, on, api) {
  useEffect(() => {
    const element = canvas.current;
    if (!on || !element) return undefined;
    const fingers = new Map();
    let pinch = null, hold = null, taken = false, start = null, tapped = null, twice = null;
    const mark = () => {
      const [a, b] = [...fingers.values()];
      return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])) };
    };
    const rest = () => { clearTimeout(hold); hold = null; };
    const finger = event => event.pointerType === 'touch' || event.pointerType === 'pen';
    const down = event => {
      if (!finger(event) || event.target.closest?.('textarea, input, select')) return;
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size === 1) {
        taken = false;
        const { target, clientX, clientY } = event;
        start = { target, x: clientX, y: clientY, time: event.timeStamp };
        rest();
        hold = setTimeout(() => {
          hold = null;
          taken = true;
          start = null;
          api.current.cancel();
          target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }));
        }, HOLD);
        return;
      }
      rest();
      start = null;
      taken = true;
      api.current.cancel();
      pinch = mark();
      event.stopPropagation();
    };
    const move = event => {
      if (!fingers.has(event.pointerId)) return;
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > STILL) { rest(); start = null; }
      if (!taken) return;
      event.stopPropagation();
      if (!pinch || fingers.size < 2) return;
      const now = mark();
      api.current.pinch(now.apart / pinch.apart, pinch.at, now.at);
      pinch = now;
    };
    const up = event => {
      if (!fingers.delete(event.pointerId)) return;
      rest();
      if (taken) {
        event.stopPropagation();
        pinch = fingers.size > 1 ? mark() : null;
        return;
      }
      if (event.type !== 'pointerup' || !start) { tapped = null; return; }
      if (tapped && event.timeStamp - tapped.time < AGAIN && Math.hypot(tapped.x - start.x, tapped.y - start.y) < 28) {
        twice = { target: start.target, x: event.clientX, y: event.clientY };
        tapped = null;
      } else tapped = { x: start.x, y: start.y, time: event.timeStamp };
    };
    // After the pointer events: stopping this one stops the click that would take the caret out of a new idea.
    let last = -1000, chose = -1000;
    const lifted = event => {
      last = event.timeStamp;
      if (taken) chose = event.timeStamp;
      if (event.target.closest?.('textarea, input, select')) return;
      if ((taken || twice) && event.cancelable) event.preventDefault();
      if (!twice) return;
      const { target, x, y } = twice;
      twice = null;
      (target.isConnected ? target : element).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    };
    // iOS still sends a mouse press for the first of two taps, after the second: it may not move the caret, nor put one in
    // the card that has just opened under the finger.
    const late = event => { if (event.isTrusted && event.timeStamp - last < 700 && !event.target.closest?.('textarea, input, select')) { event.preventDefault(); if (!element.contains(event.target)) event.stopPropagation(); } };
    // The menu opens under the held finger: lifting it is not a press of what lies there.
    const stray = event => { if (event.isTrusted && event.timeStamp - chose < 400) { event.preventDefault(); event.stopPropagation(); } };
    // A trackpad's pinch (Safari's gesture events; fingers on the glass send them too and are handled above).
    let scale = 1;
    const gesture = event => {
      event.preventDefault();
      if (event.type === 'gesturestart') scale = 1;
      if (!fingers.size && event.scale) { api.current.zoom(event.scale / scale, event.clientX, event.clientY); scale = event.scale; }
    };
    const keyboard = event => { if (event.detail?.overlap > 0) setTimeout(() => api.current.edited(), 120); };
    const listen = (type, run, options = { capture: true, passive: false }) => { element.addEventListener(type, run, options); return () => element.removeEventListener(type, run, options); };
    const stops = [listen('pointerdown', down), listen('pointermove', move), listen('pointerup', up), listen('pointercancel', up),
      listen('touchend', lifted), listen('gesturestart', gesture), listen('gesturechange', gesture), listen('gestureend', gesture)];
    window.addEventListener('notebauer-keyboard', keyboard);
    window.addEventListener('click', stray, true);
    window.addEventListener('mousedown', late, true);
    return () => { rest(); stops.forEach(stop => stop()); window.removeEventListener('notebauer-keyboard', keyboard); window.removeEventListener('click', stray, true); window.removeEventListener('mousedown', late, true); };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
}
