// The macOS menu bar, laid out as Swift's NotebauerCommands. An item with a shortcut replays that
// shortcut in the focused window (menu-keys.js), so the menu and the keystroke run one handler;
// items without one send a named action. Windows and Linux keep the window's own controls (Swift
// has no counterpart there), so they get no menu bar.
const { app, BrowserWindow, Menu, shell } = require('electron');

function send(id) {
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  if (window && !window.isDestroyed()) window.webContents.send('universal:event', { name: 'notebauer-menu', payload: id });
}

/** "cmd+shift+e" as an Electron accelerator. */
function accelerator(keys) {
  const names = { cmd: 'Command', shift: 'Shift', alt: 'Alt', ctrl: 'Control', up: 'Up', down: 'Down', left: 'Left', right: 'Right' };
  return keys.split('+').map(part => names[part] ?? part.toUpperCase()).join('+');
}

const key = (label, keys) => ({ label, accelerator: accelerator(keys), click: () => send(`key:${keys}`) });
const action = (label, id) => ({ label, click: () => send(`action:${id}`) });

function template(captureLabel, showCapture) {
  return [
    { role: 'appMenu', submenu: [
      { role: 'about' },
      { label: 'Check for Updates…', click: () => void require('./updates.cjs').check({ manual: true }) },
      { type: 'separator' },
      key('Settings…', 'cmd+,'),
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
      { type: 'separator' },
      { label: 'Quit Notebauer', accelerator: 'Command+Q', click: () => require('./bridge.cjs').requestQuit() },
    ] },
    { label: 'File', submenu: [
      key('New Card', 'cmd+n'),
      key('New Card from Same Book…', 'cmd+shift+d'),
      key('New Source…', 'cmd+shift+b'),
      action('Source Library…', 'source-library'),
      action('New Exposition', 'new-manuscript'),
      { label: `New Quick Card… (${captureLabel()})`, click: showCapture },
      key('Go to Card…', 'cmd+o'),
      { type: 'separator' },
      key('Search Library…', 'cmd+alt+f'),
      key('Open Markdown File…', 'cmd+shift+o'),
      { type: 'separator' },
      action('Choose Another Folder…', 'choose-vault'),
      action('Show Vault in Finder', 'reveal-vault'),
      { type: 'separator' },
      { role: 'close' },
      key('Save', 'cmd+s'),
      key('Save As…', 'cmd+shift+s'),
      { type: 'separator' },
      key('Save PDF', 'cmd+shift+e'),
      key('Print…', 'cmd+p'),
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' },
      { type: 'separator' },
      key('Find…', 'cmd+f'),
      key('Find Next', 'cmd+g'),
      key('Find Previous', 'cmd+shift+g'),
      key('Use Selection for Find', 'cmd+e'),
      key('Find and Replace…', 'cmd+alt+shift+f'),
      { type: 'separator' },
      { role: 'startSpeaking' }, { role: 'stopSpeaking' },
    ] },
    { label: 'Format', submenu: [
      key('Bold', 'cmd+b'),
      key('Italic', 'cmd+i'),
      key('Underline', 'cmd+u'),
      key('Strikethrough', 'cmd+shift+x'),
      key('Highlight', 'cmd+shift+h'),
      key('Inline Code', 'cmd+alt+c'),
      { type: 'separator' },
      key('Heading 1', 'cmd+1'),
      key('Heading 2', 'cmd+2'),
      key('Heading 3', 'cmd+3'),
      key('Body Text', 'cmd+alt+0'),
      { type: 'separator' },
      key('Web Link', 'cmd+k'),
    ] },
    { label: 'Card', submenu: [
      key('Maps', 'cmd+alt+b'),
      key('Parent Card', 'ctrl+up'),
      key('First Child', 'ctrl+down'),
      key('Previous Sibling', 'ctrl+left'),
      key('Next Sibling', 'ctrl+right'),
      { type: 'separator' },
      action('Insert or Edit Diagram…', 'diagram'),
      key('Continue', 'cmd+alt+down'),
      key('Branch', 'cmd+alt+right'),
      { type: 'separator' },
      key('Quote a Card…', 'cmd+shift+k'),
      key('Cite Zotero Source…', 'cmd+shift+f'),
      { type: 'separator' },
      key('Read from Zotero…', 'cmd+alt+r'),
      action('Open PDF or EPUB in Reader…', 'read-pdf'),
      action('Link to Card…', 'link-card'),
      action('Copy Deep Link', 'copy-deep-link'),
      action('Show in Finder', 'reveal-card'),
    ] },
    { label: 'View', submenu: [
      key('Cycle Library and Card List', 'ctrl+cmd+1'),
      key('Show or Hide Card List', 'ctrl+cmd+2'),
      key('Show Markdown Source', 'cmd+alt+u'),
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [
      { label: 'Notebauer Website', click: () => void shell.openExternal('https://notebauer.com') },
      { label: 'Theme and Add-on Library', click: () => void shell.openExternal('https://github.com/wilbursalazar/notebauer-library') },
    ] },
  ];
}

function install({ captureLabel, showCapture }) {
  app.setAboutPanelOptions({ applicationName: 'Notebauer', applicationVersion: app.getVersion(), version: '',
    copyright: 'Free software under the GNU GPL v3 or later', website: 'https://notebauer.com' });
  if (process.platform !== 'darwin') { Menu.setApplicationMenu(null); return; }
  const build = () => Menu.setApplicationMenu(Menu.buildFromTemplate(template(captureLabel, showCapture)));
  build();
  return build;
}

module.exports = { install, template };
