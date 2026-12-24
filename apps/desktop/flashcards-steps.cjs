// What flashcards-check.cjs does and expects.
const { existsSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

module.exports = async ({ window, printFile, put, card, vault, file, run, until, click, key, shot, saved, study, browse, pickDeck, shown, text, check, page, wait }) => {
  await check('sideDecks', async () => { // decks at the side, studying here, and neither mixed in with the notes
    // Flashcards opens at Home: a year of squares up to today, and Space goes straight to studying.
    if (!await run(`!!document.querySelector('#writing-pane .flash-home')`)) return 'not at home';
    if (await run(`document.querySelectorAll('.flash-year span').length`) !== 365 + new Date().getDay()) return 'the year is wrong';
    await key('Space');
    if (!await run(`!!document.querySelector('#writing-pane .flash-study')`)) return 'Space did not start studying';
    if (await shown()) return 'the same Space also showed the answer';
    await pickDeck('Latin');
    const chosen = await run(`document.querySelector('.flash-side tr.selected .flash-deck-name')?.innerText`);
    await run(`document.querySelector('.flash-side tr.selected .flash-deck-more').click(); 0`); await wait(100); await shot('deckmenu');
    const inside = await run(`(() => { const b = document.querySelector('.flash-side .flash-deck-menu').getBoundingClientRect(), hit = document.elementFromPoint(b.right - 12, b.bottom - 12); return !!hit?.closest('.flash-deck-menu') && b.bottom <= innerHeight; })()`);
    await run(`document.querySelector('.flash-side tr.selected .flash-deck-more').click(); 0`);
    const wide = await run(`(() => { const s = document.querySelector('.flash-side .flash-decks'); return s.scrollWidth - s.clientWidth; })()`);
    await run(`document.querySelector('.chrome-types [aria-label="Cards"]').click(); 0`);
    await until(`!document.querySelector('.flash-side, .flash-view')`, 'the notes');
    const folders = await run(`document.querySelector('.library-folders')?.innerText ?? ''`); await shot('cards');
    await run(`document.querySelector('.chrome-types [aria-label="Flashcards"]').click(); 0`);
    await until(`!!document.querySelector('.flash-side .flash-decks table')`, 'the decks again');
    return chosen === 'Latin' && inside && wide <= 0 && folders.includes('Zettel') && !/History|Latin/.test(folders) || JSON.stringify({ chosen, inside, wide, folders });
  });
  await check('typedSpace', async () => { // a typed answer can have several words
    await study('Latin');
    for (let i = 0; i < 4 && await run(`document.querySelector('.flash-study').dataset.kind !== 'typed'`); i++) { await key('Space'); await key('3'); }
    await until(`document.activeElement?.matches('.flash-typed')`, 'the answer field');
    for (const letter of 'Gottfried') await page.insertText(letter);
    await key('Space');
    if (await shown()) return 'Space showed the answer';
    await page.insertText('Wilhelm Leibniz');
    await key('Return');
    await shot('typed');
    return (await text('.flash-verdict')).includes('Correct') || await text('.flash-verdict');
  });
  await check('typedRate', async () => { // and is then rated from the keyboard
    const before = saved().log.length;
    await key('3'); await wait(500);
    return saved().log.length === before + 1 || 'the 3 key did nothing';
  });
  await check('heldSpace', async () => { // holding Space shows one answer and rates nothing
    await study('History');
    const before = saved().log.length;
    await key('Space');
    for (let i = 0; i < 4; i++) await key('Space', { repeat: true });
    await wait(500);
    return saved().log.length === before || `${saved().log.length - before} cards were rated`;
  });
  await check('blankWords', async () => { // the hidden words show as themselves, whatever is around them
    await study('Latin');
    const seen = [];
    for (let i = 0; i < 3 && await run(`!!document.querySelector('.flash-study')`); i++) {
      if (await run(`document.querySelector('.flash-study').dataset.kind === 'cloze'`)) {
        seen.push([await text('.flash-question'), await run(`document.querySelectorAll('.flash-question .flash-gap').length`), await run(`document.querySelectorAll('.flash-question a').length`)]);
        await key('Space'); await shot(`blank${i}`); seen.push([await text('.flash-answer'), await run(`document.querySelectorAll('.flash-found').length`)]);
      } else await key('Return');
      await key('4');
    }
    const expected = [['Descartes wrote …s and therefore(so) I am.', 1, 0], ['Descartes wrote “I think”s and therefore(so) I am.', 1],
      ['Descartes wrote “I think”s and …(so) I am.', 1, 0], ['Descartes wrote “I think”s and therefore(so) I am.', 1]];
    return expected.every(part => seen.some(other => JSON.stringify(other) === JSON.stringify(part))) || JSON.stringify(seen);
  });
  const files = deck => readdirSync(path.join(vault, deck)).filter(name => name.endsWith('.md'));
  await check('addStays', async () => { // Add Card is quick, and Flashcards stays open for the next one
    await browse('History'); await click('Add Card');
    await until(`!!document.activeElement?.closest('.flash-box')`, 'the box');
    await page.insertText('Capital of Prussia?'); await key('Tab'); await page.insertText('Berlin');
    await click('Ask Both Ways', '.flash-box'); await shot('add');
    await click('Save', '.flash-box');
    await until(`document.querySelector('.flash-toast')?.innerText.includes('Flashcard added')`, 'the note');
    await until(`!!document.activeElement?.closest('.flash-box') && !document.querySelector('.flash-box .cm-content').innerText.includes('Prussia')`, 'an empty box');
    const name = files('History').find(file => file.startsWith('Capital'));
    const made = name && readFileSync(path.join(vault, 'History', name), 'utf8');
    if (!/flashcard: reverse/.test(made) || !/%% back %%\n\nBerlin/.test(made)) return made;
    return await run(`!!document.querySelector('.flash-view')`);
  });
  await check('reopen', async () => { // Esc by accident loses nothing
    await page.insertText('Half a question');
    await key('Escape');
    await click('Reopen', '.flash-toast');
    const words = await text('.flash-box .cm-content');
    await key('a', { modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
    await key('Backspace'); await key('Escape');
    return words.includes('Half a question') && !await run(`!!document.querySelector('.flash-box')`) || words;
  });
  await check('listed', async () => { await until(`document.querySelector('.flash-card-list')?.innerText.includes('Prussia')`, 'the new card'); return true; });
  await check('question', async () => { // saved without a question, asked for in one line
    put('History/Waiting.md', card('wait1', '', 'The Peace of Westphalia ended it.'));
    await click('1 flashcard needs', '.flash-side');
    await until(`document.activeElement?.matches('.flash-questions input')`, 'the question field');
    await page.insertText('What ended the Thirty Years’ War?'); await shot('questions'); await key('Return');
    await until(`!document.querySelector('.flash-questions form')`, 'the list to empty');
    return readFileSync(path.join(vault, 'History/Waiting.md'), 'utf8') === card('wait1', 'What ended the Thirty Years’ War?', 'The Peace of Westphalia ended it.') || readFileSync(path.join(vault, 'History/Waiting.md'), 'utf8');
  });
  const pick = async words => {
    await run(`[...document.querySelectorAll('.flash-card-list tbody tr')].find(r => r.innerText.includes(${JSON.stringify(words)})).querySelector('input').click(); 0`);
    await run(`document.querySelector('.flash-move-bar .flash-deck-more').click(); 0`); await wait(100);
  };
  await check('setAside', async () => {
    await browse('History'); await pick('Question 1'); await shot('browse');
    await click('Set Aside', '.flash-move-bar');
    await until(`[...document.querySelectorAll('.flash-card-list tr')].find(r => r.innerText.includes('Question 1')).innerText.toLowerCase().includes('set aside')`, 'the state');
    await wait(400);
    if (saved().paused?.date1 !== 0) return JSON.stringify(saved().paused);
    await pick('Question 1'); await click('Bring Back', '.flash-move-bar'); await wait(400);
    return saved().paused.date1 === undefined;
  });
  await check('deleteCard', async () => {
    await pick('Question 3'); await click('Delete', '.flash-move-bar');
    await until(`!document.querySelector('.flash-card-list').innerText.includes('Question 3')`, 'it to go');
    return !files('History').includes('Date 3.md');
  });
  await check('studyThese', async () => { // a search studies what it found, not the whole deck
    await run(`(() => { const box = document.querySelector('.flash-browse input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'Question 2'); box.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
    await click('Study These'); await wait(200);
    const left = await text('.flash-progress');
    if (!left.includes('1 left')) return left;
    await run(`document.querySelector('.flash-minor .flash-deck-more').click(); 0`); await wait(100); await shot('studymenu');
    await click('Skip Until', '.flash-minor');
    await until(`!!document.querySelector('.flash-finished')`, 'the end');
    if (!(saved().paused?.date2 > Date.now())) return 'not skipped';
    await click('Undo Last');
    await until(`document.querySelector('.flash-question')?.innerText.includes('Question 2')`, 'the card back');
    return true;
  });
  await check('moreNew', async () => {
    await click('Home'); await shot('home');
    await run(`(() => { const box = document.querySelector('.flash-setting input[type=number]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, '0'); box.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
    await study('History'); await shot('finished');
    if (await run(`!!document.querySelector('.flash-study')`)) for (let i = 0; i < 9 && await run(`!!document.querySelector('.flash-study')`); i++) { await key('Space'); await key('4'); }
    await click('Study ');
    return await run(`!!document.querySelector('.flash-study')`);
  });
  await check('changedElsewhere', async () => { // the file changed on another device: every answer still counts
    const before = saved(); before.newPerDay = 33;
    writeFileSync(file, JSON.stringify(before));
    for (let i = 0; i < 2; i++) { await key('Space'); await key('4'); }
    await wait(1200);
    const now = saved();
    return now.newPerDay === 33 && now.log.length === before.log.length + 2 || `${now.newPerDay}, ${now.log.length - before.log.length} answers`;
  });
  const covers = () => run(`[...document.querySelectorAll('.flash-stage .flash-cover')].map(c => c.textContent)`);
  const over = async (selector, from, to) => { // a real drag, in parts of the element's width and height
    const [x, y, w, h] = await run(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
    const at = ([fx, fy]) => ({ x: Math.round(x + w * fx), y: Math.round(y + h * fy) }), a = at(from), b = at(to);
    page.sendInputEvent({ type: 'mouseMove', ...a });
    page.sendInputEvent({ type: 'mouseDown', ...a, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 5; i++) { page.sendInputEvent({ type: 'mouseMove', x: Math.round(a.x + (b.x - a.x) * i / 5), y: Math.round(a.y + (b.y - a.y) * i / 5), button: 'left', modifiers: ['leftButtonDown'] }); await wait(20); }
    page.sendInputEvent({ type: 'mouseUp', ...b, button: 'left', clickCount: 1 });
    await wait(150);
  };
  const drawn = `(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 360; const p = c.getContext('2d');
    p.fillStyle = '#e8dcc0'; p.fillRect(0, 0, 600, 360); p.fillStyle = '#9cc4d8'; p.fillRect(0, 210, 600, 60); p.fillStyle = '#222'; p.font = '24px serif';
    p.fillText('Rome', 90, 100); p.fillText('Antioch', 430, 160); p.fillText('Alexandria', 300, 320);
    return new Promise(done => c.toBlob(done, 'image/png')); })()`;
  const pictureFile = () => readdirSync(path.join(vault, 'History')).filter(name => /cover 1:/.test(readFileSync(path.join(vault, 'History', name), 'utf8')));
  await check('pictureMade', async () => { // paste a picture, drag covers, name them
    await browse('History'); await click('Add Card');
    await until(`!!document.querySelector('.flash-box')`, 'the box');
    await click('Picture', '.flash-box'); await shot('picture-choose');
    // A real file dragged in from Finder, through the app's own handling of dropped files.
    const dropped = path.join(vault, '..', 'Dropped.png');
    writeFileSync(dropped, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    const spot = await run(`(() => { const b = document.querySelector('.flash-choose').getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }; })()`);
    const web = window.webContents, own = !web.debugger.isAttached();
    if (own) web.debugger.attach('1.3');
    for (const kind of ['dragEnter', 'dragOver', 'drop']) await web.debugger.sendCommand('Input.dispatchDragEvent', { type: kind, ...spot, data: { items: [], files: [dropped], dragOperationsMask: 1 } });
    if (own) web.debugger.detach();
    await until(`document.querySelector('.flash-stage img')?.naturalWidth === 1`, 'the dropped picture');
    await run(`${drawn}.then(blob => { const data = new DataTransfer(); data.items.add(new File([blob], 'The (three) sees.png', { type: 'image/png' }));
      document.querySelector('.flash-box').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })`);
    await until(`document.querySelector('.flash-stage img')?.naturalWidth === 600`, 'the picture');
    window.setIgnoreMouseEvents(false);
    await over('.flash-stage', [.13, .19], [.27, .31]); await page.insertText('Rome'); await key('Return');
    await over('.flash-stage', [.70, .35], [.86, .48]); await page.insertText('Antioch'); await key('Return');
    await over('.flash-stage', [.1, .8], [.2, .9]);
    if ((await covers()).length !== 3) return JSON.stringify(await covers());
    await click('Remove', '.flash-box');
    await over('[data-cover="1"]', [.5, .5], [.5, .1]); await shot('picture-box');
    await click('Save', '.flash-box');
    await until(`document.querySelector('.flash-toast')?.innerText.includes('Flashcard added')`, 'the note');
    await key('Escape');
    const [name] = pictureFile(), text = name && readFileSync(path.join(vault, 'History', name), 'utf8');
    return /!\[The \(three\) sees\]\(\.\.\/Attachments\/The%20%28three%29%20sees\.png\)\n\n%% cover 1: 1[23][^\n]* = Rome %%\n%% cover 2: [67]\d[^\n]* = Antioch %%\n$/.test(text) && name.startsWith('Rome') || text;
  });
  await check('pictureAsked', async () => { // one cover asked at a time, the other shut, the answer lifts only its own
    await until(`document.querySelector('.flash-card-list')?.innerText.includes('Rome, Antioch')`, 'the picture card');
    await shot('picture-listed');
    await run(`(() => { const box = document.querySelector('.flash-browse input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'antioch'); box.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
    await click('Study These');
    const kinds = () => run(`[...document.querySelectorAll('.flash-card .flash-cover')].map(c => c.className.split(' ')[1]).join()`);
    if (await run(`!!document.querySelector('.flash-finished')`)) await click('Study ');
    await until(`!!document.querySelector('.flash-card .flash-cover')`, 'the covers');
    const before = await kinds(); await shot('picture-asked');
    await key('Space'); await wait(100);
    const after = await kinds(), answer = await text('.flash-answer'); await shot('picture-found');
    await key('3'); await wait(300);
    const next = await kinds();
    return before === 'ask,shut' && after === 'found,shut' && answer.trim() === 'Rome' && next === 'shut,ask' || JSON.stringify([before, after, answer, next]);
  });
  await check('pictureEdited', async () => {
    await click('Edit Card');
    await until(`document.querySelectorAll('.flash-stage .flash-cover').length === 2`, 'the covers again');
    await over('.flash-stage', [.48, .8], [.72, .93]); await page.insertText('Alexandria'); await key('Return');
    await click('Save', '.flash-box');
    await until(`!document.querySelector('.flash-box') && document.querySelectorAll('.flash-card .flash-cover').length === 3`, 'the new cover');
    const text = readFileSync(path.join(vault, 'History', pictureFile()[0]), 'utf8');
    return /cover 3: [^\n]* = Alexandria %%\n$/.test(text) && Object.keys(saved().items).some(id => id.endsWith('#c1')) || text;
  });
  await check('picturePrinted', async () => { // each cover on two facing cards, the picture covered on paper too
    if (await run(`!!document.querySelector('.flash-box')`)) await key('Escape');
    const printed = await run(`(async () => { const row = [...document.querySelectorAll('.flash-decks tr')].find(r => r.querySelector('.flash-deck-name')?.innerText === 'History'); row.querySelector('.flash-deck-more').click(); await new Promise(r => setTimeout(r, 100)); const item = [...row.querySelectorAll('[role=menuitem]')].find(b => /Print/.test(b.innerText)); item?.click(); return item?.innerText; })()`);
    for (let i = 0; i < 100 && !existsSync(printFile); i++) await wait(100);
    if (!existsSync(printFile)) return `no print from ${printed}`;
    await wait(300);
    if (process.env.NOTEBAUER_FLASH_SHOTS) writeFileSync(path.join(process.env.NOTEBAUER_FLASH_SHOTS, 'print.pdf'), readFileSync(printFile));
    const pages = (readFileSync(printFile, 'latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
    return pages === 16 || `${pages} pages`;
  });
  await check('longTitle', async () => { // a long source title is shortened; the box never grows past its frame
    if (await run(`!!document.querySelector('.flash-box')`)) await key('Escape');
    put('Zettel/Long.md', '# The retrieval practice promoted by testing acts as a “memory modifier” that strengthens later recall in every subject\n\nA passage to remember.\n');
    await click('Done'); await wait(1000);
    await run(`[...document.querySelectorAll('button')].find(b => b.innerText.trim().startsWith('The retrieval')).click(); 0`);
    await until(`!!([...document.querySelectorAll('#live-editor .cm-line')].find(l => l.innerText === 'A passage to remember.'))`, 'the card');
    await run(`(() => { document.querySelector('#live-editor .cm-content').focus(); const line = [...document.querySelectorAll('#live-editor .cm-line')].find(l => l.innerText === 'A passage to remember.'); getSelection().selectAllChildren(line); })()`);
    await wait(300);
    for (const type of ['keyDown', 'keyUp']) window.webContents.sendInputEvent({ type, keyCode: 'C', modifiers: ['meta', 'shift'] });
    await until(`!!document.querySelector('.flash-box-source')?.innerText.includes('retrieval')`, 'the box');
    const [wide, frame, save, right] = await run(`(() => { const b = document.querySelector('.flash-box'), s = document.querySelector('.flash-box-save'); return [b.scrollWidth, b.clientWidth, s.getBoundingClientRect().right, b.getBoundingClientRect().right]; })()`);
    await run(`document.querySelector('.flash-box-close').click(); 0`);
    await run(`[...document.querySelectorAll('button')].find(b => /^Flashcards/.test(b.innerText.trim())).click(); 0`);
    await until(`[...document.querySelectorAll('button')].some(b => b.innerText.trim() === 'Done')`, 'Flashcards');
    return wide <= frame && save < right || JSON.stringify([wide, frame, save, right]);
  });
  await check('pictureFromCard', async () => { // right-click on a picture in a card
    put('Zettel/Leibniz.md', '# Leibniz\n\nThe sees:\n\n![](../Attachments/The%20%28three%29%20sees.png)\n\nMore.\n');
    await click('Done'); await wait(500);
    await run(`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Leibniz').click(); 0`);
    await until(`!!document.querySelector('.nb-image-block img')?.naturalWidth`, 'the picture in the card');
    await run(`(() => { const b = document.querySelector('.nb-image-block').getBoundingClientRect(); document.querySelector('.nb-image-block img').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: b.x + 40, clientY: b.y + 30 })); })(); 0`);
    await wait(200); await shot('picture-menu');
    await run(`[...document.querySelectorAll('button, [role=menuitem]')].find(b => b.innerText.trim() === 'Flashcard…').click(); 0`);
    await until(`document.querySelector('.flash-stage img')?.naturalWidth === 600`, 'the picture in the box');
    await shot('picture-beside');
    return (await text('.flash-box-source')).includes('Leibniz');
  });
  await check('newKey', async () => { // ⇧⌘N writes a flashcard for the deck on show, also while studying, and never over one being written
    const press = () => run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })); 0`);
    const box = () => run(`!!document.querySelector('.flash-box')`), folder = () => run(`[...document.querySelectorAll('dialog[open]')].some(d => d.innerText.includes('New Folder'))`);
    if (await run(`!document.querySelector('.flash-view')`)) await run(`document.querySelector('.chrome-types [aria-label="Flashcards"]').click(); 0`);
    await until(`!!document.querySelector('.flash-side .flash-decks table')`, 'the decks'); await pickDeck('Latin'); await wait(300);
    if (await box()) { await run(`document.querySelector('.flash-box [aria-label="Close"]').click(); 0`); await wait(300); } // left by the step before
    await press(); await until(`!!document.querySelector('.flash-box .cm-content')`, 'the box'); await wait(300);
    if (await folder()) return 'it asked for a folder';
    await page.insertText('Salve'); await wait(200); await press(); await wait(300); await shot('new-key');
    const kept = (await text('.flash-box')).includes('Salve'), deck = await run(`document.querySelector('.flash-box').innerText.includes('Latin') || [...document.querySelectorAll('.flash-box select, .flash-box input')].some(e => e.value === 'Latin')`);
    await key('Escape'); await until(`!document.querySelector('.flash-box')`, 'the box to close');
    await run(`document.querySelector('.chrome-types [aria-label="Cards"]').click(); 0`); await until(`!document.querySelector('.flash-view')`, 'the notes'); await wait(300);
    await press(); await wait(400);
    const beside = await folder(), none = !await box(); await key('Escape'); await wait(300);
    await run(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); 0`);
    return kept && deck && beside && none || JSON.stringify({ kept, deck, beside, none });
  });
  await check('reopens', async () => { // the app opens in Cards, Exposition or Flashcards, wherever it was left
    put('Manuscripts/Essay.md', '# Essay\n\nA long argument.\n'); await wait(1500);
    const at = () => run(`document.querySelector('.chrome-types [aria-pressed="true"]')?.getAttribute('aria-label')`), seen = [];
    for (const place of ['Exposition', 'Flashcards', 'Cards', 'Flashcards', 'Exposition', 'Cards']) {
      await run(`document.querySelector('.chrome-types [aria-label="${place}"]').click(); 0`);
      await until(`document.querySelector('.chrome-types [aria-pressed="true"]')?.getAttribute('aria-label') === ${JSON.stringify(place)}`, place); await wait(900);
      const loaded = new Promise(done => page.once('did-finish-load', done)); page.reload(); await loaded;
      await until(`document.querySelector('.chrome-status')?.innerText.includes('Flash Vault')`, 'the vault again'); await wait(1500);
      seen.push(await at());
      if (seen.at(-1) !== place) return `left in ${place}, opened in ${seen.at(-1)}`;
      if (place === 'Flashcards' && !await run(`!!document.querySelector('.flash-home')`)) return 'Flashcards did not open at Home';
    }
    return true;
  });
};
