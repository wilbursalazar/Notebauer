# Zotero Reading List

Export a collection from one Zotero library as UTF-8 CSV. In an API v2 build enable this folder and choose **Create a reading list from Zotero CSV**. Select the file, pick a checklist with or without abstracts, and name it. The desktop importer accepts up to 1 MiB and 100,000 cells. Split large collections before exporting.

Each distinct titled item with a key becomes one Markdown checkbox in file order. Check it off in the new card. Task Roundup can collect remaining entries. The first titled row wins for repeated keys. The list is a snapshot and never writes back to Zotero. Only openCsv is requested. No attachments or account credentials are collected. Following a DOI link opens an external site.

## Selection and progress

[Zotero reading planner feedback](https://forums.zotero.org/discussion/134670/reading-shelf-a-bookshelf-and-eisenhower-reading-planner-for-zotero-10) identifies the difficulty of tracking unread papers. [Logseq feedback](https://discuss.logseq.com/c/feedback/13) and [Obsidian literature workflows](https://www.obsidianstats.com/plugins/scholar-weft) also point to interest in Zotero integration. These are qualitative signals. Notebauer already supports citation search. A reading queue adds a distinct workflow and ranks above live synchronization for feasibility, maintenance and privacy. It takes one pass through the export and creates one card.

Version 1.0.0 follows the [Zotero CSV columns](https://github.com/zotero/translators/blob/master/CSV.js). The installer and host test uses the desktop parser and synthetic data for cancellation, malformed CSV, escaped titles, duplicate keys, private attachment paths, DOI links, abstracts and name collisions. Run `node --test addons/zotero-reading-list/install.test.mjs`. Native file picker and physical device checks remain open.
