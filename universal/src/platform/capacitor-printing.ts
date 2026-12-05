import { registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { body, orientation, printLinkLookup, printLinkMetadata } from '../../../electron/card-format.js';
import { cardID } from '../../../electron/card-number.mjs';
import { sizes, typstJob } from '../../../electron/typst-job.mjs';
import { typeset } from '../mobile-typeset';
import type { Printing, PrintOptions } from '../printing';
import { capacitorVault, savePDFBesideNote } from './capacitor';

const native = registerPlugin<{
  print(options: { uri: string; title: string; width: number; height: number }): Promise<{ printed: boolean }>;
  openExternal(options: { url: string }): Promise<void>;
}>('NotebauerPrint');

const preview: Printing['preview'] = async (document, paper, options) => ({
  data: await typeset(typstJob([document], paper, options, true)), engine: 'typst',
});

function encode(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

async function cachePDF(title: string, bytes: Uint8Array) {
  const folder = `NotebauerPrint/${crypto.randomUUID()}`;
  const name = title.replace(/[\\/:\u0000-\u001f]/g, '_').trim() || 'Notebauer';
  const { uri } = await Filesystem.writeFile({
    path: `${folder}/${name}.pdf`, directory: Directory.Cache, data: encode(bytes), recursive: true,
  });
  return { folder, uri };
}

export const capacitorPrinting: Printing = {
  async context(document, cards, fallback) {
    const paper = /^Workspaces\/Exposition\//i.test(document.id) ? 'document' : orientation(document.text, fallback);
    const byPath = printLinkLookup(cards.map(({ id }) => ({ id, title: id, cardID: null })));
    const links: PrintOptions['links'] = printLinkMetadata(document.text, byPath);
    const referenced = new Set(Object.values(links ?? {}).map(card => card.title));
    const details = new Map(await Promise.all(cards.filter(card => referenced.has(card.id) && card.cardID === undefined).map(async card => {
      try {
        const text = card.id === document.id ? document.text : card.text ?? (await capacitorVault.read(card.id)).text;
        const content = body(text);
        const title = /^#[ \t]+([^\r\n]+)$/m.exec(content)?.[1].trim() || card.title;
        return [card.id, { ...card, title, cardID: cardID(card.id, text.slice(0, text.length - content.length)) }] as const;
      } catch {
        return [card.id, { ...card, cardID: cardID(card.id) }] as const;
      }
    })));
    const lookup = printLinkLookup(cards.map(card => details.get(card.id) ?? card));
    return { paper, links: printLinkMetadata(document.text, lookup) };
  },
  preview,
  async preparePreview(data, stage, options) {
    const { prepareMobilePreview } = await import('../mobile-pdf-view');
    return prepareMobilePreview(data, stage, options);
  },
  async exportPDF(document, paper, options) {
    const bytes = await typeset(typstJob([document], paper, options));
    const { uri } = await cachePDF(document.title, bytes);
    try { await Share.share({ files: [uri], title: document.title }); }
    catch (error) {
      if (error instanceof Error && /^share canceled$/i.test(error.message)) return false;
      throw error;
    }
    return 'typst';
  },
  async saveBeside(document, paper, options) {
    const bytes = await typeset(typstJob([document], paper, options));
    return { name: await savePDFBesideNote(document.id, encode(bytes)), engine: 'typst' };
  },
  async print(document, paper, options) {
    const bytes = await typeset(typstJob([document], paper, options));
    const { uri, folder } = await cachePDF(document.title, bytes);
    const [width, height] = sizes[paper];
    try {
      return (await native.print({ uri, title: document.title, width, height })).printed;
    } finally {
      await Filesystem.rmdir({ path: folder, directory: Directory.Cache, recursive: true }).catch(() => {});
    }
  },
  openExternal: url => native.openExternal({ url }),
};
