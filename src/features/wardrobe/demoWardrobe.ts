import {
  LIMITS,
  personalProfileSchema,
  photoInputSchema,
  reviewedTagsSchema,
  type Category,
  type PhotoInput,
  type ReviewedTags,
  type WardrobeRepositoryV1,
} from '../../domain/index.js';
import { preparePhoto } from './preparePhoto.js';

export interface DemoWardrobeItem {
  readonly file: string;
  readonly label: string;
  readonly tags: ReviewedTags;
  readonly swatch: string;
}

export interface DemoImportSummary {
  readonly added: number;
  readonly skipped: number;
  readonly failed: number;
}

export interface BackupImportSummary extends DemoImportSummary {
  readonly profileRestored: boolean;
}

export type DemoActionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

export const DEMO_WARDROBE_ITEMS: readonly DemoWardrobeItem[] = [
  {
    file: 'olive-linen-shirt.jpg',
    label: 'Olive Linen Shirt',
    swatch: '#5e6f58',
    tags: { category: 'TOP', colors: ['olive', 'green'], pattern: 'solid', styles: ['casual', 'minimal'], occasionHints: ['everyday', 'brunch'] },
  },
  {
    file: 'button-down-shirt.jpg',
    label: 'Navy Button-Down Shirt',
    swatch: '#273c63',
    tags: { category: 'TOP', colors: ['navy', 'blue'], pattern: 'solid', styles: ['classic', 'smart-casual'], occasionHints: ['work', 'dinner'] },
  },
  {
    file: 'polo-shirt.jpg',
    label: 'Light Blue Polo Shirt',
    swatch: '#a9c7cc',
    tags: { category: 'TOP', colors: ['light blue', 'mint'], pattern: 'solid', styles: ['casual', 'classic'], occasionHints: ['weekend', 'lunch'] },
  },
  {
    file: 'chino-trousers.jpg',
    label: 'Khaki Chino Trousers',
    swatch: '#bfb8a2',
    tags: { category: 'BOTTOM', colors: ['khaki', 'beige'], pattern: 'solid', styles: ['classic', 'smart-casual'], occasionHints: ['work', 'dinner'] },
  },
  {
    file: 'olive-cargo-pants.jpg',
    label: 'Olive Cargo Pants',
    swatch: '#616749',
    tags: { category: 'BOTTOM', colors: ['olive', 'green'], pattern: 'solid', styles: ['casual', 'streetwear'], occasionHints: ['weekend', 'errands'] },
  },
  {
    file: 'cargo-shorts.jpg',
    label: 'Khaki Cargo Shorts',
    swatch: '#b89b63',
    tags: { category: 'BOTTOM', colors: ['khaki', 'tan'], pattern: 'solid', styles: ['casual'], occasionHints: ['summer', 'beach', 'weekend'] },
  },
  {
    file: 'denim-jacket.jpg',
    label: 'Blue Denim Jacket',
    swatch: '#6c87a6',
    tags: { category: 'LAYER', colors: ['blue'], pattern: 'solid', styles: ['casual', 'vintage'], occasionHints: ['weekend', 'cool weather'] },
  },
  {
    file: 'navy-blazer.jpg',
    label: 'Navy Tailored Blazer',
    swatch: '#282d3b',
    tags: { category: 'LAYER', colors: ['navy', 'blue'], pattern: 'solid', styles: ['formal', 'classic'], occasionHints: ['business', 'dinner'] },
  },
  {
    file: 'bomber-jacket.jpg',
    label: 'Slate Bomber Jacket',
    swatch: '#4b5a63',
    tags: { category: 'LAYER', colors: ['slate', 'gray'], pattern: 'solid', styles: ['streetwear', 'casual'], occasionHints: ['evening', 'cool weather'] },
  },
  {
    file: 'white-sneakers.jpg',
    label: 'White Leather Sneakers',
    swatch: '#ebe9e4',
    tags: { category: 'SHOES', colors: ['white'], pattern: 'solid', styles: ['minimal', 'casual'], occasionHints: ['everyday', 'walking'] },
  },
  {
    file: 'black-sneakers.jpg',
    label: 'Black Canvas Sneakers',
    swatch: '#23262e',
    tags: { category: 'SHOES', colors: ['black', 'white'], pattern: 'solid', styles: ['casual', 'streetwear'], occasionHints: ['everyday', 'weekend'] },
  },
  {
    file: 'loafers.jpg',
    label: 'Black Leather Loafers',
    swatch: '#1c1d22',
    tags: { category: 'SHOES', colors: ['black'], pattern: 'solid', styles: ['formal', 'classic'], occasionHints: ['work', 'business', 'dinner'] },
  },
  {
    file: 'cocktail-dress.jpg',
    label: 'Black Cocktail Dress',
    swatch: '#222227',
    tags: { category: 'ONE_PIECE', colors: ['black'], pattern: 'solid', styles: ['formal', 'classic'], occasionHints: ['dinner', 'party', 'evening'] },
  },
  {
    file: 'sunglasses.jpg',
    label: 'Dark Wayfarer Sunglasses',
    swatch: '#393d45',
    tags: { category: 'ACCESSORY', colors: ['black', 'gray'], pattern: 'solid', styles: ['classic', 'casual'], occasionHints: ['sunny', 'summer'] },
  },
  {
    file: 'baseball-cap.jpg',
    label: 'Slate Baseball Cap',
    swatch: '#4d5361',
    tags: { category: 'ACCESSORY', colors: ['slate', 'navy'], pattern: 'solid', styles: ['casual', 'athletic'], occasionHints: ['sunny', 'weekend'] },
  },
];

