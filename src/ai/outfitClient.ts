import { getApps, initializeApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { browserFirebaseConfig } from './browserConfig.js';
import { OUTFIT_RESPONSE_CONSTRAINT, constraintWithGarmentIds } from './outfitProtocol.js';
import { OutfitError, type OutfitClient } from './outfitRecommendations.js';

// Called only from the prepare button. No App Check token request is needed for
// ONLY_ON_DEVICE. Cloud photo tagging retains its separate attested client.
export function createFirebaseOutfitClient(): OutfitClient {
  return createFirebaseLocalClient(OUTFIT_RESPONSE_CONSTRAINT);
}

export function createFirebaseLocalClient(responseConstraint: object): OutfitClient {
  const config = browserFirebaseConfig();
  if (!config) throw new OutfitError('NOT_CONFIGURED');
  const languageModel = (globalThis as typeof globalThis & { LanguageModel?: {
    availability(options: object): Promise<string>; create: unknown;
  } }).LanguageModel;
  if (!languageModel || typeof languageModel.availability !== 'function' || typeof languageModel.create !== 'function') {
    throw new OutfitError('DEVICE_UNAVAILABLE');
  }
  const createOptions = { expectedInputs: [{ type: 'text' as const, languages: ['en'] }],
    expectedOutputs: [{ type: 'text' as const, languages: ['en'] }] };
  const app = getApps().find(app => app.name === 'wardrobe-outfit-ai') ?? initializeApp({
    apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId, appId: config.appId,
  }, 'wardrobe-outfit-ai');
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const makeModel = (constraint: object) => getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions,
      promptOptions: { responseConstraint: constraint },
    },
  });
  const model = makeModel(responseConstraint);
  return {
    async prepare(progress) {
      await model.initializeDeviceModel(progress);
      // This SDK version can resolve initialization when the browser API is
      // missing. Check readiness explicitly; only inference proves the source.
      if (await languageModel.availability(createOptions) !== 'available') throw new OutfitError('DEVICE_UNAVAILABLE');
    },
    async generate(request, options, allowedGarmentIds, override) {
      if (!allowedGarmentIds?.length && !override) return model.generateContent(request, options);
      const base = override ?? responseConstraint;
      const constrained = makeModel(allowedGarmentIds?.length ? constraintWithGarmentIds(base, allowedGarmentIds) : base);
      await constrained.initializeDeviceModel();
      if (options.signal?.aborted) throw new OutfitError('CANCELLED');
      return constrained.generateContent(request, options);
    },
  };
}
