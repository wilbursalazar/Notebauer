// Typesetter backed by the Typst WebAssembly compiler in a worker, with bundled fonts and
// packages. Runs the same on desktop and mobile.
import { grayscalePdf } from '@notebauer/core/gray-pdf.ts';
import type { Typesetter } from '@notebauer/core/typeset.ts';
import { typeset } from '../mobile/mobile-typeset.ts';

export const wasmTypesetter: Typesetter = {
  // Black only: drawings that name colors are turned gray, as Swift does with Gray Tone.
  compile: async job => {
    const pdf = await typeset(job.files, job.binary);
    return job.gray ? grayscalePdf(pdf) : pdf;
  },
};
