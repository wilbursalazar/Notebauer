import { preparePreview } from '../shared/pdf-preview.mjs';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Printing } from './printing';

export const prepareMobilePreview: Printing['preparePreview'] = (data, stage, options) =>
  preparePreview(data, stage, { ...options, anchor: undefined }, {
    worker,
    assets: new URL(/* @vite-ignore */ '../typst-mobile/pdfjs/', import.meta.url),
  });
