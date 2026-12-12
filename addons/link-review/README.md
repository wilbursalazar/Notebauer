# Link Review

Install the link-review folder in an API v2 build. Run **Review wiki links across the vault** from the command palette. The summary covers indexed cards and manuscripts.

- **Missing destinations** lists each source path, line and target. These can include ideas you plan to write later.
- **Ambiguous names** lists references that could point to several cards. Select a row to see candidate paths. Use a complete path such as `[[/Projects/Plan]]` in the original card to disambiguate.
- **No incoming links** counts cards that no other indexed card links to. A self-link does not count. A card can still have outgoing links.

Choose **Save full CSV report** for all results and candidates. The only file permission is saveCsv. No cards are created or edited and no network connection is used. Reports contain local paths and link text. Keep them private. The desktop host limits CSV output to 1 MiB and 100,000 cells.

## Scope

The scan uses saved, indexed cards. Refresh the index after external file changes. It checks wiki-link destinations, excluding heading fragments, embeds, frontmatter, inline code and fenced examples. It does not validate web links, attachments or whether a heading exists. The API exposes the index and saved text but no direct card navigation or native link resolver. The review therefore shows locations to repair manually. Re-run if a source moves during a scan.

## Priority and evidence

[Obsidian users discuss unresolved notes](https://forum.obsidian.md/t/have-we-finally-figuredout-semantic-links-aka-how2-cultivate-complex-link-properties-for-visualising-distinct-relationships/86732) and [Unloved Files](https://community.obsidian.md/plugins/unloved-files) offers vault-wide link coverage. These are qualitative signals. Missing and ambiguous destinations rank first because they give a precise repair location. Finding unlinked notes comes second because some standalone notes are intentional. Automatic repair is deferred because the desired destination can be uncertain.

One command covers all three checks using the same index. Only cards containing double opening brackets need body reads. The resolver follows the branch’s wiki-link rules and needs parity checks when those change.

## Verification

Version 1.0.0 passed the folder installer and host test with a disposable index, 106 cards, CSV round trip, paging, cancellation, a missing source and native target comparisons. Run `node --test addons/link-review/install.test.mjs` from the checkout. The native UI and mobile file chooser have not been tested.
