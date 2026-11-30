import { afterEach, describe, expect, it, vi } from 'vitest';
import { InferenceMode } from 'firebase/ai';

const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(() => ({ name: 'synthetic-app' })),
  initializeAppCheck: vi.fn(() => ({ app: {} })),
  getToken: vi.fn(async () => ({ token: 'synthetic-not-a-real-token' })),
  getAI: vi.fn(() => ({})),
  getGenerativeModel: vi.fn(() => ({ generateContent: vi.fn() })),
}));
vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp }));
vi.mock('firebase/app-check', () => ({ initializeAppCheck: sdk.initializeAppCheck, getToken: sdk.getToken,
  ReCaptchaEnterpriseProvider: class { constructor(readonly siteKey: string) {} } }));
vi.mock('firebase/ai', async importOriginal => ({ ...await importOriginal<typeof import('firebase/ai')>(),
  getAI: sdk.getAI, getGenerativeModel: sdk.getGenerativeModel }));

function environment() {
  for (const name of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'APPCHECK_SITE_KEY', 'TEXT_MODEL']) {
    vi.stubEnv(`VITE_FIREBASE_${name}`, `synthetic-${name}`);
  }
  vi.stubEnv('VITE_FIREBASE_APPCHECK_DEBUG', 'false');
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); vi.resetModules(); });

describe('Firebase adapter setup (mocked SDK; no cloud access)', () => {
  it('blocks an exhausted shared cloud budget before calling the model', async () => {
    environment();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ cloud: Array(6).fill(Date.now()) }), setItem: vi.fn() });
    const { getFirebasePhotoClient } = await import('../../src/ai/firebaseClient.js');
    await expect(getFirebasePhotoClient().generate({ contents: [] }, {})).rejects.toThrow('Too many requests');
    expect(sdk.getGenerativeModel.mock.results[0].value.generateContent).not.toHaveBeenCalled();
  });
  it('initializes lazily, configures cloud-only and reuses its client', async () => {
    environment();
    const { getFirebasePhotoClient } = await import('../../src/ai/firebaseClient.js');
    expect(sdk.initializeApp).not.toHaveBeenCalled();
    const client = getFirebasePhotoClient();
    expect(getFirebasePhotoClient()).toBe(client);
    expect(sdk.initializeApp).toHaveBeenCalledTimes(1);
    expect(sdk.initializeAppCheck).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ isTokenAutoRefreshEnabled: true }));
    expect(sdk.getGenerativeModel).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: expect.objectContaining({ model: 'synthetic-TEXT_MODEL',
        generationConfig: expect.objectContaining({ responseMimeType: 'application/json' }) }),
    }), { timeout: 60_000 });
    await client.verifyAppCheck();
    expect(sdk.getToken).toHaveBeenCalledTimes(1);
  });
  it('rejects missing configuration before initializing Firebase', async () => {
    environment(); vi.stubEnv('VITE_FIREBASE_APP_ID', '');
    const { getFirebasePhotoClient } = await import('../../src/ai/firebaseClient.js');
    expect(() => getFirebasePhotoClient()).toThrow('configuration is incomplete');
    expect(sdk.initializeApp).not.toHaveBeenCalled();
  });
  it.each([false, true])('gives safe App Check guidance matching debug enabled=%s', async debug => {
    environment();
    vi.stubEnv('VITE_FIREBASE_APPCHECK_DEBUG', debug ? 'true' : 'false');
    const browserGlobal: { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean } = {};
    vi.stubGlobal('self', browserGlobal);
    sdk.getToken.mockRejectedValueOnce(new Error('PRIVATE_PROVIDER_DETAIL'));
    const { getFirebasePhotoClient } = await import('../../src/ai/firebaseClient.js');
    const client = getFirebasePhotoClient();
    expect(browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(debug ? true : undefined);
    await expect(client.verifyAppCheck()).rejects.toThrow(debug
      ? 'Development debug mode is enabled' : 'Local debug mode is disabled');
  });
});
