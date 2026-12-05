import compilerURL from '@myriaddreamin/typst-ts-web-compiler/wasm?url';
import layout from '@notebauer/core/typst-layout.typ?raw';
import { createPDFCompiler } from './typst-compiler.mjs';

const assets = new URL('../typst-mobile/', self.location.href);

async function load(path: string) {
  const response = await fetch(new URL(path, assets));
  if (!response.ok) throw new Error(`Could not load the bundled print resource ${path}.`);
  return response;
}

async function startCompiler() {
  const manifest: { fonts: string[]; packages: string[] } = await (await load('manifest.json')).json();
  const loadBytes = async (path: string) => new Uint8Array(await (await load(path)).arrayBuffer());
  const [fonts, packages] = await Promise.all([
    Promise.all(manifest.fonts.map(file => loadBytes(`fonts/${file}`))),
    Promise.all(manifest.packages.map(async id => [id, await loadBytes(`packages/${id}.tar.gz`)] as const)),
  ]);
  return createPDFCompiler({ module: compilerURL, fonts, packages: new Map(packages) });
}

let compiler: ReturnType<typeof startCompiler> | undefined;
let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<{ id: number; files: Record<string, string>; binary?: Record<string, Uint8Array> }>) => {
  const { id, files, binary } = data;
  queue = queue.then(async () => {
    try {
      compiler ??= startCompiler().catch(error => { compiler = undefined; throw error; });
      const render = await compiler;
      // A job from the shared core carries its own layout as main.typ.
      const { ['main.typ']: main, ...sources } = files;
      const pdf = await render(main ?? layout, sources, binary);
      self.postMessage({ id, pdf }, { transfer: [pdf.buffer] });
    } catch (error) {
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  });
};
