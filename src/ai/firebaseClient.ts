import { initializeApp } from 'firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { browserPhotoAIConfig, developmentAppCheckEnabled } from './browserConfig.js';
import { PHOTO_GENERATION_CONFIG } from './photoProtocol.js';
import { PhotoAIError } from './errors.js';
import type { PhotoAIClient } from './photoTagging.js';
import { limitRequest } from '../security/requestLimits.js';

let client: PhotoAIClient | undefined;

// Lazy: importing or mounting the app never initializes App Check or a model.
export function getFirebasePhotoClient(): PhotoAIClient {
  if (client) return client;
  const config = browserPhotoAIConfig();
  if (!config) throw new PhotoAIError('NOT_CONFIGURED', 'Firebase configuration is incomplete. Fill this project’s private .env.local and restart the preview.');
  const debug = developmentAppCheckEnabled();
  if (import.meta.env.DEV && debug) {
    (self as typeof self & { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  const app = initializeApp({ apiKey: config.apiKey, authDomain: config.authDomain,
    projectId: config.projectId, appId: config.appId }, 'wardrobe-photo-ai');
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(config.siteKey), isTokenAutoRefreshEnabled: true,
  });
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: config.model, generationConfig: PHOTO_GENERATION_CONFIG },
  }, { timeout: 60_000 });
  client = {
    async verifyAppCheck() {
      try { await getToken(appCheck); }
      catch {
        const nextStep = debug
          ? 'Development debug mode is enabled. Privately register this browser’s token from its console under Firebase Console → App Check → Apps → app overflow menu → Manage debug tokens, then reload and try again. Never paste the token into chat.'
          : import.meta.env.DEV
            ? 'Local debug mode is disabled. Set VITE_FIREBASE_APPCHECK_DEBUG=true in the private .env.local, restart the development server and reload. On your next send, register the browser’s token privately in Firebase Console → App Check → Apps → Manage debug tokens.'
            : 'Check this web app’s reCAPTCHA Enterprise provider registration and allowed production domain in Firebase Console.';
        throw new PhotoAIError('INFERENCE_FAILED', `App Check verification failed. ${nextStep} Keep enforcement enabled.`);
      }
    },
    async generate(request, options) {
      await limitRequest(['cloud'], options.signal);
      return model.generateContent(request, options);
    },
  };
  return client;
}
