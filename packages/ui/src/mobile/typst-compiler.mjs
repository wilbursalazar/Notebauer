import { createTypstCompiler, initOptions, MemoryAccessModel } from '@myriaddreamin/typst.ts';

export async function createPDFCompiler({ module, fonts, packages }) {
  const access = new MemoryAccessModel();
  const packagePaths = new Map();
  const compiler = createTypstCompiler();
  await compiler.init({
    getModule: () => module,
    beforeBuild: [
      initOptions.loadFonts(fonts, { assets: false }),
      initOptions.withAccessModel(access),
      initOptions.withPackageRegistry({
        resolve(spec, context) {
          if (spec.namespace !== 'preview') return undefined;
          const key = `${spec.name}-${spec.version}`;
          const archive = packages.get(key);
          if (!archive) return undefined;
          if (packagePaths.has(key)) return packagePaths.get(key);
          const directory = `/@memory/preview/${key}`;
          context.untar(archive, (file, bytes, modified) => {
            access.insertFile(`${directory}/${file.replace(/^\.\//, '')}`, bytes, new Date(modified));
          });
          packagePaths.set(key, directory);
          return directory;
        },
      }),
    ],
  });

  // The worker processes one document at a time and clears its virtual files between jobs.
  return async function render(layout, files, binary = {}) {
    try {
      compiler.addSource('/main.typ', layout);
      for (const [filename, content] of Object.entries(files)) compiler.addSource(`/${filename}`, content);
      for (const [filename, content] of Object.entries(binary)) compiler.mapShadow(`/${filename}`, content);
      const { result, diagnostics } = await compiler.compile({ mainFilePath: '/main.typ', format: 1, diagnostics: 'unix' });
      if (!result) throw new Error(diagnostics?.join('\n') || 'Could not typeset this document.');
      return result;
    } finally {
      compiler.resetShadow();
      await compiler.evictCache(10);
    }
  };
}
