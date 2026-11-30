// Check staged publication by default, or current work with --working-tree.
// Never print matched credential values. Known demo JPEGs require manifest hashes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const working = process.argv.includes('--working-tree');
const files = [...new Set(git('ls-files', ...(working ? ['--cached', '--others', '--exclude-standard'] : []), '-z').split('\0').filter(Boolean))];
const bytes = file => working ? readFileSync(file) : execFileSync('git', ['show', ':' + file], { maxBuffer: 32 * 1024 * 1024 });
let demo = [];
try { demo = JSON.parse(bytes('public/demo-wardrobe/manifest.json').toString('utf8')).items; } catch { /* No approved demo assets. */ }
const allowedRoot = /^(?:src\/|tests\/|scripts\/|public\/|docs\/|\.github\/workflows\/|(?:README\.md|LICENSE|\.gitignore|\.vercelignore|vercel\.json|\.nvmrc|\.env\.example|index\.html|package(?:-lock)?\.json|tsconfig\.json|vite\.config\.ts|vitest\.config\.ts)$)/;
const privatePath = /(?:^|\/)(?:\.local|\.agents|\.codex|\.aws|\.ssh|node_modules|dist|coverage|uploads|exports|screenshots|recordings|private|internal)(?:\/|$)|(?:^|\/)agents?\.md$|\.(?:pem|key|p12|pfx|jks|keystore|har|db|sqlite\w*|log)$/i;
const patterns = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['GitHub credential', /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['AWS access key', /(?:AKIA|ASIA)[A-Z0-9]{16}/],
  ['Google API key', /AIza[0-9A-Za-z_-]{30,}/],
  ['provider secret', /sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{24,}/],
  ['JWT', /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
  ['authenticated URL', /https?:\/\/[^\s/<>]+:[^\s/<>]+@/],
  ['personal filesystem path', /\/Users\/[^/\s]+|\/home\/[^/\s]+|\/private\/var\/folders\//],
  ['embedded image data', /data:image\/[a-z+]+;base64,[A-Za-z0-9+/]{80,}/i],
];
const localValues = [];
// Model identifiers are public product names, not account-specific credentials.
const publicSettings = new Set(['VITE_FIREBASE_TEXT_MODEL', 'VITE_FIREBASE_TRY_ON_MODEL']);
for (const name of readdirSync('.').filter(name => name.startsWith('.env') && name !== '.env.example')) {
  let body; try { body = readFileSync(name, 'utf8'); } catch { continue; }
  for (const line of body.split('\n')) {
    const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match || publicSettings.has(match[1])) continue;
    const value = match[2].trim().replace(/^["']|["']$/g, '');
    if (value.length >= 8) localValues.push(value);
  }
}
const findings = [];
for (const file of files) {
  if (!allowedRoot.test(file) || privatePath.test(file) || /(?:^|\/)\.env(?:\.|$)/.test(file) && file !== '.env.example') {
    findings.push(`${file}: private or unapproved path`); continue;
  }
  let buffer;
  try { buffer = bytes(file); } catch { findings.push(`${file}: could not read file; remove deleted paths from the index before publication`); continue; }
  if (buffer.includes(0)) {
    const entry = demo.find(item => file === `public/demo-wardrobe/${item.file}`);
    if (!entry || !/^public\/demo-wardrobe\/[a-z0-9-]+\.jpg$/.test(file) || entry.visualReview !== 'single-item-no-person'
      || !entry.source?.url?.startsWith('https://') || !entry.source?.license
      || createHash('sha256').update(buffer).digest('hex') !== entry.sha256
      || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer.length > 2 * 1024 * 1024) findings.push(`${file}: binary content needs explicit review`);
    continue;
  }
  const data = buffer.toString('utf8');
  for (const [label, pattern] of patterns) if (pattern.test(data)) findings.push(`${file}: ${label}`);
  if (localValues.some(value => data.includes(value))) findings.push(`${file}: matches private local configuration`);
}
for (const file of ['.env.local', '.local/qa/report.json', '.agents/skills/example/SKILL.md', '.codex/settings.json', '.aws/credentials', 'uploads/photo.jpg', 'exports/wardrobe.json']) {
  try { git('check-ignore', '-q', file); } catch { findings.push(`${file}: expected private path is not ignored`); }
}
if (findings.length) console.error(findings.join('\n'));
assert.equal(findings.length, 0, 'Public tree check failed; values are intentionally redacted');
console.log(`PASS: ${files.length} ${working ? 'working-tree' : 'staged'} files; no matched private values, restricted paths or embedded personal artifacts. Demo JPEGs match reviewed manifest hashes. Manual review is still required.`);
