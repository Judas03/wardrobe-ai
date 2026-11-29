import { useEffect, useState } from 'react';
import type { PhotoTaggingService, WardrobeRepositoryHandle } from './domain/index.js';
import { WardrobeScreen } from './features/wardrobe/WardrobeScreen.js';
import { getRepositoryErrorMessage } from './features/wardrobe/errorMessages.js';
import { createWardrobeRepository } from './storage/index.js';

const unconfiguredPhotoTagging: PhotoTaggingService = {
  async analyzePhoto({ signal }) {
    if (signal?.aborted) {
      return { ok: false, error: { code: 'CANCELLED' } };
    }
    return { ok: false, error: { code: 'NOT_CONFIGURED' } };
  },
};

export function App() {
  const [handle, setHandle] = useState<WardrobeRepositoryHandle | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [, setRefreshCounter] = useState(0);

  useEffect(() => {
    let active = true;
    let openedHandle: WardrobeRepositoryHandle | null = null;

    void createWardrobeRepository().then(result => {
      if (!active) {
        if (result.ok) {
          result.value.close();
        }
        return;
      }
      if (!result.ok) {
        setInitError(getRepositoryErrorMessage(result.error.code));
        return;
      }
      openedHandle = result.value;
      setHandle(result.value);
    });

    return () => {
      active = false;
      openedHandle?.close();
    };
  }, []);

  return (
    <main className="app-shell">
      {initError ? (
        <div className="banner banner-error" role="alert">
          {initError}
        </div>
      ) : handle ? (
        <WardrobeScreen
          repository={handle.repository}
          photoTagging={unconfiguredPhotoTagging}
          onWardrobeChanged={() => setRefreshCounter(count => count + 1)}
        />
      ) : (
        <p className="muted">Opening local wardrobe database...</p>
      )}
    </main>
  );
}
