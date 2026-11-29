function usableUrl(value) {
  return /^(?:https?:\/\/|zotero:\/\/)/i.test(value) || /^[^:\\\u0000?#]+\.(?:md|pdf)(?:#.*)?$/i.test(value);
}

export function previewTarget(raw) {
  if (!raw) return null;
  const link = /^cardify-preview:\/\/(wiki|url)\/([\w-]+)$/i.exec(raw);
  if (link) {
    try {
      const decoded = atob(link[2].replace(/-/g, '+').replace(/_/g, '/'));
      const value = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(decoded, ch => ch.charCodeAt(0)));
      const wiki = link[1].toLowerCase() === 'wiki';
      if (value && (wiki || usableUrl(value) || /^#\S/.test(value))) return { value, wiki };
    } catch { return null; }
  }
  return usableUrl(raw) ? { value: raw, wiki: false } : null;
}

export function previewLinkButtons(annotations, viewport, onFollow) {
  const buttons = [];
  for (const annotation of annotations) {
    const target = previewTarget(annotation.unsafeUrl ?? annotation.url);
    const rect = annotation.rect;
    if (!target || rect?.length !== 4 || !rect.every(Number.isFinite)) continue;
    const [left, top] = viewport.convertToViewportPoint(rect[0], rect[3]);
    const [right, bottom] = viewport.convertToViewportPoint(rect[2], rect[1]);
    const width = Math.abs(right - left);
    const height = Math.abs(bottom - top);
    if (!width || !height) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'print-preview-link';
    button.setAttribute('aria-label', `Open ${target.value}`);
    button.title = target.value;
    Object.assign(button.style, { left: `${Math.min(left, right)}px`, top: `${Math.min(top, bottom)}px`,
      width: `${width}px`, height: `${height}px` });
    button.addEventListener('click', () => onFollow(target.value, target.wiki));
    buttons.push(button);
  }
  return buttons;
}
