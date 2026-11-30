import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { emptyPersonalProfile, reviewedTagsSchema, type PhotoInput } from '../../src/domain/index.js';
import {
  DEMO_WARDROBE_ITEMS,
  importWardrobeBackup,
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
  it('defines 15 curated garments across tops, bottoms, layers, shoes, one-piece and accessories', () => {
    expect(DEMO_WARDROBE_ITEMS).toHaveLength(15);
    const counts: Record<string, number> = {};
    for (const item of DEMO_WARDROBE_ITEMS) {
      expect(reviewedTagsSchema.safeParse(item.tags).success).toBe(true);
      counts[item.tags.category] = (counts[item.tags.category] ?? 0) + 1;
    }
    expect(counts).toEqual({ TOP: 3, BOTTOM: 3, LAYER: 3, SHOES: 3, ONE_PIECE: 1, ACCESSORY: 2 });
  });

  it('loads all 15 demo items into IndexedDB and skips duplicates on re-run', async () => {
    const handle = await openFreshRepo('load');
    try {
      const first = await loadDemoWardrobe(handle.repository, {
        loadPhoto: async () => syntheticPhoto(),
      });
      expect(first).toEqual({ ok: true, value: { added: 15, skipped: 0, failed: 0 } });

      const listed = await handle.repository.listGarments();
      expect(listed.ok).toBe(true);
      if (listed.ok) expect(listed.value).toHaveLength(15);

      const second = await loadDemoWardrobe(handle.repository, {
        loadPhoto: async () => syntheticPhoto(),
      });
      expect(second).toEqual({ ok: true, value: { added: 0, skipped: 15, failed: 0 } });
    } finally {
      handle.close();
    }
  });

  it('round-trips a local backup export, restores personalProfile and rejects invalid JSON', async () => {
    const sourceHandle = await openFreshRepo('export-src');
    const targetHandle = await openFreshRepo('import-dst');
    try {
      const shirt = await sourceHandle.repository.addReviewedGarment({
        label: 'Olive Linen Shirt',
        tags: { category: 'TOP', colors: ['olive'], pattern: 'solid', styles: ['casual'], occasionHints: [] },
        ownerApproved: true,
        availability: 'AVAILABLE',
        tagOrigin: 'MANUAL',
        photo: syntheticPhoto(),
      });
      const pants = await sourceHandle.repository.addReviewedGarment({
        label: 'Khaki Chino Trousers',
        tags: { category: 'BOTTOM', colors: ['khaki'], pattern: 'solid', styles: ['classic'], occasionHints: [] },
        ownerApproved: true,
        availability: 'AVAILABLE',
        tagOrigin: 'MANUAL',
        photo: syntheticPhoto(),
      });
      expect(shirt.ok && pants.ok).toBe(true);

      if (shirt.ok && pants.ok) {
        const wear = await sourceHandle.repository.confirmWear({
          proposal: {
            schemaVersion: 1,
            id: crypto.randomUUID(),
            requestId: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            request: { occasion: 'Lunch' },
            items: [
              { garmentId: shirt.value.id, revision: shirt.value.revision },
              { garmentId: pants.value.id, revision: pants.value.revision },
            ],
            reason: 'Balanced outfit.',
            inferenceSource: 'on_device',
          },
        });
        expect(wear.ok).toBe(true);
      }

      const prefsSaved = await sourceHandle.repository.savePreferences({
        expectedRevision: null,
        aiMode: 'LOCAL_ONLY',
        stylePreferences: '',
        personalProfile: {
          ...emptyPersonalProfile(),
          nickname: 'Alex',
          favoriteColors: ['Olive', 'Navy'],
        },
      });
      expect(prefsSaved.ok).toBe(true);

      const exported = await sourceHandle.repository.exportLocalData();
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;

      const backupJson = await exported.value.text();
      const imported = await importWardrobeBackup(targetHandle.repository, { text: async () => backupJson });
      expect(imported).toEqual({
        ok: true,
        value: { added: 2, skipped: 0, failed: 0, profileRestored: true },
      });

      const restored = await targetHandle.repository.listGarments();
      expect(restored.ok).toBe(true);
      if (restored.ok) {
        expect(restored.value).toHaveLength(2);
        // Active WEARING state in backup safely normalizes to AVAILABLE on import.
        expect(restored.value.every(item => item.availability === 'AVAILABLE')).toBe(true);
      }

      const restoredPrefs = await targetHandle.repository.getPreferences();
      expect(restoredPrefs.ok).toBe(true);
      if (restoredPrefs.ok) {
        expect(restoredPrefs.value?.personalProfile?.nickname).toBe('Alex');
        expect(restoredPrefs.value?.personalProfile?.favoriteColors).toEqual(['Olive', 'Navy']);
      }

      const bad = await importWardrobeBackup(targetHandle.repository, { text: async () => '{bad json' });
      expect(bad.ok).toBe(false);
    } finally {
      sourceHandle.close();
      targetHandle.close();
    }
  });
});
