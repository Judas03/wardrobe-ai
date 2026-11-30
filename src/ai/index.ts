import { getFirebasePhotoClient } from './firebaseClient.js';
import { createPhotoTaggingService } from './photoTagging.js';
import { createFirebaseLocalClient, createFirebaseOutfitClient } from './outfitClient.js';
import { createOutfitService } from './outfitRecommendations.js';
import { CHAT_RESPONSE_CONSTRAINT, createChatAgent } from './chatAgent.js';
import { createStylingService, STYLING_CONSTRAINT } from './stylingGuide.js';
import { createTryOnService } from './tryOn.js';
import { browserTryOnConfiguration, getFirebaseTryOnClient } from './tryOnClient.js';

// Lazy services: importing the app never initializes Firebase or a model.
export const photoTagging = createPhotoTaggingService(getFirebasePhotoClient);
export { createPhotoTaggingService } from './photoTagging.js';
export const outfitRecommendations = createOutfitService(createFirebaseOutfitClient);
export const chatAgent = createChatAgent(() => createFirebaseLocalClient(CHAT_RESPONSE_CONSTRAINT));
export const stylingGuide = createStylingService(() => createFirebaseLocalClient(STYLING_CONSTRAINT));
export const personalTryOn = createTryOnService(getFirebaseTryOnClient, browserTryOnConfiguration);
