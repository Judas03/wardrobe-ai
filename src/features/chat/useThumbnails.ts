import { useEffect, useState } from 'react';
import type { Garment, WardrobeRepositoryV1 } from '../../domain/index.js';

export function useThumbnails(repository: WardrobeRepositoryV1, garments: readonly Garment[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const photoKey = garments.map(garment => `${garment.id}:${garment.photoId}`).join('|');
  useEffect(() => {
    let active = true;
    const created: string[] = [];
    setUrls({});
    // Bound concurrent photo reads and publish one state update per batch,
    // rather than copying a growing URL map once for every garment.
    void (async () => {
      const next: Record<string, string> = {};
      for (let offset = 0; active && offset < garments.length; offset += 8) {
        await Promise.all(garments.slice(offset, offset + 8).map(async garment => {
          try {
            const result = await repository.getPhoto(garment.photoId);
            if (!active || !result.ok) return;
            const url = URL.createObjectURL(result.value.blob); created.push(url);
            next[garment.id] = url;
          } catch { /* Missing photos remain a visible placeholder. */ }
        }));
        if (active) setUrls({ ...next });
      }
    })();
    return () => { active = false; created.forEach(URL.revokeObjectURL); };
  }, [repository, photoKey]);
  return urls;
}
