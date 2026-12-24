// What flashcards-check.cjs does and expects.
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

module.exports = async ({ put, card, vault, file, run, until, click, key, shot, saved, study, shown, text, check, page, wait }) => {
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
    await click('Decks'); await click('History'); await click('Add Card');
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
    await click('Decks'); await click('1 flashcard needs');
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
    await click('Decks'); await click('History'); await pick('Question 1'); await shot('browse');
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
    await click('Stats'); await shot('stats');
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
};
