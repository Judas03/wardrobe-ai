import { getFirebasePhotoClient } from './firebaseClient.js';
import { createPhotoTaggingService } from './photoTagging.js';

// Inject this v1-compatible instance into WardrobeScreen when that feature lands.
export const photoTagging = createPhotoTaggingService(getFirebasePhotoClient);
export { createPhotoTaggingService } from './photoTagging.js';
