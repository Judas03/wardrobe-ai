import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WardrobeRepositoryHandle, WardrobeRepositoryV1 } from '../../src/domain/index.js';
import { createWardrobeRepository } from '../../src/storage/index.js';
import { createWardrobeRepositoryWithHooks } from '../../src/storage/repository.js';
import { mapStorageError } from '../../src/storage/errors.js';
import { ids, proposal, reviewedInput } from '../contracts/fixtures.js';
import { emptyPersonalProfile } from '../../src/domain/index.js';

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`Unexpected repository error: ${result.error.code}`);
  return result.value;
}

describe('WardrobeRepository edge cases and invariants', () => {
  let databaseName: string;
  let handle: WardrobeRepositoryHandle;
  let repository: WardrobeRepositoryV1;

  beforeEach(async () => {
    databaseName = `wardrobe-edge-${crypto.randomUUID()}`;
    handle = unwrap(await createWardrobeRepository({ databaseName }));
    repository = handle.repository;
  });

  afterEach(async () => {
    if (handle) {
      try {
        await handle.repository.deleteAllLocalData();
      } finally {
        handle.close();
      }
    }
  });

  it('rejects invalid databaseName options without throwing', async () => {
    expect(await createWardrobeRepository({ databaseName: '   ' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
  });

  it('returns detached snapshots across reads and mutations', async () => {
    const created = unwrap(await repository.addReviewedGarment(reviewedInput('TOP')));
    created.label = 'Mutated in memory';
    (created.tags.colors as string[]).push('neon');

    const listed = unwrap(await repository.listGarments());
    expect(listed[0].label).toBe('Test TOP');
    expect(listed[0].tags.colors).toEqual([]);

    const photo = unwrap(await repository.getPhoto(listed[0].photoId));
    const originalBytes = await photo.blob.text();
    photo.mimeType = 'image/jpeg';
    const rereadPhoto = unwrap(await repository.getPhoto(listed[0].photoId));
    expect(rereadPhoto.mimeType).toBe('image/png');
    expect(await rereadPhoto.blob.text()).toBe(originalBytes);
  });

  it('sorts listGarments deterministically and validates availability filter', async () => {
    const first = unwrap(
      await repository.addReviewedGarment({
        ...reviewedInput('TOP'),
        label: '  Trimmed Shirt  ',
        availability: 'AVAILABLE',
      }),
    );
    expect(first.label).toBe('Trimmed Shirt');

    await new Promise(resolve => setTimeout(resolve, 5));

    const second = unwrap(
      await repository.addReviewedGarment({
        ...reviewedInput('BOTTOM'),
        availability: 'LAUNDRY',
      }),
    );

    const all = unwrap(await repository.listGarments());
    expect(all.map(item => item.id)).toEqual([first.id, second.id]);
    expect(unwrap(await repository.listGarments({ availability: 'LAUNDRY' }))).toEqual([second]);
    expect(await repository.listGarments({ availability: 'INVALID' as never })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
  });

  it('updates garment tags even while WEARING without altering historical wear snapshots', async () => {
    const top = unwrap(await repository.addReviewedGarment(reviewedInput('TOP')));
    const bottom = unwrap(await repository.addReviewedGarment(reviewedInput('BOTTOM')));
    const { wear } = unwrap(await repository.confirmWear({ proposal: proposal([top, bottom]) }));

    const wearingTop = unwrap(await repository.listGarments({ availability: 'WEARING' })).find(
      g => g.id === top.id,
    )!;

    const updated = unwrap(
      await repository.updateGarment({
        id: top.id,
        expectedRevision: wearingTop.revision,
        label: 'Updated While Wearing',
        tags: {
          category: 'TOP',
          colors: ['navy'],
          pattern: 'striped',
          styles: ['casual'],
          occasionHints: ['office'],
        },
        ownerApproved: true,
      }),
    );

    expect(updated.revision).toBe(wearingTop.revision + 1);
    expect(updated.availability).toBe('WEARING');
    expect(updated.photoId).toBe(top.photoId);

    const history = unwrap(await repository.listWearHistory());
    const snap = history[0].wear.items.find(item => item.garmentId === top.id);
    expect(snap).toEqual({
      garmentId: top.id,
      revision: top.revision,
      deleted: false,
      label: top.label,
      tags: top.tags,
    });
    expect(history[0].wear.id).toBe(wear.id);
  });

  it('treats unchanged setAvailability as a no-op and rejects WEARING transitions', async () => {
    const top = unwrap(await repository.addReviewedGarment(reviewedInput('TOP')));
    const noop = unwrap(
      await repository.setAvailability({
        id: top.id,
        expectedRevision: top.revision,
        availability: 'AVAILABLE',
      }),
    );
    expect(noop.revision).toBe(top.revision);
    expect(noop.updatedAt).toBe(top.updatedAt);

    expect(
      await repository.setAvailability({
        id: top.id,
        expectedRevision: top.revision,
        availability: 'WEARING' as never,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
  });

  it('enforces optimistic revision rules for preferences', async () => {
    expect(unwrap(await repository.getPreferences())).toBeNull();

    expect(
      await repository.savePreferences({
        expectedRevision: 1,
        aiMode: 'LOCAL_ONLY',
        stylePreferences: 'Minimalist',
      }),
    ).toMatchObject({ ok: false, error: { code: 'STALE_REVISION' } });

    const created = unwrap(
      await repository.savePreferences({
        expectedRevision: null,
        aiMode: 'LOCAL_ONLY',
        stylePreferences: '  Minimalist  ',
      }),
    );
    expect(created.revision).toBe(1);
    expect(created.stylePreferences).toBe('Minimalist');

    expect(
      await repository.savePreferences({
        expectedRevision: null,
        aiMode: 'CLOUD_PERMITTED',
        stylePreferences: 'Smart casual',
      }),
    ).toMatchObject({ ok: false, error: { code: 'STALE_REVISION' } });

    const updated = unwrap(
      await repository.savePreferences({
        expectedRevision: 1,
        aiMode: 'CLOUD_PERMITTED',
        stylePreferences: 'Smart casual',
      }),
    );
    expect(updated.revision).toBe(2);
    expect(updated.aiMode).toBe('CLOUD_PERMITTED');
  });

  it('persists, exports, clears and validates personal profiles while retaining legacy preferences', async () => {
    const legacy = unwrap(await repository.savePreferences({ expectedRevision: null, aiMode: 'LOCAL_ONLY', stylePreferences: 'Minimalist' }));
    expect(legacy.personalProfile).toBeUndefined();
    const personalProfile = { ...emptyPersonalProfile(), nickname: 'Sky', heightCm: 170, weightKg: 65,
      skinTone: 'medium' as const, favoriteColors: ['blue'], favoriteStyles: ['minimal'] };
    const saved = unwrap(await repository.savePreferences({ expectedRevision: 1, aiMode: 'LOCAL_ONLY', stylePreferences: 'Minimalist', personalProfile }));
    handle.close(); handle = unwrap(await createWardrobeRepository({ databaseName })); repository = handle.repository;
    expect(unwrap(await repository.getPreferences())?.personalProfile).toEqual(personalProfile);
    const exported = JSON.parse(await unwrap(await repository.exportLocalData()).text());
    expect(exported.preferences.personalProfile).toEqual(personalProfile);
    expect(await repository.savePreferences({ expectedRevision: 2, aiMode: 'LOCAL_ONLY', stylePreferences: '',
      personalProfile: { ...personalProfile, weightKg: -1 } })).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    const retained = unwrap(await repository.savePreferences({ expectedRevision: saved.revision, aiMode: 'LOCAL_ONLY', stylePreferences: 'Classic' }));
    expect(retained.personalProfile).toEqual(personalProfile);
    const cleared = unwrap(await repository.savePreferences({ expectedRevision: retained.revision, aiMode: 'LOCAL_ONLY', stylePreferences: '', personalProfile: emptyPersonalProfile() }));
    expect(cleared.personalProfile).toEqual(emptyPersonalProfile());
    unwrap(await repository.deleteAllLocalData());
    expect(unwrap(await repository.getPreferences())).toBeNull();
  });

  it('normalizes blank rating comments to null and validates finishWear error precedence', async () => {
    expect(await repository.saveRating({ wearRecordId: ids.wear, score: 5 })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });

    const top = unwrap(await repository.addReviewedGarment(reviewedInput('TOP')));
    const bottom = unwrap(await repository.addReviewedGarment(reviewedInput('BOTTOM')));
    const { wear } = unwrap(await repository.confirmWear({ proposal: proposal([top, bottom]) }));

    const r1 = unwrap(
      await repository.saveRating({ wearRecordId: wear.id, score: 4, comment: '  Great fit  ' }),
    );
    expect(r1.comment).toBe('Great fit');

    const r2 = unwrap(
      await repository.saveRating({ wearRecordId: wear.id, score: 5, comment: '   ' }),
    );
    expect(r2.id).toBe(r1.id);
    expect(r2.comment).toBeNull();

    expect(
      await repository.finishWear({
        wearRecordId: ids.wear,
        expectedRevision: 1,
        items: [
          { garmentId: top.id, availability: 'AVAILABLE' },
          { garmentId: bottom.id, availability: 'AVAILABLE' },
        ],
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    unwrap(
      await repository.finishWear({
        wearRecordId: wear.id,
        expectedRevision: wear.revision,
        items: [
          { garmentId: top.id, availability: 'AVAILABLE' },
          { garmentId: bottom.id, availability: 'LAUNDRY' },
        ],
      }),
    );

    expect(
      await repository.finishWear({
        wearRecordId: wear.id,
        expectedRevision: wear.revision + 1,
        items: [
          { garmentId: top.id, availability: 'AVAILABLE' },
          { garmentId: bottom.id, availability: 'LAUNDRY' },
        ],
      }),
    ).toMatchObject({ ok: false, error: { code: 'WEAR_ALREADY_FINISHED' } });
  });

  it('exports standard base64 photos without data-URL prefixes and clears active wears on deleteAll', async () => {
    const rawBytes = new Uint8Array([0, 1, 2, 127, 128, 255]);
    const input = reviewedInput('ONE_PIECE');
    input.photo = {
      blob: new Blob([rawBytes], { type: 'image/png' }),
      mimeType: 'image/png',
      width: 10,
      height: 10,
    };
    const dress = unwrap(await repository.addReviewedGarment(input));
    unwrap(await repository.confirmWear({ proposal: proposal([dress]) }));

    const exportBlob = unwrap(await repository.exportLocalData());
    expect(exportBlob.type).toBe('application/json');
    const parsed = JSON.parse(await exportBlob.text());
    expect(parsed.photos).toHaveLength(1);
    expect(parsed.photos[0].encoding).toBe('base64');
    expect(parsed.photos[0].data.startsWith('data:')).toBe(false);
    expect(Buffer.from(parsed.photos[0].data, 'base64')).toEqual(Buffer.from(rawBytes));

    unwrap(await repository.deleteAllLocalData());
    expect(unwrap(await repository.listGarments())).toEqual([]);
    expect(unwrap(await repository.listWearHistory())).toEqual([]);
  });

  it('resolves STORAGE_UNAVAILABLE instead of throwing when used after close()', async () => {
    handle.close();
    expect(await repository.listGarments()).toMatchObject({
      ok: false,
      error: { code: 'STORAGE_UNAVAILABLE' },
    });
  });
});

describe('Transaction rollback fault injection & error mapping', () => {
  it('rolls back partial writes on addReviewedGarment, confirmWear, finishWear, deleteGarment, and deleteAllLocalData', async () => {
    let failOp: string | null = null;
    const databaseName = `wardrobe-fault-${crypto.randomUUID()}`;
    const handle = unwrap(
      await createWardrobeRepositoryWithHooks(
        { databaseName },
        {
          afterTentativeWrite(op) {
            if (op === failOp) {
              throw new Error('Simulated mid-transaction failure with private detail');
            }
          },
        },
      ),
    );

    try {
      const repo = handle.repository;

      // 1. addReviewedGarment rollback
      failOp = 'addReviewedGarment';
      const failedAdd = await repo.addReviewedGarment(reviewedInput('TOP'));
      expect(failedAdd).toEqual({ ok: false, error: { code: 'TRANSACTION_FAILED' } });
      expect(unwrap(await repo.listGarments())).toEqual([]);
      const emptyExport = JSON.parse(await unwrap(await repo.exportLocalData()).text());
      expect(emptyExport.photos).toHaveLength(0);

      // Seed valid garments for subsequent rollback tests
      failOp = null;
      const top = unwrap(await repo.addReviewedGarment(reviewedInput('TOP')));
      const bottom = unwrap(await repo.addReviewedGarment(reviewedInput('BOTTOM')));
      const prop = proposal([top, bottom]);

      // 2. confirmWear rollback
      failOp = 'confirmWear';
      expect(await repo.confirmWear({ proposal: prop })).toEqual({
        ok: false,
        error: { code: 'TRANSACTION_FAILED' },
      });
      expect(unwrap(await repo.listGarments()).every(g => g.availability === 'AVAILABLE' && g.revision === 1)).toBe(
        true,
      );
      expect(unwrap(await repo.listWearHistory())).toEqual([]);

      // Commit wear cleanly, then test finishWear rollback
      failOp = null;
      const { wear } = unwrap(await repo.confirmWear({ proposal: prop }));

      failOp = 'finishWear';
      expect(
        await repo.finishWear({
          wearRecordId: wear.id,
          expectedRevision: wear.revision,
          items: [
            { garmentId: top.id, availability: 'LAUNDRY' },
            { garmentId: bottom.id, availability: 'AVAILABLE' },
          ],
        }),
      ).toEqual({ ok: false, error: { code: 'TRANSACTION_FAILED' } });
      expect(unwrap(await repo.listGarments()).every(g => g.availability === 'WEARING' && g.revision === 2)).toBe(
        true,
      );
      expect(unwrap(await repo.listWearHistory())[0].wear.finishedAt).toBeNull();

      // Finish wear cleanly, then test deleteGarment rollback
      failOp = null;
      const finished = unwrap(
        await repo.finishWear({
          wearRecordId: wear.id,
          expectedRevision: wear.revision,
          items: [
            { garmentId: top.id, availability: 'LAUNDRY' },
            { garmentId: bottom.id, availability: 'AVAILABLE' },
          ],
        }),
      );
      const currentTop = finished.garments.find(g => g.id === top.id)!;

      failOp = 'deleteGarment';
      expect(await repo.deleteGarment({ id: top.id, expectedRevision: currentTop.revision })).toEqual({
        ok: false,
        error: { code: 'TRANSACTION_FAILED' },
      });
      expect(unwrap(await repo.listGarments())).toHaveLength(2);
      expect((await repo.getPhoto(top.photoId)).ok).toBe(true);
      expect(unwrap(await repo.listWearHistory())[0].wear.items[0].deleted).toBe(false);

      // 5. deleteAllLocalData rollback
      unwrap(await repo.savePreferences({ expectedRevision: null, aiMode: 'LOCAL_ONLY', stylePreferences: 'Keep me' }));
      failOp = 'deleteAllLocalData';
      expect(await repo.deleteAllLocalData()).toEqual({
        ok: false,
        error: { code: 'TRANSACTION_FAILED' },
      });
      expect(unwrap(await repo.listGarments())).toHaveLength(2);
      expect(unwrap(await repo.listWearHistory())).toHaveLength(1);
      expect(unwrap(await repo.getPreferences())?.stylePreferences).toBe('Keep me');
    } finally {
      failOp = null;
      await handle.repository.deleteAllLocalData();
      handle.close();
    }
  });

  it('maps QuotaExceededError, AbortError(QuotaExceededError), and unavailable IDB errors without leaking messages', () => {
    const quota = Object.assign(new Error('secret disk path'), { name: 'QuotaExceededError' });
    expect(mapStorageError(quota)).toEqual({ code: 'QUOTA_EXCEEDED' });

    const wrappedQuota = Object.assign(new Error('aborted'), {
      name: 'AbortError',
      inner: quota,
    });
    expect(mapStorageError(wrappedQuota)).toEqual({ code: 'QUOTA_EXCEEDED' });

    const unavailable = Object.assign(new Error('private profile blocked'), {
      name: 'SecurityError',
    });
    expect(mapStorageError(unavailable)).toEqual({ code: 'STORAGE_UNAVAILABLE' });

    const generic = new Error('private garment label should never leak');
    expect(mapStorageError(generic)).toEqual({ code: 'TRANSACTION_FAILED' });
  });
});
