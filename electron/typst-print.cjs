const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { prepareCard, sizes, typstJob } = require('./typst-job.mjs');

const exec = promisify(execFile);
const nativeMac = [
  '/Applications/Notebauer Swift.app/Contents/Resources/typst',
  '/Applications/Notebauer.app/Contents/Resources/typst',
];

async function findRuntime(options = {}) {
  const locations = [options.resources, process.resourcesPath && path.join(process.resourcesPath, 'typst'),
    ...(process.platform === 'darwin' ? nativeMac : [])].filter(Boolean);
  const binary = process.platform === 'win32' ? 'typst.exe' : 'typst';
  const configured = process.env.NOTEBAUER_TYPST_PACKAGES;
  const candidates = [...(configured ? [[configured, null]] : []), ...locations.map(directory => [path.join(directory, 'packages'), directory])];
  for (const [packages, directory] of candidates) {
    try {
      await fs.access(path.join(packages, 'preview', 'cmarker', '0.1.10', 'typst.toml'));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const executable = process.env.NOTEBAUER_TYPST || (directory ? path.join(directory, binary) : binary);
    if (directory && !process.env.NOTEBAUER_TYPST) {
      try { await fs.access(executable); }
      catch (error) { if (error.code === 'ENOENT') return { packages, executable: binary }; throw error; }
    }
    return { packages, executable };
  }
  return null;
}

async function render(cards, format, runtime, options, vector) {
  const job = await fs.mkdtemp(path.join(tmpdir(), 'notebauer-print-'));
  try {
    const inputs = typstJob(cards, format, options, !vector && options.previewLinks === true);
    await Promise.all([
      fs.copyFile(path.join(__dirname, 'typst-layout.typ'), path.join(job, 'main.typ')),
      ...Object.entries(inputs).map(([file, content]) => fs.writeFile(path.join(job, file), content)),
    ]);
    const env = { ...process.env };
    delete env.TYPST_FONT_PATHS;
    const output = vector ? 'sheet-{0p}.svg' : 'out.pdf';
    await exec(runtime.executable, ['compile', '--root', job, '--package-path', runtime.packages, '--package-cache-path', runtime.packages, '--ignore-system-fonts', '--diagnostic-format', 'short', 'main.typ', output], { cwd: job, env, timeout: 20000 });
    if (!vector) return await fs.readFile(path.join(job, output));
    const files = (await fs.readdir(job)).filter(file => /^sheet-\d+\.svg$/.test(file)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return await Promise.all(files.map(file => fs.readFile(path.join(job, file))));
  } catch (error) {
    const diagnostic = String(error.stderr ?? '').trim();
    throw new Error(diagnostic || error.message);
  } finally {
    await fs.rm(job, { recursive: true, force: true });
  }
}

function renderTypst(cards, format, runtime, options = {}) {
  return render(cards, format, runtime, options, false);
}

function renderVectorPages(cards, format, runtime, options = {}) {
  return render(cards, format, runtime, options, true);
}

module.exports = { findRuntime, prepareCard, renderTypst, renderVectorPages, sizes };
