import './shared/styles.css';
import './mobile/workspace.css';

// Two apps from one core, built apart so neither carries the other: `npm run build` is the desktop app (dist),
// `npm run build:mobile` the iPhone and iPad app (dist-mobile). Vite drops the branch not being built.
// Electron's preload provides the vault bridge; on iPhone and iPad the NotebauerVault plugin does.
if (import.meta.env.MODE === 'mobile') {
  void import('./mobile/boot');
} else if (window.notebauer && 'universal' in window.notebauer) {
  document.getElementById('app')!.id = 'root';
  void import('./desktop/main.jsx');
} else {
  document.getElementById('app')!.innerHTML = '<main class="welcome"><h1>Notebauer</h1><p>Open this page in the Notebauer app.</p></main>';
}
