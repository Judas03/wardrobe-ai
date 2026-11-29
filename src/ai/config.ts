export interface PhotoAIConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  siteKey: string;
  model: string;
}

export function readFirebaseConfig(env: Record<string, unknown>): Pick<PhotoAIConfig, 'apiKey' | 'authDomain' | 'projectId' | 'appId'> | null {
  const names = { apiKey: 'VITE_FIREBASE_API_KEY', authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
    projectId: 'VITE_FIREBASE_PROJECT_ID', appId: 'VITE_FIREBASE_APP_ID' };
  const entries = Object.entries(names).map(([key, name]) => [key,
    typeof env[name] === 'string' ? env[name].trim() : '']);
  if (entries.some(([, value]) => !value || /^(your[_-]|replace[_-]|<)/i.test(value))) return null;
  return Object.fromEntries(entries) as Pick<PhotoAIConfig, 'apiKey' | 'authDomain' | 'projectId' | 'appId'>;
}

export function readPhotoAIConfig(env: Record<string, unknown>): PhotoAIConfig | null {
  const names = {
    apiKey: 'VITE_FIREBASE_API_KEY', authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
    projectId: 'VITE_FIREBASE_PROJECT_ID', appId: 'VITE_FIREBASE_APP_ID',
    siteKey: 'VITE_FIREBASE_APPCHECK_SITE_KEY', model: 'VITE_FIREBASE_TEXT_MODEL',
  };
  const entries = Object.entries(names).map(([key, name]) => [key,
    typeof env[name] === 'string' ? env[name].trim() : '']);
  if (entries.some(([, value]) => !value || /^(your[_-]|replace[_-]|<)/i.test(value))) return null;
  return Object.fromEntries(entries) as unknown as PhotoAIConfig;
}

// No token string is accepted from Vite environment variables.
export function useDevelopmentAppCheck(development: boolean, flag: unknown): boolean {
  return development && flag === 'true';
}
