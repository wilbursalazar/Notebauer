// Pictures and files dropped on and pasted into cards, as a person would: run with
// NOTEBAUER_FLASH_STEPS=./pictures-steps.cjs node flashcards-check.cjs
const { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
module.exports = async ({ window, run, until, check, shot, page, vault, wait, put, printFile }) => {
  const { BrowserWindow } = require('electron');
  const outside = path.join(vault, '..', 'Desktop'); mkdirSync(outside);
  const bytes = await window.webContents.executeJavaScript(`(async () => { const c = document.createElement('canvas'); c.width = 600; c.height = 360; const p = c.getContext('2d');
    p.fillStyle = '#e8dcc0'; p.fillRect(0, 0, 600, 360); p.fillStyle = '#9cc4d8'; p.fillRect(80, 80, 300, 160); return c.toDataURL('image/png').split(',')[1]; })()`);
  const shotName = 'Screenshot 2026-12-24 at 9.23.58\u202fAM.png';
  const file = (name, data = Buffer.from(bytes, 'base64')) => { const at = path.join(outside, name); writeFileSync(at, data); return at; };
  const drop = async (win, selector, files, where = 'end') => {
    const web = win.webContents;
    const spot = await web.executeJavaScript(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.getBoundingClientRect().width); const b = all.at(-1).getBoundingClientRect();
      return { x: Math.round(b.x + b.width / 2), y: Math.round(${where === 'low' ? 'b.bottom - 30' : 'b.y + b.height / 2'}) }; })()`);
    web.debugger.attach('1.3');
    for (const type of ['dragEnter', 'dragOver', 'drop']) await web.debugger.sendCommand('Input.dispatchDragEvent', { type, ...spot, data: { items: [], files, dragOperationsMask: 1 } });
    web.debugger.detach();
  };
  const text = name => { try { return readFileSync(path.join(vault, name), 'utf8'); } catch { return ''; } };
  const settle = async (test, label) => { for (let i = 0; i < 60; i++) { if (test()) return; await wait(100); } throw new Error(`Timed out: ${label}`); };
  const shownIn = (win, selector) => win.webContents.executeJavaScript(`[...document.querySelectorAll(${JSON.stringify(`${selector} .nb-image-block img`)})].some(i => i.naturalWidth > 1)`);
  const seen = async (win, selector) => { for (let i = 0; i < 60; i++) { if (await shownIn(win, selector)) return true; await wait(100); } return false; };
  const open = async title => { await run(`document.querySelector('.chrome-types [aria-label="Cards"]').click(); 0`); await wait(200);
    await until(`[...document.querySelectorAll('button.library-card, [data-path]')].some(e => e.innerText.trim().startsWith(${JSON.stringify(title)}))`, title);
    await run(`[...document.querySelectorAll('button.library-card, [data-path]')].find(e => e.innerText.trim().startsWith(${JSON.stringify(title)})).click(); 0`);
    await until(`document.querySelector('#live-editor .cm-content')?.innerText.includes(${JSON.stringify(title)})`, `${title} open`); };
  await check('dropOnCard', async () => {
    await run(`document.querySelector('.chrome-types [aria-label="Cards"]').click(); 0`); await wait(400);
    await shot('cards');
    await run(`(document.querySelector('.library-folders [data-path="Zettel"]') ?? document.body).click(); 0`); await wait(400);
    await open('Leibniz');
    const picture = file(shotName);
    await drop(window, '#live-editor', [picture], 'low');
    await settle(() => text('Zettel/Leibniz.md').includes('![Screenshot'), 'the picture in the card');
    const ok = await seen(window, '#live-editor'); await shot('dropped');
    return ok && existsSync(picture) && existsSync(path.join(vault, 'Attachments', shotName)) || text('Zettel/Leibniz.md');
  });
  await check('sameTwice', async () => {
    await drop(window, '#live-editor', [path.join(outside, shotName)], 'low');
    await settle(() => text('Zettel/Leibniz.md').split('![Screenshot').length === 3, 'the second');
    return readdirSync(path.join(vault, 'Attachments')).length === 1 || String(readdirSync(path.join(vault, 'Attachments')));
  });
  const paste = (win, selector, name, words = '') => win.webContents.executeJavaScript(`(() => { const data = new DataTransfer(); data.items.add(new File([Uint8Array.from(atob('${bytes}'), c => c.charCodeAt(0)).slice()], ${JSON.stringify(name)}, { type: 'image/png' }));
    ${words ? `data.setData('text/plain', ${JSON.stringify(words)});` : ''} document.querySelector(${JSON.stringify(`${selector} .cm-content`)}).dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await check('pasted', async () => {
    await paste(window, '#live-editor', 'image.png');
    await settle(() => /!\[Picture 2\d{3}-/.test(text('Zettel/Leibniz.md')), 'the pasted picture');
    await paste(window, '#live-editor', 'Copied file.png', 'Copied file.png');
    await settle(() => text('Zettel/Leibniz.md').includes('![Copied file]'), 'the file copied in Finder');
    await paste(window, '#live-editor', 'words.png', 'Just words'); await wait(1500);
    return !text('Zettel/Leibniz.md').includes('![words]') && text('Zettel/Leibniz.md').includes('Just words') || text('Zettel/Leibniz.md');
  });
  await check('onThePreview', async () => {
    if (!await run(`!!document.querySelector('.print-preview')`)) return 'no preview shown';
    await drop(window, '.print-preview', [file('Preview.png')]);
    await settle(() => /!\[Preview\]\([^)]*\)\s*$/.test(text('Zettel/Leibniz.md')), 'at the end'); return true;
  });
  await check('pdfAndPicture', async () => {
    const pdf = file('Paper.pdf', '%PDF-1.4\n%%EOF');
    await drop(window, '#live-editor', [pdf, file('With paper.png')], 'low');
    await settle(() => text('Zettel/Leibniz.md').includes('![With paper]') && text('Zettel/Leibniz.md').includes('[Paper.pdf](../Attachments/Paper.pdf)'), 'both');
    if (!/^\[Paper\.pdf\]\([^)]*\)$/m.test(text('Zettel/Leibniz.md'))) return text('Zettel/Leibniz.md');
    return existsSync(pdf) || 'the pdf left';
  });
  const press = async (selector, modifiers = []) => { // a real click on the last match
    await run(`[...document.querySelectorAll(${JSON.stringify(selector)})].at(-1).scrollIntoView({ block: 'center' }); 0`); await wait(300);
    const spot = await run(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].at(-1).getClientRects()[0]; return { x: Math.round(b.x + Math.min(b.width / 2, 60)), y: Math.round(b.y + b.height / 2) }; })()`);
    window.setIgnoreMouseEvents(false);
    for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, ...spot, button: 'left', clickCount: 1, modifiers });
    await wait(400);
  };
  await check('opens', async () => { // the address on the line being written, then ⌘-click on its name and on a picture
    const command = process.platform === 'darwin' ? 'meta' : 'control';
    const caret = words => run(`(() => { const v = document.querySelector('#live-editor .cm-content'); v.focus(); const line = [...v.querySelectorAll('.cm-line')].findLast(l => l.innerText.includes(${JSON.stringify(words)})); const r = document.createRange(); r.selectNodeContents(line); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
    const closePane = async () => { await run(`[...document.querySelectorAll('.reader button')].find(b => /^Close/.test(b.getAttribute('aria-label') ?? b.innerText))?.click(); 0`); await wait(400); };
    page.focus(); await caret('Paper.pdf'); await wait(400);
    await until(`!!document.querySelector('#live-editor .nb-link-address')`, 'the address'); await run(`document.querySelector('#live-editor .nb-link-address').scrollIntoView({ block: 'center' }); 0`); await shot('address');
    await press('#live-editor .nb-link-address');
    await until(`!!document.querySelector('.reader:not(.picture-view)')`, 'the PDF from its address'); await closePane();
    await caret('Paper.pdf'); await wait(400);
    await press('#live-editor [data-open-destination]');
    if (await run(`!!document.querySelector('.reader')`)) return 'a plain click on the name opened it while it was being written';
    await press('#live-editor [data-open-destination]', [command]);
    await until(`!!document.querySelector('.reader:not(.picture-view)')`, 'the PDF with a command-click'); await closePane();
    await press('#live-editor .nb-image-block', [command]);
    await until(`document.querySelector('.picture-view img')?.naturalWidth === 600`, 'the picture'); await shot('picture-beside'); await closePane();
    return !await run(`!!document.querySelector('.reader')`);
  });
  await check('attachments', async () => { // one place for files: the paperclip, with no Attachments folder beside it
    if (await run(`!!document.querySelector('[data-path="Attachments"]')`)) return 'the folder is still listed';
    await run(`document.querySelector('.chrome-rail-button[aria-label^="Attachments"]').click(); 0`);
    const names = `[...document.querySelectorAll('#cards.media-list button')].map(b => b.title)`;
    await until(`${names}.some(n => n.endsWith('.png')) && ${names}.includes('Attachments/Paper.pdf')`, 'pictures and PDFs in one list'); await shot('attachments');
    const only = async label => { await run(`[...document.querySelectorAll('.media-kinds button')].find(b => b.innerText === '${label}').click(); 0`); await wait(200); return run(names); };
    const reading = await only('Reading'), pictures = await only('Pictures');
    if (!reading.length || reading.some(n => /png$/.test(n)) || !pictures.length || pictures.some(n => /pdf$/.test(n))) return JSON.stringify({ reading, pictures });
    await run(`document.querySelector('#cards.media-list button').click(); 0`);
    await until(`document.querySelector('.picture-view img')?.naturalWidth > 0`, 'a picture from the list'); await shot('attachments-picture');
    await run(`document.querySelector('.chrome-rail-button[aria-label^="Unfiled"]').click(); 0`); await wait(300);
    await run(`[...document.querySelectorAll('.file-crumbs button')].find(b => b.innerText === 'Attachments').click(); 0`);
    await until(`!!document.querySelector('.media-kinds')`, 'the list from the path at the bottom');
    await only('All');
    await run(`document.querySelector('.picture-view button[aria-label="Close"]').click(); document.querySelector('[data-path="Zettel"]')?.click(); document.querySelector('.chrome-rail-button[aria-label^="Unfiled"]').click(); 0`); await wait(300);
    await run(`document.querySelector('[data-path="Zettel"]').click(); 0`); await wait(300);
    return true;
  });
  if (process.platform === 'darwin') await check('iPhonePhoto', async () => {
    const heic = path.join(outside, 'IMG_1.heic');
    execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', path.join(outside, shotName), '--out', heic], { stdio: 'ignore' });
    await drop(window, '#live-editor', [heic], 'low');
    await settle(() => text('Zettel/Leibniz.md').includes('![IMG_1](../Attachments/IMG_1.jpg)'), 'the photo'); return true;
  });
  await check('newCard', async () => { // a card not saved yet, with nothing written
    await run(`[...document.querySelectorAll('button')].find(b => /^New Card/.test(b.getAttribute('aria-label') ?? b.title ?? ''))?.click(); 0`); await wait(700);
    await shot('new-card');
    if (await run(`document.querySelector('#live-editor .cm-content').innerText.includes('Leibniz')`)) return 'New Card did not open';
    await drop(window, '#live-editor', [file('Fresh.png')], 'low');
    const all = () => readdirSync(vault, { recursive: true }).map(String).filter(name => name.endsWith('.md') && text(name).includes('![Fresh]'));
    const ok = await seen(window, '#live-editor');
    await settle(() => all().length === 1, 'the new card saved'); await wait(500); await shot('new-card-picture');
    return ok && await seen(window, '#live-editor') && existsSync(path.join(vault, path.dirname(all()[0]), /\]\(([^)]+)\)/.exec(text(all()[0]))[1])) || `${all()[0]}\n${text(all()[0])}`;
  });
  await check('besideAndWindow', async () => {
    put('Zettel/Second.md', '# Second\n\nThe one beside.\n'); await wait(800);
    await run(`(document.querySelector('.library-folders [data-path="Zettel"]') ?? document.body).click(); 0`); await wait(400);
    await until(`[...document.querySelectorAll('button.library-card, [data-path]')].some(e => e.innerText.trim().startsWith('Second'))`, 'Second listed');
    await run(`(() => { const row = [...document.querySelectorAll('button.library-card, [data-path]')].find(e => e.innerText.trim().startsWith('Second')); const b = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.x + 20, clientY: b.y + 8 })); })()`); await wait(300); await shot('menu');
    await run(`[...document.querySelectorAll('[role="menuitem"], [role="menu"] button')].find(b => /beside/i.test(b.innerText)).click(); 0`);
    await until(`!!document.querySelector('.side-card-body .cm-content')`, 'beside');
    await drop(window, '.side-card-body', [file('Beside.png')], 'low');
    await settle(() => text('Zettel/Second.md').includes('![Beside]'), 'beside saved');
    const pdf = file('Beside paper.pdf', '%PDF-1.4\n%%EOF'); await drop(window, '.side-card-body', [pdf], 'low');
    await settle(() => text('Zettel/Second.md').includes('Beside%20paper.pdf)'), 'beside pdf');
    const ok = await seen(window, '.side-card-body'); await shot('beside'); return ok;
  });
  await check('ownWindow', async () => { // the card in a window of its own
    await run(`document.querySelector('#live-editor .cm-content').focus(); 0`);
    const tab = `[...document.querySelectorAll('[role="tab"]')].filter(t => t.innerText.trim().startsWith('Second')).at(-1)`;
    await run(`(() => { const t = ${tab}, b = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.x + 10, clientY: b.y + 6 })); })()`); await wait(300);
    await run(`[...document.querySelectorAll('[role="menuitem"], [role="menu"] button')].find(b => /new window/i.test(b.innerText)).click(); 0`);
    let own; for (let i = 0; i < 80 && !own; i++) { await wait(100); own = BrowserWindow.getAllWindows().find(w => w !== window && !w.isDestroyed()); }
    for (let i = 0; i < 80 && !await own.webContents.executeJavaScript(`document.querySelector('.side-card-body .cm-content')?.innerText.includes('Second') ?? false`).catch(() => false); i++) await wait(100);
    await drop(own, '.side-card-body', [file('Window.png')], 'low');
    await settle(() => text('Zettel/Second.md').includes('![Window]'), 'saved from its window');
    await drop(own, '.side-card-body', [file('Window paper.pdf', '%PDF-1.4\n%%EOF')], 'low');
    await settle(() => text('Zettel/Second.md').includes('Window%20paper.pdf)'), 'pdf from its window');
    return seen(own, '.side-card-body');
  });
  await check('onAFolder', async () => { // not on a card: kept in Attachments, and Finder's stays
    const picture = file('Loose.png'); await drop(window, '.library-folders [data-path="Zettel"]', [picture]);
    await settle(() => existsSync(path.join(vault, 'Attachments', 'Loose.png')), 'kept');
    await until(`document.body.innerText.includes('Copied 1 attachment to Attachments.')`, 'the words'); return existsSync(picture);
  });
};
