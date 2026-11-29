// Production app, real image preparation/IndexedDB/service worker; synthetic manual data only.
// Owns a separate preview server and disposable Chrome profile. Never sends a photo to AI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveChromeExecutable } from './chrome-path.mjs';

const headed = process.env.WARDROBE_HEADED === '1';
const port = Number(process.env.WARDROBE_OFFLINE_PORT ?? 5188);
assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, 'Use a separate preview port');
const origin = `http://127.0.0.1:${port}`;
const profile = await mkdtemp(join(tmpdir(), 'wardrobe-offline-'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const checks = [];
const exceptions = [];
const external = new Set();
const serviceWorkerResponses = new Set();
let server;
let chrome;
let ws;
let nextId = 0;
const calls = new Map();

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  let timer;
  try {
    await Promise.race([exited, new Promise(resolve => {
      timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
    })]);
    if (child.exitCode === null && child.signalCode === null) await exited;
  } finally { clearTimeout(timer); }
}

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { calls.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15_000);
    calls.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error('Browser assertion expression failed: ' + result.exceptionDetails.text);
  return result.result.value;
}

async function until(expression) {
  for (let n = 0; n < 200; n++) { if (await evaluate(expression)) return; await delay(50); }
  throw new Error('Timed out: ' + expression);
}

async function connectBrowser(offline) {
  await rm(join(profile, 'DevToolsActivePort'), { force: true });
  const args = [
    ...(headed ? [] : ['--headless=new']),
    '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank',
  ];
  chrome = spawn(resolveChromeExecutable(), args, { stdio: 'ignore' });
  let launchError;
  chrome.on('error', error => { launchError = error; });
  let debuggingPort;
  for (let n = 0; n < 100; n++) {
    if (launchError) throw launchError;
    assert(chrome.exitCode === null && chrome.signalCode === null, 'Chrome remains running');
    try { debuggingPort = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await delay(100); }
  }
  assert(debuggingPort, 'Isolated Chrome is ready');
  const tabs = await (await fetch(`http://127.0.0.1:${debuggingPort}/json/list`)).json();
  ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.id) {
      const call = calls.get(data.id);
      if (call) { calls.delete(data.id); data.error ? call.reject(new Error(data.error.message)) : call.resolve(data.result); }
    }
    if (data.method === 'Fetch.requestPaused') {
      const url = new URL(data.params.request.url);
      if (/^https?:$/.test(url.protocol) && url.origin !== origin) {
        external.add(url.hostname);
        void send('Fetch.failRequest', { requestId: data.params.requestId, errorReason: 'BlockedByClient' });
      } else void send('Fetch.continueRequest', { requestId: data.params.requestId });
    }
    if (data.method === 'Network.responseReceived' && data.params.response.fromServiceWorker) {
      const url = new URL(data.params.response.url);
      serviceWorkerResponses.add(url.pathname);
    }
    if (data.method === 'Runtime.exceptionThrown') exceptions.push(data.params.exceptionDetails.text);
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  if (offline) await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
}

async function closeBrowser() {
  if (ws?.readyState === WebSocket.OPEN) {
    // Browser.close flushes the disposable profile before the full process restart.
    const exited = once(chrome, 'exit');
    await send('Browser.close').catch(() => {});
    await Promise.race([exited, delay(3000)]);
    ws.close();
  }
  await stop(chrome);
  chrome = undefined;
}

async function click(label) {
  assert(await evaluate(`(() => {const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!button||button.disabled)return false;button.click();return true;})()`), `Enabled button: ${label}`);
}

async function set(selector, value) {
  await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
}

