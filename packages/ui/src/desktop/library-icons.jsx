import React from 'react';
import { Glyph } from './icons.jsx';

const names = { manuscript: 'exposition', chevron: 'disclosure' };

export function Icon({ name, className = '', title }) {
  return <Glyph name={names[name] ?? name} size={17} className={`library-icon ${className}`} title={title} />;
}
