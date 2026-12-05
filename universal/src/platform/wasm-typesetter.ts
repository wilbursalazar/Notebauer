// Typesetter backed by the Typst WebAssembly compiler in a worker, with bundled fonts and
// packages. Runs the same on desktop and mobile.
import type { Typesetter } from '../core/typeset.ts';
import { typeset } from '../mobile-typeset.ts';

export const wasmTypesetter: Typesetter = {
  // Interim: black-and-white drawings are not converted to grayscale yet (job.gray).
  compile: job => typeset(job.files),
};