async function choosePhoto() {
  await evaluate(`(async () => {const c=document.createElement('canvas');c.width=2000;c.height=1200;const ctx=c.getContext('2d');ctx.fillStyle='#fafafa';ctx.fillRect(0,0,2000,1200);ctx.fillStyle='#355b91';ctx.fillRect(600,200,800,800);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'synthetic-offline-shirt.png',{type:'image/png'}));const input=document.querySelector('input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until(`document.querySelector('.preview-image')?.naturalWidth===1600 && !document.querySelector('input[type=file]').disabled`);
}

async function readRecords() {
  // Read-only inspection of this disposable profile's production database.
  return evaluate(`new Promise((resolve,reject)=>{const open=indexedDB.open('wardrobe-ai-v1');open.onerror=()=>reject(new Error('Read open failed'));open.onsuccess=()=>{const db=open.result;const tx=db.transaction(['garments','photos'],'readonly');let garments,photos;tx.objectStore('garments').getAll().onsuccess=e=>{garments=e.target.result};tx.objectStore('photos').getAll().onsuccess=e=>{photos=e.target.result.map(p=>({id:p.id,mimeType:p.mimeType,width:p.width,height:p.height,blobBytes:p.blob.size}))};tx.oncomplete=()=>{db.close();resolve({garments,photos})};tx.onerror=()=>{db.close();reject(new Error('Read transaction failed'))}}})`);
}

async function checkCaches() {
  const paths = await evaluate(`(async()=>{const urls=[];for(const name of await caches.keys()){for(const request of await (await caches.open(name)).keys())urls.push(request.url)}return urls})()`);
  assert(paths.length >= 4, 'App cache contains HTML, JS, CSS and icon');
  for (const value of paths) {
    const url = new URL(value);
    assert.equal(url.origin, origin);
    assert(/^\/(?:index\.html|icon\.svg|manifest\.webmanifest|assets\/[^/]+\.(?:js|css))$/.test(url.pathname), 'Cache contains only packaged app assets');
  }
  assert(paths.some(value => new URL(value).pathname === '/index.html'));
  assert(paths.some(value => new URL(value).pathname.endsWith('.js')));
  assert(paths.some(value => new URL(value).pathname.endsWith('.css')));
  return paths.map(value => new URL(value).pathname).sort();
}

try {
  await readFile('dist/sw.js');
  assert(!await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), 'Separate test port is unused');
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
  let serverError;
  server.on('error', error => { serverError = error; });
  let ready = false;
  for (let n = 0; n < 100; n++) {
    if (serverError) throw serverError;
    assert(server.exitCode === null && server.signalCode === null, 'Owned production preview starts');
    if (await fetch(origin).then(response => response.ok, () => false)) { ready = true; break; }
    await delay(100);
  }
  assert(ready, 'Production preview is ready');
  await connectBrowser(false);
  await send('Page.navigate', { url: origin });
  await until(`document.body.textContent.includes('Saved for offline use') && !!document.querySelector('input[type=file]')`);
  await until(`!!navigator.serviceWorker.controller`);
  await choosePhoto();
  await set('.garment-form input[type=text]', 'Offline synthetic shirt');
  await set('.garment-form input[placeholder="e.g., navy, white"]', 'navy');
  await set('.garment-form .field:last-child select', 'LAUNDRY');
  await evaluate(`document.querySelector('.approval-checkbox input').click()`);
  await click('Save reviewed garment');
  await until(`document.querySelector('.garment-title-row h3')?.textContent==='Offline synthetic shirt' && document.querySelector('.garment-thumb')?.naturalWidth===1600`);
  const original = await readRecords();
  const cachedPaths = await checkCaches();
  checks.push('Warm production install and owner-approved manual garment save with real decoded 1600px photo');
  checks.push('CacheStorage contains packaged HTML/JS/CSS/icon/manifest only; no personal data or API responses');

  await closeBrowser();
  await stop(server);
  server = undefined;
  assert(!await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), 'Production server is stopped');
  await connectBrowser(true);
  await send('Page.navigate', { url: origin });
  await until(`document.body.textContent.includes('Network disconnected') && document.querySelector('.garment-thumb')?.naturalWidth===1600`);
  assert.deepEqual(await readRecords(), original, 'Full offline browser restart restores exact records and photo metadata');
  assert.equal(await evaluate('navigator.onLine'), false);
  assert(serviceWorkerResponses.has('/'), 'Offline navigation served by service worker');
  assert([...serviceWorkerResponses].some(path => path.endsWith('.js')), 'Offline JavaScript served by service worker');
  assert([...serviceWorkerResponses].some(path => path.endsWith('.css')), 'Offline CSS served by service worker');
  checks.push('Full Chrome process close/reopen with same isolated profile, server stopped, CDP offline and HTTP cache disabled restores actual app and photo');

  await set('.garment-actions select', 'AVAILABLE');
  await until(`!!document.querySelector('.badge-available')`);
  await click('Edit tags');
  await set('.garment-form input[type=text]', 'Offline edited shirt');
  await set('.garment-form input[placeholder="e.g., navy, white"]', 'blue, white');
  await evaluate(`document.querySelector('.approval-checkbox input').click()`);
  await click('Save changes');
  await until(`document.querySelector('.garment-title-row h3')?.textContent==='Offline edited shirt' && !document.querySelector('.garment-form')`);
  const edited = await readRecords();
  assert.equal(edited.garments[0].availability, 'AVAILABLE');
  assert.equal(edited.garments[0].revision, original.garments[0].revision + 2);
  assert.deepEqual(edited.garments[0].tags.colors, ['blue', 'white']);
  assert.deepEqual(edited.photos, original.photos);
  await send('Page.reload');
  await until(`document.querySelector('.garment-title-row h3')?.textContent==='Offline edited shirt' && document.querySelector('.garment-thumb')?.naturalWidth===1600`);
  assert.deepEqual(await readRecords(), edited);
  checks.push('Disconnected availability/tag edits commit revisions and survive reload without changing the stored photo');

  await choosePhoto();
  assert(await evaluate(`document.body.textContent.includes('You can review and save manually while disconnected')`));
  assert(await evaluate(`document.querySelector('.photo-consent input').disabled && [...document.querySelectorAll('button')].find(b=>b.textContent==='Send this photo for AI tag hints').disabled`));
  await set('.garment-form input[type=text]', 'Added while disconnected');
  await set('.garment-form .field:last-child select', 'UNAVAILABLE');
  await evaluate(`document.querySelector('.approval-checkbox input').click()`);
  await click('Save reviewed garment');
  await until(`document.querySelectorAll('.garment-card').length===2 && [...document.querySelectorAll('.garment-thumb')].every(image=>image.naturalWidth===1600)`);
  checks.push('Disconnected photo preparation and a second manual save work; cloud consent/send controls are disabled with a useful explanation');
  assert.equal(await evaluate(`fetch('/api/offline-probe').then(()=>false,()=>true)`), true, 'API paths do not receive cached app HTML');
  assert.deepEqual(await checkCaches(), cachedPaths, 'Local writes add nothing to service-worker caches');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await mkdir('.local/offline-browser', { recursive: true });
  const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile('.local/offline-browser/offline.png', Buffer.from(screenshot.data, 'base64'));
  checks.push('Disconnected 390px layout has no horizontal overflow');

  await closeBrowser();
  await connectBrowser(true);
  await send('Page.navigate', { url: origin });
  await until(`document.querySelectorAll('.garment-card').length===2 && [...document.querySelectorAll('.garment-thumb')].every(image=>image.naturalWidth===1600)`);
  const afterSecondRestart = await readRecords();
  assert.equal(afterSecondRestart.garments.length, 2);
  assert(afterSecondRestart.garments.some(garment => garment.label === 'Added while disconnected' && garment.availability === 'UNAVAILABLE'));
  assert.deepEqual(afterSecondRestart.garments.find(garment => garment.id === edited.garments[0].id), edited.garments[0]);
  checks.push('A second full offline process restart restores offline edits and the garment added while disconnected');
  await click('Delete all local data');
  await click('Confirm delete all local data');
  await until(`document.body.textContent.includes('All local garments, photos') && !document.querySelector('.garment-card')`);
  assert.deepEqual(await readRecords(), { garments: [], photos: [] });
  assert.deepEqual(await checkCaches(), cachedPaths, 'Delete-all removes personal records and keeps only app files cached');
  checks.push('Delete-all works disconnected and clears records/photos while retaining only the app shell');
  assert.equal(external.size, 0, 'No external page requests attempted');
  assert.deepEqual(exceptions, [], 'No uncaught browser exceptions');
  const evidence = {
    scope: 'Actual production app; synthetic owner-approved manual garments; real service worker, IndexedDB and image decoder. No AI inference or user data.',
    origin, checks, cachedPaths, serviceWorkerResponsePaths: [...serviceWorkerResponses].sort(),
    externalRequestHosts: [...external], uncaughtExceptions: exceptions,
    limitations: [
      headed ? 'Regular headed desktop Chrome (automated CDP profile)' : 'Headless desktop Chrome only',
      'Not physical device or installed PWA acceptance',
      'No on-device or cloud AI inference',
      'No deployment',
    ],
  };
  await writeFile('.local/offline-browser/evidence.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await closeBrowser();
  await stop(server);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
