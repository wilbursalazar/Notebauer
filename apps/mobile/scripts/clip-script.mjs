// The share sheet reads a Safari page with the browser clipper's own scripts (apps/desktop/browser-clipper), joined here
// into the one file iOS allows (Share/Info.plist, NSExtensionJavaScriptPreprocessingFile). Runs after `cap copy`.
import { readFileSync, writeFileSync } from 'node:fs';

const from = new URL('../../desktop/browser-clipper/chromium/', import.meta.url);
const api = 'const api = globalThis.browser ?? globalThis.chrome;';
const page = readFileSync(new URL('page.js', from), 'utf8');
if (!page.includes(api)) throw new Error('browser-clipper/page.js changed: its browser storage line is gone.');
writeFileSync(new URL('../ios/App/Share/clip.js', import.meta.url), `${readFileSync(new URL('reader.js', from), 'utf8')}
${page.replace(api, 'const api = { storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } } };')}
var ExtensionPreprocessingJS = {
  run(request) {
    const plain = () => request.completionFunction({ title: document.title, source: location.href, selection: String(getSelection()), page: document.body.innerText });
    notebauerPage.read().then(({ title, author, published, site, source, selection, page }) =>
      request.completionFunction({ title, author, published, site, source, selection, page })).catch(plain);
  },
};
`);
