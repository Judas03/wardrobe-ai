import { afterEach, expect, it, vi } from 'vitest';
import { InferenceMode, ResponseModality } from 'firebase/ai';
const sdk = vi.hoisted(() => ({ initializeApp: vi.fn(() => ({})), initializeAppCheck: vi.fn(() => ({})),
  getToken: vi.fn(async () => ({})), getAI: vi.fn(() => ({})),
  generateContent: vi.fn(async () => ({})), getGenerativeModel: vi.fn(),
}));
vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp }));
vi.mock('firebase/app-check', () => ({ initializeAppCheck: sdk.initializeAppCheck, getToken: sdk.getToken,
  ReCaptchaEnterpriseProvider: class { constructor(readonly key: string) {} } }));
vi.mock('firebase/ai', async original => ({ ...await original<typeof import('firebase/ai')>(), getAI: sdk.getAI, getGenerativeModel: sdk.getGenerativeModel }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); vi.resetModules(); });
function env() {
  for (const name of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'APPCHECK_SITE_KEY']) vi.stubEnv(`VITE_FIREBASE_${name}`, `synthetic-${name}`);
  vi.stubEnv('VITE_FIREBASE_TRY_ON_ENABLED', 'true'); vi.stubEnv('VITE_FIREBASE_TRY_ON_MODEL', 'gemini-nano-banana-2.1');
  vi.stubEnv('VITE_FIREBASE_APPCHECK_DEBUG', 'false'); vi.stubEnv('VITE_FIREBASE_TEXT_MODEL', '');
  sdk.getGenerativeModel.mockReturnValue({ generateContent: sdk.generateContent });
}
it('blocks an exhausted image budget before calling the model', async () => {
  env();
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ image: Array(2).fill(Date.now()) }), setItem: vi.fn() });
  const { getFirebaseTryOnClient } = await import('../../src/ai/tryOnClient.js');
  await expect(getFirebaseTryOnClient().generate({ contents: [] }, {})).rejects.toThrow('Too many requests');
  expect(sdk.generateContent).not.toHaveBeenCalled();
});
it.each([
  ['VITE_FIREBASE_TRY_ON_ENABLED', 'false'], ['VITE_FIREBASE_TRY_ON_ENABLED', ''], ['VITE_FIREBASE_TRY_ON_MODEL', ''],
  ['VITE_FIREBASE_TRY_ON_MODEL', 'gemini-3.5-flash-lite'], ['VITE_FIREBASE_API_KEY', ''], ['VITE_FIREBASE_APPCHECK_SITE_KEY', ''],
])('does not initialize Firebase for unavailable configuration %s=%s', async (key, value) => {
  env(); vi.stubEnv(key, value);
  const { browserTryOnConfiguration, getFirebaseTryOnClient } = await import('../../src/ai/tryOnClient.js');
  expect(browserTryOnConfiguration().enabled).toBe(false); expect(sdk.initializeApp).not.toHaveBeenCalled();
  expect(() => getFirebaseTryOnClient()).toThrow('Personal preview is off'); expect(sdk.initializeApp).not.toHaveBeenCalled();
});
it('lazily configures one cloud-only image model with App Check, no text model dependency or fallback', async () => {
  env(); const { browserTryOnConfiguration, getFirebaseTryOnClient } = await import('../../src/ai/tryOnClient.js');
  expect(browserTryOnConfiguration()).toEqual({ enabled: true, model: 'gemini-nano-banana-2.1' });
  expect(sdk.initializeApp).not.toHaveBeenCalled();
  const client = getFirebaseTryOnClient(); expect(getFirebaseTryOnClient()).toBe(client);
  expect(sdk.initializeApp).toHaveBeenCalledTimes(1);
  expect(sdk.initializeAppCheck).toHaveBeenCalledTimes(1);
  expect(sdk.getGenerativeModel).toHaveBeenCalledWith(expect.anything(), { mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: 'gemini-nano-banana-2.1', generationConfig: { responseModalities: [ResponseModality.IMAGE] } } }, { timeout: 90_000 });
  expect(sdk.getToken).not.toHaveBeenCalled(); expect(sdk.generateContent).not.toHaveBeenCalled();
  await client.verifyAppCheck(); expect(sdk.getToken).toHaveBeenCalledTimes(1);
  const request = { contents: [] }; const options = { signal: new AbortController().signal };
  await client.generate(request, options); expect(sdk.generateContent).toHaveBeenCalledExactlyOnceWith(request, options);
});
it('sanitizes App Check failure and preserves enforcement', async () => {
  env(); sdk.getToken.mockRejectedValueOnce(new Error('PRIVATE_TOKEN_DETAIL'));
  const { getFirebaseTryOnClient } = await import('../../src/ai/tryOnClient.js');
  const client = getFirebaseTryOnClient(); await expect(client.verifyAppCheck()).rejects.toThrow('Keep enforcement enabled');
  expect(sdk.generateContent).not.toHaveBeenCalled();
});
