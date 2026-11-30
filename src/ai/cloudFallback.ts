import { getApps, initializeApp } from 'firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource, type GenerateContentRequest } from 'firebase/ai';
import { browserPhotoAIConfig, developmentAppCheckEnabled } from './browserConfig.js';
import { CHAT_RESPONSE_CONSTRAINT, createChatAgent, type ChatAgent } from './chatAgent.js';
import { OUTFIT_RESPONSE_CONSTRAINT } from './outfitProtocol.js';
import { bounded, createOutfitService, type OutfitClient, type OutfitService } from './outfitRecommendations.js';
import { limitRequest } from '../security/requestLimits.js';
import { CloudFallbackError, safeCloudGenerationError } from './cloudErrors.js';

export interface CloudTextReview {
  model: string;
  request: GenerateContentRequest;
  generationConfig: { responseMimeType: 'application/json'; temperature: number; maxOutputTokens: number; responseJsonSchema: Record<string, unknown> };
}
const checks = new Map<string, AppCheck>();
export type ReviewCloudText = (review: CloudTextReview, signal: AbortSignal) => Promise<boolean>;
export type CloudFallbackFactory = (review: ReviewCloudText) => { agent: ChatAgent; outfits: OutfitService };

// Only an explicit approval may cross this boundary. Preparation is read-only;
// even App Check is delayed until the exact text request has been approved.
export function createReviewedCloudClient(constraint: object, review: ReviewCloudText): OutfitClient {
  return {
    async prepare() { if (!browserPhotoAIConfig()) throw new CloudFallbackError('CLOUD_NOT_CONFIGURED'); },
    async generate(request, options, _ids, override) {
      // This boundary accepts text only, even if a future caller accidentally
      // supplies an image or another content-part kind. Never disclose one
      // payload and send a different shape.
      if (Object.keys(request).some(key => key !== 'contents') || !request.contents.every(content =>
        Object.keys(content).every(key => key === 'role' || key === 'parts') && content.parts.every(part =>
          part.type === 'text' && typeof part.text === 'string' && Object.keys(part).every(key => key === 'type' || key === 'text')))) throw new CloudFallbackError('CLOUD_PAYLOAD_REJECTED');
      const config = browserPhotoAIConfig();
      if (!config) throw new CloudFallbackError('CLOUD_NOT_CONFIGURED');
      if (!navigator.onLine) throw new CloudFallbackError('CLOUD_OFFLINE');
      options.signal?.throwIfAborted();
      const payload: CloudTextReview = JSON.parse(JSON.stringify({ model: config.model, request,
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 4096,
          responseJsonSchema: override ?? constraint } }));
      // UI approval expires after 60s and cancellation rejects it. Never reuse
      // an approval, silently retry, or substitute a newly built payload.
      const approved = await review(payload, options.signal ?? new AbortController().signal);
      options.signal?.throwIfAborted();
      if (!approved) throw new CloudFallbackError('CLOUD_NOT_APPROVED');
      if (!navigator.onLine) throw new CloudFallbackError('CLOUD_OFFLINE');
      let app: ReturnType<typeof initializeApp>;
      try {
        if (developmentAppCheckEnabled()) (self as typeof self & { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
        app = getApps().find(item => item.name === 'wardrobe-text-fallback') ?? initializeApp({
          apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId, appId: config.appId,
        }, 'wardrobe-text-fallback');
        // The Firebase app can survive a development module reload or an earlier
        // initialization failure. Recover its service instead of requiring a new app.
        let check = checks.get(app.name);
        if (!check) {
          check = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(config.siteKey), isTokenAutoRefreshEnabled: true });
          checks.set(app.name, check);
        }
        await bounded(options.signal ?? new AbortController().signal, 30_000, async guard => {
          await getToken(check); guard();
        });
      } catch (error) {
        if (options.signal?.aborted) throw error;
        throw new CloudFallbackError('CLOUD_ATTESTATION_FAILED');
      }
      if (options.signal?.aborted) throw new Error('Cancelled');
      // Keep the local courtesy limiter outside the provider-error classifier.
      await limitRequest(['cloud'], options.signal);
      try {
        const model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), {
          mode: InferenceMode.ONLY_IN_CLOUD,
          inCloudParams: { model: payload.model, generationConfig: payload.generationConfig },
        });
        return await model.generateContent(payload.request, { ...options, timeout: 60_000 });
      } catch (error) {
        if (options.signal?.aborted || error instanceof CloudFallbackError) throw error;
        throw safeCloudGenerationError(error);
      }
    },
  };
}

export const createCloudFallback: CloudFallbackFactory = review => ({
  agent: createChatAgent(() => createReviewedCloudClient(CHAT_RESPONSE_CONSTRAINT, review), 180_000, InferenceSource.IN_CLOUD),
  outfits: createOutfitService(() => createReviewedCloudClient(OUTFIT_RESPONSE_CONSTRAINT, review), {
    expectedSource: InferenceSource.IN_CLOUD, inferenceTimeoutMs: 180_000, excludePersonalData: true,
  }),
});

export const canEscalate = (code: string) => ['NOT_READY', 'DEVICE_UNAVAILABLE', 'NOT_CONFIGURED', 'INVALID_RESPONSE', 'UNVERIFIED_SOURCE', 'TIMEOUT', 'INFERENCE_FAILED'].includes(code);
export const CLOUD_UNAVAILABLE_MESSAGE = 'I can’t handle this request reliably right now. The local model couldn’t complete it, and cloud help is unavailable, wasn’t approved, or didn’t return a valid answer. Please try again later or clarify the request.';
