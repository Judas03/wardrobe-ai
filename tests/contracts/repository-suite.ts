/**
 * Reusable conformance tests. These run ONLY when the storage implementer calls
 * defineRepositoryContractTests(createWardrobeRepository) in a *.test.ts file.
 * Use fake-indexeddb/auto for unit integration; real browser tests remain required.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CreateWardrobeRepository, Result, WardrobeRepositoryHandle, WardrobeRepositoryV1 } from '../../src/domain/index.js';
import { proposal, reviewedInput } from './fixtures.js';

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Unexpected repository error: ${result.error.code}`);
  return result.value;
}

export function defineRepositoryContractTests(create: CreateWardrobeRepository): void {
  describe('WardrobeRepository v1 conformance (no real image or AI)', () => {
    let handle: WardrobeRepositoryHandle;
    let repository: WardrobeRepositoryV1;
    let databaseName: string;
    beforeEach(async () => {
      databaseName = `wardrobe-contract-test-${crypto.randomUUID()}`;
      handle = unwrap(await create({ databaseName }));
      repository = handle.repository;
    });
    afterEach(async () => {
      if (handle) {
        try { unwrap(await handle.repository.deleteAllLocalData()); }
        finally { handle.close(); }
      }
    });
    async function wardrobe() {
      const top = unwrap(await repository.addReviewedGarment(reviewedInput('TOP')));
      const bottom = unwrap(await repository.addReviewedGarment(reviewedInput('BOTTOM')));
      return { top, bottom, selected: proposal([top, bottom]) };
    }

    it('persists a reviewed garment and its Blob across close/reopen', async () => {
      const input = reviewedInput('TOP');
      const item = unwrap(await repository.addReviewedGarment(input));
      expect(item.revision).toBe(1);
      handle.close();
      handle = unwrap(await create({ databaseName }));
      repository = handle.repository;
      expect(unwrap(await repository.listGarments())).toEqual([item]);
      const photo = unwrap(await repository.getPhoto(item.photoId));
      expect(photo.blob).toBeInstanceOf(Blob);
      expect(await photo.blob.text()).toBe(await input.photo.blob.text());
    });
    it('rejects unreviewed input without saving either table', async () => {
      const input = { ...reviewedInput('TOP'), ownerApproved: false };
      expect(await repository.addReviewedGarment(input as never))
        .toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
      const exported = JSON.parse(await unwrap(await repository.exportLocalData()).text());
      expect(exported.garments).toHaveLength(0);
      expect(exported.photos).toHaveLength(0);
    });
    it.each(['stale', 'laundry', 'deleted', 'duplicate', 'incomplete'] as const)(
      'rejects %s selection with no partial wear/status writes', async scenario => {
        const { top, bottom, selected } = await wardrobe();
        let candidate = selected;
        let code: string;
        if (scenario === 'deleted') {
          unwrap(await repository.deleteGarment({ id: top.id, expectedRevision: top.revision }));
          code = 'NOT_FOUND';
        } else if (scenario === 'laundry' || scenario === 'stale') {
          const changed = unwrap(await repository.setAvailability({
            id: top.id, expectedRevision: top.revision, availability: 'LAUNDRY',
          }));
          if (scenario === 'laundry') candidate = proposal([changed, bottom]);
          code = scenario === 'stale' ? 'STALE_REVISION' : 'NOT_AVAILABLE';
        } else if (scenario === 'duplicate') {
          candidate = { ...selected, items: [...selected.items, selected.items[0]] };
          code = 'DUPLICATE_ITEMS';
        } else {
          candidate = proposal([top]);
          code = 'INCOMPLETE_OUTFIT';
        }
        const before = unwrap(await repository.listGarments());
        expect(await repository.confirmWear({ proposal: candidate }))
          .toMatchObject({ ok: false, error: { code } });
        expect(unwrap(await repository.listGarments())).toEqual(before);
        expect(unwrap(await repository.listWearHistory())).toEqual([]);
      },
    );
    it('allows only one of two racing wear confirmations to succeed', async () => {
      const { selected } = await wardrobe();
      const results = await Promise.all([
        repository.confirmWear({ proposal: selected }), repository.confirmWear({ proposal: selected }),
      ]);
      expect(results.filter(result => result.ok)).toHaveLength(1);
      const history = unwrap(await repository.listWearHistory());
      expect(history).toHaveLength(1);
      const garments = unwrap(await repository.listGarments());
      expect(garments.every(item => item.availability === 'WEARING' && item.revision === 2)).toBe(true);
    });
    it('requires explicit completion and preserves one editable rating', async () => {
      const { selected, top, bottom } = await wardrobe();
      const { wear } = unwrap(await repository.confirmWear({ proposal: selected }));
      const rating = unwrap(await repository.saveRating({ wearRecordId: wear.id, score: 4, comment: 'Synthetic note' }));
      const edited = unwrap(await repository.saveRating({ wearRecordId: wear.id, score: 5 }));
      expect(edited.id).toBe(rating.id);
      expect(edited.createdAt).toBe(rating.createdAt);
      expect(edited.comment).toBeNull();
      const before = unwrap(await repository.listGarments());
      expect(await repository.finishWear({ wearRecordId: wear.id, expectedRevision: wear.revision,
        items: [{ garmentId: top.id, availability: 'AVAILABLE' }] }))
        .toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
      expect(unwrap(await repository.listGarments())).toEqual(before);
      unwrap(await repository.finishWear({ wearRecordId: wear.id, expectedRevision: wear.revision, items: [
        { garmentId: top.id, availability: 'LAUNDRY' },
        { garmentId: bottom.id, availability: 'AVAILABLE' },
      ] }));
      const garments = unwrap(await repository.listGarments());
      expect(garments.find(item => item.id === top.id)).toMatchObject({ availability: 'LAUNDRY', revision: 3 });
      expect(garments.find(item => item.id === bottom.id)).toMatchObject({ availability: 'AVAILABLE', revision: 3 });
      expect(unwrap(await repository.listWearHistory())[0].rating).toEqual(edited);
      expect(await repository.confirmWear({ proposal: selected }))
        .toMatchObject({ ok: false, error: { code: 'STALE_REVISION' } });
    });
    it('blocks deleting or manually releasing an item in active wear', async () => {
      const { selected } = await wardrobe();
      const { garments } = unwrap(await repository.confirmWear({ proposal: selected }));
      const item = garments[0];
      expect(await repository.deleteGarment({ id: item.id, expectedRevision: item.revision }))
        .toMatchObject({ ok: false, error: { code: 'ACTIVE_WEAR' } });
      expect(await repository.setAvailability({ id: item.id, expectedRevision: item.revision, availability: 'AVAILABLE' }))
        .toMatchObject({ ok: false, error: { code: 'ACTIVE_WEAR' } });
    });
    it('removes a deleted photo and clears photos/history/preferences on delete-all', async () => {
      const { selected, top, bottom } = await wardrobe();
      const { wear } = unwrap(await repository.confirmWear({ proposal: selected }));
      unwrap(await repository.saveRating({ wearRecordId: wear.id, score: 3 }));
      const finished = unwrap(await repository.finishWear({ wearRecordId: wear.id, expectedRevision: wear.revision,
        items: [top, bottom].map(item => ({ garmentId: item.id, availability: 'AVAILABLE' as const })) }));
      const currentTop = finished.garments.find(item => item.id === top.id)!;
      unwrap(await repository.deleteGarment({ id: top.id, expectedRevision: currentTop.revision }));
      expect(await repository.getPhoto(top.photoId)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      expect(unwrap(await repository.listWearHistory())[0].wear.items.find(item => item.garmentId === top.id))
        .toEqual({ garmentId: top.id, revision: top.revision, deleted: true });
      unwrap(await repository.savePreferences({ expectedRevision: null, aiMode: 'LOCAL_ONLY', stylePreferences: 'Synthetic preference' }));
      const snapshot = JSON.parse(await unwrap(await repository.exportLocalData()).text());
      expect(snapshot.schemaVersion).toBe(1);
      expect(snapshot.photos).toHaveLength(1);
      expect(snapshot.photos[0].encoding).toBe('base64');
      unwrap(await repository.deleteAllLocalData());
      expect(unwrap(await repository.listGarments())).toEqual([]);
      expect(unwrap(await repository.listWearHistory())).toEqual([]);
      expect(unwrap(await repository.getPreferences())).toBeNull();
      expect(await repository.getPhoto(bottom.photoId)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    });
  });
}
