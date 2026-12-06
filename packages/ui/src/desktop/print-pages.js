// The paper size of a typeset PDF's first page, in inches, for the system print dialog.
import { loadPdfLibrary } from './preview.jsx';

export async function pdfPageSize(pdf) {
  const { getDocument, worker } = await loadPdfLibrary();
  const task = getDocument({ worker, data: new Uint8Array(pdf) });
  try {
    const page = await (await task.promise).getPage(1);
    const size = page.getViewport({ scale: 1 });
    return { width: size.width / 72, height: size.height / 72 };
  } finally {
    await task.destroy();
  }
}
