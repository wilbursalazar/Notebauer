// Writes every Notebauer icon from one picture, design/icon/notebauer-icon.svg, so none is ever left behind.
// Needs rsvg-convert, ffmpeg and (on a Mac) iconutil. Run: node design/icon/make-icons.mjs [path to notebauer-site]
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const site = process.argv[2];
// The mallet alone, as the picture has it: about its own middle, before it is placed in the square.
const drawing = readFileSync(new URL('notebauer-icon.svg', import.meta.url), 'utf8');
const ground = /<linearGradient[\s\S]*?<\/linearGradient>/.exec(drawing)[0];
const placing = /<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\) rotate\(45\)">([\s\S]*?)<\/g>/.exec(drawing);
const temp = mkdtempSync(path.join(tmpdir(), 'nb-icons-'));

/** The mallet in a square of `size`; zoom 1 is the picture's own composition. */
const placed = (size, zoom = 1) => {
  const [, x, y, scale, mallet] = placing;
  return `<g transform="scale(${size / 1024}) translate(512 512) scale(${zoom}) translate(${x - 512} ${y - 512}) scale(${scale}) rotate(45)">${mallet}</g>`;
};
/** The rounded tile, `size` across, at x, y. */
const tile = (x, y, size, zoom) => `<g transform="translate(${x} ${y})"><rect width="${size}" height="${size}" rx="${size * .2246}" fill="url(#ground)"/>${placed(size, zoom)}</g>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>${ground}</defs>${body}</svg>`;

const full = zoom => svg(1024, 1024, `<rect width="1024" height="1024" fill="url(#ground)"/>${placed(1024, zoom)}`);
const rounded = zoom => svg(1024, 1024, tile(0, 0, 1024, zoom));
const mac = zoom => svg(1024, 1024, tile(100, 100, 824, zoom)); // Apple's margin around the tile
const round = svg(1024, 1024, `<circle cx="512" cy="512" r="512" fill="url(#ground)"/>${placed(1024, .94)}`);
const foreground = svg(1024, 1024, `<rect width="1024" height="1024" fill="url(#ground)"/>${placed(1024, .72)}`); // inside Android's safe zone
const splash = (w, h) => { const size = Math.min(w, h) * .3; return svg(w, h, `<rect width="${w}" height="${h}" fill="#fff"/>${tile((w - size) / 2, (h - size) / 2, size)}`); };

function png(source, out, width, height = width, opaque = false) {
  const from = path.join(temp, 'i.svg'), to = path.join(temp, 'i.png');
  writeFileSync(from, source);
  mkdirSync(path.dirname(out), { recursive: true });
  execFileSync('rsvg-convert', ['-w', String(width), '-h', String(height), from, '-o', opaque ? to : out]);
  if (opaque) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', to, '-pix_fmt', 'rgb24', out]);
}
// Small sizes draw the mallet a little larger, so it still reads.
const zoomFor = size => size <= 16 ? 1.2 : size <= 32 ? 1.14 : size <= 64 ? 1.06 : 1;

