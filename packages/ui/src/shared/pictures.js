// Pictures in a card, on the phone and the desktop: from the bar's Picture button (Photos, camera, Files), pasted,
// or dropped on the card. Each is copied into Attachments (add_image) and shown on a line of its own.
import { invoke } from '../desktop/backend.js';
import { pictureEdit } from '../mobile/mobile-model.js';

const KEPT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

export const pictureFiles = data => [...(data?.files ?? [])].filter(file => file.type.startsWith('image/') || /\.(heic|heif|tiff?)$/i.test(file.name));
/** What is pasted is a picture: words copied with a picture of themselves (Word, Numbers) are words, but a file copied in Finder comes with its name. */
export const pastedPictures = data => {
  const files = pictureFiles(data), words = data?.getData('text/plain').trim() ?? '';
  return !words || words.split(/[\r\n]+/).every(line => files.some(file => line === file.name || line.endsWith(`/${file.name}`))) ? files : [];
};
const stamp = () => { const now = new Date(), two = n => String(n).padStart(2, '0');
  return `Picture ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} at ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`; };

/** A format cards can show: iPhone photos (HEIC) and other kinds the system can read become JPEG. */
async function asKept(file) {
  // The clipboard calls every picture "image.png".
  const stem = /^image\.\w+$/.test(file.name ?? '') ? stamp() : file.name?.replace(/\.[^.]*$/, '') || stamp();
  if (KEPT[file.type]) return { name: `${stem}.${KEPT[file.type]}`, bytes: new Uint8Array(await file.arrayBuffer()) };
  const url = URL.createObjectURL(file);
  try {
    const image = Object.assign(new Image(), { src: url });
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
    canvas.getContext('2d').drawImage(image, 0, 0);
    const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.92));
    if (!blob) throw new Error('empty');
    return { name: `${stem}.jpg`, bytes: new Uint8Array(await blob.arrayBuffer()) };
  } catch {
    // The Mac itself reads what its browser engine can't (iPhone photos, TIFF).
    const bytes = await invoke('picture_jpeg', { bytes: new Uint8Array(await file.arrayBuffer()) }).catch(() => null);
    if (bytes) return { name: `${stem}.jpg`, bytes };
    throw new Error(`Couldn't read the picture “${file.name || stem}”.`);
  } finally { URL.revokeObjectURL(url); }
}

/** The system's own picker: Photo Library, Take Photo, Choose File. */
function choosePictures() {
  return new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, className: 'nb-image-picker', hidden: true });
    const done = files => { input.remove(); resolve(files); };
    input.addEventListener('cancel', () => done([]));
    input.addEventListener('change', () => done([...(input.files ?? [])]));
    document.body.append(input);
    input.click();
  });
}

/** Puts pictures into the text around `at` (null: the cursor), never in the frontmatter. */
function insertPictures(editor, markdown, at) {
  editor.flashcard(view => {
    const text = view.state.doc.toString();
    const header = /^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)?.[0].length ?? 0;
    const place = Math.min(text.length, Math.max(header, at ?? view.state.selection.main.head));
    const { changes, caret } = pictureEdit(text, place, markdown);
    view.dispatch({ changes, selection: { anchor: Math.min(caret, text.length - (changes.to - changes.from) + changes.insert.length) }, scrollIntoView: true, userEvent: 'input.paste' });
  });
}

/** Links to dropped files, where they were dropped; never on a picture's own line, which would stop it being drawn. */
export function insertLinks(editor, links, at) {
  const text = editor.text(), place = Math.min(at ?? text.length, text.length);
  const from = text.lastIndexOf('\n', place - 1) + 1, stop = text.indexOf('\n', place);
  if (/^[ \t]*!\[[^\]\n]*\]\([^)\n]*\)[ \t]*$/.test(text.slice(from, stop < 0 ? text.length : stop))) insertPictures(editor, [links.join(' ')], place);
  else editor.insertText(links.join(' '), place);
}

/**
 * The desktop: pictures dropped on, or pasted into, any card a window shows. `cardAt(element)` names the card there:
 * { id, editor, external, end } (`end`: a place with no text of its own, the preview, adds at the end), or null.
 */
export function takePictures({ cardAt, say }) {
  const add = async (files, card, at) => {
    if (card.external) { say('Pictures can be added to cards inside the vault.'); return; }
    try {
      const markdown = [];
      for (const file of files) markdown.push(await invoke('add_image', { id: card.id, ...await asKept(file) }));
      if (!card.current()) { say('Another card was opened. The picture is in Attachments.'); return; }
      insertPictures(card.editor, markdown, at);
    } catch (error) { say(String(error?.message ?? error)); }
  };
  const paste = event => {
    const files = pastedPictures(event.clipboardData), card = files.length ? cardAt(event.target) : null;
    if (!card || card.end) return;
    event.preventDefault(); event.stopPropagation();
    void add(files, card, null);
  };
  const drop = event => {
    const files = pictureFiles(event.dataTransfer), card = files.length ? cardAt(event.target) : null;
    if (!card) return;
    event.preventDefault(); event.stopPropagation();
    void add(files, card, card.end ? card.editor.text().length : card.editor.positionAt(event.clientX, event.clientY));
  };
  window.addEventListener('paste', paste, true);
  window.addEventListener('drop', drop, true);
  return () => { window.removeEventListener('paste', paste, true); window.removeEventListener('drop', drop, true); };
}

/** `id()` is the card's file; a new card is saved first (`save`), since a picture's address depends on where the card is. */
export function pictures({ editor, id, save, say }) {
  const add = async (files, at = null) => {
    if (!files.length) return;
    try {
      if (!id()) await save();
      if (!id()) { say('Give this a title first, then add the picture.'); return; }
      const markdown = [];
      for (const file of files) markdown.push(await invoke('add_image', { id: id(), ...await asKept(file) }));
      if (editor.current) insertPictures(editor.current, markdown, at);
    } catch (error) { say(String(error?.message ?? error)); }
  };
  return {
    choose: () => { void choosePictures().then(files => add(files)); },
    /** Paste and drop of picture files on `host`; anything else is left to the editor. */
    listen(host) {
      const paste = event => {
        const files = pastedPictures(event.clipboardData);
        if (!files.length) return;
        event.preventDefault(); event.stopPropagation();
        void add(files);
      };
      const over = event => {
        if (![...(event.dataTransfer?.items ?? [])].some(item => item.kind === 'file' && item.type.startsWith('image/'))) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      };
      const drop = event => {
        const files = pictureFiles(event.dataTransfer);
        if (!files.length) return;
        event.preventDefault(); event.stopPropagation();
        void add(files, editor.current?.positionAt(event.clientX, event.clientY) ?? null);
      };
      host.addEventListener('paste', paste, true);
      host.addEventListener('dragover', over, true);
      host.addEventListener('drop', drop, true);
      return () => { host.removeEventListener('paste', paste, true); host.removeEventListener('dragover', over, true); host.removeEventListener('drop', drop, true); };
    },
  };
}
