import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

const paperKey = 'exposition-paper';
const readPaper = () => localStorage.getItem(paperKey) === 'a4' ? 'a4' : 'letter';
const formats = [
  ['pdf', 'PDF (.pdf)'], ['docx', 'Word (.docx)'], ['html', 'HTML (.html)'],
  ['markdown', 'Markdown (.md)'], ['text', 'Plain Text (.txt)'], ['rtf', 'Rich Text (.rtf)'],
];

export function useManuscriptPaper() {
  const [paper, setPaper] = useState(readPaper);
  useEffect(() => {
    function sync(event) {
      if (event.storageArea === localStorage && (event.key === paperKey || event.key === null)) setPaper(readPaper());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return [paper, value => { localStorage.setItem(paperKey, value); setPaper(value); }];
}

export function ManuscriptOutputDialog({ mode, paper, close, submit }) {
  const dialog = useRef(null);
  const [size, setSize] = useState(paper);
  const [format, setFormat] = useState('pdf');
  const pageSetup = mode === 'page';
  const title = pageSetup ? 'Manuscript Page Setup' : 'Export Manuscript';
  useLayoutEffect(() => { dialog.current.showModal(); }, []);

  return <dialog className="manuscript-output-dialog" ref={dialog} aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }}>
    <form onSubmit={event => { event.preventDefault(); submit(format, size); }}>
      <h2>{title}</h2>
      {!pageSetup && <label>File format<select value={format} onChange={event => setFormat(event.target.value)}>
        {formats.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>}
      {(pageSetup || format === 'pdf' || format === 'docx' || format === 'rtf' || format === 'html') && <label>
        Paper size<select value={size} onChange={event => setSize(event.target.value)}>
          <option value="letter">US Letter (8.5 × 11 in)</option>
          <option value="a4">A4 (210 × 297 mm)</option>
        </select>
      </label>}
      {(pageSetup || format === 'pdf') && <p>12 pt serif, 1-inch margins, and page numbers.</p>}
      <div className="actions">
        <button type="button" onClick={close}>Cancel</button><button type="submit" className="primary">{pageSetup ? 'Apply' : 'Export…'}</button>
      </div>
    </form>
  </dialog>;
}

export async function exportManuscript({ entry, output, format, paper }) {
  const { manuscriptTitle, formatManuscript } = await import('./manuscript-export.js');
  const title = manuscriptTitle(output.text, entry);
  if (format === 'pdf') return invoke('export_pdf', { ...output, document: true, manuscriptPaper: paper, title });
  const content = await formatManuscript({
    format, text: output.text, title, paper,
    imageSource: location => invoke('manuscript_export_image', { id: output.id, location }),
  });
  return invoke('export_manuscript_file', { title, file: { format, content } });
}
