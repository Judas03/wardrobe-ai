import {
  type PhotoInput,
  type ReviewedTags,
  type WardrobeRepositoryV1,
} from '../../domain/index.js';
import { preparePhoto } from './preparePhoto.js';
import { demoCatalog } from './demoCatalog.js';

export interface DemoWardrobeItem {
  readonly file: string;
  readonly label: string;
  readonly tags: ReviewedTags;
  readonly source: {
    readonly title: string;
    readonly url: string;
    readonly author: string;
    readonly license: string;
    readonly licenseUrl: string;
  };
}

export interface DemoImportSummary {
  readonly added: number;
  readonly skipped: number;
  readonly failed: number;
}

export type DemoActionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

export const DEMO_WARDROBE_ITEMS: readonly DemoWardrobeItem[] = demoCatalog;
export const DEMO_WARDROBE_COUNT = DEMO_WARDROBE_ITEMS.length;
export const DEMO_PHOTO_CREDITS_URL = `${import.meta.env.BASE_URL}demo-wardrobe/credits.html`;

async function defaultLoadDemoPhoto(item: DemoWardrobeItem, signal?: AbortSignal): Promise<PhotoInput | null> {
  try {
    // Packaged, same-origin photos: loading a demo never contacts an image host or AI service.
    const response = await fetch(`${import.meta.env.BASE_URL}demo-wardrobe/${item.file}`, { signal });
    if (!response.ok) return null;
    const blob = await response.blob();
    const prepared = await preparePhoto(new File([blob], item.file, { type: blob.type }), signal);
    return prepared.ok ? prepared.value : null;
  } catch {
    // A failed photo stays a failed import; do not silently substitute a drawing.
    return null;
  }
}

/**
 * Populates the local IndexedDB wardrobe with curated real-photo demo pieces, skipping any
 * label already present so repeated runs remain idempotent.
 */
export async function loadDemoWardrobe(
  repository: WardrobeRepositoryV1,
  options?: {
    signal?: AbortSignal;
    loadPhoto?: (item: DemoWardrobeItem, signal?: AbortSignal) => Promise<PhotoInput | null>;
    onProgress?: (loaded: number, total: number) => void;
  },
): Promise<DemoActionResult<DemoImportSummary>> {
  const existing = await repository.listGarments();
  if (!existing.ok) {
    return { ok: false, error: 'Your wardrobe couldn’t be read before loading demo clothes.' };
  }
  const seen = new Set(existing.value.map(item => item.label.trim().toLowerCase()));
  const queue = DEMO_WARDROBE_ITEMS.filter(item => !seen.has(item.label.trim().toLowerCase()));
  const skipped = DEMO_WARDROBE_ITEMS.length - queue.length;
  const resolvePhoto = options?.loadPhoto ?? defaultLoadDemoPhoto;

  let added = 0;
  let failed = 0;
  for (let index = 0; index < queue.length; index++) {
    if (options?.signal?.aborted) break;
    const item = queue[index];
    let photo: PhotoInput | null;
    try { photo = await resolvePhoto(item, options?.signal); }
    catch { photo = null; }
    if (options?.signal?.aborted) break;
    if (!photo) {
      failed++;
      options?.onProgress?.(index + 1, queue.length);
      continue;
    }
    const saved = await repository.addReviewedGarment({
      label: item.label,
      tags: item.tags,
      ownerApproved: true,
      availability: 'AVAILABLE',
      tagOrigin: 'MANUAL',
      photo,
    });
    if (saved.ok) {
      added++;
      seen.add(item.label.trim().toLowerCase());
    } else {
      failed++;
    }
    options?.onProgress?.(index + 1, queue.length);
  }

  if (added === 0 && failed > 0) {
    return { ok: false, error: 'The demo photos couldn’t be loaded or saved. Reconnect if you’re offline, check browser storage, and try again.' };
  }
  return { ok: true, value: { added, skipped, failed } };
}
