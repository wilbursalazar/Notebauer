import { BUILTIN_ADDONS } from '../shared/builtin-addons.js';

const BUILTIN_IDS = new Set(BUILTIN_ADDONS.map(item => item.manifest.id));

// Only the host creates markup. Worker-provided strings are always plain text.
export function addonPrompt(addon, label, choices, signal) {
  const dialog = document.createElement('dialog');
  dialog.className = 'reference-subject-dialog';
  dialog.innerHTML = `<form method="dialog"><h2></h2><label></label>
    <footer><button type="button">Cancel</button><button type="submit">Continue</button></footer></form>`;
  // A built-in add-on is part of a feature (Flashcards' Anki tools), so it is named as that feature.
  dialog.querySelector('h2').textContent = (BUILTIN_IDS.has(addon.id) ? '' : 'Add-on · ') + addon.name;
  const field = document.createElement(choices ? 'select' : 'input');
  if (choices) {
    choices.forEach((choice, index) => field.add(new Option(choice, String(index))));
  } else {
    field.maxLength = 300;
    field.autocomplete = 'off';
    field.required = true;
  }
  field.autofocus = true;
  field.style.minWidth = '0';
  dialog.querySelector('label').append(label, field);
  dialog.querySelector('button').onclick = () => dialog.close();
  const cancel = () => dialog.close();
  return new Promise(resolve => {
    let result = null;
    dialog.querySelector('form').onsubmit = () => {
      result = choices ? field.selectedIndex : field.value.trim() || null;
    };
    dialog.onclose = () => {
      signal.removeEventListener('abort', cancel);
      dialog.remove();
      resolve(signal.aborted ? null : result);
    };
    signal.addEventListener('abort', cancel);
    document.body.append(dialog);
    dialog.showModal();
  });
}
