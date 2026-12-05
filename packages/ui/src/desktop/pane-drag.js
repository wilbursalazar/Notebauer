// Pane dividers, Logseq-smooth: the size follows the pointer once per frame (not once per event),
// transitions and text selection pause while dragging, and the size is saved when the drag ends.
// Dragging a pane well past its minimum closes it, as the button does.

/** How far past its minimum a pane must be dragged before letting go closes it. */
export const COLLAPSE_SLACK = 70;

/** True when a pane dragged to `proposed` (unclamped) should close on release. */
export function shouldCollapse(proposed, minimum, slack = COLLAPSE_SLACK) {
  return Number.isFinite(proposed) && proposed < minimum - slack;
}

/**
 * Start a divider drag from a pointerdown. `onMove(delta)` runs at most once per animation frame with
 * the pointer's travel along `axis`; `onEnd(delta, canceled)` runs once when the drag finishes.
 */
export function startPaneDrag(event, { axis = 'x', onMove, onEnd }) {
  const target = event.currentTarget;
  const id = event.pointerId;
  const read = pointer => axis === 'y' ? pointer.clientY : pointer.clientX;
  const start = read(event);
  let latest = start, frame = 0, done = false;
  target.setPointerCapture?.(id);
  const root = document.documentElement;
  const classes = ['nb-resizing', axis === 'y' ? 'nb-resizing-y' : 'nb-resizing-x'];
  root.classList.add(...classes);
  const move = pointer => {
    if (pointer.pointerId !== id) return;
    latest = read(pointer);
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; onMove?.(latest - start); });
  };
  const end = finish => {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    for (const [name, listener] of listeners) target.removeEventListener(name, listener);
    root.classList.remove(...classes);
    onMove?.(latest - start);
    onEnd?.(latest - start, finish?.type === 'pointercancel');
  };
  const listeners = [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['lostpointercapture', end]];
  for (const [name, listener] of listeners) target.addEventListener(name, listener);
}
