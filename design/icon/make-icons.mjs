// Writes every Notebauer icon from one picture, design/icon/notebauer-icon.png, so none is ever left behind.
// Needs rsvg-convert, ffmpeg and (on a Mac) iconutil. Run: node design/icon/make-icons.mjs [path to notebauer-site]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const site = process.argv[2];
const cream = '#fdf9f4', rim = '#e4dfd7';
const master = 'data:image/png;base64,' + readFileSync(new URL('notebauer-icon.png', import.meta.url)).toString('base64');
const temp = mkdtempSync(path.join(tmpdir(), 'nb-icons-'));

// The cards alone (the picture's own white corners and rim are cut away), in the picture's 1254-point space.
const defs = `<clipPath id="art"><rect x="120" y="295" width="960" height="690"/></clipPath>`;
const cards = `<g clip-path="url(#art)"><image width="1254" height="1254" href="${master}"/></g>`;
/** The cards in a square of `size`. zoom 1 is the picture's own composition; larger ones are centred on the cards. */
const placed = (size, zoom = 1) => {
  const scale = size / 1254 * zoom;
  const x = zoom === 1 ? 0 : size / 2 - 598 * scale, y = zoom === 1 ? 0 : size / 2 - 638 * scale;
  return `<g transform="translate(${x} ${y}) scale(${scale})">${cards}</g>`;
};
/** The rounded cream tile, `size` across, at x, y. */
const tile = (x, y, size, zoom) => `<g transform="translate(${x} ${y})"><rect x="${size * .002}" y="${size * .002}" width="${size * .996}" height="${size * .996}"
  rx="${size * .2246}" fill="${cream}" stroke="${rim}" stroke-width="${size * .004}"/>${placed(size, zoom)}</g>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>${defs}</defs>${body}</svg>`;

const full = zoom => svg(1024, 1024, `<rect width="1024" height="1024" fill="${cream}"/>${placed(1024, zoom)}`);
const rounded = zoom => svg(1024, 1024, tile(0, 0, 1024, zoom));
const mac = zoom => svg(1024, 1024, tile(100, 100, 824, zoom)); // Apple's margin around the tile
const round = svg(1024, 1024, `<circle cx="512" cy="512" r="510" fill="${cream}" stroke="${rim}" stroke-width="4"/>${placed(1024, .98)}`);
const foreground = svg(1024, 1024, `<rect width="1024" height="1024" fill="${cream}"/>${placed(1024, .78)}`); // inside Android's safe zone
const splash = (w, h) => { const size = Math.min(w, h) * .3; return svg(w, h, `<rect width="${w}" height="${h}" fill="#fff"/>${tile((w - size) / 2, (h - size) / 2, size)}`); };

function png(source, out, width, height = width, opaque = false) {
  const from = path.join(temp, 'i.svg'), to = path.join(temp, 'i.png');
  writeFileSync(from, source);
  mkdirSync(path.dirname(out), { recursive: true });
  // Drawn large and averaged down: rsvg alone skips pixels and breaks the lines at small sizes.
  const over = Math.max(1, Math.ceil(1024 / Math.max(width, height)));
  execFileSync('rsvg-convert', ['--unlimited', '-w', String(width * over), '-h', String(height * over), from, '-o', to]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', to, '-vf', `scale=${width}:${height}:flags=area`, '-pix_fmt', opaque ? 'rgb24' : 'rgba', out]);
}
// Small sizes draw the cards larger, so the N still reads.
const zoomFor = size => size <= 16 ? 1.3 : size <= 32 ? 1.28 : size <= 64 ? 1.16 : 1;

const desktop = root + 'apps/desktop/';
png(mac(), desktop + 'build-resources/icon.png', 1024);
const set = path.join(temp, 'icon.iconset');
for (const size of [16, 32, 128, 256, 512]) for (const scale of [1, 2]) {
  png(mac(zoomFor(size * scale)), path.join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`), size * scale);
}
execFileSync('iconutil', ['-c', 'icns', set, '-o', desktop + 'build-resources/icon.icns']);
for (const browser of ['chromium', 'firefox']) for (const size of [16, 32, 48, 128]) {
  png(rounded(zoomFor(size)), `${desktop}browser-clipper/${browser}/icon${size}.png`, size);
}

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
    <color name="ic_launcher_background">${cream.toUpperCase()}</color>
</resources>`);

if (site) {
  const brand = path.join(site, 'images/brand/');
  png(full(), path.join(site, 'apple-touch-icon.png'), 180, 180, true);
  png(rounded(zoomFor(32)), path.join(site, 'favicon-32.png'), 32);
  png(rounded(zoomFor(64)), path.join(site, 'favicon-64.png'), 64);
  png(rounded(), brand + 'app-icon.png', 256);
  png(rounded(), brand + 'app-icon-256.png', 256);
  png(rounded(), brand + 'app-icon@2x.png', 512);
  const embed = (size, zoom) => { png(rounded(zoom), path.join(temp, 'e.png'), size); return 'data:image/png;base64,' + readFileSync(path.join(temp, 'e.png')).toString('base64'); };
  const picture = zoom => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" role="img" aria-label="Notebauer"><title>Notebauer</title><image width="256" height="256" href="${embed(256, zoom)}"/></svg>\n`;
  writeFileSync(path.join(site, 'favicon.svg'), picture(1.16));
  writeFileSync(brand + 'app-icon.svg', picture(1));
  writeFileSync(brand + 'mark.svg', picture(1));
  // The wordmark stays; only the picture beside it changes.
  const logo = readFileSync(brand + 'logo.svg', 'utf8');
  const next = logo.replace(/href="data:image\/png;base64,[^"]*"/, `href="${embed(256, 1.1)}"`);
  if (next === logo) console.warn('logo.svg: no picture replaced (already current?)');
  writeFileSync(brand + 'logo.svg', next);
}
rmSync(temp, { recursive: true });
console.log('Icons written.');
