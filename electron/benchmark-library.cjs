const { performance } = require('node:perf_hooks');
const { connections, index, markdown, references } = require('./card-format');

const parser = markdown(require('markdown-it'), require('markdown-it-footnote'));
const cards = Array.from({ length: 10000 }, (_, i) => ({
  id: `Zettel/Card ${i}.md`,
  text: `# Card ${i}\n\nRead [[Zettel/Card ${(i + 1) % 10000}]] and [a source](https://example.com).\n\n${'A paragraph of searchable note. '.repeat(10)}`,
}));
const edited = cards.slice();
edited[10] = { ...edited[10], text: '[[Zettel/Card 55]]' };

function fullScan(input) {
  const resolve = index(input);
  for (const card of input) references(parser, card.text, card.id, resolve);
}

function report(label, operation) {
  const measurements = Array.from({ length: 5 }, () => {
    const start = performance.now();
    operation();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(`${label}: ${measurements[2].toFixed(1)} ms median`);
}

fullScan(cards);
const baseline = connections(parser, cards);
report('10,000-card full parse', () => fullScan(edited));
report('10,000-card initial index', () => connections(parser, cards));
report('10,000-card index after editing one card', () => connections(parser, edited, baseline));
