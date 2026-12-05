import { useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { cardBody, cardPath, cardUID, sectionPiles, siblingSectionMoves } from './exposition';
import type { Board, Section } from './exposition';
import type { Note, OpenNote, Vault } from './vault';

const researchDrag = 'application/x-notebauer-research-card';
const sectionDrag = 'application/x-notebauer-section';

export function dragResearch(event: DragEvent, card: Note) {
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(researchDrag, card.id);
}

function researchTarget(add: (id: string) => void) {
  return {
    onDragOver(event: DragEvent) {
      if (!event.dataTransfer.types.includes(researchDrag)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDrop(event: DragEvent) {
      if (!event.dataTransfer.types.includes(researchDrag)) return;
      event.preventDefault();
      event.stopPropagation();
      add(event.dataTransfer.getData(researchDrag));
    },
  };
}

export function ExpositionOutline({ sections, current, jump, add, move, busy }: {
  sections: Section[];
  current?: string;
  jump(section: Section): void;
  add(card: string, section: Section): void;
  move(key: string, before: string | null): void;
  busy: boolean;
}) {
  const [dropBefore, setDropBefore] = useState<string | null>();

  function outlineTarget(section?: Section) {
    const before = section?.key ?? null;
    const research = section && researchTarget(id => add(id, section));
    return {
      onDragOver(event: DragEvent) {
        if (busy) return;
        if (!event.dataTransfer.types.includes(sectionDrag)) {
          research?.onDragOver(event);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropBefore(before);
      },
      onDragLeave() { setDropBefore(value => value === before ? undefined : value); },
      onDrop(event: DragEvent) {
        setDropBefore(undefined);
        if (busy) return;
        if (!event.dataTransfer.types.includes(sectionDrag)) {
          research?.onDrop(event);
          return;
        }
        event.preventDefault();
        const key = event.dataTransfer.getData(sectionDrag);
        if (key) move(key, before);
      },
    };
  }

  return <nav className="exposition-outline" aria-label="Manuscript outline">
    <h2>Outline</h2>
    {sections.length === 0 && <p>Add a heading to start the outline.</p>}
    {sections.map((section, index) => {
      const { earlier, later } = siblingSectionMoves(sections, index);
      return <div key={section.key} className="outline-row" data-drop-before={dropBefore === section.key || undefined}>
        <button className="outline-heading" type="button" aria-current={section.key === current ? 'location' : undefined}
          style={{ paddingInlineStart: 8 + 11 * (section.level - 1) }} onClick={() => jump(section)}
          draggable={!busy && sections.length > 1} onDragStart={event => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData(sectionDrag, section.key);
          }} onDragEnd={() => setDropBefore(undefined)} {...outlineTarget(section)}>{section.title}</button>
        {(earlier !== undefined || later !== undefined) && <div className="outline-moves">
          {earlier !== undefined && <button type="button" aria-label={`Move ${section.key} earlier`} disabled={busy}
            onClick={() => move(section.key, earlier)}>↑</button>}
          {later !== undefined && <button type="button" aria-label={`Move ${section.key} later`} disabled={busy}
            onClick={() => move(section.key, later)}>↓</button>}
        </div>}
      </div>;
    })}
    {sections.length > 1 && <div className="outline-end" aria-hidden="true" data-drop-before={dropBefore === null || undefined} {...outlineTarget()} />}
  </nav>;
}

export function ExpositionResearch({ board, boardError, sections, section, cards, vault, busy, add }: {
  board?: Board;
  boardError: string;
  sections: Section[];
  section?: Section;
  cards: Note[];
  vault: Vault;
  busy: boolean;
  add(card: string, section: Section): Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<OpenNote>();
  const [previewError, setPreviewError] = useState('');
  const index = useMemo(() => {
    const byPath = new Map(cards.map(card => [cardPath(card.id), card]));
    const byUID = new Map<string, Note>();
    for (const card of cards) {
      const uid = cardUID(card.text);
      if (uid) byUID.set(uid, card);
    }
    return { byPath, byUID };
  }, [cards]);
  const matches = useMemo(() => sectionPiles(sections, board?.piles ?? []), [sections, board]);
  const pile = section && matches.get(section.key);
  const attached = useMemo(() => {
    if (!pile) return [];
    const found = new Map<string, Note>();
    for (const pin of board?.pins ?? []) {
      if (pin.pileID !== pile.id) continue;
      const card = (pin.uid && index.byUID.get(pin.uid)) || index.byPath.get(cardPath(pin.path));
      if (card) found.set(card.id, card);
    }
    return [...found.values()];
  }, [board, index, pile]);

  const previewRequest = useRef(0);
  async function openCard(card: Note) {
    const request = ++previewRequest.current;
    try {
      const current = await vault.read(card.id);
      if (request === previewRequest.current) {
        setPreview(current);
        setPreviewError('');
      }
    } catch (error) {
      if (request === previewRequest.current) setPreviewError(String(error instanceof Error ? error.message : error));
    }
  }

  return <aside className="exposition-research" aria-label="Section research" {...(section && researchTarget(card => void add(card, section)))}>
    <h2>Research</h2>
    {boardError && <p role="alert">{boardError}</p>}
    {section ? <>
      <h3>{section.title}</h3>
      {attached.map(card => <button key={card.id} type="button" onClick={() => void openCard(card)}>{card.title}</button>)}
      {attached.length === 0 && <p>No cards in this section.</p>}
      {cards.length > 0 && <button type="button" disabled={busy} aria-expanded={adding} onClick={() => setAdding(!adding)}>Add Card…</button>}
      {adding && <label>Library card <select value="" disabled={busy} onChange={event => {
        void add(event.target.value, section).then(saved => { if (saved) setAdding(false); });
      }}>
        <option value="">Choose a card</option>
        {cards.map(card => <option key={card.id} value={card.id}>{card.title}</option>)}
      </select></label>}
    </> : <p>Select a manuscript heading.</p>}
    {previewError && <p role="alert">{previewError}</p>}
    {preview && <article aria-label={preview.title}>
      <button type="button" onClick={() => { previewRequest.current++; setPreview(undefined); setPreviewError(''); }}>Close Card</button>
      <pre>{cardBody(preview.text)}</pre>
    </article>}
  </aside>;
}