function drawFallbackGarment(ctx: CanvasRenderingContext2D, category: Category, color: string) {
  ctx.fillStyle = '#f3efe9';
  ctx.fillRect(0, 0, 600, 750);
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (category === 'BOTTOM') {
    const pts = [[145, 95], [455, 95], [470, 650], [325, 650], [300, 325], [275, 650], [130, 650]];
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  } else if (category === 'SHOES') {
    const pts = [[100, 405], [210, 300], [305, 420], [485, 440], [520, 505], [495, 545], [90, 545], [75, 480]];
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  } else if (category === 'ONE_PIECE') {
    const pts = [[200, 100], [400, 100], [375, 290], [465, 655], [135, 655], [225, 290]];
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  } else if (category === 'ACCESSORY') {
    ctx.arc(300, 375, 165, 0, Math.PI * 2);
  } else {
    const pts = [[165, 115], [60, 195], [110, 315], [170, 285], [170, 635], [430, 635], [430, 285], [490, 315], [540, 195], [435, 115], [355, 160], [245, 160]];
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

async function renderFallbackPhoto(item: DemoWardrobeItem): Promise<PhotoInput | null> {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 750;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawFallbackGarment(ctx, item.tags.category, item.swatch);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  const candidate: PhotoInput = { blob, mimeType: 'image/png', width: 600, height: 750 };
  return photoInputSchema.safeParse(candidate).success ? candidate : null;
}

async function defaultLoadDemoPhoto(item: DemoWardrobeItem, signal?: AbortSignal): Promise<PhotoInput | null> {
  try {
    const response = await fetch(`/demo-pack/${encodeURIComponent(item.file)}`, signal ? { signal } : undefined);
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (response.ok && contentType.startsWith('image/')) {
      const raw = await response.blob();
      const mimeType = raw.type.startsWith('image/') ? raw.type : 'image/jpeg';
      const file = new File([raw], item.file, { type: mimeType });
      const prepared = await preparePhoto(file, signal);
      if (prepared.ok) return prepared.value;
    }
  } catch {
    if (signal?.aborted) return null;
  }
  return renderFallbackPhoto(item);
}

/**
 * Populates the local IndexedDB wardrobe with 15 curated demo pieces, skipping any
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
    const photo = await resolvePhoto(item, options?.signal);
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
    return { ok: false, error: 'None of the demo clothes could be saved. Check browser storage and try again.' };
  }
  return { ok: true, value: { added, skipped, failed } };
}

function decodeBase64Blob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

interface BackupRecord {
  schemaVersion?: unknown;
  garments?: unknown;
  photos?: unknown;
  preferences?: unknown;
}

/**
 * Imports garments, photos, and an optional personal style profile from a JSON
 * backup produced by `exportLocalData()` without duplicating existing labels.
 */
export async function importWardrobeBackup(
  repository: WardrobeRepositoryV1,
  file: Pick<File, 'text'>,
  options?: {
    signal?: AbortSignal;
    prepare?: typeof preparePhoto;
  },
): Promise<DemoActionResult<BackupImportSummary>> {
  let raw: BackupRecord;
  try {
    raw = JSON.parse(await file.text()) as BackupRecord;
  } catch {
    return { ok: false, error: 'That file is not valid JSON. Choose a wardrobe backup exported from Settings.' };
  }
  if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.garments) || !Array.isArray(raw.photos)) {
    return { ok: false, error: 'This file is not a recognized Wardrobe AI backup.' };
  }

  const existing = await repository.listGarments();
  if (!existing.ok) {
    return { ok: false, error: 'Your wardrobe couldn’t be read before importing the backup.' };
  }
  const seen = new Set(existing.value.map(item => item.label.trim().toLowerCase()));

  const photoMap = new Map<string, { mimeType: string; width: number; height: number; data: string }>();
  for (const entry of raw.photos) {
    if (
      entry &&
      typeof entry === 'object' &&
      typeof (entry as { id?: unknown }).id === 'string' &&
      typeof (entry as { mimeType?: unknown }).mimeType === 'string' &&
      typeof (entry as { width?: unknown }).width === 'number' &&
      typeof (entry as { height?: unknown }).height === 'number' &&
      typeof (entry as { data?: unknown }).data === 'string'
    ) {
      const record = entry as { id: string; mimeType: string; width: number; height: number; data: string };
      photoMap.set(record.id, record);
    }
  }

  const normalize = options?.prepare ?? preparePhoto;
  let added = 0;
  let skipped = 0;
  let failed = 0;

  for (const item of raw.garments) {
    if (options?.signal?.aborted) break;
    if (!item || typeof item !== 'object') { failed++; continue; }
    const g = item as {
      label?: unknown;
      photoId?: unknown;
      tags?: unknown;
      availability?: unknown;
      tagOrigin?: unknown;
    };
    const label = typeof g.label === 'string' ? g.label.trim().slice(0, LIMITS.labelChars) : '';
    const parsedTags = reviewedTagsSchema.safeParse(g.tags);
    const photoRecord = typeof g.photoId === 'string' ? photoMap.get(g.photoId) : undefined;
    if (!label || !parsedTags.success || !photoRecord) { failed++; continue; }
    if (seen.has(label.toLowerCase())) { skipped++; continue; }

    let photoInput: PhotoInput | null = null;
    try {
      const blob = decodeBase64Blob(photoRecord.data, photoRecord.mimeType);
      const fileObj = new File([blob], 'backup-piece.jpg', { type: photoRecord.mimeType });
      const prepared = await normalize(fileObj, options?.signal);
      if (prepared.ok) {
        photoInput = prepared.value;
      } else {
        const direct: PhotoInput = { blob, mimeType: photoRecord.mimeType as PhotoInput['mimeType'], width: photoRecord.width, height: photoRecord.height };
        if (photoInputSchema.safeParse(direct).success) photoInput = direct;
      }
    } catch {
      photoInput = null;
    }

    if (!photoInput) { failed++; continue; }

    const availability = g.availability === 'LAUNDRY' || g.availability === 'UNAVAILABLE' ? g.availability : 'AVAILABLE';
    const tagOrigin = g.tagOrigin === 'AI_ASSISTED_REVIEW' ? 'AI_ASSISTED_REVIEW' : 'MANUAL';
    const saved = await repository.addReviewedGarment({
      label,
      tags: parsedTags.data,
      ownerApproved: true,
      availability,
      tagOrigin,
      photo: photoInput,
    });
    if (saved.ok) {
      added++;
      seen.add(label.toLowerCase());
    } else {
      failed++;
    }
  }

  let profileRestored = false;
  if (raw.preferences && typeof raw.preferences === 'object') {
    const maybeProfile = (raw.preferences as { personalProfile?: unknown }).personalProfile;
    const parsedProfile = maybeProfile ? personalProfileSchema.safeParse(maybeProfile) : null;
    if (parsedProfile?.success) {
      const currentPrefs = await repository.getPreferences();
      if (currentPrefs.ok) {
        const savedPrefs = await repository.savePreferences({
          expectedRevision: currentPrefs.value?.revision ?? null,
          aiMode: currentPrefs.value?.aiMode ?? 'LOCAL_ONLY',
          stylePreferences: currentPrefs.value?.stylePreferences ?? '',
          personalProfile: parsedProfile.data,
        });
        profileRestored = savedPrefs.ok;
      }
    }
  }

  if (added === 0 && skipped === 0 && failed > 0 && !profileRestored) {
    return { ok: false, error: 'Could not import any garments from that backup file.' };
  }
  return { ok: true, value: { added, skipped, failed, profileRestored } };
}
