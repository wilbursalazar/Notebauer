// The source of the browser clipper's reader.js: Defuddle (MIT, github.com/kepano/defuddle) finds a page's article and
// writes it as Markdown. reader.js is committed ready-made; to make it again, in this folder:
//   npm install --no-save defuddle@0.19.13
//   npx esbuild clipper-reader.js --bundle --minify --format=iife --outfile=../browser-clipper/chromium/reader.js
// then put the notice back at its top and copy it to the firefox folder.
import Defuddle, { createMarkdownContent } from 'defuddle/full';

globalThis.notebauerReader = {
  // Its guess at a blog's own details drops short lists; clutter can be seen and deleted, lost text can't.
  article: () => new Defuddle(document, { markdown: true, url: location.href, removeContentPatterns: false }).parse(),
  markdown: html => createMarkdownContent(html, location.href),
};
