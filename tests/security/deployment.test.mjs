import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deploymentErrors } from '../../scripts/check-deployment.mjs';
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'APPCHECK_SITE_KEY', 'TEXT_MODEL'].map(key => [`VITE_FIREBASE_${key}`, 'synthetic-config']));
test('deployment preflight rejects missing config, debug tokens and public secrets without printing values', () => {
  assert.deepEqual(deploymentErrors(env), []);
  assert(deploymentErrors({}).length >= 6);
  for (const name of ['VITE_FIREBASE_APPCHECK_DEBUG', 'VITE_OPENAI_API_KEY', 'VITE_FIREBASE_APPCHECK_DEBUG_TOKEN']) {
    const errors = deploymentErrors({ ...env, [name]: 'SENSITIVE_VALUE' });
    assert(errors.length); assert(!errors.join().includes('SENSITIVE_VALUE'));
  }
  assert(deploymentErrors({ ...env, VITE_FIREBASE_TRY_ON_ENABLED: 'true' }).length);
});
test('production CSP rejects inline scripts, eval, embedding and unapproved network hosts', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));
  const csp = headers['Content-Security-Policy'];
  const script = csp.split(';').find(part => part.trim().startsWith('script-src'));
  assert(!script.includes('unsafe-inline')); assert(!script.includes('unsafe-eval')); assert(!csp.includes('https:;'));
  assert(csp.includes("frame-ancestors 'none'")); assert(csp.includes("object-src 'none'"));
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert(!config.rewrites, 'Unknown/source paths must return 404, not the app shell');
});

test('production CSP permits the App Check endpoint used by the installed Firebase SDK', () => {
  const sdk = readFileSync('node_modules/@firebase/app-check/dist/index.cjs.js', 'utf8');
  const endpoint = sdk.match(/const BASE_ENDPOINT = ['"]([^'"]+)['"]/);
  assert(endpoint, 'Inspect the SDK endpoint if its source structure changes');
  const host = new URL(endpoint[1]).origin;
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const csp = config.headers[0].headers.find(header => header.key === 'Content-Security-Policy').value;
  const connect = csp.split(';').find(part => part.trim().startsWith('connect-src')).trim().split(/\s+/).slice(1);
  assert(connect.includes(host), `App Check requires ${host} in connect-src`);
});
