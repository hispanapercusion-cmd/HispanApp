import './storageFallback';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { Panel } from './components/Panel';
import './index.css';
import { flushPendingLeads } from './services/firebase';
import { listenForInstallPrompt } from './services/install';
import { initAnalytics } from './services/analytics';
import { isTestSite } from './services/testSite';
import { captureArrival } from './services/arrival';

declare const __BUILD_TIME__: string;

// Guardar de dónde llegó la persona (utm_ del anuncio, la bio…) antes de que la app limpie la dirección
captureArrival();

// El aviso de instalación puede llegar muy pronto: escucharlo antes de montar la app
listenForInstallPrompt();

// ?panel: panel privado de Jordan (los datos los protege firestore.rules, no la dirección)
const root = createRoot(document.getElementById('root')!);
root.render(new URLSearchParams(location.search).has('panel') ? <Panel /> : <App />);

// Versión de prueba: franja fija para no confundirla con la app real
if (isTestSite) {
  const bar = document.createElement('div');
  bar.textContent = `PRUEBA · ${__BUILD_TIME__}${localStorage.getItem('hispanapp_pro') === 'true' ? ' · PRO' : ''}`;
  bar.setAttribute('data-testid', 'test-site-banner');
  bar.style.cssText =
    'position:fixed;top:0;left:0;right:0;z-index:2147483647;pointer-events:none;' +
    'background:#f59e0b;color:#000;font:700 11px/18px system-ui,sans-serif;text-align:center;letter-spacing:.08em;';
  document.body.appendChild(bar);
  // Que la franja no tape la cabecera
  const css = document.createElement('style');
  css.textContent = 'body{padding-top:18px}header.sticky{top:18px}';
  document.head.appendChild(css);
}

// Guardar la app en el dispositivo para usarla sin conexión (solo en la versión publicada)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('[Offline] No se pudo activar el modo sin conexión:', err);
    });
  });
}

// Estadísticas de uso (solo si el alumno las permitió)
initAnalytics();

// Enviar los registros de alumnos que se hicieron sin conexión
flushPendingLeads();
window.addEventListener('online', () => flushPendingLeads());
