import React from 'react';

const defaults = { margin: 3, dotGrid: false, justify: true, hyphenate: false, themeHeader: 'left', linkNumbers: true, cardSize: '3x5' };
export const cardSizes = [['3x5', '3 × 5 in'], ['4x6', '4 × 6 in']];
/** '5 × 3 in', as the card lies: long side first in landscape. */
export const cardDimensions = (layout, portrait) => {
  const [short, long] = layout?.cardSize === '4x6' ? [4, 6] : [3, 5];
  return portrait ? `${short} × ${long}` : `${long} × ${short}`;
};
export const themePositions = [['left', 'Above title'], ['right', 'Beside card ID'], ['off', 'Hidden']];

export function savedCardLayout() {
  try {
    const value = JSON.parse(localStorage.getItem('card-layout'));
    return {
      margin: [2, 3, 4].includes(value?.margin) ? value.margin : defaults.margin,
      dotGrid: value?.dotGrid === true,
      justify: value?.justify !== false,
      hyphenate: value?.hyphenate === true,
      themeHeader: themePositions.some(([key]) => key === value?.themeHeader) ? value.themeHeader : defaults.themeHeader,
      linkNumbers: value?.linkNumbers !== false,
      cardSize: value?.cardSize === '4x6' ? '4x6' : defaults.cardSize,
    };
  } catch {
    return defaults;
  }
}

export function OutputStyle({ document, change, disabled }) {
  return <select aria-label="Preview and output" value={document ? 'document' : 'card'} disabled={disabled}
    onChange={event => change(event.target.value === 'document')}>
    <option value="card">Index Card</option><option value="document">Document</option>
  </select>;
}

export default function CardFormatting({ layout, change, disabled, document }) {
  return <details className="card-formatting">
    <summary>{document ? 'Text formatting' : 'Card formatting'}</summary>
    <fieldset disabled={disabled} aria-label={document ? 'Text formatting' : 'Card formatting'}>
      {!document && <>
      <label>Card size <select aria-label="Card size" value={layout.cardSize} onChange={event => change({ ...layout, cardSize: event.target.value })}>
        {cardSizes.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></label>
      <label>Margins <select aria-label="Margins" value={layout.margin}
        onChange={event => change({ ...layout, margin: Number(event.target.value) })}>
        <option value="2">2/8 in</option><option value="3">3/8 in</option><option value="4">4/8 in</option>
      </select></label>
      <label><input type="checkbox" checked={layout.dotGrid} onChange={event => change({ ...layout, dotGrid: event.target.checked })} /> Dot grid on cards</label>
      <label>Theme <select aria-label="Theme placement" value={layout.themeHeader}
        onChange={event => change({ ...layout, themeHeader: event.target.value })}>
        {themePositions.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></label>
      </>}
      <label><input type="checkbox" checked={layout.justify} onChange={event => change({ ...layout, justify: event.target.checked })} /> Justify text</label>
      <label><input type="checkbox" checked={layout.hyphenate} onChange={event => change({ ...layout, hyphenate: event.target.checked })} /> Hyphenate words</label>
    </fieldset>
  </details>;
}
