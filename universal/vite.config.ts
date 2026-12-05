import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: mode === 'mobile' ? '.mobile-assets' : false,
  worker: { format: 'es' },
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
