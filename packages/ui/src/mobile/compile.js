// A manuscript as one piece, on iPhone and iPad: the same assembly the Writer's Workshop uses on the Mac.
import { compileBook, prepareBook } from '../../../workshops/src/writers-workshop.js';

/** What to look at before it is made: faults that stop it, and notes to self still in the text (TODO, TK, comments). */
export function looseEnds(chapters) {
  const { problems, warnings } = prepareBook(chapters);
  return [...problems, ...warnings.filter(text => !/review \[\[/.test(text))]
    .map(text => text.replace(/^(?:.*\/)?([^/]+)\.md · line (\d+) — (?:review )?/, (_, name, line) => `${name}, line ${line}: `));
}

/** The pages to typeset. Throws with what is wrong (a footnote without its note, a lost cross-reference). */
export async function compileParts({ ids, left, front, back, read }) {
  const chapters = await Promise.all(ids.filter(id => !left.has(id)).map(async id => ({ id, text: await read(id) })));
  return compileBook(chapters, front, back);
}
