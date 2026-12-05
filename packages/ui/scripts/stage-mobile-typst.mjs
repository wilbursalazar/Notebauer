import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { extract } from 'tar';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = path.join(root, '.mobile-downloads');
const output = path.join(root, '.mobile-assets', 'typst-mobile');
const fontRelease = 'typst-assets-0.15.1';
const fonts = [
  'LibertinusSerif-Regular.otf', 'LibertinusSerif-Bold.otf', 'LibertinusSerif-Italic.otf',
  'LibertinusSerif-BoldItalic.otf', 'LibertinusSerif-Semibold.otf', 'LibertinusSerif-SemiboldItalic.otf',
  'NewCMMath-Bold.otf', 'NewCMMath-Book.otf', 'NewCMMath-Regular.otf',
  'NewCM10-Regular.otf', 'NewCM10-Bold.otf', 'NewCM10-Italic.otf', 'NewCM10-BoldItalic.otf',
  'DejaVuSansMono-Bold.ttf', 'DejaVuSansMono-BoldOblique.ttf', 'DejaVuSansMono-Oblique.ttf', 'DejaVuSansMono.ttf',
];
const packages = {
  'cetz-0.5.2': '77cf8490114ae04c6e665a11efa691d284a0cadb9719771b5708c1197292f23f',
  'cetz-0.5.3': '79ca64869c60aefaf0eccc7e7371ab47cc6cb85bce1ad222e42cf1879c965b5f',
  'cetz-plot-0.1.4': '13170258be0761701e57141081e1f6f029bc8967988f549a3b089289a1347936',
  'cmarker-0.1.10': '7e5d7a0365aa1d32273bddb4511c62e47ab9d63093c905184ba04ca62064aafc',
  'fletcher-0.6.0': 'c6e2718bc14ad6d759f560ec75c99ea76466ac24cf213f6fdfabb56b96c8fe48',
  'mitex-0.2.7': '0159e214845e49cbdc332d9d572da112dae5ad248072e0a7680d38c8307c2e15',
  'oxifmt-1.0.0': '7d17a1fc8ad01740ec3cb2b03c7360a4225ff9318e5710765fa98ea6fd59594f',
  'physica-0.9.8': '9cce5041efa1311bb48f120698e1d33778b64e33b2f631dc2714750eb12058a2',
  'typed-scores-0.7.0': 'a96aa2597adfd7b20bf1015241507663069b77d2e46d7b33166cc88bc9846d73',
  'verseatile-0.2.2': '1b5af77e3e1eec1e78b58d8ff3436dbbf7aa895a2ab500d2bbefadbad03b561a',
};

function digest(data) {
  return createHash('sha256').update(data).digest('hex');
}

async function pinnedAsset(name, url, checksum) {
  const file = path.join(cache, name);
  const existing = await readFile(file).catch(error => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (existing && digest(existing) === checksum) return file;
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Could not download ${name} (${response.status}).`);
  const data = Buffer.from(await response.arrayBuffer());
  if (digest(data) !== checksum) throw new Error(`Checksum mismatch for ${name}.`);
  const temporary = await mkdtemp(path.join(cache, 'download-'));
  try {
    const staged = path.join(temporary, name);
    await writeFile(staged, data);
    await rename(staged, file);
  } finally { await rm(temporary, { recursive: true, force: true }); }
  return file;
}

await mkdir(cache, { recursive: true });
await mkdir(path.join(output, 'fonts'), { recursive: true });
await mkdir(path.join(output, 'packages'), { recursive: true });
await Promise.all(Object.entries(packages).map(async ([id, checksum]) => {
  const name = `${id}.tar.gz`;
  const file = await pinnedAsset(name, `https://packages.typst.org/preview/${name}`, checksum);
  await copyFile(file, path.join(output, 'packages', name));
}));

const archive = await pinnedAsset(`${fontRelease}.crate`, `https://static.crates.io/crates/typst-assets/${fontRelease}.crate`,
  'bcee505dac6702dd1c5e65aa2e94a6179d19ee09e2e5637d7313db91765dc4e0');
const staging = await mkdtemp(path.join(cache, 'fonts-'));
const fontPaths = fonts.map(name => `${fontRelease}/files/fonts/${name}`);
const notices = ['LICENSE', 'NOTICE'].map(name => `${fontRelease}/${name}`);
try {
  await extract({ file: archive, cwd: staging, filter: file => fontPaths.includes(file) || notices.includes(file) });
  await Promise.all([
    ...fontPaths.map(file => copyFile(path.join(staging, file), path.join(output, 'fonts', path.basename(file)))),
    ...notices.map(file => copyFile(path.join(staging, file), path.join(output, 'fonts', path.basename(file)))),
  ]);
} finally { await rm(staging, { recursive: true, force: true }); }

await writeFile(path.join(output, 'manifest.json'), JSON.stringify({ fonts, packages: Object.keys(packages) }));

const resolvePackage = name => path.dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));
const pdfjs = resolvePackage('pdfjs-dist');
await Promise.all(['cmaps', 'standard_fonts', 'wasm'].map(folder =>
  cp(path.join(pdfjs, folder), path.join(output, 'pdfjs', folder), { recursive: true })));
await copyFile(path.join(pdfjs, 'LICENSE'), path.join(output, 'pdfjs', 'LICENSE'));
await copyFile(path.join(resolvePackage('@myriaddreamin/typst.ts'), 'LICENSE'), path.join(output, 'TYPST-TS-LICENSE'));
