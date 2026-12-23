import { defineConfig } from 'vite';

/**
 * iPhone and iPad: after a tap, WebKit keeps :hover on what is under the finger, so a tapped row (or the one
 * that moved into its place) stayed tinted. Every hover rule counts only where there is a real pointer.
 */
const hoverNeedsPointer = {
  postcssPlugin: 'hover-needs-pointer',
  Once(root: any, { AtRule }: any) {
    root.walkRules(/:hover/, (rule: any) => {
      if (/:not\([^)]*:hover|:is\([^)]*:hover/.test(rule.selector)) return; // says more than "hovered"
      if (rule.some((declaration: any) => ['opacity', 'visibility', 'display'].includes(declaration.prop))) return; // a tap may still reveal
      if (rule.parent.type === 'atrule' && /hover/.test(rule.parent.params)) return;
      const hovering = rule.selectors.filter((selector: string) => selector.includes(':hover'));
      const others = rule.selectors.filter((selector: string) => !selector.includes(':hover'));
      const media = new AtRule({ name: 'media', params: '(hover: hover)', source: rule.source });
      media.append(rule.clone({ selectors: hovering }));
      rule.after(media);
      if (others.length) rule.selectors = others; else rule.remove();
    });
  },
};

export default defineConfig(({ mode }) => ({
  base: './',
  // Fonts and Typst packages for the shared typesetter (scripts/stage-mobile-typst.mjs).
  publicDir: '.mobile-assets',
  worker: { format: 'es' },
  css: mode === 'mobile' ? { postcss: { plugins: [hoverNeedsPointer] } } : undefined,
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
