import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// The desktop interface and the live editor share one copy of CodeMirror and pdf.js.
const shared = (name: string) => fileURLToPath(new URL(`../electron/node_modules/${name}`, import.meta.url));

export default defineConfig(({ mode }) => ({
  base: './',
  // Fonts and Typst packages for the shared typesetter (scripts/stage-mobile-typst.mjs).
  publicDir: '.mobile-assets',
  worker: { format: 'es' },
  resolve: {
    alias: [
      { find: /^@codemirror\/([\w-]+)$/, replacement: shared('@codemirror/$1') },
      { find: /^pdfjs-dist\//, replacement: shared('pdfjs-dist') + '/' },
    ],
  },
  build: {
    commonjsOptions: { include: [/node_modules/, /electron\/card-format\.js$/] },
    rollupOptions: {
      output: {
        // The worker needs a JavaScript MIME type on older iOS asset handlers.
        assetFileNames: asset => asset.names.includes('pdf.worker.min.mjs')
          ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
      },
    },
  },
}));
