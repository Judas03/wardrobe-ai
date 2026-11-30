import { describe, expect, it } from 'vitest';
import { readPhotoAIConfig, useDevelopmentAppCheck } from '../../src/ai/config.js';

const env = { VITE_FIREBASE_API_KEY: 'synthetic-key', VITE_FIREBASE_AUTH_DOMAIN: 'synthetic.invalid',
  VITE_FIREBASE_PROJECT_ID: 'synthetic-project', VITE_FIREBASE_APP_ID: 'synthetic-app',
  VITE_FIREBASE_APPCHECK_SITE_KEY: 'synthetic-site', VITE_FIREBASE_TEXT_MODEL: 'synthetic-model' };
describe('configuration (synthetic)', () => {
  it('requires every expected field without returning incomplete config', () => {
    expect(readPhotoAIConfig(env)?.model).toBe('synthetic-model');
    for (const key of Object.keys(env)) expect(readPhotoAIConfig({ ...env, [key]: '  ' })).toBeNull();
    expect(readPhotoAIConfig({ ...env, VITE_FIREBASE_API_KEY: '<replace-me>' })).toBeNull();
  });
  it('never enables debug mode in production, or accepts a token as the flag', () => {
    expect(useDevelopmentAppCheck(true, 'true')).toBe(true);
    for (const flag of ['true', true, 'private-token', 'false', undefined]) {
      expect(useDevelopmentAppCheck(false, flag)).toBe(false);
    }
    expect(useDevelopmentAppCheck(true, 'private-token')).toBe(false);
  });
});
