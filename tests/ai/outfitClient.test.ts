import { afterEach, expect, it, vi } from 'vitest';
import { InferenceMode } from 'firebase/ai';

const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(() => ({ name: 'wardrobe-outfit-ai' })), getApps: vi.fn(() => []),
  getAI: vi.fn(() => ({})),
  initializeDeviceModel: vi.fn(async () => {}), generateContent: vi.fn(async () => ({})),
  getGenerativeModel: vi.fn(),
}));
vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp, getApps: sdk.getApps }));
vi.mock('firebase/ai', async original => ({ ...await original<typeof import('firebase/ai')>(),
  getAI: sdk.getAI, getGenerativeModel: sdk.getGenerativeModel }));
vi.mock('firebase/app-check', () => { throw new Error('Local outfit reasoning must not import App Check.'); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); vi.resetModules(); });

it('creates a text-only ONLY_ON_DEVICE model lazily without cloud model/site config or App Check', async () => {
  for (const name of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']) {
    vi.stubEnv(`VITE_FIREBASE_${name}`, `synthetic-${name}`);
  }
  vi.stubEnv('VITE_FIREBASE_APPCHECK_SITE_KEY', ''); vi.stubEnv('VITE_FIREBASE_TEXT_MODEL', '');
  sdk.getGenerativeModel.mockReturnValue({ initializeDeviceModel: sdk.initializeDeviceModel, generateContent: sdk.generateContent });
  vi.stubGlobal('LanguageModel', { availability: async () => 'available', create: vi.fn() });
  const { createFirebaseOutfitClient } = await import('../../src/ai/outfitClient.js');
  expect(sdk.initializeApp).not.toHaveBeenCalled();
  const client = createFirebaseOutfitClient();
  const config = sdk.getGenerativeModel.mock.calls[0][1];
  expect(config.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
  expect(config.inCloudParams).toBeUndefined();
  expect(config.onDeviceParams.createOptions.expectedInputs).toEqual([{ type: 'text', languages: ['en'] }]);
  expect(config.onDeviceParams.promptOptions.responseConstraint.anyOf).toHaveLength(2);
  expect(JSON.stringify(config.onDeviceParams.promptOptions.responseConstraint)).not.toContain('uniqueItems');
  expect(sdk.initializeDeviceModel).not.toHaveBeenCalled();
  await client.prepare();
  expect(sdk.initializeDeviceModel).toHaveBeenCalledTimes(1);
  await client.generate({ contents: [] }, {}, ['synthetic-allowed-id']);
  const constrained = sdk.getGenerativeModel.mock.calls.at(-1)![1].onDeviceParams.promptOptions.responseConstraint;
  expect(constrained.anyOf[0].properties.outfits.items.properties.garmentIds.items.enum).toEqual(['synthetic-allowed-id']);
});

it('rejects a missing browser API instead of claiming preparation succeeded', async () => {
  for (const name of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'APPCHECK_SITE_KEY', 'TEXT_MODEL']) {
    vi.stubEnv(`VITE_FIREBASE_${name}`, `synthetic-${name}`);
  }
  vi.stubGlobal('LanguageModel', undefined);
  const { createFirebaseOutfitClient } = await import('../../src/ai/outfitClient.js');
  expect(() => createFirebaseOutfitClient()).toThrow('could not prepare the local model');
  expect(sdk.initializeApp).not.toHaveBeenCalled();
});

it('fails safely when configuration is absent without creating an app', async () => {
  vi.stubEnv('VITE_FIREBASE_APP_ID', '');
  const { createFirebaseOutfitClient } = await import('../../src/ai/outfitClient.js');
  expect(() => createFirebaseOutfitClient()).toThrow('configuration is incomplete');
  expect(sdk.initializeApp).not.toHaveBeenCalled();
});
