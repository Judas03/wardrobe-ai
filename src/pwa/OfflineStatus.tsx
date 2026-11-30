import { useEffect, useState } from 'react';

type OfflineState = 'preparing' | 'ready' | 'unavailable' | 'development';

export function OfflineStatus() {
  const [state, setState] = useState<OfflineState>(import.meta.env.PROD ? 'preparing' : 'development');
  const [updateWaiting, setUpdateWaiting] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    if (!('serviceWorker' in navigator)) { setState('unavailable'); return; }
    let active = true;
    let registration: ServiceWorkerRegistration | undefined;
    let installing: ServiceWorker | null = null;
    const checkInstallation = () => {
      if (!active) return;
      if (registration?.waiting && registration.active) setUpdateWaiting(true);
      if (installing?.state === 'redundant' && !registration?.active) setState('unavailable');
    };
    const watchInstallation = () => {
      installing?.removeEventListener('statechange', checkInstallation);
      installing = registration?.installing ?? null;
      installing?.addEventListener('statechange', checkInstallation);
      checkInstallation();
    };
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then(async registered => {
      if (!active) return;
      registration = registered;
      registered.addEventListener('updatefound', watchInstallation);
      watchInstallation();
      await navigator.serviceWorker.ready;
      if (active) setState('ready');
    }).catch(() => { if (active) setState('unavailable'); });
    return () => {
      active = false;
      registration?.removeEventListener('updatefound', watchInstallation);
      installing?.removeEventListener('statechange', checkInstallation);
    };
  }, []);

  return <aside className="offline-status banner banner-info" aria-label="Offline app availability" role="status">
    {state === 'preparing' && 'Preparing offline access. Keep this page open and connected until setup finishes.'}
    {state === 'ready' && 'Saved for offline use. Reopen this address in the same browser to view and edit your local wardrobe. AI photo analysis needs a connection.'}
    {state === 'unavailable' && 'Offline access is unavailable. Your local wardrobe remains in this browser; reconnect and reload to try setup again.'}
    {state === 'development' && 'Development preview. Use the production preview to set up and test offline access.'}
    {updateWaiting && <p className="small-text">An app update is ready. Save your work, close all Wardrobe AI tabs, then reopen this address.</p>}
  </aside>;
}
