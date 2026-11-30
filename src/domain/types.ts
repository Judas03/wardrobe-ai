/**
 * Wardrobe AI contract v1.0.0 — shared domain and repository interfaces.
 * Interfaces and validators are implemented; the repository is a separate track.
 * All IDs/timestamps/revisions come from application/repository code, never AI.
 * Repository inputs require runtime validation; these types alone do not validate.
 */
import type { InferenceSource } from 'firebase/ai';
import type { PersonalProfile, WeightedPersonalProfile } from './personalization.js';
import type { UiSettings } from './uiSettings.js';

export type Id = string; // crypto.randomUUID() in the owning code
export type IsoDateTime = string; // UTC ISO 8601
export type Availability = 'AVAILABLE' | 'WEARING' | 'LAUNDRY' | 'UNAVAILABLE';
export type Category = 'TOP' | 'BOTTOM' | 'ONE_PIECE' | 'SHOES' | 'LAYER' | 'ACCESSORY' | 'OTHER';
export interface ReviewedTags {
  category: Category;
  colors: readonly string[];
  pattern: string | null; // unknown is allowed
  styles: readonly string[];
  occasionHints: readonly string[];
}
export interface PhotoInput {
  blob: Blob; // re-encoded JPEG/PNG, orientation applied and metadata removed
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
}
export interface StoredPhoto extends PhotoInput {
  id: Id;
  createdAt: IsoDateTime;
}
export interface Garment {
  schemaVersion: 1;
  id: Id;
  photoId: Id;
  label: string;
  tags: ReviewedTags;
  reviewedAt: IsoDateTime;
  tagOrigin: 'MANUAL' | 'AI_ASSISTED_REVIEW';
  availability: Availability;
  revision: number; // positive integer; increment for every persisted change
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}
export interface GarmentRef {
  garmentId: Id;
  revision: number;
}
export interface OutfitRequest {
  occasion: string;
  requiredGarmentIds?: readonly Id[]; // owner-selected pieces; every suggestion must include these
  temperatureC?: number; // user entered; no weather inference
  dressCode?: string;
  preferences?: string;
  weather?: OutfitWeatherContext;
  time?: string; // explicitly requested town-local HH:mm
}
export interface OutfitWeatherContext {
  town: string;
  date: string;
  timezone: string;
  temperatureMinC: number;
  temperatureMaxC: number;
  rainProbability: number;
  windKph: number;
  summary: string;
  fetchedAt: IsoDateTime;
  source: 'OPEN_METEO';
  localTime?: string;
  temperatureC?: number;
}
// Model output contains IDs only. Application code attaches snapshot revisions,
// generated IDs/timestamps and verified source after successful runtime parsing.
export type OutfitModelOutput =
  | { kind: 'OUTFITS'; outfits: readonly {
      garmentIds: readonly Id[]; reason: string;
    }[] } // require 1–3 proposals; nonempty, unique IDs within each
  | { kind: 'CLARIFICATION'; question: string };
export interface OutfitInferenceSnapshot {
  personalization?: WeightedPersonalProfile;
  request: OutfitRequest;
  availableGarments: readonly Pick<Garment, 'id' | 'revision' | 'label' | 'tags'>[];
  recentWear: readonly { garmentIds: readonly Id[]; startedAt: IsoDateTime }[];
  ratings: readonly { garmentIds: readonly Id[]; score: OutfitRating['score'] }[];
  // Selected bounded records only. No Blobs, photo references or raw comments.
  // User may explicitly include an edited preference summary in request.preferences.
}
export interface OutfitProposal {
  schemaVersion: 1;
  id: Id;
  requestId: Id;
  createdAt: IsoDateTime;
  request: OutfitRequest;
  items: readonly GarmentRef[]; // bound against the exact input snapshot in code
  reason: string;
  inferenceSource: InferenceSource; // checked SDK response value, never UI mode
}
export type WearItem =
  | (GarmentRef & { deleted: false; label: string; tags: ReviewedTags })
  | (GarmentRef & { deleted: true }); // redact snapshot when garment is deleted
