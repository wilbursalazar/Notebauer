import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  // Fonts and Typst packages for the shared typesetter (scripts/stage-mobile-typst.mjs).
  publicDir: '.mobile-assets',
  worker: { format: 'es' },
  build: {
    outDir: mode === 'mobile' ? 'dist-mobile' : 'dist',
    commonjsOptions: { include: [/node_modules/, /shared\/card-format\.cjs$/, /desktop\/addon-csv\.cjs$/, /desktop\/source-lookup\.cjs$/] },
    rollupOptions: {
      output: {
        // The worker needs a JavaScript MIME type on older iOS asset handlers.
        assetFileNames: asset => asset.names.includes('pdf.worker.min.mjs')
          ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
      },
    },
  },
}));
