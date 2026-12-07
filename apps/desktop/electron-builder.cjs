// Release installers: npm run release:mac | release:win | release:linux (or release:all).
// macOS .dmg and .zip, Windows NSIS installer (x64 and arm64), Linux AppImage and .deb (x64 and arm64).
// Unsigned for 1.0 (Wilbur, 7 Dec): no Apple Developer ID or Windows certificate yet. People open the
// Mac app with Open Anyway and pass Windows SmartScreen with More info → Run anyway (README in out/).
// The Preview test drives keep their own scripts (package-mac.cjs, package-other.cjs).
// Output goes to NOTEBAUER_RELEASE_DIR when set (the system disk is nearly full here), else out/release.
const path = require('node:path');

const tools = ['smoke.cjs', 'bench.cjs', 'package-mac.cjs', 'package-other.cjs', 'mobile-check.cjs', 'electron-builder.cjs'];

module.exports = {
  appId: 'com.notebauer.desktop',
  productName: 'Notebauer',
  copyright: 'Free software under the GNU GPL v3 or later',
  directories: { output: process.env.NOTEBAUER_RELEASE_DIR || path.join(__dirname, 'out', 'release'), buildResources: 'build-resources' },
  // The release's own profile folder (main.cjs copies the pre-beta profile into it once).
  extraMetadata: { notebauerProfile: 'Notebauer Desktop' },
  files: [
    '*.cjs', '!*.test.cjs', ...tools.map(file => `!${file}`),
    'package.json',
    'assets/**',
    '.build/**',
    { from: '../../packages/ui/dist', to: 'ui', filter: ['**/*'] },
    { from: '../..', to: '.', filter: ['LICENSE'] },
  ],
  asar: false,
  npmRebuild: false,
  publish: null,
  mac: {
    target: [{ target: 'dmg', arch: ['arm64', 'x64'] }, { target: 'zip', arch: ['arm64', 'x64'] }],
    category: 'public.app-category.productivity',
    icon: 'build-resources/icon.icns',
    artifactName: 'Notebauer-${version}-mac-${arch}.${ext}',
    identity: '-', // ad-hoc, so Apple silicon runs it
    hardenedRuntime: false,
    extendInfo: { NSHumanReadableCopyright: 'Free software under the GNU GPL v3 or later' },
  },
  dmg: { title: 'Notebauer ${version}', artifactName: 'Notebauer-${version}-mac-${arch}.dmg' },
  win: {
    target: [{ target: 'nsis', arch: ['x64', 'arm64'] }],
    icon: 'build-resources/icon.png',
    signAndEditExecutable: true,
    executableName: 'Notebauer',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    artifactName: 'Notebauer-Setup-${version}-${arch}.exe',
    license: '../../LICENSE',
    shortcutName: 'Notebauer',
  },
  linux: {
    target: [{ target: 'AppImage', arch: ['x64', 'arm64'] }, { target: 'deb', arch: ['x64', 'arm64'] }],
    icon: 'build-resources/icon.png',
    category: 'Office',
    executableName: 'notebauer',
    synopsis: 'Index cards and a Zettelkasten, printed',
    description: 'Notebauer: write index cards and a Zettelkasten in plain Markdown, and print them.',
    maintainer: 'Notebauer',
  },
  // The default AppImage launcher (appimage-12.0.1) needs libfuse2, and its arm64 build links a bare
  // libz.so that stock Ubuntu lacks, so it couldn't start there. 1.0.3 is the static type-2 runtime.
  toolsets: { appimage: '1.0.3' },
  appImage: { artifactName: 'Notebauer-${version}-linux-${arch}.AppImage' },
  deb: { artifactName: 'notebauer_${version}_${arch}.deb' },
};
