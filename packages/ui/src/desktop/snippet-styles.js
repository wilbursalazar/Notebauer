// The enabled CSS snippets, applied to this window as <style> elements after the app's own CSS
// (so a snippet can override anything, as in Obsidian). Replaced as a whole when they change.
export function applySnippets(styles, root = document) {
  for (const old of root.querySelectorAll('style[data-notebauer-snippet]')) old.remove();
  for (const { name, css } of styles) {
    const style = root.createElement('style');
    style.dataset.notebauerSnippet = name;
    style.textContent = css;
    root.head.append(style);
  }
}
