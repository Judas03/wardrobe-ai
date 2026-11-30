import type {
  PhotoPreparationErrorCode,
  PhotoTaggingService,
  RepositoryErrorCode,
} from '../../domain/index.js';

export type PhotoTaggingErrorCode =
  Extract<Awaited<ReturnType<PhotoTaggingService['analyzePhoto']>>, { ok: false }>['error']['code'];

const REPOSITORY_MESSAGES: Record<RepositoryErrorCode, string> = {
  INVALID_INPUT: 'Some entered details did not meet the required format or limits.',
  RESTORE_REQUIRES_EMPTY: 'Restore needs an empty wardrobe. Your current clothes and history have been kept. Use a fresh browser profile to recover this backup separately.',
  NOT_FOUND: 'That item could not be found in local storage. Refreshing your wardrobe may help.',
  STALE_REVISION: 'This item was updated elsewhere. Refresh and review the latest version before saving.',
  NOT_AVAILABLE: 'This garment is not currently available.',
  DUPLICATE_ITEMS: 'Duplicate garment entries were provided.',
  INCOMPLETE_OUTFIT: 'Select a top and bottom, or a one-piece, to form a complete outfit.',
  ACTIVE_WEAR: 'This garment is currently in active wear. Finish the active wear before changing or deleting it.',
  WEAR_ALREADY_FINISHED: 'This wear session has already been finished.',
  INVALID_WEAR_STATE: 'The wear record state does not match the current garment states.',
  QUOTA_EXCEEDED: 'Browser storage quota was exceeded. Export a backup or delete unused items.',
  STORAGE_UNAVAILABLE: 'Local browser storage (IndexedDB) is unavailable in this context.',
  TRANSACTION_FAILED: 'A local storage transaction failed and rolled back with no partial changes.',
};

const PHOTO_PREP_MESSAGES: Record<PhotoPreparationErrorCode, string> = {
  UNSUPPORTED_IMAGE:
    'Unsupported image format. Please choose or re-export the photo as JPEG, PNG, or WebP.',
  IMAGE_TOO_LARGE:
    'This image exceeds the 20 MiB upload limit or could not be compressed under 2 MiB. Resize or re-export it first.',
  IMAGE_DECODE_FAILED:
    'Could not decode this image file. Try exporting a fresh JPEG or PNG copy.',
  CANCELLED: 'Photo preparation was cancelled.',
};

const PHOTO_TAGGING_MESSAGES: Record<PhotoTaggingErrorCode, string> = {
  NOT_CONFIGURED:
    'AI photo tagging is not configured in this view. Review and enter garment tags manually.',
  CANCELLED: 'AI photo analysis was cancelled.',
  TIMEOUT: 'AI photo analysis timed out. You can retry or enter tags manually.',
  INFERENCE_FAILED: 'AI photo analysis failed. A sent image may already have reached Google. Enter tags manually or explicitly consent to retry.',
  INVALID_RESPONSE: 'AI returned an invalid tag format. Please enter tags manually.',
  UNVERIFIED_SOURCE: 'AI inference source could not be verified. Enter tags manually.',
};

export function getRepositoryErrorMessage(code: RepositoryErrorCode): string {
  return REPOSITORY_MESSAGES[code];
}

export function getPhotoPrepErrorMessage(code: PhotoPreparationErrorCode): string {
  return PHOTO_PREP_MESSAGES[code];
}

export function getPhotoTaggingErrorMessage(code: PhotoTaggingErrorCode): string {
  return PHOTO_TAGGING_MESSAGES[code];
}
