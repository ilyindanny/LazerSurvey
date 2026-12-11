import './ui/style.css';
import { App } from './ui/app.ts';

const root = document.getElementById('app');
if (root) {
  (window as unknown as { __app: App }).__app = new App(root);
}

// Работа без сети: service worker только в собранной версии (в dev он мешал бы горячей перезагрузке)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* без https service worker недоступен */ });
  });
}
