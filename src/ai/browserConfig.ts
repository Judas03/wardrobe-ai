import { readFirebaseConfig, readPhotoAIConfig, useDevelopmentAppCheck } from './config.js';

export function browserFirebaseConfig() {
  return readFirebaseConfig({
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
  });
}

// Explicit allowlist: never bundle the complete Vite environment object.
export function browserPhotoAIConfig() {
  return readPhotoAIConfig({
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_FIREBASE_APPCHECK_SITE_KEY: import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY,
    VITE_FIREBASE_TEXT_MODEL: import.meta.env.VITE_FIREBASE_TEXT_MODEL,
  });
}

export function developmentAppCheckEnabled() {
  return import.meta.env.DEV && useDevelopmentAppCheck(true, import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG);
}
