# Evidence Matrix

Install the folder in an API v2 build. Enable it and run **Compare sources by theme** in the command palette.

Choose Research cards, a tag or a folder. Enter two to six comma-separated themes, for example `affordability, access, waiting times`. Review the candidate count and choose an output.

- **Comparison card** creates a Markdown table with one row per matching note. Follow the source links and check the line numbers.
- **Comparison CSV** saves the same compact view for spreadsheet work.
- **Every matching line** saves a CSV with the source path, line number, matching themes and full line. A line that matches several themes appears once.

## How to read the results

The two comparison views show the first two matching lines per cell, shortened around the first match. An ellipsis marks a cut. L12 means line 12 of the saved Markdown file, including frontmatter. A blank cell means no literal match in eligible text. Sources with no matches are omitted.

Search ignores case and matches substrings. For example, price also finds prices. It skips frontmatter, Markdown headings beginning with # and fenced or indented code. Matches can include inline markup, quotations and the writer’s own comments. Check the original before quoting or drawing conclusions. Lines may move after edits. The results are a snapshot.

The index identifies candidates before any source text is read. Only matching candidates are read after confirmation. The add-on never edits a source or calls an external service. CSVs can contain private text. The desktop exporter protects formula-like cells and limits output to 1 MiB and 100,000 cells. Narrow the scope if needed.

## Priority and verification

[Johns Hopkins guidance on synthesis matrices](https://guides.library.jhu.edu/lit-review/synthesize) describes comparing themes across sources. [An Obsidian and Zotero workflow](https://forum.obsidian.md/t/academic-note-taking-and-making-system-with-the-zettelkasten-method-obsidian-zotero/64941) shows why researchers maintain separate literature notes. The matrix extends the two-source comparison template to an entire collection. Local retrieval ranks ahead of remote enrichment because the evidence is already in the vault and can be checked directly.

Version 1.0.0 passed disposable installer and host tests for source selection, cancellation, pagination across 101 files, code exclusion, line numbers, a missing source, Markdown table parsing, CSV export and native flashcard isolation. Run `node --test addons/evidence-matrix/install.test.mjs`. The interactive file chooser and mobile layout have not been tested.
