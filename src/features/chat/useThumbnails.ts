import { useEffect, useState } from 'react';
import type { Garment, WardrobeRepositoryV1 } from '../../domain/index.js';

export function useThumbnails(repository: WardrobeRepositoryV1, garments: readonly Garment[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const photoKey = garments.map(garment => `${garment.id}:${garment.photoId}`).join('|');
  useEffect(() => {
    let active = true;
    const created: string[] = [];
    setUrls({});
    void Promise.all(garments.map(async garment => {
      const result = await repository.getPhoto(garment.photoId);
      if (!active || !result.ok) return;
      const url = URL.createObjectURL(result.value.blob); created.push(url);
      if (active) setUrls(value => ({ ...value, [garment.id]: url }));
    })).catch(() => { /* Missing photos remain a visible placeholder. */ });
    return () => { active = false; created.forEach(URL.revokeObjectURL); };
  }, [repository, photoKey]);
  return urls;
}
