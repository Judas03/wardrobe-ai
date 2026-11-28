import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [major, minor] = process.versions.node.split('.').map(Number);
assert.ok(major > 24 || (major === 24 && minor >= 12), 'Node >=24.12 required');
console.log('Node ' + process.versions.node);
const scratch = join(root, '.local', 'verification');
mkdirSync(scratch, { recursive: true });
const checks = [
  ['typescript', 'node_modules/typescript/bin/tsc', ['--version']],
  ['vite', 'node_modules/vite/bin/vite.js', ['--version']],
  ['vitest', 'node_modules/vitest/vitest.mjs', ['--version']],
  ['firebase-cli', 'scripts/firebase-cli.mjs', ['--version']],
];
const report = { timestamp: new Date().toISOString(), node: process.versions.node, checks: [], runtimeAI: 'NOT_TESTED', browser: 'NOT_TESTED', offlineRestart: 'NOT_TESTED', firebaseProvisioning: 'NOT_PERFORMED', application: 'NOT_IMPLEMENTED' };
for (const [name, entry, args] of checks) {
  const result = spawnSync(process.execPath, [join(root, entry), ...args], { cwd: scratch, encoding: 'utf8', env: process.env });
  assert.equal(result.status, 0, name + ': ' + result.stderr);
  const version = result.stdout.trim();
  console.log(name + ': ' + version);
  report.checks.push({ name, status: 'PASS', version });
}
const vite = await import('vite');
const pwa = await import('vite-plugin-pwa');
const react = await import('@vitejs/plugin-react');
assert.equal(typeof pwa.VitePWA, 'function');
assert.equal(typeof react.default, 'function');
// Bundle a disposable module, not a product or a website.
writeFileSync(join(scratch, 'entry.js'), 'export const readiness = "tooling-only";\n');
await vite.build({ root: scratch, configFile: false, logLevel: 'error', build: { outDir: join(scratch, 'dist'), emptyOutDir: true, lib: { entry: join(scratch, 'entry.js'), formats: ['es'], fileName: 'probe' }, minify: false } });
assert.ok(readFileSync(join(scratch, 'dist', 'probe.js'), 'utf8').includes('tooling-only'));
report.checks.push({ name: 'vite-production-bundler-and-plugin-imports', status: 'PASS', scope: 'Disposable module only; no app build or browser verification' });
writeFileSync(join(root, '.local', 'evidence', 'setup-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('PASS: disposable Vite production bundle, React and PWA plugin imports.');
console.log('This verifies installed tooling only. Product implementation and runtime acceptance remain pending.');
