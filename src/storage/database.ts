import Dexie, { type Table } from 'dexie';
import type {
  Garment,
  Id,
  OutfitRating,
  StoredPhoto,
  UserPreferences,
  WearRecord,
} from '../domain/index.js';

export type StorageFaultOp =
  | 'addReviewedGarment'
  | 'confirmWear'
  | 'finishWear'
  | 'deleteGarment'
  | 'importLocalData'
  | 'deleteAllLocalData';

export interface StorageFaultHooks {
  afterTentativeWrite?: (op: StorageFaultOp) => void | Promise<void>;
}

/**
 * Local-only Dexie database storing Wardrobe AI v1 records and image Blobs.
 */
export class WardrobeDatabase extends Dexie {
  garments!: Table<Garment, Id>;
  photos!: Table<StoredPhoto, Id>;
  wears!: Table<WearRecord, Id>;
  ratings!: Table<OutfitRating, Id>;
  preferences!: Table<UserPreferences, 'preferences'>;

  constructor(databaseName: string) {
    super(databaseName);
    this.version(1).stores({
      garments: 'id, availability, createdAt, photoId',
      photos: 'id',
      wears: 'id, startedAt, finishedAt, proposalId',
      ratings: 'id, &wearRecordId',
      preferences: 'id',
    });
  }
}
