import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    dedupe: [
      '@codemirror/autocomplete', '@codemirror/commands', '@codemirror/lang-markdown',
      '@codemirror/language', '@codemirror/state', '@codemirror/view',
    ],
  },
});
