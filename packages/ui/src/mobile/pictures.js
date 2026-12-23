// Pictures in a card: from the bar's Picture button (Photos, camera, Files), pasted, or dropped on the text.
// Each is copied into Attachments (add_image, as on the Mac) and shown on a line of its own.
import { invoke } from '../desktop/backend.js';
import { pictureEdit } from './mobile-model.js';

const KEPT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

export const pictureFiles = data => [...(data?.files ?? [])].filter(file => file.type.startsWith('image/'));

/** A format cards can show: iPhone photos (HEIC) and other kinds the system can read become JPEG. */
async function asKept(file) {
  const stem = file.name?.replace(/\.[^.]*$/, '') || 'Picture';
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
  } catch { throw new Error(`Couldn't read the picture “${file.name || stem}”.`); } finally { URL.revokeObjectURL(url); }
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

/** `id()` is the card's file; a new card is saved first (`save`), since a picture's address depends on where the card is. */
export function pictures({ editor, id, save, say }) {
  const add = async (files, at = null) => {
    if (!files.length) return;
    try {
      if (!id()) await save();
      if (!id()) { say('Give this a title first, then add the picture.'); return; }
      const markdown = [];
      for (const file of files) markdown.push(await invoke('add_image', { id: id(), ...await asKept(file) }));
      editor.current?.flashcard(view => {
        const text = view.state.doc.toString();
        // Never in the frontmatter.
        const header = /^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)?.[0].length ?? 0;
        const place = Math.min(text.length, Math.max(header, at ?? view.state.selection.main.head));
        const { changes, caret } = pictureEdit(text, place, markdown);
        view.dispatch({ changes, selection: { anchor: Math.min(caret, text.length - (changes.to - changes.from) + changes.insert.length) }, scrollIntoView: true, userEvent: 'input.paste' });
      });
    } catch (error) { say(String(error?.message ?? error)); }
  };
  return {
    choose: () => { void choosePictures().then(files => add(files)); },
    /** Paste and drop of picture files on `host`; anything else is left to the editor. */
    listen(host) {
      const paste = event => {
        const files = pictureFiles(event.clipboardData);
        // Text copied with a picture of itself (Word, Numbers) is text.
        if (!files.length || event.clipboardData.getData('text/plain')) return;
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
