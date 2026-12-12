# Wikipedia

On the API v2 desktop build, run **Search Wikipedia**, enter an English search term and choose an article. The first request searches for titles. The second fetches only the selected article. Both requests use en.wikipedia.org.

The resulting Markdown card contains the available plain-text extract, headings, source link and license attribution. Images, embedded media and original page layout are omitted. A canceled selection creates nothing. If the response is incomplete or too large, the command reports an error. The existing iOS host restricts requests to its earlier excerpt workflow.

## Verification

Version 1.1.1 protects literal flashcard separators in article text. The installer test exercises a simulated long article, canceled selection, incomplete response, remote Markdown, checkbox and cloze examples, and the native flashcard parser. Run `node --test addons/wikipedia/install.test.mjs`. The older shared core fixture still expects the original excerpt format. This update does not edit existing cards.
