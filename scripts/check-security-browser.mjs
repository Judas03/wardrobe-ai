// Serve production assets with the checked-in Vercel headers. No personal data,
// cloud AI or external requests are needed for these browser checks.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { browserSession } from './browser-session.mjs';

const config = JSON.parse(await readFile('vercel.json', 'utf8'));
const common = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const root = resolve('dist');
const server = createServer(async (req, res) => {
  for (const [key, value] of Object.entries(common)) res.setHeader(key, value);
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, `.${path === '/' ? '/index.html' : path}`);
    if (!file.startsWith(root + '/') || !['GET', 'HEAD'].includes(req.method)) throw new Error();
    if (path.startsWith('/assets/')) for (const { key, value } of config.headers[1].headers) res.setHeader(key, value);
    if (path === '/sw.js') for (const { key, value } of config.headers[2].headers) res.setHeader(key, value);
    const body = await readFile(file);
    const type = mime[extname(file)] ?? 'application/octet-stream';
    res.setHeader('Content-Type', type.startsWith('text/') || type === 'application/javascript' ? `${type}; charset=utf-8` : type);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const origin = `http://127.0.0.1:${server.address().port}`;
let b;
try {
  for (const path of ['/src/main.tsx', '/.env.local', '/tests/browser/chat-harness.html', '/api/unknown', '/missing.js']) {
    assert.equal((await fetch(origin + path)).status, 404, 'Unpublished paths stay 404');
  }
  const response = await fetch(origin);
  assert.equal(response.headers.get('content-security-policy'), common['Content-Security-Policy']);
  assert.match((await fetch(origin + '/sw.js')).headers.get('cache-control'), /no-store/);
  b = await browserSession({ origin });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `globalThis.violations=[];document.addEventListener('securitypolicyviolation',e=>violations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));` });
  await b.send('Page.navigate', { url: origin });
  await b.until(`!!document.querySelector('.stylist-app') && !!navigator.serviceWorker.controller`);
  await b.until(`!!document.querySelector('.welcome-guide[open]')`);
  await b.click('Skip intro');
  const demoCount = JSON.parse(await readFile('public/demo-wardrobe/manifest.json', 'utf8')).items.length;
  await b.click('Wardrobe'); await b.click(`Load ${demoCount} demo pieces`, true);
  await b.until(`document.querySelectorAll('.closet-tile img').length===${demoCount} && [...document.querySelectorAll('.closet-tile img')].every(img=>img.naturalWidth>0)`, 600);
  assert.deepEqual(await b.evaluate('violations'), [], 'Normal startup has no CSP violations');
  await b.evaluate(`localStorage.setItem('wardrobe-ui-settings-v1',JSON.stringify({schemaVersion:1,theme:'dark'}))`);
  await b.reload();
  await b.until(`!!document.querySelector('.stylist-app')`);
  assert.equal(await b.evaluate('document.documentElement.dataset.theme'), 'dark');
  await b.evaluate(`(()=>{const s=document.createElement('script');s.textContent='globalThis.unapprovedInlineScriptRan=true';document.body.append(s);})()`);
  await b.until(`violations.some(e=>e.directive==='script-src-elem')`);
  assert.equal(await b.evaluate('globalThis.unapprovedInlineScriptRan===true'), false);
  await b.evaluate(`fetch('https://example.invalid/unapproved').catch(()=>{})`);
  await b.until(`violations.some(e=>e.directive==='connect-src')`);
  const blocked = await b.evaluate('violations');
  await b.send('Network.setCacheDisabled', { cacheDisabled: true });
  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await b.reload();
  await b.until(`!!document.querySelector('.stylist-app')`);
  await b.click('Wardrobe');
  await b.until(`document.querySelectorAll('.closet-tile img').length===${demoCount} && [...document.querySelectorAll('.closet-tile img')].every(img=>img.naturalWidth>0)`);
  assert.equal(await b.evaluate('document.documentElement.dataset.theme'), 'dark');
  assert.deepEqual(await b.evaluate('violations'), [], 'Offline app and appearance script comply with CSP');
  assert.equal(await b.evaluate(`(await fetch('/privacy.html')).ok`), true, 'Privacy page is available offline');
  assert.equal(b.external.size, 0, 'Startup, manual use and blocked probes contact no external host');
  assert.deepEqual(b.exceptions, []);
  const evidence = { checkedAt: new Date().toISOString(), scope: 'Local production files with Vercel headers; no cloud calls', checks: ['Source/private/unknown paths return 404', 'Security headers and uncached service worker', 'App starts and imports demo wardrobe under CSP', 'Saved theme restored', 'Inline scripts and unapproved network hosts blocked', 'Offline reload, wardrobe photos, appearance and privacy page work'], blocked, externalHosts: [...b.external], exceptions: b.exceptions };
  await mkdir('.local/security-browser', { recursive: true });
  await writeFile('.local/security-browser/evidence.json', JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
} finally { await b?.close(); await new Promise(resolve => server.close(resolve)); }