const desktop = root + 'apps/desktop/';
png(mac(), desktop + 'build-resources/icon.png', 1024);
const set = path.join(temp, 'icon.iconset');
for (const size of [16, 32, 128, 256, 512]) for (const scale of [1, 2]) {
  png(mac(zoomFor(size * scale)), path.join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`), size * scale);
}
execFileSync('iconutil', ['-c', 'icns', set, '-o', desktop + 'build-resources/icon.icns']);
// macOS 26 turns a plain icon to glass, with shiny edges and a see-through mallet. This one is in layers with the glass
// off, so the mallet stays flat; an older Mac uses icon.icns above. Needs Xcode 26 or later; without it, the last one stays.
{
  const layered = path.join(temp, 'Notebauer.icon'), out = path.join(temp, 'layered');
  mkdirSync(path.join(layered, 'Assets'), { recursive: true });
  mkdirSync(out);
  const colour = hex => `srgb:${[1, 3, 5].map(at => (parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(5)).join(',')},1.00000`;
  writeFileSync(path.join(layered, 'Assets/mallet.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${placed(1024)}</svg>`);
  writeFileSync(path.join(layered, 'icon.json'), JSON.stringify({
    fill: { 'linear-gradient': [...ground.matchAll(/stop-color="(#\w{6})"/g)].map(([, hex]) => colour(hex)), orientation: { start: { x: .5, y: 0 }, stop: { x: .5, y: 1 } } },
    groups: [{ layers: [{ glass: false, 'image-name': 'mallet.svg', name: 'mallet' }], shadow: { kind: 'none', opacity: 0 }, specular: false, translucency: { enabled: false, value: 0 } }],
    'supported-platforms': { squares: ['macOS'] },
  }));
  try {
    execFileSync('xcrun', ['actool', layered, '--compile', out, '--app-icon', 'Notebauer', '--platform', 'macosx', '--target-device', 'mac',
      '--minimum-deployment-target', '26.0', '--output-partial-info-plist', path.join(temp, 'p.plist'), '--errors', '--warnings'], { stdio: 'pipe' });
    copyFileSync(path.join(out, 'Assets.car'), desktop + 'build-resources/Assets.car');
  } catch (error) { console.warn(`The flat icon for macOS 26 was not rewritten: ${error.message}`); }
}
for (const browser of ['chromium', 'firefox']) for (const size of [16, 32, 48, 128]) {
  png(rounded(zoomFor(size)), `${desktop}browser-clipper/${browser}/icon${size}.png`, size);
}

for (const [name, size] of [['icon', 48], ['icon@2x', 96]]) png(rounded(1.06), `${root}packages/zotero-plugin/icons/${name}.png`, size);

const ios = root + 'apps/mobile/ios/App/App/Assets.xcassets/';
png(full(), ios + 'AppIcon.appiconset/AppIcon-512@2x.png', 1024, 1024, true);
for (const name of ['splash-2732x2732', 'splash-2732x2732-1', 'splash-2732x2732-2']) png(splash(2732, 2732), `${ios}Splash.imageset/${name}.png`, 2732);

const res = root + 'apps/mobile/android/app/src/main/res/';
for (const [density, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  png(rounded(), `${res}mipmap-${density}/ic_launcher.png`, 48 * k);
  png(round, `${res}mipmap-${density}/ic_launcher_round.png`, 48 * k);
  png(foreground, `${res}mipmap-${density}/ic_launcher_foreground.png`, 108 * k);
}
for (const [density, w, h] of [['mdpi', 480, 320], ['hdpi', 800, 480], ['xhdpi', 1280, 720], ['xxhdpi', 1600, 960], ['xxxhdpi', 1920, 1280]]) {
  png(splash(w, h), `${res}drawable-land-${density}/splash.png`, w, h);
  png(splash(h, w), `${res}drawable-port-${density}/splash.png`, h, w);
}
png(splash(480, 320), res + 'drawable/splash.png', 480, 320);
writeFileSync(res + 'values/ic_launcher_background.xml', `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#14171B</color>
</resources>`);

if (site) {
  const brand = path.join(site, 'images/brand/');
  png(full(), path.join(site, 'apple-touch-icon.png'), 180, 180, true);
  png(rounded(zoomFor(32)), path.join(site, 'favicon-32.png'), 32);
  png(rounded(zoomFor(64)), path.join(site, 'favicon-64.png'), 64);
  png(rounded(), brand + 'app-icon.png', 256);
  png(rounded(), brand + 'app-icon-256.png', 256);
  png(rounded(), brand + 'app-icon@2x.png', 512);
  const picture = zoom => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Notebauer"><title>Notebauer</title><defs>${ground}</defs>${tile(0, 0, 1024, zoom)}</svg>\n`;
  writeFileSync(path.join(site, 'favicon.svg'), picture(1.06));
  writeFileSync(brand + 'app-icon.svg', picture(1));
  writeFileSync(brand + 'mark.svg', picture(1));
  // The wordmark stays; only the picture beside it changes.
  for (const name of ['logo.svg', 'logo-light.svg']) {
    const logo = readFileSync(brand + name, 'utf8');
    const next = logo.replace(/href="data:image\/[^"]*"/, `href="data:image/svg+xml;base64,${Buffer.from(picture(1.04)).toString('base64')}"`);
    if (next === logo) console.warn(`${name}: no picture replaced (already current?)`);
    writeFileSync(brand + name, next);
  }
}
rmSync(temp, { recursive: true });
console.log('Icons written.');
