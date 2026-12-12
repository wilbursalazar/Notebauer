// The iPhone's taps of feedback (UIFeedbackGenerator through the app's NotebauerHaptics plugin):
// a long-press menu opening, a swipe crossing the point where letting go trashes the card, a new card.
// Anywhere else (the desktop, the browser, the mobile check) they do nothing.
import { Capacitor, registerPlugin } from '@capacitor/core';

const native = Capacitor.isNativePlatform?.() && Capacitor.isPluginAvailable?.('NotebauerHaptics')
  ? registerPlugin('NotebauerHaptics') : null;
const quietly = promise => { promise?.catch?.(() => {}); };

export const haptics = {
  /** A firm tap: a menu or sheet appears under the finger. */
  press: () => quietly(native?.impact({ style: 'medium' })),
  /** A light tap: a threshold crossed while dragging. */
  tick: () => quietly(native?.selection()),
  /** Done: something was created or moved. */
  done: () => quietly(native?.notify({ type: 'success' })),
};