export interface WearRecord {
  schemaVersion: 1;
  id: Id;
  revision: number;
  proposalId: Id;
  startedAt: IsoDateTime;
  finishedAt: IsoDateTime | null;
  items: readonly WearItem[]; // snapshots; no photo copies
  finishChoices: readonly { garmentId: Id; availability: 'LAUNDRY' | 'AVAILABLE' }[] | null;
}
export interface OutfitRating {
  schemaVersion: 1;
  id: Id;
  wearRecordId: Id;
  score: 1 | 2 | 3 | 4 | 5;
  comment: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}
export interface UserPreferences {
  schemaVersion: 1;
  id: 'preferences';
  revision: number;
  aiMode: 'LOCAL_ONLY' | 'CLOUD_PERMITTED'; // preference is NOT per-action consent
  stylePreferences: string;
  personalProfile?: PersonalProfile;
  updatedAt: IsoDateTime;
}
export type RepositoryErrorCode =
  | 'INVALID_INPUT' | 'NOT_FOUND' | 'STALE_REVISION' | 'NOT_AVAILABLE'
  | 'DUPLICATE_ITEMS' | 'INCOMPLETE_OUTFIT' | 'ACTIVE_WEAR'
  | 'WEAR_ALREADY_FINISHED' | 'INVALID_WEAR_STATE'
  | 'QUOTA_EXCEEDED' | 'STORAGE_UNAVAILABLE' | 'TRANSACTION_FAILED' | 'RESTORE_REQUIRES_EMPTY';
export interface RepositoryError {
  code: RepositoryErrorCode;
  entityId?: Id;
  // UI maps codes to messages. Do not include image data, raw DB errors or notes.
}
export type Result<T, E = RepositoryError> =
  | { ok: true; value: T }
  | { ok: false; error: E };
export type RepoResult<T> = Promise<Result<T>>;
export interface ReviewedGarmentInput {
  label: string;
  tags: ReviewedTags;
  tagOrigin: Garment['tagOrigin'];
  ownerApproved: true;
  photo: PhotoInput;
  availability: Exclude<Availability, 'WEARING'>;
}
export interface WearHistoryEntry {
  wear: WearRecord;
  rating: OutfitRating | null;
}
// JSON download format. Base64 appears only in the explicit export artifact,
// never as the IndexedDB photo representation or a localStorage value.
export interface LocalDataExportV1 {
  schemaVersion: 1;
  exportedAt: IsoDateTime;
  garments: readonly Garment[];
  photos: readonly (Omit<StoredPhoto, 'blob'> & { encoding: 'base64'; data: string })[];
  wearHistory: readonly WearHistoryEntry[];
  preferences: UserPreferences | null;
  uiSettings?: UiSettings; // optional for compatibility with older downloads
}

