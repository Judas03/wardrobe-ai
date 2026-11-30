import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { emptyPersonalProfile, type LocalDataExportV1, type Result, type WardrobeRepositoryHandle } from '../../src/domain/index.js';
import { createWardrobeRepositoryWithHooks } from '../../src/storage/repository.js';
import type { StorageFaultHooks } from '../../src/storage/database.js';
import { proposal, reviewedInput } from '../contracts/fixtures.js';

function unwrap<T>(result: Result<T>): T { if (!result.ok) throw new Error(result.error.code); return result.value; }
const handles: WardrobeRepositoryHandle[] = [];
async function open(hooks?: StorageFaultHooks, name = `backup-test-${crypto.randomUUID()}`) {
  const handle = unwrap(await createWardrobeRepositoryWithHooks({ databaseName: name }, hooks)); handles.push(handle); return handle.repository;
}
afterEach(async () => { for (const handle of handles.splice(0)) { await handle.repository.deleteAllLocalData(); handle.close(); } });
async function fixture() {
  const repo = await open();
  const first = unwrap(await repo.addReviewedGarment(reviewedInput('ONE_PIECE')));
  const { wear } = unwrap(await repo.confirmWear({ proposal: proposal([first]) }));
  unwrap(await repo.saveRating({ wearRecordId: wear.id, score: 4, comment: 'Comfortable' }));
  const profile = { ...emptyPersonalProfile(), nickname: 'Sky', gender: 'Non-binary', weightKg: 65.5, heightCm: 170,
    skinTone: 'tan' as const, favoriteColors: ['Blue'], favoriteStyles: ['Minimal'],
    weights: { gender: 0, weight: 5, height: 15, skinTone: 20, favoriteColors: 80, favoriteStyles: 60 } };
  unwrap(await repo.savePreferences({ expectedRevision: null, aiMode: 'LOCAL_ONLY', stylePreferences: 'Simple layers', personalProfile: profile }));
  const backup: LocalDataExportV1 = JSON.parse(await unwrap(await repo.exportLocalData({ schemaVersion: 1, town: null, theme: 'dark' })).text());
  return { repo, backup, first, wear, profile };
}
it('round-trips every saved profile field, photo byte, rating and active wear; recovered wear can finish', async () => {
  const { backup, first, wear, profile } = await fixture(); const recovered = await open();
  expect(await recovered.importLocalData(backup)).toEqual({ ok: true, value: undefined });
  const result = JSON.parse(await unwrap(await recovered.exportLocalData(backup.uiSettings)).text());
  expect({ ...result, exportedAt: backup.exportedAt }).toEqual(backup);
  expect(unwrap(await recovered.getPreferences())?.personalProfile).toEqual(profile);
  expect(await unwrap(await recovered.getPhoto(first.photoId)).blob.text()).toBe('synthetic envelope fixture');
  expect(await recovered.finishWear({ wearRecordId: wear.id, expectedRevision: wear.revision,
    items: [{ garmentId: first.id, availability: 'LAUNDRY' }] })).toMatchObject({ ok: true });
});
it('accepts older v1 backups without profile or UI settings', async () => {
  const { backup } = await fixture(); delete backup.uiSettings; delete backup.preferences!.personalProfile;
  const recovered = await open(); expect(await recovered.importLocalData(backup)).toMatchObject({ ok: true });
  expect(unwrap(await recovered.getPreferences())?.personalProfile).toBeUndefined();
});
it('retains finished history with deleted garment snapshots', async () => {
  const { repo, wear, first } = await fixture();
  const finished = unwrap(await repo.finishWear({ wearRecordId: wear.id, expectedRevision: wear.revision,
    items: [{ garmentId: first.id, availability: 'AVAILABLE' }] }));
  unwrap(await repo.deleteGarment({ id: first.id, expectedRevision: finished.garments[0].revision }));
  const backup = JSON.parse(await unwrap(await repo.exportLocalData()).text());
  const recovered = await open(); expect(await recovered.importLocalData(backup)).toMatchObject({ ok: true });
  expect(unwrap(await recovered.listWearHistory())).toEqual(backup.wearHistory);
});
it.each(['version', 'duplicate', 'missing photo', 'missing garment', 'orphan wearing', 'rating', 'base64', 'profile', 'settings'])(
  'rejects corrupted %s without changing current preferences or data', async kind => {
    const { backup } = await fixture(); const recovered = await open();
    const previous = unwrap(await recovered.savePreferences({ expectedRevision: null, aiMode: 'LOCAL_ONLY', stylePreferences: 'Keep me' }));
    const broken = structuredClone(backup);
    if (kind === 'version') broken.schemaVersion = 2 as never;
    if (kind === 'duplicate') (broken.garments as unknown[]).push(broken.garments[0]);
    if (kind === 'missing photo') broken.photos = [];
    if (kind === 'missing garment') broken.garments = [];
    if (kind === 'orphan wearing') broken.wearHistory = [];
    if (kind === 'rating') broken.wearHistory[0].rating!.wearRecordId = crypto.randomUUID();
    if (kind === 'base64') broken.photos[0].data = 'data:invalid';
    if (kind === 'profile') broken.preferences!.personalProfile!.weights.height = 101;
    if (kind === 'settings') broken.uiSettings!.theme = 'invalid' as never;
    expect(await recovered.importLocalData(broken)).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    expect(unwrap(await recovered.listGarments())).toEqual([]);
    expect(unwrap(await recovered.getPreferences())).toEqual(previous);
  });
it('refuses nonempty targets and duplicate/racing restores without partial changes', async () => {
  const { backup } = await fixture(); const recovered = await open();
  const results = await Promise.all([recovered.importLocalData(backup), recovered.importLocalData(backup)]);
  expect(results.filter(result => result.ok)).toHaveLength(1);
  expect(results.find(result => !result.ok)).toMatchObject({ error: { code: 'RESTORE_REQUIRES_EMPTY' } });
  expect(unwrap(await recovered.listGarments())).toHaveLength(1);
});
it.each(['QUOTA_EXCEEDED', 'TRANSACTION_FAILED'])('rolls back photos, records and profile on %s', async code => {
  const { backup } = await fixture();
  const recovered = await open({ afterTentativeWrite(op) {
    if (op === 'importLocalData') throw Object.assign(new Error('Synthetic fault'), { name: code === 'QUOTA_EXCEEDED' ? 'QuotaExceededError' : 'Error' });
  } });
  const previous = unwrap(await recovered.savePreferences({ expectedRevision: null, aiMode: 'LOCAL_ONLY', stylePreferences: 'Keep me' }));
  expect(await recovered.importLocalData(backup)).toMatchObject({ ok: false, error: { code } });
  const after = JSON.parse(await unwrap(await recovered.exportLocalData()).text());
  expect(after.garments).toEqual([]); expect(after.photos).toEqual([]); expect(after.wearHistory).toEqual([]);
  expect(after.preferences).toEqual(previous);
});
