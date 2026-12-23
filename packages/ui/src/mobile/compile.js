// A manuscript as one piece, on iPhone and iPad: the same assembly the Writer's Workshop uses on the Mac.
import { compileBook } from '../../../workshops/src/writers-workshop.js';

/** The pages to typeset. Throws with what is wrong (a footnote without its note, a lost cross-reference). */
export async function compileParts({ ids, left, front, back, read }) {
  const chapters = await Promise.all(ids.filter(id => !left.has(id)).map(async id => ({ id, text: await read(id) })));
  return compileBook(chapters, front, back);
}
