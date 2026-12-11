// Game controllers for studying (Sony DualSense and DualShock 4 first, any "standard" pad works).
// macOS, Windows and Linux pair the controller over Bluetooth; the browser's Gamepad API then reports it.
import { useEffect, useRef, useState } from 'react';

// The W3C "standard" layout, which Chromium uses for Sony pads.
export const BUTTON = { cross: 0, circle: 1, square: 2, triangle: 3, l1: 4, r1: 5, l2: 6, r2: 7, create: 8, options: 9,
  l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15, ps: 16, touchpad: 17 };

export function isSony(id = '') { return /054c|dualsense|dualshock|^wireless controller|playstation/i.test(id); }
export function padName(id = '') {
  if (/0ce6|dualsense/i.test(id)) return /0df2|edge/i.test(id) ? 'DualSense Edge' : 'DualSense';
  if (/05c4|09cc|dualshock|^wireless controller/i.test(id)) return 'DualShock 4';
  return id.replace(/\s*\(.*\)\s*$/, '').trim() || 'Controller';
}

/** Buttons that went down since the last poll. */
export function pressedSince(previous, buttons) {
  const out = [];
  buttons.forEach((button, index) => { if ((button?.pressed || button?.value > 0.6) && !previous[index]) out.push(index); });
  return out;
}

/** The first connected pad, preferring a Sony one. */
function currentPad() {
  const pads = [...(navigator.getGamepads?.() ?? [])].filter(pad => pad?.connected);
  return pads.find(pad => isSony(pad.id)) ?? pads[0] ?? null;
}

export function rumble(kind = 'tap') {
  const pad = currentPad();
  const effect = { tap: [60, 0.0, 0.35], again: [140, 0.7, 0.3], done: [220, 0.5, 0.5] }[kind] ?? [60, 0, 0.3];
  pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: effect[0], strongMagnitude: effect[1], weakMagnitude: effect[2] }).catch?.(() => {});
}

/** The connected controller's name (or null), live. */
export function useController() {
  const [name, setName] = useState(() => { const pad = typeof navigator !== 'undefined' ? currentPad() : null; return pad ? padName(pad.id) : null; });
  useEffect(() => {
    const check = () => { const pad = currentPad(); setName(pad ? padName(pad.id) : null); };
    window.addEventListener('gamepadconnected', check);
    window.addEventListener('gamepaddisconnected', check);
    const timer = setInterval(check, 2000); // some pads only appear after a button press
    return () => { window.removeEventListener('gamepadconnected', check); window.removeEventListener('gamepaddisconnected', check); clearInterval(timer); };
  }, []);
  return name;
}

/** Calls onPress(buttonIndex) for each button pressed while `active`. */
export function useGamepadButtons(onPress, active = true) {
  const handler = useRef(onPress);
  handler.current = onPress;
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !navigator.getGamepads) return undefined;
    let frame = 0, previous = null;
    const poll = () => {
      const pad = currentPad();
      if (pad) {
        const now = pad.buttons.map(button => Boolean(button?.pressed || button?.value > 0.6));
        // The first poll only records what is already held, so a held button doesn't fire.
        if (previous && document.hasFocus()) for (const index of pressedSince(previous, pad.buttons)) handler.current(index);
        previous = now;
      } else previous = null;
      frame = requestAnimationFrame(poll);
    };
    frame = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frame);
  }, [active]);
}
