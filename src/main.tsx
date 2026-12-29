import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { Toaster } from './components/ui/toaster';
import './index.css';
import './styles/mobile-accessibility.css';

const Analytics = () => null;

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD && window.location.protocol === 'https:') {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }, { once: true });
  } else if (import.meta.env.DEV) {
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations.forEach((registration) => {
        void registration.unregister();
      });
    }).catch(() => {});
    if ('caches' in window) {
      void caches.keys().then((keys) => {
        keys.filter((key) => key.startsWith('ehi-f1-')).forEach((key) => {
          void caches.delete(key);
        });
      }).catch(() => {});
    }
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <Toaster />
    <Analytics />
  </React.StrictMode>
);