import { createCloudFallback } from './ai/cloudFallback.js';
import { useEffect, useState } from 'react';
import { chatAgent, outfitRecommendations, photoTagging } from './ai/index.js';
import type { WardrobeRepositoryHandle } from './domain/index.js';
import { createWardrobeRepository } from './storage/index.js';
import { createWeatherService } from './weather/weather.js';
import { AssistantWorkspace } from './features/chat/AssistantWorkspace.js';

const weather = createWeatherService();
export function App() {
  const [handle, setHandle] = useState<WardrobeRepositoryHandle | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let opened: WardrobeRepositoryHandle | undefined;
    void createWardrobeRepository().then(result => {
      if (!active) { if (result.ok) result.value.close(); return; }
      if (!result.ok) { setError(true); return; }
      opened = result.value; setHandle(opened);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; opened?.close(); };
  }, []);
  if (!handle) return <main className="stylist-loading" role={error ? 'alert' : 'status'}>{error ? 'Your wardrobe couldn’t be opened. Please reload and try again.' : 'Opening your wardrobe…'}</main>;
  return <AssistantWorkspace cloudFallback={createCloudFallback} repository={handle.repository} agent={chatAgent} outfits={outfitRecommendations} photos={photoTagging} weather={weather} />;
}
