import 'fake-indexeddb/auto';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { reviewedTagsSchema, type PhotoInput } from '../../src/domain/index.js';
import {
  DEMO_WARDROBE_ITEMS,
  DEMO_WARDROBE_COUNT,
  loadDemoWardrobe,
} from '../../src/features/wardrobe/demoWardrobe.js';
import { createWardrobeRepository } from '../../src/storage/index.js';

function syntheticPhoto(): PhotoInput {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  return {
    blob: new Blob([bytes], { type: 'image/png' }),
    mimeType: 'image/png',
    width: 320,
    height: 400,
  };
}

async function openFreshRepo(name: string) {
  const created = await createWardrobeRepository({ databaseName: `demo-wardrobe-${name}-${crypto.randomUUID()}` });
  if (!created.ok) throw new Error('Failed to create test repository');
  return created.value;
}

describe('demoWardrobe', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('provides a varied, sourced wardrobe with valid reviewed tags', () => {
    expect(DEMO_WARDROBE_COUNT).toBeGreaterThanOrEqual(25);
    expect(new Set(DEMO_WARDROBE_ITEMS.map(item => item.label.toLowerCase())).size).toBe(DEMO_WARDROBE_COUNT);
    expect(new Set(DEMO_WARDROBE_ITEMS.map(item => item.file)).size).toBe(DEMO_WARDROBE_COUNT);
    expect(DEMO_WARDROBE_ITEMS.some(item => item.tags.category === 'ONE_PIECE')).toBe(false);
    const counts: Record<string, number> = {};
    for (const item of DEMO_WARDROBE_ITEMS) {
      expect(reviewedTagsSchema.safeParse(item.tags).success).toBe(true);
      counts[item.tags.category] = (counts[item.tags.category] ?? 0) + 1;
    }
    for (const category of ['TOP', 'BOTTOM', 'LAYER', 'SHOES', 'ACCESSORY']) expect(counts[category]).toBeGreaterThanOrEqual(3);
  });

  it('loads all real-photo demo items into IndexedDB and skips duplicates on re-run', async () => {
    const handle = await openFreshRepo('load');
    try {
      const first = await loadDemoWardrobe(handle.repository, {
        loadPhoto: async () => syntheticPhoto(),
      });
      expect(first).toEqual({ ok: true, value: { added: DEMO_WARDROBE_COUNT, skipped: 0, failed: 0 } });

      const listed = await handle.repository.listGarments();
      expect(listed.ok).toBe(true);
      if (listed.ok) expect(listed.value).toHaveLength(DEMO_WARDROBE_COUNT);

      const second = await loadDemoWardrobe(handle.repository, {
        loadPhoto: async () => syntheticPhoto(),
      });
      expect(second).toEqual({ ok: true, value: { added: 0, skipped: DEMO_WARDROBE_COUNT, failed: 0 } });
    } finally {
      handle.close();
    }
  });

  it('bundles every credited JPEG with a matching checksum and reviewed no-person photo selection', () => {
    const manifest = JSON.parse(readFileSync('public/demo-wardrobe/manifest.json', 'utf8'));
    expect(manifest.items).toHaveLength(DEMO_WARDROBE_COUNT);
    for (const item of DEMO_WARDROBE_ITEMS) {
      const entry = manifest.items.find((entry: { file: string }) => entry.file === item.file);
      expect(entry.source).toEqual(item.source);
      expect(entry.visualReview).toBe('single-item-no-person');
      expect(entry.width).toBeGreaterThanOrEqual(450);
      expect(entry.height).toBeGreaterThanOrEqual(300);
      const bytes = readFileSync(`public/demo-wardrobe/${item.file}`);
      expect([...bytes.subarray(0, 3)]).toEqual([255, 216, 255]);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256);
      expect(item.source.url).toMatch(/^https:\/\//);
      expect(item.source.author.length).toBeGreaterThan(0);
    }
  });

  it('continues after an individual photo fails and retries only missing pieces', async () => {
    const handle = await openFreshRepo('partial');
    try {
      let index = 0;
      const progress = vi.fn();
      const first = await loadDemoWardrobe(handle.repository, { onProgress: progress, loadPhoto: async () => {
        index++;
        if (index === 1) throw new Error('Photo unavailable');
        if (index === 2) return null;
        return syntheticPhoto();
      } });
      expect(first).toEqual({ ok: true, value: { added: DEMO_WARDROBE_COUNT - 2, failed: 2, skipped: 0 } });
      expect(progress).toHaveBeenLastCalledWith(DEMO_WARDROBE_COUNT, DEMO_WARDROBE_COUNT);
      expect(await loadDemoWardrobe(handle.repository, { loadPhoto: async () => syntheticPhoto() }))
        .toEqual({ ok: true, value: { added: 2, failed: 0, skipped: DEMO_WARDROBE_COUNT - 2 } });
    } finally { handle.close(); }
  });

  it('never replaces unavailable real photos with illustrations', async () => {
    const handle = await openFreshRepo('missing');
    const fetchPhoto = vi.fn(async () => new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetchPhoto);
    try {
      expect((await loadDemoWardrobe(handle.repository)).ok).toBe(false);
      expect(await handle.repository.listGarments()).toEqual({ ok: true, value: [] });
      expect(fetchPhoto).toHaveBeenCalledTimes(DEMO_WARDROBE_COUNT);
      for (const [url] of fetchPhoto.mock.calls as unknown as [string][]) expect(url).toMatch(/^\/demo-wardrobe\/[a-z0-9-]+\.jpg$/);
    } finally { handle.close(); }
  });

  it('does not save a photo after cancellation during loading', async () => {
    const handle = await openFreshRepo('cancel');
    const controller = new AbortController();
    try {
      const result = await loadDemoWardrobe(handle.repository, { signal: controller.signal, loadPhoto: async () => {
        controller.abort(); return syntheticPhoto();
      } });
      expect(result).toEqual({ ok: true, value: { added: 0, failed: 0, skipped: 0 } });
      expect(await handle.repository.listGarments()).toEqual({ ok: true, value: [] });
    } finally { handle.close(); }
  });
});

