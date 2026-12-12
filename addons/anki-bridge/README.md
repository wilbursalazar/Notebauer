# Anki Bridge

Install this folder in an API v2 build, enable it, then open the command palette with Command Shift P on Mac or Control Shift P elsewhere. All commands run locally. The only requested file permissions are opening and saving CSV.

## Make cloze cards with explicit blanks (version 1.3)

Mark an answer with `{{hide:answer}}`. To include a hint, put it after a vertical bar.

    The capital of {{hide:France}} is {{hide:Paris|city}}.

Run **Make cloze cards from {{hide:answer}}**, find the saved note, and choose a deck. When a line has multiple answers, choose how to study them.

- **One at a time** produces two review cards for this sentence. One asks for France and the other asks for Paris with the hint “city”.
- **Hide together** tests both blanks on one review card.

Review the counts before saving. Each eligible line becomes one new cloze note. Repeating the command with the same mode and deck skips matching fronts. Your source stays intact. The markers are literal text and do not require special editor styling.

Use one sentence per line. Frontmatter, fenced code, indentation of four spaces or a tab, lines with backticks, escaped markers, malformed pairs and existing cloze syntax are skipped. Keep braces, vertical bars and double colons outside the answer text. This command reads the whole chosen note. To limit the selection, put the sentences in their own note.

### Updating from 1.2

Ordinary `==highlights==` are ignored. Mark only the answers you want to study. Existing flashcards and highlights stay intact. The new marker alone does not register the source as a native flashcard. The command creates separate cards with native cloze syntax after confirmation.

## Make flashcards from a table

Run **Make flashcards from a table**, find a saved note and choose the table. Choose separate question and answer columns, plus an optional Anki tags column. Select Basic, reversed or typed, then enter the deck name. Check the counts before confirming. Incomplete rows and matching prompts in the same deck and type are skipped. Your original table stays intact.

## Export flashcards to Anki CSV

1. Choose a deck and note type. Counts are notes, so a reversed note can produce two review cards.
2. Choose two fields or include a third tags field. Read the warning if fronts repeat. Save to a new filename.
3. In Anki, import the file. **Set the separator to Comma and enable HTML in fields.** Auto-detection can mistake colons or semicolons in cloze syntax, nested tags and HTML entities for field separators.
4. Choose the destination deck and matching note type. Map columns 1 and 2 to Front and Back, or Text and Back Extra for Cloze. Map column 3 to Tags if present. Preview and check duplicate handling before importing into an existing deck.

Each file has one note type and deck. Repeat for other groups. Fields preserve plain text, line breaks and cloze hints. Markdown formatting remains literal. Tags combine native card tags and stored Anki tags.

## Import Anki notes from CSV

### Mixed decks and note types (version 1.1)

1. In Anki export Notes in Plain Text. Include deck and note type. Include tags and the unique identifier to preserve tags and recognize a previously imported note after its front changes.
2. Open that file locally as tab-separated text in a spreadsheet. Keep columns as text so IDs and leading zeros survive. Keep the rows starting with #separator, #html and the column numbers. Save the rectangular sheet as UTF-8 comma-separated CSV, including empty trailing cells on the marker rows. Renaming a TXT file alone does not convert it.
3. Run **Import Anki notes from CSV**. The add-on detects the markers, uses the first two content fields and previews counts before creating cards. Nested deck names like World::Spain become World/Spain. The four standard English type names are recognized. Other names, including localized and custom names, are skipped.

A matching Anki identifier skips a note even when the front or deck changed. This protects local edits. The identifier stays in anki_guid for subsequent imports. It is not sent to Anki on export. The file picker accepts up to 1 MiB and 100,000 cells on desktop.

### Ordinary CSVs

Use one note type per file and omit Anki marker rows.

- Without a heading row, use front, back and optional space-separated tags.
- With headings, map the desired fields by name. Other columns are ignored.
- Choose Basic, Basic (and reversed card), Basic (type in the answer) or Cloze. Use a blank second column for cloze notes without extra text.
- Name the deck. Use / for subdecks. Check the counts and confirm before any cards are created.

New Markdown cards go in the vault root with deck metadata. Tags are preserved in anki_tags for re-export. Existing notes with the same deck, type and exact Unicode-normalized front are skipped, including when the back differs. No existing card is overwritten. If interrupted, check the saved count and rerun. Keep imports in manageable batches since each card is saved separately.

## Make flashcards from Q: and A: lines

Find a source note and choose it. Use one question and one answer per pair, on separate lines. Blank lines between them are allowed. Fenced examples are skipped.

    Q: Which planet has the shortest year?
    A: Mercury

Choose basic, reversed or typed. The source stays intact. Repeating the command skips matching prompts in that deck and type.

## Check decks for duplicates and incomplete cards

Review the counts and optionally save a linked Markdown report. It lists notes by deck and type, repeated fronts and missing sides. Review links open the source cards. No edits or merges are performed.

## Limits and verification

This is file exchange. It does not open Anki profiles, synchronize reviews, read scheduling data or transfer APKG packages, media or custom templates. The current file picker does not expose APKG or TXT. Image and sound rows are skipped on import. Simple HTML line breaks and common entities are decoded. Rich HTML may remain literal. Check imported content before studying.

The local installer test uses the real index, CSV codec and Notebauer flashcard parser. It covers all four note types, tag mapping, cloze hints, incomplete cards, duplicate imports, pagination, cancellation, Q&A, disk errors and retry. Run `node --test addons/anki-bridge/install.test.mjs`. For the optional backend test set ANKI_TEST_PYTHON to a Python environment with Anki installed. It imports generated files into a temporary collection and checks four notes and six cards. Both passed locally. The optional test also exported the four notes back from Anki, converted tabs to CSV and verified their fronts, backs and types through the Notebauer parser. The interactive Anki import screen and mobile UI have not been tested.

The 1.3 installer test checks ordinary highlight isolation, table column mapping, both blank modes, duplicate prevention, cancellation, source preservation and code exclusion. The optional Anki test imports both generated CSVs into a temporary collection and checks the cloze numbers, hint text and actual review card counts.

## Priority

[Anki users request table conversion](https://forums.ankiweb.net/t/flashcards-from-tables/34061). Reusing Notebauer’s table parser avoids a CSV detour and adds no permissions. Explicit blank markers take priority over automatic highlight conversion because the native editor already uses double equals signs for highlighting.

[Obsidian Spaced Repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition/blob/main/README.md) and [Obsidian to Anki](https://github.com/ObsidianToAnki/Obsidian_to_Anki/wiki/Cloze-Paragraph-style) support highlight-based clozes. [Anki users discuss shared cloze numbers](https://forums.ankiweb.net/t/is-there-a-way-to-make-cloze-deletions-invisible/54928). This workflow ranks ahead of additional file formats because it saves manual rewriting, reuses the local index and needs no further permissions or dependencies.

[Logseq users requested Anki export](https://discuss.logseq.com/c/feedback/archive/17?page=6). [Obsidian users describe manual transfer friction](https://forum.obsidian.md/t/plugin-decks-write-flashcards-using-pure-markdown-and-review-using-fsrs/114485) and [Obsidian to Anki supports Q&A](https://github.com/ObsidianToAnki/Obsidian_to_Anki/wiki/Question-answer-style). The [Anki import manual](https://docs.ankiweb.net/manual/importing/text-files) supports the field mapping and HTML workflow. CSV exchange ranks first for portability and low maintenance. Q&A capture and duplicate checks reuse the same local index. Live sync and scheduling changes carry higher compatibility and data-loss risk and need capabilities outside this add-on.
