import { loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function deploymentErrors(env) {
  const errors = [];
  const required = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'APPCHECK_SITE_KEY', 'TEXT_MODEL'];
  for (const suffix of required) {
    const name = `VITE_FIREBASE_${suffix}`;
    if (typeof env[name] !== 'string' || !env[name].trim() || /^(your[_-]|replace[_-]|<)/i.test(env[name].trim())) errors.push(`${name} must be configured`);
  }
  if (env.VITE_FIREBASE_APPCHECK_DEBUG && env.VITE_FIREBASE_APPCHECK_DEBUG !== 'false') errors.push('VITE_FIREBASE_APPCHECK_DEBUG must be false for deployment');
  for (const name of Object.keys(env)) {
    if (/^VITE_/i.test(name) && /SECRET|PRIVATE|PASSWORD|DEBUG_TOKEN|SERVICE_ACCOUNT|GEMINI_API_KEY|OPENAI_API_KEY/i.test(name)) errors.push(`${name}: secrets must not use the public VITE_ prefix`);
  }
  if (env.VITE_FIREBASE_TRY_ON_ENABLED && !['true', 'false'].includes(env.VITE_FIREBASE_TRY_ON_ENABLED)) errors.push('VITE_FIREBASE_TRY_ON_ENABLED must be true or false');
  if (env.VITE_FIREBASE_TRY_ON_ENABLED === 'true' && !env.VITE_FIREBASE_TRY_ON_MODEL?.trim()) errors.push('An enabled personal preview needs VITE_FIREBASE_TRY_ON_MODEL');
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = deploymentErrors(loadEnv('production', process.cwd(), 'VITE_'));
  if (errors.length) {
    console.error(`Deployment configuration rejected (values redacted):\n${errors.join('\n')}`);
    process.exitCode = 1;
  } else console.log('PASS: production configuration present; debug mode disabled. Hosted App Check and quotas still require console verification.');
}