// Concrete combinations exercise the existing shortlist and occasion rules;
// these checks do not call or claim to evaluate a live AI model.
describe('demo wardrobe occasion coverage', () => {
  const examples = [
    { occasion: 'spring everyday', temperatureC: 18, files: ['white-cotton-tee', 'blue-straight-jeans', 'grey-merino-cardigan', 'white-canvas-sneakers'] },
    { occasion: 'summer beach', temperatureC: 30, files: ['white-linen-shirt', 'orange-hiking-shorts', 'green-beach-flip-flops', 'black-sunglasses'] },
    { occasion: 'autumn weekend', temperatureC: 16, files: ['green-knit-polo', 'blue-straight-jeans', 'grey-merino-cardigan', 'white-canvas-sneakers'] },
    { occasion: 'winter', temperatureC: 5, files: ['charcoal-turtleneck', 'black-chino-pants', 'black-hooded-down-jacket', 'brown-hiking-boots', 'black-running-beanie'] },
    { occasion: 'gym workout sport', temperatureC: 24, files: ['black-dry-ex-tee', 'black-running-shorts', 'blue-nike-running-shoes'] },
    { occasion: 'running', temperatureC: 20, files: ['black-dry-ex-tee', 'black-running-shorts', 'blue-nike-running-shoes'] },
    { occasion: 'hiking', temperatureC: 16, files: ['black-dry-ex-tee', 'olive-cargo-trousers', 'brown-hiking-boots', 'black-blocktech-parka', 'teal-rolltop-backpack'] },
    { occasion: 'date', temperatureC: 22, files: ['blue-oxford-shirt', 'beige-chino-pants', 'black-penny-loafers'] },
    { occasion: 'team dinner', temperatureC: 22, files: ['navy-zip-polo', 'beige-chino-pants', 'black-penny-loafers', 'navy-airsense-blazer'] },
    { occasion: 'business office', temperatureC: 20, files: ['blue-oxford-shirt', 'black-chino-pants', 'black-penny-loafers', 'navy-airsense-blazer'] },
    { occasion: 'summer dinner date', temperatureC: 27, files: ['white-linen-shirt', 'beige-chino-pants', 'black-penny-loafers'] },
    { occasion: 'travel', temperatureC: 24, files: ['olive-linen-shirt', 'beige-chino-pants', 'white-canvas-sneakers', 'teal-rolltop-backpack'] },
    { occasion: 'rainy spring day', temperatureC: 17, files: ['white-cotton-tee', 'blue-straight-jeans', 'black-blocktech-parka', 'white-canvas-sneakers'] },
  ];
  for (const example of examples) it(`has a complete eligible outfit in the shortlist for ${example.occasion}`, async () => {
    const { selectOutfitGarments } = await import('../../src/ai/outfitRecommendations.js');
    const { meetsOutfitRequirements } = await import('../../src/ai/outfitQuality.js');
    const garments = DEMO_WARDROBE_ITEMS.map(item => ({
      schemaVersion: 1 as const, id: crypto.randomUUID(), photoId: crypto.randomUUID(), label: item.label, tags: item.tags,
      availability: 'AVAILABLE' as const, tagOrigin: 'MANUAL' as const, revision: 1,
      reviewedAt: '2026-11-30T00:00:00.000Z', createdAt: '2026-11-30T00:00:00.000Z', updatedAt: '2026-11-30T00:00:00.000Z',
    }));
    const pieces = example.files.map(file => {
      const index = DEMO_WARDROBE_ITEMS.findIndex(item => item.file === `${file}.jpg`);
      expect(index).toBeGreaterThanOrEqual(0);
      return garments[index];
    });
    const shortlist = selectOutfitGarments(garments, example);
    for (const piece of pieces) expect(shortlist.map(item => item.id), piece.label).toContain(piece.id);
    const categories = pieces.map(piece => piece.tags.category);
    expect(categories.includes('ONE_PIECE') || (categories.includes('TOP') && categories.includes('BOTTOM'))).toBe(true);
    expect(categories).toContain('SHOES');
    expect(meetsOutfitRequirements(pieces, example)).toBe(true);
  });
});
