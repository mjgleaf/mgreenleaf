import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/screens.css';
import './styles/ux.css';

async function boot() {
  // Browser-only dev simulator (never bundled into the Electron build path
  // because Electron always provides window.electronAPI).
  if (import.meta.env.DEV && !window.electronAPI) await import('./dev/mockElectron.js');
  const { default: App } = await import('./App.jsx');
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
boot();
