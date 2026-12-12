"""Optional Anki backend smoke test. Run through install.test.mjs with ANKI_TEST_PYTHON."""
import csv
from pathlib import Path
from tempfile import TemporaryDirectory

from anki.collection import Collection
from anki.import_export_pb2 import CsvMetadata, ImportCsvRequest

types = ['Basic (and reversed card)', 'Basic (type in the answer)', 'Basic', 'Cloze']
with TemporaryDirectory() as folder:
    collection = Collection(str(Path(folder) / 'test.anki2'))
    try:
        for index, name in enumerate(types):
            path = str(Path(f'sample-{index}.csv').resolve())
            metadata = collection.get_csv_metadata(path, CsvMetadata.COMMA)
            metadata.global_notetype.id = collection.models.by_name(name)['id']
            metadata.is_html = True
            metadata.tags_column = 3
            collection.import_csv(ImportCsvRequest(path=path, metadata=metadata))
        notes = [collection.get_note(i) for i in collection.find_notes('')]
        assert len(notes) == 4
        assert collection.card_count() == 6, [(n.note_type()["name"], n.fields, n.tags, len(n.cards())) for n in notes]
        by_type = {note.note_type()['name']: note for note in notes}
        assert 'history::rome' in by_type['Basic'].tags
        assert by_type['Basic']['Back'] == 'Rome'
        assert by_type['Cloze']['Text'] == 'A {{c1::word::hint}} and {{c2::second}}'
        assert by_type['Cloze']['Back Extra'] == 'More'
        assert len(by_type['Cloze'].cards()) == 2
        assert len(by_type[types[0]].cards()) == 2
        assert 'one<br>two' in by_type[types[0]]['Back']
        exported = Path(folder) / 'notes.txt'
        collection.export_note_csv(out_path=str(exported), limit=None, with_html=True, with_tags=True,
                                   with_deck=True, with_notetype=True, with_guid=True)
        with exported.open(encoding='utf-8', newline='') as source:
            rows = list(csv.reader(source, delimiter='\t'))
        width = max(map(len, rows))
        with open('returned.csv', 'w', encoding='utf-8', newline='') as target:
            csv.writer(target).writerows(row + [''] * (width - len(row)) for row in rows if row)
        for deck, expected in [('Maps', 2), ('Together', 1)]:
            path = str(Path(deck + '.csv').resolve())
            metadata = collection.get_csv_metadata(path, CsvMetadata.COMMA)
            metadata.global_notetype.id = collection.models.by_name('Cloze')['id']
            metadata.is_html = True
            collection.import_csv(ImportCsvRequest(path=path, metadata=metadata))
            marker = '{{c' + str(expected) + '::Paris::city}}'
            matches = [collection.get_note(i) for i in collection.find_notes('Paris') if marker in collection.get_note(i).fields[0]]
            assert len(matches) == 1
            assert len(matches[0].cards()) == expected
    finally:
        collection.close()
