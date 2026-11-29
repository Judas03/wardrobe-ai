import { useCallback, useEffect, useRef, useState } from 'react';
import { photoTagging } from './ai/index.js';
import type { WardrobeRepositoryHandle } from './domain/index.js';
import { WardrobeScreen } from './features/wardrobe/WardrobeScreen.js';
import { getRepositoryErrorMessage } from './features/wardrobe/errorMessages.js';
import { createWardrobeRepository } from './storage/index.js';
import { OfflineStatus } from './pwa/OfflineStatus.js';

export function App() {
  const [handle, setHandle] = useState<WardrobeRepositoryHandle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const currentHandle = useRef<WardrobeRepositoryHandle | null>(null);
  const readSequence = useRef(0);

  const reread = useCallback(async (opened: WardrobeRepositoryHandle) => {
    const sequence = ++readSequence.current;
    try {
      const result = await opened.repository.listGarments();
      if (currentHandle.current !== opened || readSequence.current !== sequence) return;
      setError(result.ok ? null : getRepositoryErrorMessage(result.error.code));
      setSavedCount(result.ok ? result.value.length : null);
    } catch {
      if (currentHandle.current === opened && readSequence.current === sequence) {
        setError('Could not reread the local wardrobe. Reload to try again.');
        setSavedCount(null);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    let opened: WardrobeRepositoryHandle | null = null;
    void createWardrobeRepository().then(result => {
      if (!active) { if (result.ok) result.value.close(); return; }
      if (!result.ok) { setError(getRepositoryErrorMessage(result.error.code)); return; }
      opened = result.value;
      currentHandle.current = opened;
      setHandle(opened);
      void reread(opened);
    }).catch(() => {
      if (active) setError('Could not open local browser storage. Reload to try again.');
    });
    return () => {
      active = false;
      ++readSequence.current;
      if (currentHandle.current === opened) currentHandle.current = null;
      opened?.close();
    };
  }, [reread]);

  return <main className="app-shell">
    <OfflineStatus />
    {error && <p className="banner banner-error" role="alert">{error}</p>}
    {handle ? <>
      {savedCount !== null && <p className="muted small-text" role="status">Local wardrobe ready · {savedCount} saved {savedCount === 1 ? 'garment' : 'garments'}.</p>}
      <WardrobeScreen repository={handle.repository} photoTagging={photoTagging}
        onWardrobeChanged={() => { void reread(handle); }} />
    </> : !error && <p className="muted">Opening local wardrobe database…</p>}
  </main>;
}
