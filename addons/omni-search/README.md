# Enhanced Search 1.1

Install this folder in a Notebauer build with add-on API v2. Enable Enhanced Search. Open the command palette with Command Shift P on Mac or Control Shift P on Windows and Linux, then run **Enhanced Search**.

## Examples

| Search | What it finds |
| --- | --- |
| gravity motion | Both terms anywhere in a saved card, including its title and path |
| "falling apple" -draft | That phrase, excluding matches for draft |
| #physics folder:"Research Notes" | A tag within a folder and its subfolders |
| kind:manuscript "chapter one" | A phrase inside manuscripts |
| grvaity | Possible matches for gravity in titles and filenames |

Use double quotes for a literal substring. Search ignores case and normalizes Unicode. Unquoted words of at least four letters or digits allow one insertion, deletion, substitution or adjacent swap in a title or filename word. Approximate matches carry ≈ and follow exact matches. Body matching is literal. Combine multiple tags to require all of them. Use one folder and one kind filter. Kinds include quick, research, zettel, bibliography and manuscript.

## Review and save

Use **Refine search** to add terms or filters and **Undo refinement** to return to earlier results. From a line’s context, choose **Read from here** to page through the saved text.

The first list shows up to ten results per page. Select a result and continue to browse matching lines. Select a line to see nearby context. **Find in this card** runs a new literal search within that result. Select **Save full line with source link** to capture the chosen line or **Save this page as a linked card** to save a shortlist. Only these commands create cards. No original is edited. Unusual paths with link delimiters are printed as plain text. Saved result links become real backlinks.

Search uses Notebauer’s existing index, ranks exact titles ahead of filename and body hits, and boosts adjacent query terms. The add-on reads text for previews on the visible page and refreshes the selected result for context. No separate index is stored, and no account, network access or external files are needed.

## Boundaries

The API exposes a sequence of prompts rather than a live search window. The add-on cannot open a result directly, change the editor selection or extract text from attachments. Use the linked results card or Go to Card to navigate. Only saved, indexed text is searched. Long-running dialogs are subject to the host command timeout. If the index has changed, refresh and repeat the search.

## Verification and design

[Omnisearch for Obsidian](https://github.com/scambier/obsidian-omnisearch) inspired phrase exclusions, typo tolerance and switching between vault and in-note results. These rank above attachment extraction because the existing index supports local searches and the app exposes no attachment-extraction API.

Run `node --test addons/omni-search/install.test.mjs`. The disposable test checks installation, ranking, exclusions, phrase and tag filters, paths with spaces, manuscript filtering, typo handling, in-card context, result paging, missing sources and linked excerpts. It uses an in-memory index with 2,006 cards for the paging test. Interactive desktop and mobile performance have not been measured.
