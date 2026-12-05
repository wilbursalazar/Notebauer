import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

const paneSizes = {
  outline: { label: 'Outline', initial: 210, min: 150, direction: 1 },
  research: { label: 'Research', initial: 300, min: 240, direction: -1 },
};
type Side = keyof typeof paneSizes;
const sides: Side[] = ['outline', 'research'];
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));
const preference = (side: Side) => `exposition-${side}-width`;

function preferredWidth(side: Side) {
  const raw = localStorage.getItem(preference(side));
  const width = raw === null ? paneSizes[side].initial : Number(raw);
  return Number.isFinite(width) && width > 0 ? width : paneSizes[side].initial;
}

interface WidthRange {
  min: number;
  max: number;
  width: number;
}

function fitPanes(available: number, preferred: Record<Side, number>, hasOutline: boolean, hasResearch: boolean) {
  const budget = Math.max(0, available - 320);
  const required = (hasOutline ? paneSizes.outline.min : 0) + (hasResearch ? paneSizes.research.min : 0);
  const scale = required ? Math.min(1, budget / required) : 1;
  const minimum = {
    outline: hasOutline ? Math.floor(paneSizes.outline.min * scale) : 0,
    research: hasResearch ? Math.floor(paneSizes.research.min * scale) : 0,
  };
  const cap = { outline: 420, research: Math.max(320, Math.floor(available * 0.6)) };
  const extra = {
    outline: hasOutline ? clamp(preferred.outline, minimum.outline, cap.outline) - minimum.outline : 0,
    research: hasResearch ? clamp(preferred.research, minimum.research, cap.research) - minimum.research : 0,
  };
  const optional = extra.outline + extra.research;
  const share = optional ? Math.min(1, (budget - minimum.outline - minimum.research) / optional) : 0;
  const outline = minimum.outline + Math.floor(extra.outline * share);
  const research = minimum.research + Math.floor(extra.research * share);
  return {
    outline: { min: minimum.outline, max: Math.min(cap.outline, budget - research), width: outline },
    research: { min: minimum.research, max: Math.min(cap.research, budget - outline), width: research },
  };
}

function PaneDivider({ side, range, preferred, resize }: {
  side: Side; range: WidthRange; preferred: number; resize(width: number, remember: boolean): void;
}) {
  const { label, initial, direction } = paneSizes[side];
  const drag = useRef<{ id: number; start: number; range: WidthRange; preferred: number } | undefined>(undefined);
  return <div className="exposition-divider" data-side={side} role="separator" tabIndex={0}
    aria-label={`Resize ${label}`} aria-orientation="vertical" aria-controls={`exposition-${side}`}
    aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={range.width}
    title={`Drag to resize ${label}. Double-click to reset.`}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, start: event.clientX, range, preferred };
    }}
    onPointerMove={event => {
      const active = drag.current;
      if (active?.id !== event.pointerId) return;
      const { min, max, width } = active.range;
      resize(clamp(width + direction * (event.clientX - active.start), min, max), false);
    }}
    onPointerUp={event => {
      const active = drag.current;
      if (active?.id !== event.pointerId) return;
      drag.current = undefined;
      const { min, max, width } = active.range;
      const next = clamp(width + direction * (event.clientX - active.start), min, max);
      resize(next === width ? active.preferred : next, next !== width);
    }}
    onLostPointerCapture={event => {
      const active = drag.current;
      if (active?.id !== event.pointerId) return;
      drag.current = undefined;
      resize(active.preferred, false);
    }}
    onDoubleClick={() => resize(initial, true)}
    onKeyDown={event => {
      const { key } = event;
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(key)) return;
      event.preventDefault();
      if (key === 'Enter') { resize(initial, true); return; }
      const { width, min, max } = range;
      const step = event.shiftKey ? 48 : 16;
      const next = key === 'Home' ? min : key === 'End' ? max
        : clamp(width + (key === 'ArrowRight' ? step : -step) * direction, min, max);
      if (next !== width) resize(next, true);
    }} />;
}

export default function ExpositionLayout({ pane, showOutline, showResearch, outline, research, children }: {
  pane: 'writing' | 'outline' | 'research';
  showOutline: boolean;
  showResearch: boolean;
  outline?: ReactNode;
  research?: ReactNode;
  children: ReactNode;
}) {
  const container = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(0);
  const [preferred, setPreferred] = useState(() => ({
    outline: preferredWidth('outline'), research: preferredWidth('research'),
  }));
  const ranges = fitPanes(available, preferred, showOutline, showResearch);
  useLayoutEffect(() => {
    const element = container.current!;
    const measure = () => setAvailable(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  const style = Object.fromEntries(sides.map(side => [`--${side}-width`, `${ranges[side].width}px`])) as CSSProperties;
  const divider = (side: Side) => <PaneDivider side={side} range={ranges[side]} preferred={preferred[side]}
    resize={(width, remember) => {
      setPreferred(current => current[side] === width ? current : { ...current, [side]: width });
      if (remember) localStorage.setItem(preference(side), String(width));
    }} />;
  return <main ref={container} aria-label="Writing" style={style} data-pane={pane} data-outline={showOutline} data-research={showResearch}>
    {outline}
    {showOutline && divider('outline')}
    {children}
    {showResearch && divider('research')}
    {research}
  </main>;
}
