import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerNotificationServiceWorker } from './lib/notifications.ts';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    registerNotificationServiceWorker();
  });
}

createRoot(document.getElementById('root')!).render(<App />);

if (typeof document !== 'undefined') {
  requestAnimationFrame(() => {
    const splash = document.getElementById('k9-opening-splash');
    if (splash) {
      splash.style.opacity = '0';
      splash.style.pointerEvents = 'none';
      setTimeout(() => splash.remove(), 240);
    }
  });
}