/** Storage boundary. Expected failures resolve to Result, never raw exceptions. */
export interface WardrobeRepositoryV1 {
  listGarments(filter?: { availability?: Availability }): RepoResult<readonly Garment[]>;
  getPhoto(photoId: Id): RepoResult<StoredPhoto>;
  // One transaction creates photo + garment. Never persist unreviewed AI tags here.
  addReviewedGarment(input: ReviewedGarmentInput): RepoResult<Garment>;
  updateGarment(input: {
    id: Id; expectedRevision: number; label: string; tags: ReviewedTags; ownerApproved: true;
  }): RepoResult<Garment>;
  // Cannot enter OR leave WEARING through this method. Use confirm/finishWear.
  setAvailability(input: {
    id: Id; expectedRevision: number; availability: Exclude<Availability, 'WEARING'>;
  }): RepoResult<Garment>;
  // Reject active-wear deletion. Remove photo and redact historical item snapshots atomically.
  deleteGarment(input: { id: Id; expectedRevision: number }): RepoResult<void>;
  // Revalidate IDs/revisions/status/basic outfit inside the write transaction.
  // All AVAILABLE -> WEARING revisions and the new wear record commit together.
  confirmWear(input: { proposal: OutfitProposal }): RepoResult<{
    wear: WearRecord; garments: readonly Garment[];
  }>;
  // Require exactly one explicit choice for every worn item, no duplicates/extras.
  // Verify each item still belongs to this active wear and is WEARING, atomically.
  finishWear(input: {
    wearRecordId: Id;
    expectedRevision: number;
    items: readonly { garmentId: Id; availability: 'LAUNDRY' | 'AVAILABLE' }[];
  }): RepoResult<{ wear: WearRecord; garments: readonly Garment[] }>;
  // One rating per confirmed wear (active or finished). Upsert retains ID/createdAt.
  saveRating(input: {
    wearRecordId: Id; score: OutfitRating['score']; comment?: string;
  }): RepoResult<OutfitRating>;
  listWearHistory(): RepoResult<readonly WearHistoryEntry[]>;
  getPreferences(): RepoResult<UserPreferences | null>;
  savePreferences(input: {
    expectedRevision: number | null; // null only when no preferences exist
    aiMode: UserPreferences['aiMode']; stylePreferences: string;
    personalProfile?: PersonalProfile;
  }): RepoResult<UserPreferences>;
  // Consistent local snapshot, application/json download; includes photos encoded
  // only for export. IndexedDB keeps Blobs. No network upload or sync.
  exportLocalData(uiSettings?: UiSettings): RepoResult<Blob>;
  // Validate the entire backup and atomically restore into an empty wardrobe.
  // Existing clothes/history are never overwritten. UI restores optional settings.
  importLocalData(input: unknown): RepoResult<void>;
  // All personal DB tables including photos/preferences; no partial deletion.
  // UI also clears in-memory previews/proposals, object URLs and temporary files.
  deleteAllLocalData(): RepoResult<void>;
}

/** Storage exports this factory from src/storage/index.ts. Creation opens the DB. */
export type CreateWardrobeRepository = (options?: {
  databaseName?: string; // default wardrobe-ai-v1; tests must use isolated names
}) => RepoResult<WardrobeRepositoryHandle>;
export interface WardrobeRepositoryHandle {
  repository: WardrobeRepositoryV1;
  close(): void;
}

/** Injected service connecting photo capture/review to AI analysis. */
export type PhotoTaggingResult =
  | { kind: 'REVIEW'; hints: ReviewedTags; suggestedLabel?: string; inferenceSource: InferenceSource }
  | { kind: 'CLEARER_PHOTO'; message: string; inferenceSource: InferenceSource };
export interface PhotoTaggingService {
  // Capture and analysis are distinct actions. Show this exact normalized image
  // and the payload disclosure, then call only after an explicit upload gesture.
  analyzePhoto(input: {
    photo: PhotoInput;
    consent: { kind: 'SEND_THIS_PHOTO'; granted: true };
    signal?: AbortSignal;
  }): Promise<Result<PhotoTaggingResult, {
    code: 'NOT_CONFIGURED' | 'CANCELLED' | 'TIMEOUT' | 'INFERENCE_FAILED'
      | 'INVALID_RESPONSE' | 'UNVERIFIED_SOURCE';
  }>>;
}
export interface WardrobeScreenProps {
  repository: WardrobeRepositoryV1;
  photoTagging: PhotoTaggingService;
  onWardrobeChanged: () => void; // reread repository after a committed mutation
}
export type PhotoPreparationErrorCode =
  | 'UNSUPPORTED_IMAGE' | 'IMAGE_TOO_LARGE' | 'IMAGE_DECODE_FAILED' | 'CANCELLED';
/** Image preprocessing exports preparePhoto from src/features/wardrobe/preparePhoto.ts. */
export type PreparePhoto = (file: File, signal?: AbortSignal) => Promise<Result<
  PhotoInput, { code: PhotoPreparationErrorCode }
>>;
