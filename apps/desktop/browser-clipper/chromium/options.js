const api = globalThis.browser ?? globalThis.chrome;
const form = document.querySelector('form');
const status = document.getElementById('status');
api.storage.local.get('pairingCode').then(({ pairingCode }) => {
  form.elements.pairingCode.value = pairingCode || '';
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  await api.storage.local.set({ pairingCode: form.elements.pairingCode.value.trim() });
  status.textContent = 'Paired. Right-click any page and choose Notebauer ▸ Clip Page, or select text and choose Clip Selection.';
});
