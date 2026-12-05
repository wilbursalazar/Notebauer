import { preparePreview } from '../../electron/pdf-preview.mjs';
import worker from '../../electron/node_modules/pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Printing } from './printing';

export const prepareMobilePreview: Printing['preparePreview'] = (data, stage, options) =>
  preparePreview(data, stage, { ...options, anchor: undefined }, {
    worker,
    assets: new URL(/* @vite-ignore */ '../typst-mobile/pdfjs/', import.meta.url),
  });
