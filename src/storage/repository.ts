import {
  DEFAULT_DATABASE_NAME,
  SCHEMA_VERSION,
  confirmWearInputSchema,
  deleteGarmentInputSchema,
  finishWearInputSchema,
  idSchema,
  listGarmentsFilterSchema,
  ratingInputSchema,
  reviewedGarmentInputSchema,
  savePreferencesInputSchema,
  setAvailabilityInputSchema,
  updateGarmentInputSchema,
  validateFinishWear,
  validateOutfitProposal,
  type Availability,
  type Garment,
  type Id,
  type LocalDataExportV1,
  type OutfitRating,
  type RepoResult,
  type RepositoryError,
  type RepositoryErrorCode,
  type Result,
  type StoredPhoto,
  type UserPreferences,
  type WardrobeRepositoryHandle,
  type WardrobeRepositoryV1,
  type WearHistoryEntry,
  type WearItem,
  type WearRecord,
} from '../domain/index.js';
import { blobToBase64 } from './base64.js';
import { WardrobeDatabase, type StorageFaultHooks, type StorageFaultOp } from './database.js';
import { mapStorageError } from './errors.js';
import { MAX_BACKUP_BYTES, parseBackup } from './backup.js';
import { uiSettingsSchema, type UiSettings } from '../domain/uiSettings.js';

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function fail(code: RepositoryErrorCode, entityId?: Id): Result<never> {
  return { ok: false, error: entityId === undefined ? { code } : { code, entityId } };
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function clonePhoto(photo: StoredPhoto): StoredPhoto {
  return {
    id: photo.id,
    createdAt: photo.createdAt,
    mimeType: photo.mimeType,
    width: photo.width,
    height: photo.height,
    blob: photo.blob.slice(0, photo.blob.size, photo.mimeType),
  };
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareGarments(a: Garment, b: Garment): number {
  const byCreated = compareStrings(a.createdAt, b.createdAt);
  return byCreated !== 0 ? byCreated : compareStrings(a.id, b.id);
}

function comparePhotos(a: StoredPhoto, b: StoredPhoto): number {
  const byCreated = compareStrings(a.createdAt, b.createdAt);
  return byCreated !== 0 ? byCreated : compareStrings(a.id, b.id);
}

function compareWears(a: WearRecord, b: WearRecord): number {
  const byStarted = compareStrings(b.startedAt, a.startedAt);
  return byStarted !== 0 ? byStarted : compareStrings(a.id, b.id);
}

function isGarmentInActiveWear(wears: readonly WearRecord[], garmentId: Id, excludeWearId?: Id): boolean {
  return wears.some(
    wear =>
      wear.finishedAt === null &&
      wear.id !== excludeWearId &&
      wear.items.some(item => item.garmentId === garmentId),
  );
}

async function runFaultHook(hooks: StorageFaultHooks | undefined, op: StorageFaultOp): Promise<void> {
  if (hooks?.afterTentativeWrite) {
    await hooks.afterTentativeWrite(op);
  }
}

async function safeExecute<T>(fn: () => Promise<Result<T>>): RepoResult<T> {
  try {
    return await fn();
  } catch (err: unknown) {
    return { ok: false, error: mapStorageError(err) };
  }
}

function buildRepository(db: WardrobeDatabase, faultHooks?: StorageFaultHooks): WardrobeRepositoryV1 {
  return {
    listGarments(filter?: { availability?: Availability }): RepoResult<readonly Garment[]> {
      return safeExecute(async () => {
        let availabilityFilter: Availability | undefined;
        if (filter !== undefined) {
          const parsed = listGarmentsFilterSchema.safeParse(filter);
          if (!parsed.success) {
            return fail('INVALID_INPUT');
          }
          availabilityFilter = parsed.data.availability;
        }

        const garments = await db.transaction('r', [db.garments], async () => {
          const all = await db.garments.toArray();
          const filtered =
            availabilityFilter === undefined
              ? all
              : all.filter(item => item.availability === availabilityFilter);
          filtered.sort(compareGarments);
          return filtered.map(cloneValue);
        });
        return ok(garments);
      });
    },

    getPhoto(photoId: Id): RepoResult<StoredPhoto> {
      return safeExecute(async () => {
        const parsed = idSchema.safeParse(photoId);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const photo = await db.transaction('r', [db.photos], () => db.photos.get(parsed.data));
        if (!photo) {
          return fail('NOT_FOUND', parsed.data);
        }
        return ok(clonePhoto(photo));
      });
    },

    addReviewedGarment(input): RepoResult<Garment> {
      return safeExecute(async () => {
        const parsed = reviewedGarmentInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const data = parsed.data;
        const now = new Date().toISOString();
        const photoId = crypto.randomUUID();
        const garmentId = crypto.randomUUID();

        const storedPhoto: StoredPhoto = {
          id: photoId,
          createdAt: now,
          blob: data.photo.blob.slice(0, data.photo.blob.size, data.photo.mimeType),
          mimeType: data.photo.mimeType,
          width: data.photo.width,
          height: data.photo.height,
        };
        const garment: Garment = {
          schemaVersion: SCHEMA_VERSION,
          id: garmentId,
          photoId,
          label: data.label,
          tags: cloneValue(data.tags),
          reviewedAt: now,
          tagOrigin: data.tagOrigin,
          availability: data.availability,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        };

        await db.transaction('rw', [db.photos, db.garments], async () => {
          await db.photos.add(storedPhoto);
          await runFaultHook(faultHooks, 'addReviewedGarment');
          await db.garments.add(garment);
        });
        return ok(cloneValue(garment));
      });
    },

    updateGarment(input): RepoResult<Garment> {
      return safeExecute(async () => {
        const parsed = updateGarmentInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const data = parsed.data;
        return db.transaction('rw', [db.garments], async () => {
          const existing = await db.garments.get(data.id);
          if (!existing) {
            return fail('NOT_FOUND', data.id);
          }
          if (existing.revision !== data.expectedRevision) {
            return fail('STALE_REVISION', data.id);
          }
          const now = new Date().toISOString();
          const updated: Garment = {
            ...existing,
            label: data.label,
            tags: cloneValue(data.tags),
            reviewedAt: now,
            updatedAt: now,
            revision: existing.revision + 1,
          };
          await db.garments.put(updated);
          return ok(cloneValue(updated));
        });
      });
    },

    setAvailability(input): RepoResult<Garment> {
      return safeExecute(async () => {
        const parsed = setAvailabilityInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const data = parsed.data;
        return db.transaction('rw', [db.garments, db.wears], async () => {
          const existing = await db.garments.get(data.id);
          if (!existing) {
            return fail('NOT_FOUND', data.id);
          }
          if (existing.revision !== data.expectedRevision) {
            return fail('STALE_REVISION', data.id);
          }
          const wears = await db.wears.toArray();
          if (existing.availability === 'WEARING' || isGarmentInActiveWear(wears, data.id)) {
            return fail('ACTIVE_WEAR', data.id);
          }
          if (existing.availability === data.availability) {
            return ok(cloneValue(existing));
          }
          const now = new Date().toISOString();
          const updated: Garment = {
            ...existing,
            availability: data.availability,
            revision: existing.revision + 1,
            updatedAt: now,
          };
          await db.garments.put(updated);
          return ok(cloneValue(updated));
        });
      });
    },

    deleteGarment(input): RepoResult<void> {
      return safeExecute(async () => {
        const parsed = deleteGarmentInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const data = parsed.data;
        return db.transaction('rw', [db.garments, db.photos, db.wears], async () => {
          const existing = await db.garments.get(data.id);
          if (!existing) {
            return fail('NOT_FOUND', data.id);
          }
          if (existing.revision !== data.expectedRevision) {
            return fail('STALE_REVISION', data.id);
          }
          const wears = await db.wears.toArray();
          if (existing.availability === 'WEARING' || isGarmentInActiveWear(wears, data.id)) {
            return fail('ACTIVE_WEAR', data.id);
          }

          const modifiedWears: WearRecord[] = [];
          for (const wear of wears) {
            let changed = false;
            const redactedItems: WearItem[] = wear.items.map(item => {
              if (item.garmentId === data.id && !item.deleted) {
                changed = true;
                return {
                  garmentId: item.garmentId,
                  revision: item.revision,
                  deleted: true as const,
                };
              }
              return item;
            });
            if (changed) {
              modifiedWears.push({ ...wear, items: redactedItems });
            }
          }

          if (modifiedWears.length > 0) {
            await db.wears.bulkPut(modifiedWears);
          }
          await db.garments.delete(data.id);
          await runFaultHook(faultHooks, 'deleteGarment');
          await db.photos.delete(existing.photoId);
          return ok(undefined);
        });
      });
    },

    confirmWear(input): RepoResult<{ wear: WearRecord; garments: readonly Garment[] }> {
      return safeExecute(async () => {
        const parsed = confirmWearInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const proposal = parsed.data.proposal;

        return db.transaction('rw', [db.garments, db.wears], async () => {
          const currentGarments = await db.garments.toArray();
          const proposalCheck = validateOutfitProposal(proposal, currentGarments);
          if (!proposalCheck.ok) {
            return proposalCheck;
          }

          const allWears = await db.wears.toArray();
          for (const ref of proposal.items) {
            if (isGarmentInActiveWear(allWears, ref.garmentId)) {
              return fail('ACTIVE_WEAR', ref.garmentId);
            }
          }

          const byId = new Map(currentGarments.map(item => [item.id, item]));
          const now = new Date().toISOString();
          const wearItems: WearItem[] = [];
          const updatedGarments: Garment[] = [];

          for (const ref of proposal.items) {
            const garment = byId.get(ref.garmentId);
            if (!garment) {
              return fail('NOT_FOUND', ref.garmentId);
            }
            wearItems.push({
              garmentId: garment.id,
              revision: garment.revision,
              deleted: false,
              label: garment.label,
              tags: cloneValue(garment.tags),
            });
            updatedGarments.push({
              ...garment,
              availability: 'WEARING',
              revision: garment.revision + 1,
              updatedAt: now,
            });
          }

          const wear: WearRecord = {
            schemaVersion: SCHEMA_VERSION,
            id: crypto.randomUUID(),
            revision: 1,
            proposalId: proposal.id,
            startedAt: now,
            finishedAt: null,
            items: wearItems,
            finishChoices: null,
          };

          await db.garments.bulkPut(updatedGarments);
          await runFaultHook(faultHooks, 'confirmWear');
          await db.wears.add(wear);

          return ok({
            wear: cloneValue(wear),
            garments: updatedGarments.map(cloneValue),
          });
        });
      });
    },

    finishWear(input): RepoResult<{ wear: WearRecord; garments: readonly Garment[] }> {
      return safeExecute(async () => {
        const parsed = finishWearInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const data = parsed.data;

        return db.transaction('rw', [db.wears, db.garments], async () => {
          const wear = await db.wears.get(data.wearRecordId);
          if (!wear) {
            return fail('NOT_FOUND', data.wearRecordId);
          }

          const currentGarments = await db.garments.toArray();
          const validation = validateFinishWear(data, wear, currentGarments);
          if (!validation.ok) {
            return validation;
          }

          const allWears = await db.wears.toArray();
          for (const item of wear.items) {
            if (isGarmentInActiveWear(allWears, item.garmentId, wear.id)) {
              return fail('INVALID_WEAR_STATE', item.garmentId);
            }
          }

          const byId = new Map(currentGarments.map(item => [item.id, item]));
          const now = new Date().toISOString();
          const finishedAt = now >= wear.startedAt ? now : wear.startedAt;

          const updatedGarments: Garment[] = [];
          for (const choice of data.items) {
            const garment = byId.get(choice.garmentId);
            if (!garment) {
              return fail('NOT_FOUND', choice.garmentId);
            }
            updatedGarments.push({
              ...garment,
              availability: choice.availability,
              revision: garment.revision + 1,
              updatedAt: finishedAt,
            });
          }

          const updatedWear: WearRecord = {
            ...wear,
            revision: wear.revision + 1,
            finishedAt,
            finishChoices: data.items.map(choice => ({
              garmentId: choice.garmentId,
              availability: choice.availability,
            })),
          };

          await db.garments.bulkPut(updatedGarments);
          await runFaultHook(faultHooks, 'finishWear');
          await db.wears.put(updatedWear);

          return ok({
            wear: cloneValue(updatedWear),
            garments: updatedGarments.map(cloneValue),
          });
        });
      });
    },

    saveRating(input): RepoResult<OutfitRating> {
      return safeExecute(async () => {
        const parsed = ratingInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const data = parsed.data;
        const normalizedComment =
          data.comment === undefined || data.comment === '' ? null : data.comment;

        return db.transaction('rw', [db.wears, db.ratings], async () => {
          const wear = await db.wears.get(data.wearRecordId);
          if (!wear) {
            return fail('NOT_FOUND', data.wearRecordId);
          }

          const existing = await db.ratings.where('wearRecordId').equals(data.wearRecordId).first();
          const now = new Date().toISOString();

          const rating: OutfitRating = existing
            ? {
                ...existing,
                score: data.score,
                comment: normalizedComment,
                updatedAt: now,
              }
            : {
                schemaVersion: SCHEMA_VERSION,
                id: crypto.randomUUID(),
                wearRecordId: data.wearRecordId,
                score: data.score,
                comment: normalizedComment,
                createdAt: now,
                updatedAt: now,
              };

          await db.ratings.put(rating);
          return ok(cloneValue(rating));
        });
      });
    },

    listWearHistory(): RepoResult<readonly WearHistoryEntry[]> {
      return safeExecute(async () => {
        const entries = await db.transaction('r', [db.wears, db.ratings], async () => {
          const [wears, ratings] = await Promise.all([db.wears.toArray(), db.ratings.toArray()]);
          const ratingsByWearId = new Map(ratings.map(rating => [rating.wearRecordId, rating]));
          wears.sort(compareWears);
          return wears.map(wear => ({
            wear: cloneValue(wear),
            rating: cloneValue(ratingsByWearId.get(wear.id) ?? null),
          }));
        });
        return ok(entries);
      });
    },

    getPreferences(): RepoResult<UserPreferences | null> {
      return safeExecute(async () => {
        const prefs = await db.transaction('r', [db.preferences], () =>
          db.preferences.get('preferences'),
        );
        return ok(prefs ? cloneValue(prefs) : null);
      });
    },

    savePreferences(input): RepoResult<UserPreferences> {
      return safeExecute(async () => {
        const parsed = savePreferencesInputSchema.safeParse(input);
        if (!parsed.success) {
          return fail('INVALID_INPUT');
        }
        const data = parsed.data;

        return db.transaction('rw', [db.preferences], async () => {
          const existing = await db.preferences.get('preferences');
          const now = new Date().toISOString();

          if (!existing) {
            if (data.expectedRevision !== null) {
              return fail('STALE_REVISION', 'preferences');
            }
            const created: UserPreferences = {
              schemaVersion: SCHEMA_VERSION,
              id: 'preferences',
              revision: 1,
              aiMode: data.aiMode,
              stylePreferences: data.stylePreferences,
              ...(data.personalProfile ? { personalProfile: data.personalProfile } : {}),
              updatedAt: now,
            };
            await db.preferences.add(created);
            return ok(cloneValue(created));
          }

          if (data.expectedRevision !== existing.revision) {
            return fail('STALE_REVISION', 'preferences');
          }
          const updated: UserPreferences = {
            ...existing,
            revision: existing.revision + 1,
            aiMode: data.aiMode,
            stylePreferences: data.stylePreferences,
            ...(data.personalProfile ? { personalProfile: data.personalProfile } : {}),
            updatedAt: now,
          };
          await db.preferences.put(updated);
          return ok(cloneValue(updated));
        });
      });
    },

    exportLocalData(uiSettings?: UiSettings): RepoResult<Blob> {
      return safeExecute(async () => {
        const settings = uiSettings === undefined ? undefined : uiSettingsSchema.safeParse(uiSettings);
        if (settings && !settings.success) return fail('INVALID_INPUT');
        const snapshot = await db.transaction(
          'r',
          [db.garments, db.photos, db.wears, db.ratings, db.preferences],
          async () => {
            const [garments, photos, wears, ratings, preferences] = await Promise.all([
              db.garments.toArray(),
              db.photos.toArray(),
              db.wears.toArray(),
              db.ratings.toArray(),
              db.preferences.get('preferences'),
            ]);
            return {
              garments: garments.map(cloneValue),
              photos: photos.map(clonePhoto),
              wears: wears.map(cloneValue),
              ratings: ratings.map(cloneValue),
              preferences: preferences ? cloneValue(preferences) : null,
            };
          },
        );

        snapshot.garments.sort(compareGarments);
        snapshot.photos.sort(comparePhotos);
        snapshot.wears.sort(compareWears);

        const ratingsByWearId = new Map(snapshot.ratings.map(rating => [rating.wearRecordId, rating]));
        const wearHistory: WearHistoryEntry[] = snapshot.wears.map(wear => ({
          wear,
          rating: ratingsByWearId.get(wear.id) ?? null,
        }));

        const exportedPhotos = await Promise.all(
          snapshot.photos.map(async photo => ({
            id: photo.id,
            createdAt: photo.createdAt,
            mimeType: photo.mimeType,
            width: photo.width,
            height: photo.height,
            encoding: 'base64' as const,
            data: await blobToBase64(photo.blob),
          })),
        );

        const payload: LocalDataExportV1 = {
          schemaVersion: SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          garments: snapshot.garments,
          photos: exportedPhotos,
          wearHistory,
          preferences: snapshot.preferences,
          ...(settings?.success ? { uiSettings: settings.data } : {}),
        };

        const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        if (blob.size > MAX_BACKUP_BYTES) return fail('INVALID_INPUT');
        return ok(blob);
      });
    },

    importLocalData(input): RepoResult<void> {
      return safeExecute(async () => {
        let backup: ReturnType<typeof parseBackup>;
        try { backup = parseBackup(input); } catch { return fail('INVALID_INPUT'); }
        return db.transaction('rw', [db.garments, db.photos, db.wears, db.ratings, db.preferences], async () => {
          const counts = await Promise.all([db.garments.count(), db.photos.count(), db.wears.count(), db.ratings.count()]);
          if (counts.some(count => count > 0)) return fail('RESTORE_REQUIRES_EMPTY');
          await db.photos.bulkAdd(backup.photos);
          await runFaultHook(faultHooks, 'importLocalData');
          await db.garments.bulkAdd([...backup.data.garments]);
          await db.wears.bulkAdd(backup.data.wearHistory.map(h => h.wear));
          await db.ratings.bulkAdd(backup.data.wearHistory.flatMap(h => h.rating ? [h.rating] : []));
          await db.preferences.clear();
          if (backup.data.preferences) await db.preferences.add(backup.data.preferences);
          return ok(undefined);
        });
      });
    },

    deleteAllLocalData(): RepoResult<void> {
      return safeExecute(async () => {
        await db.transaction(
          'rw',
          [db.garments, db.photos, db.wears, db.ratings, db.preferences],
          async () => {
            await db.garments.clear();
            await runFaultHook(faultHooks, 'deleteAllLocalData');
            await db.photos.clear();
            await db.wears.clear();
            await db.ratings.clear();
            await db.preferences.clear();
          },
        );
        return ok(undefined);
      });
    },
  };
}

export async function createWardrobeRepositoryWithHooks(
  options?: { databaseName?: string },
  faultHooks?: StorageFaultHooks,
): RepoResult<WardrobeRepositoryHandle> {
  const rawName = options?.databaseName;
  if (rawName !== undefined && (typeof rawName !== 'string' || rawName.trim().length === 0)) {
    return { ok: false, error: { code: 'INVALID_INPUT' } satisfies RepositoryError };
  }
  const databaseName = rawName === undefined ? DEFAULT_DATABASE_NAME : rawName.trim();
  const db = new WardrobeDatabase(databaseName);

  try {
    await db.open();
  } catch (err: unknown) {
    db.close();
    return { ok: false, error: mapStorageError(err) };
  }

  return {
    ok: true,
    value: {
      repository: buildRepository(db, faultHooks),
      close: () => {
        db.close();
      },
    },
  };
}
