import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { activeManuscriptSection, cardBody, researchCardLookup, sectionPiles, siblingSectionMoves } from './exposition';
import type { Board, ResearchCard, ResearchSource, Section } from './exposition';
import type { Note, OpenNote, Vault } from './vault';
import { researchLink, savedCitationSources } from './manuscript-insertion';
import type { ResearchInsertion, ResearchSectionLevel } from './manuscript-insertion';

const researchDrag = 'application/x-notebauer-research-card';
const researchPinDrag = 'application/x-notebauer-research-pin';
const sectionDrag = 'application/x-notebauer-section';

export function dragResearch(event: DragEvent, card: Note, source?: ResearchSource) {
  event.dataTransfer.effectAllowed = source ? 'move' : 'copy';
  event.dataTransfer.setData(researchDrag, card.id);
  if (source) event.dataTransfer.setData(researchPinDrag, JSON.stringify(source));
}

function researchTarget(place: (card: ResearchCard) => void) {
  return {
    onDragOver(event: DragEvent) {
      if (!event.dataTransfer.types.includes(researchDrag)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = event.dataTransfer.types.includes(researchPinDrag) ? 'move' : 'copy';
      event.currentTarget.setAttribute('data-research-target', 'true');
    },
    onDragLeave(event: DragEvent) {
      event.currentTarget.removeAttribute('data-research-target');
    },
    onDrop(event: DragEvent) {
      if (!event.dataTransfer.types.includes(researchDrag)) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.removeAttribute('data-research-target');
      const cardId = event.dataTransfer.getData(researchDrag);
      if (!cardId) return;
      const encoded = event.dataTransfer.getData(researchPinDrag);
      if (!encoded) { place({ cardId }); return; }
      try {
        const source = JSON.parse(encoded);
        if (source && [source.manuscriptId, source.pileId, source.pinId].every(value => typeof value === 'string' && value)) {
          place({ cardId, source });
        }
      } catch { return; }
    },
  };
}

export function ExpositionOutline({ sections, current, jump, place, move, busy }: {
  sections: Section[];
  current?: string;
  jump(section: Section): void;
  place(card: ResearchCard, section: Section, before?: string | null): void;
  move(key: string, before: string | null): void;
  busy: boolean;
}) {
  const [dropBefore, setDropBefore] = useState<string | null>();

  function outlineTarget(section?: Section) {
    const before = section?.key ?? null;
    const research = section && researchTarget(card => place(card, section, card.source ? null : undefined));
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
      onDragLeave(event: DragEvent) {
        research?.onDragLeave(event);
        setDropBefore(value => value === before ? undefined : value);
      },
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

  return <nav className="exposition-outline" aria-label="Exposition outline">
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

export function ExpositionChapters({ sections, line, jump }: { sections: Section[]; line?: number; jump(chapter: Section): void }) {
  const chapters = useMemo(() => sections.filter(section => section.level === 1), [sections]);
  const selected = (activeManuscriptSection(chapters, line ?? 1) ?? chapters[0])?.key;
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const container = bar.current;
    const active = container?.querySelector('[aria-current="location"]');
    if (!container || !active) return;
    const box = active.getBoundingClientRect();
    const viewport = container.getBoundingClientRect();
    if (box.left < viewport.left) container.scrollLeft += box.left - viewport.left;
    else if (box.right > viewport.right) container.scrollLeft += box.right - viewport.right;
  }, [selected, chapters.length]);
  if (chapters.length < 2) return null;

  return <nav className="exposition-chapters" aria-label="Chapters" ref={bar}>
    {chapters.map(chapter => <button key={chapter.key} type="button"
      aria-current={chapter.key === selected ? 'location' : undefined} onClick={() => jump(chapter)}>{chapter.title}</button>)}
  </nav>;
}

export function ResearchSectionActions({ busy, makeSection }: { busy: boolean; makeSection(level: ResearchSectionLevel): void }) {
  return ([['Chapter', 1], ['Section', 2], ['Subsection', 3]] as const).map(([label, level]) =>
    <button key={level} type="button" disabled={busy} onClick={() => makeSection(level)}>Make {label} from Card</button>);
}

export function ExpositionResearch({ manuscriptId, board, boardError, sections, section, cards, vault, busy, place, insert, makeSection }: {
  manuscriptId: string;
  board?: Board;
  boardError: string;
  sections: Section[];
  section?: Section;
  cards: Note[];
  vault: Vault;
  busy: boolean;
  place(card: ResearchCard, section: Section, before?: string | null): Promise<boolean>;
  insert(card: OpenNote, action: ResearchInsertion): boolean;
  makeSection(cardId: string, level: ResearchSectionLevel): Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  const [arranging, setArranging] = useState<string>();
  const [preview, setPreview] = useState<OpenNote>();
  const [previewError, setPreviewError] = useState('');
  const [choosingCitation, setChoosingCitation] = useState(false);
  const citations = useMemo(() => preview ? savedCitationSources(preview.text) : [], [preview]);
  const findCard = useMemo(() => researchCardLookup(cards), [cards]);
  const matches = useMemo(() => sectionPiles(sections, board?.piles ?? []), [sections, board]);
  const pile = section && matches.get(section.key);
  const attached = useMemo(() => {
    if (!pile) return [];
    const found = new Map<string, { card: Note; pinId: string }>();
    for (const pin of board?.pins ?? []) {
      if (pin.pileID !== pile.id) continue;
      const card = findCard(pin);
      if (card && !found.has(card.id)) found.set(card.id, { card, pinId: pin.id });
    }
    return [...found.values()];
  }, [board, findCard, pile]);

  const previewRequest = useRef(0);
  async function openCard(card: Note) {
    const request = ++previewRequest.current;
    try {
      const current = await vault.read(card.id);
      if (request === previewRequest.current) {
        setPreview(current);
        setPreviewError('');
        setChoosingCitation(false);
      }
    } catch (error) {
      if (request === previewRequest.current) setPreviewError(String(error instanceof Error ? error.message : error));
    }
  }

  return <aside className="exposition-research" aria-label="Section research" {...(!busy && section && researchTarget(card => void place(card, section, card.source ? null : undefined)))}>
    <h2>Research</h2>
    {boardError && <p role="alert">{boardError}</p>}
    {section ? <>
      <h3>{section.title}</h3>
      {pile && attached.map(({ card, pinId }, index) => {
        const source = { manuscriptId, pileId: pile.id, pinId };
        const entry = { cardId: card.id, source };
        const move = (destination: Section, before?: string | null) => {
          void place(entry, destination, before).then(saved => { if (saved) setArranging(undefined); });
        };
        const toggle = () => setArranging(arranging === pinId ? undefined : pinId);
        return <div className="research-row" key={pinId}>
          <button className="research-card" type="button" draggable={!busy} onDragStart={event => dragResearch(event, card, source)}
            onContextMenu={!busy ? event => { event.preventDefault(); toggle(); } : undefined}
            onClick={() => void openCard(card)} {...(!busy && researchTarget(dragged => void place(dragged, section, pinId)))}>{card.title}</button>
          <button className="research-actions" type="button"
            aria-label={`Arrange ${card.title}`} aria-expanded={arranging === pinId} disabled={busy}
            onClick={toggle}>⋯</button>
          {arranging === pinId && <div className="research-arrange">
            {index > 0 && <button type="button" disabled={busy} onClick={() => move(section, attached[index - 1].pinId)}>Move Earlier</button>}
            {index + 1 < attached.length && <button type="button" disabled={busy} onClick={() => move(section, attached[index + 2]?.pinId ?? null)}>Move Later</button>}
            {sections.length > 1 && <label>Move to Section <select value="" disabled={busy} onChange={event => {
              const destination = sections.find(item => item.key === event.target.value);
              if (destination) move(destination);
            }}>
              <option value="">Choose a section</option>
              {sections.filter(item => item.key !== section.key).map(item => <option key={item.key} value={item.key}>{item.key}</option>)}
            </select></label>}
            <ResearchSectionActions busy={busy} makeSection={level => {
              void makeSection(card.id, level).then(saved => { if (saved) setArranging(undefined); });
            }} />
          </div>}
        </div>;
      })}
      {attached.length === 0 && <p>No cards in this section.</p>}
      {cards.length > 0 && <button type="button" disabled={busy} aria-expanded={adding} onClick={() => setAdding(!adding)}>Add Card…</button>}
      {adding && <label>Library card <select value="" disabled={busy} onChange={event => {
        void place({ cardId: event.target.value }, section).then(saved => { if (saved) setAdding(false); });
      }}>
        <option value="">Choose a card</option>
        {cards.map(card => <option key={card.id} value={card.id}>{card.title}</option>)}
      </select></label>}
    </> : <p>Select an exposition heading.</p>}
    {previewError && <p role="alert">{previewError}</p>}
    {preview && <article aria-label={preview.title}>
      <div className="research-insert-actions">
        <button type="button" disabled={busy} onClick={() => insert(preview, 'passage')}>Insert Passage</button>
        <button type="button" disabled={busy} onClick={() => insert(preview, 'link')}>Insert Link</button>
        <button type="button" disabled={busy} aria-expanded={citations.length > 1 ? choosingCitation : undefined} onClick={() => {
          if (citations.length > 1) setChoosingCitation(!choosingCitation);
          else insert(preview, { citation: citations[0] ?? researchLink(preview.id) });
        }}>{citations.length > 1 ? 'Cite…' : 'Cite'}</button>
        <button type="button" onClick={() => { previewRequest.current++; setPreview(undefined); setPreviewError(''); }}>Close Card</button>
      </div>
      {choosingCitation && <div className="research-citations" aria-label="Saved citations">
        {citations.map(citation => <button key={citation} type="button" disabled={busy} onClick={() => {
          if (insert(preview, { citation })) setChoosingCitation(false);
        }}>{citation.replace(/\[([^\]\n]+)\]\((?:<[^>\n]+>|[^)\n]+)\)/g, '$1').replace(/\s+/g, ' ').trim()}</button>)}
      </div>}
      <pre>{cardBody(preview.text)}</pre>
    </article>}
  </aside>;
}
