import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/features.css';
import { registerServiceWorker } from './pwa/register';

// Boot diagnostics: the inline watchdog in index.html reads these flags.
window.__SAMPLER_BOOTED__ = true;
window.__SAMPLER_PHASE__ = '번들 실행';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerServiceWorker();
