import { initializeApp } from 'firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, ResponseModality } from 'firebase/ai';
import { browserFirebaseConfig, developmentAppCheckEnabled } from './browserConfig.js';
import { TRY_ON_MODELS, TryOnError, type TryOnClient } from './tryOn.js';
import { limitRequest } from '../security/requestLimits.js';

export function browserTryOnConfiguration() {
  const model = import.meta.env.VITE_FIREBASE_TRY_ON_MODEL?.trim() ?? '';
  const enabled = import.meta.env.VITE_FIREBASE_TRY_ON_ENABLED === 'true' && !!browserFirebaseConfig()
    && !!import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY?.trim() && (TRY_ON_MODELS as readonly string[]).includes(model);
  return { enabled, model: model || null };
}
let client: TryOnClient | undefined;
// Called only after per-generation consent. Selection/preparation never call this.
export function getFirebaseTryOnClient(): TryOnClient {
  const config = browserFirebaseConfig();
  const setting = browserTryOnConfiguration();
  if (!config || !setting.enabled || !setting.model) throw new TryOnError('NOT_CONFIGURED');
  if (client) return client;
  if (import.meta.env.DEV && developmentAppCheckEnabled()) {
    (self as typeof self & { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  const app = initializeApp(config, 'wardrobe-try-on-ai');
  const appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: setting.model, generationConfig: { responseModalities: [ResponseModality.IMAGE] } },
  }, { timeout: 90_000 });
  client = {
    async verifyAppCheck() { try { await getToken(appCheck); } catch { throw new TryOnError('APP_CHECK'); } },
    async generate(request, options) {
      await limitRequest(['cloud', 'image'], options.signal);
      return model.generateContent(request, options);
    },
  };
  return client;
}
