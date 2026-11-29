// Desktop browser regression: real decoding/IndexedDB, controlled AI. No cloud sends.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveChromeExecutable } from './chrome-path.mjs';

const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
assert(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a local preview');
const profile = await mkdtemp(join(tmpdir(), 'wardrobe-regression-'));
const chrome = spawn(resolveChromeExecutable(), [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });
let launchError;
chrome.on('error', error => { launchError = error; });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
let id = 0;
const calls = new Map();
const external = new Set();
const exceptions = [];
const checks = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const next = ++id; calls.set(next, { resolve, reject });
    ws.send(JSON.stringify({ id: next, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error('Browser expression failed: ' + result.exceptionDetails.text);
  return result.result.value;
}
async function until(expression) {
  for (let n = 0; n < 160; n++) { if (await evaluate(expression)) return; await delay(50); }
  throw new Error('Timed out: ' + expression);
}
async function click(label) {
  assert(await evaluate(`(() => {const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b||b.disabled)return false;b.click();return true;})()`), `Enabled button: ${label}`);
}
async function set(selector, value) {
  await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
}
async function choosePhoto(color = '#355b91') {
  await evaluate(`(async () => {const c=document.createElement('canvas');c.width=2000;c.height=1200;const ctx=c.getContext('2d');ctx.fillStyle='#fafafa';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle=${JSON.stringify(color)};ctx.beginPath();for(const [x,y] of [[700,200],[500,300],[300,600],[500,750],[650,550],[650,1050],[1350,1050],[1350,550],[1500,750],[1700,600],[1500,300],[1300,200],[1200,300],[800,300]])ctx.lineTo(x,y);ctx.closePath();ctx.fill();const b=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([b],'synthetic-shirt.png',{type:'image/png'}));const el=document.querySelector('input[type=file]');el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until(`!!document.querySelector('.preview-image') && !document.querySelector('input[type=file]').disabled`);
}
async function consentAndSend() {
  assert(await evaluate(`!document.querySelector('.photo-consent input').checked`), 'Fresh consent required');
  await evaluate(`document.querySelector('.photo-consent input').click()`);
  await click('Send this photo for AI tag hints');
}
const review = marker => ({ ok: true, value: { kind: 'REVIEW', hints: {
  category: 'TOP', colors: [marker], pattern: 'solid', styles: ['casual'], occasionHints: ['weekend'],
}, inferenceSource: 'in_cloud' } });
const resolve = (index, value) => evaluate(`wardrobeQA.pending[${index}].resolve(${JSON.stringify(value)})`);
async function approval() { await evaluate(`document.querySelector('.approval-checkbox input').click()`); }
async function draft() { return evaluate(`Object.fromEntries([...document.querySelectorAll('.garment-form input[type=text]')].map((el,i)=>[i,el.value]))`); }
try {
  let port;
  for (let n = 0; n < 100; n++) {
    if (launchError) throw launchError;
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(100); }
  }
  assert(port, 'Chrome debugging port ready');
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.id) {
      const call = calls.get(data.id); calls.delete(data.id);
      data.error ? call.reject(new Error(data.error.message)) : call.resolve(data.result);
    }
    if (data.method === 'Fetch.requestPaused') {
      const url = new URL(data.params.request.url);
      if (/^https?:$/.test(url.protocol) && url.origin !== origin) {
        external.add(url.hostname);
        void send('Fetch.failRequest', { requestId: data.params.requestId, errorReason: 'BlockedByClient' });
      } else void send('Fetch.continueRequest', { requestId: data.params.requestId });
    }
    if (data.method === 'Runtime.exceptionThrown') exceptions.push(data.params.exceptionDetails.text);
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: origin });
  await until(`document.body.textContent.includes('Local wardrobe ready') && !!document.querySelector('input[type=file]')`);
  await choosePhoto();
  assert(await evaluate(`document.querySelector('.photo-consent input') && !document.querySelector('.photo-consent input').checked`));
  assert(await evaluate(`document.querySelector('.preview-image').naturalWidth===1600`));
  assert(await evaluate(`document.body.textContent.includes('ONLY_IN_CLOUD') && document.body.textContent.includes('maxOutputTokens') && document.body.textContent.includes('Analyze the single visible garment')`));
  assert.equal(external.size, 0);
  checks.push('Actual product mounts real service/repository; local selection/preview/disclosure sends no external request');
  await send('Page.navigate', { url: origin + '/tests/browser/wardrobe-harness.html' });
  await until(`!!window.wardrobeQA && !document.body.textContent.includes('Loading local wardrobe') && !!document.querySelector('input[type=file]')`);
  await choosePhoto();
  assert.equal(await evaluate('wardrobeQA.pending.length'), 0);
  assert.equal(await evaluate(`document.querySelectorAll('.garment-form select')[1].value`), '');
  // Approval clearing after edits in create mode.
  await set('.garment-form input[type=text]', 'Approval draft');
  await set('.garment-form .field:last-child select', 'AVAILABLE');
  for (const [label, action] of [
    ['label', () => set('.garment-form input[type=text]', 'Approval draft edited')],
    ['category', () => set('.garment-form select', 'LAYER')],
    ['colors', () => set('.garment-form input[placeholder="e.g., navy, white"]', 'blue')],
    ['pattern', () => set('.garment-form input[placeholder="e.g., solid, striped (leave blank if unknown)"]', 'solid')],
    ['styles', () => set('.garment-form input[placeholder="e.g., casual, smart-casual"]', 'casual')],
    ['occasionHints', () => set('.garment-form input[placeholder="e.g., office, weekend"]', 'office')],
    ['availability', () => set('.garment-form .field:last-child select', 'LAUNDRY')],
  ]) {
    await approval();
    assert(await evaluate(`document.querySelector('.approval-checkbox input').checked`), `Approval checked before ${label} edit`);
    assert(!await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Save reviewed garment').disabled`), `Save enabled before ${label} edit`);
    await action();
    assert(!await evaluate(`document.querySelector('.approval-checkbox input').checked`), `Approval cleared after ${label} edit`);
    assert(await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Save reviewed garment').disabled`), `Save disabled after ${label} edit`);
  }
  checks.push('Create-mode owner approval clears and disables Save on every field edit');

  // Check approval clearing + save prevention while analysis is in flight.
  await approval();
  assert(await evaluate(`document.querySelector('.approval-checkbox input').checked`));
  await consentAndSend();
  await until('wardrobeQA.pending.length===1');
  assert(await evaluate(`!document.querySelector('.photo-consent input').checked`));
  assert(await evaluate(`!document.querySelector('.approval-checkbox input').checked`), 'Approval cleared when analysis starts');
  assert(await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Save reviewed garment').disabled`), 'Save button disabled during analysis');
  assert(await evaluate(`[...document.querySelectorAll('.garment-form input, .garment-form select')].every(el=>el.disabled)`), 'Form controls disabled during analysis');
  await evaluate(`document.querySelector('.garment-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`);
  await delay(50);
  assert.equal(await evaluate(`(await wardrobeQA.repository.listGarments()).value.length`), 0);
  assert.equal(await evaluate('wardrobeQA.changes()'), 0);
  checks.push('Saving and editing are prevented while AI analysis is in flight');

  await choosePhoto('#96713b');
  assert(await evaluate('wardrobeQA.pending[0].input.signal.aborted'));
  await consentAndSend();
  await until('wardrobeQA.pending.length===2');
  await resolve(0, review('STALE_REPLACED'));
  await delay(100);
  assert(await evaluate(`document.body.textContent.includes('Analyzing photo...')`), 'Old completion must not clear newer busy state');
  assert(!Object.values(await draft()).includes('STALE_REPLACED'));
  await click('Cancel analysis');
  assert(await evaluate('wardrobeQA.pending[1].input.signal.aborted'));
  await resolve(1, review('STALE_CANCELLED'));
  await delay(100);
  assert(!Object.values(await draft()).includes('STALE_CANCELLED'));
  assert(await evaluate(`!document.querySelector('.photo-consent input').checked`));
  assert(await evaluate(`!document.querySelector('.approval-checkbox input').checked`), 'Approval remains cleared after cancelled analysis');
  checks.push('Replacement/cancellation reject late callbacks, preserve newer request state and keep consent/approval cleared');
  await consentAndSend();
  await until('wardrobeQA.pending.length===3');
  await resolve(2, { ok: true, value: { kind: 'CLEARER_PHOTO', message: 'MOCK: use a clearer single garment', inferenceSource: 'in_cloud' } });
  await until(`document.body.textContent.includes('MOCK: use a clearer single garment')`);
  assert.equal(await evaluate(`(await wardrobeQA.repository.listGarments()).value.length`), 0);
  await consentAndSend();
  await until('wardrobeQA.pending.length===4');
  await resolve(3, { ok: false, error: { code: 'INFERENCE_FAILED' } });
  await until(`document.body.textContent.includes('may already have reached Google')`);
  assert(await evaluate(`!document.querySelector('.approval-checkbox input').checked`), 'Approval remains cleared after failed analysis');
  await consentAndSend();
  await until('wardrobeQA.pending.length===5');
  await evaluate('wardrobeQA.pending[4].reject()');
  await until(`document.body.textContent.includes('may already have reached Google')`);
  assert(await evaluate(`!document.querySelector('.approval-checkbox input').checked`), 'Approval remains cleared after rejected analysis');
  checks.push('Clearer-photo, failed, and rejected requests remain unsaved, acknowledge possible transmission, and keep approval cleared');
  await consentAndSend();
  await until('wardrobeQA.pending.length===6');
  await resolve(5, review('navy'));
  await until(`document.querySelectorAll('.garment-form input[type=text]')[1].value==='navy'`);
  assert(!await evaluate(`document.querySelector('.approval-checkbox input').checked`));
  await set('.garment-form input[type=text]', 'Synthetic reviewed shirt');
  await set('.garment-form input[placeholder="e.g., navy, white"]', 'blue, white');
  await set('.garment-form input[placeholder="e.g., solid, striped (leave blank if unknown)"]', 'striped');
  await set('.garment-form input[placeholder="e.g., casual, smart-casual"]', 'smart casual');
  await set('.garment-form input[placeholder="e.g., office, weekend"]', 'office');
  await approval();
  assert(await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Save reviewed garment').disabled`));
  await set('.garment-form .field:last-child select', 'LAUNDRY');
  assert(!await evaluate(`document.querySelector('.approval-checkbox input').checked`));
  await approval();
  await evaluate('wardrobeQA.failSave(true)');
  await click('Save reviewed garment');
  await until(`document.body.textContent.includes('Browser storage quota was exceeded')`);
  assert.equal(await evaluate(`(await wardrobeQA.repository.listGarments()).value.length`), 0);
  assert.equal(await evaluate('wardrobeQA.changes()'), 0);
  assert(!await evaluate(`document.body.textContent.includes('Saved "')`));
  await evaluate('wardrobeQA.failSave(false)');
  await click('Save reviewed garment');
  await until(`document.querySelector('.garment-title-row h3')?.textContent==='Synthetic reviewed shirt' && document.querySelector('.garment-thumb')?.naturalWidth===1600`);
  assert.equal(await evaluate('wardrobeQA.changes()'), 1);
  const saved = await evaluate('(await wardrobeQA.repository.listGarments()).value[0]');
  assert.equal(saved.tagOrigin, 'AI_ASSISTED_REVIEW');
  assert.equal(saved.availability, 'LAUNDRY');
  assert.deepEqual(saved.tags, { category: 'TOP', colors: ['blue', 'white'], pattern: 'striped', styles: ['smart casual'], occasionHints: ['office'] });
  await send('Page.reload');
  await until(`document.querySelector('.garment-title-row h3')?.textContent==='Synthetic reviewed shirt' && document.querySelector('.garment-thumb')?.naturalWidth===1600`);
  assert.deepEqual(await evaluate('(await wardrobeQA.repository.listGarments()).value[0]'), saved);
  checks.push('Controlled analyze → edit all tags → explicit availability/approval → committed IndexedDB save → reload restores exact record and decoded photo');
  checks.push('Quota failure leaves no record or success notification; committed save calls onWardrobeChanged');
  // Two committed mutations can reread concurrently; an older snapshot must not win.
  await evaluate('wardrobeQA.deferReads(true)');
  await set('.garment-actions select', 'AVAILABLE');
  await until('wardrobeQA.deferredReads.length===1');
  await choosePhoto();
  await set('.garment-form input[type=text]', 'Concurrent second shirt');
  await set('.garment-form .field:last-child select', 'UNAVAILABLE');
  await approval();
  await click('Save reviewed garment');
  await until('wardrobeQA.deferredReads.length===2');
  await evaluate('wardrobeQA.deferReads(false)');
  await evaluate('wardrobeQA.deferredReads[1](await wardrobeQA.repository.listGarments())');
  await until(`document.querySelectorAll('.garment-card').length===2 && !!document.querySelector('.garment-thumb')?.naturalWidth`);
  await evaluate(`wardrobeQA.deferredReads[0]({ok:true,value:[${JSON.stringify(saved)}]})`);
  await delay(100);
  assert.equal(await evaluate(`document.querySelectorAll('.garment-card').length`), 2);
  assert(await evaluate(`document.querySelector('.badge-available')?.textContent.trim()==='Available'`));
  checks.push('Older overlapping repository reread cannot overwrite a newer committed wardrobe snapshot');
  // Edit-mode approval clearing after edits.
  await click('Edit tags');
  await approval();
  assert(await evaluate(`document.querySelector('.approval-checkbox input').checked`));
  assert(!await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Save changes').disabled`));
  await set('.garment-form input[type=text]', 'Temp edited label');
  assert(!await evaluate(`document.querySelector('.approval-checkbox input').checked`), 'Edit-mode approval cleared on label edit');
  assert(await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Save changes').disabled`));
  await click('Cancel');
  checks.push('Edit-mode owner approval clears when tags/label are modified');
  // Overlapping photo thumbnail reads across remount + status mutation.
  await evaluate('wardrobeQA.unmount()');
  await until(`!document.querySelector('input[type=file]')`);
  await evaluate('wardrobeQA.deferPhotoReads(true)');
  await evaluate('wardrobeQA.mount()');
  await until(`document.querySelectorAll('.garment-card').length===2 && wardrobeQA.deferredPhotoReads.length===1`);
  await evaluate('wardrobeQA.deferPhotoReads(false)');
  await set('.garment-actions select', 'LAUNDRY');
  await until(`document.querySelectorAll('.garment-thumb').length===2 && [...document.querySelectorAll('.garment-thumb')].every(img=>img.naturalWidth===1600)`);
  await evaluate(`wardrobeQA.deferredPhotoReads[0]({ ok: false, error: { code: 'NOT_FOUND' } })`);
  await delay(100);
  assert(await evaluate(`[...document.querySelectorAll('.garment-thumb')].every(img=>img.naturalWidth===1600)`), 'Stale photo read must not overwrite newer thumbnails');
  checks.push('Overlapping photo repository reread cannot corrupt newer committed thumbnails');
  await choosePhoto();
  await consentAndSend();
  await until('wardrobeQA.pending.length===1');
  await click('Cancel');
  await choosePhoto('#558844');
  await resolve(0, review('STALE_CLEARED'));
  await delay(100);
  assert(!Object.values(await draft()).includes('STALE_CLEARED'));
  await consentAndSend();
  await until('wardrobeQA.pending.length===2');
  await evaluate('wardrobeQA.unmount()');
  await until(`!document.querySelector('input[type=file]')`);
  assert(await evaluate('wardrobeQA.pending[1].input.signal.aborted'));
  await resolve(1, review('STALE_UNMOUNTED'));
  await evaluate('wardrobeQA.mount()');
  await until(`!!document.querySelector('input[type=file]')`);
  assert(!await evaluate(`!!document.querySelector('.preview-image')`));
  checks.push('Clearing and unmount abort/invalidate requests without restoring discarded drafts');
  await evaluate('wardrobeQA.unmount()');
  await until(`!document.querySelector('input[type=file]')`);
  await evaluate('wardrobeQA.failList(true)');
  await evaluate('wardrobeQA.mount()');
  await until(`document.body.textContent.includes('Local browser storage (IndexedDB) is unavailable')`);
  await evaluate('wardrobeQA.unmount()');
  await until(`!document.querySelector('input[type=file]')`);
  await evaluate('wardrobeQA.failList(false)');
  await evaluate('wardrobeQA.mount()');
  await until(`document.querySelectorAll('.garment-card').length===2`);
  checks.push('Failed repository read is surfaced as a storage error');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await choosePhoto();
  assert(await evaluate(`document.documentElement.scrollWidth<=innerWidth`));
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await mkdir('.local/wardrobe-browser', { recursive: true });
  await writeFile('.local/wardrobe-browser/mobile.png', Buffer.from(shot.data, 'base64'));
  checks.push('390px mobile viewport has no horizontal overflow');
  await consentAndSend();
  await until('wardrobeQA.pending.length===3');
  await click('Delete all local data');
  await click('Confirm delete all local data');
  await until(`document.body.textContent.includes('All local garments, photos') && !document.querySelector('.preview-image')`);
  assert(await evaluate('wardrobeQA.pending[2].input.signal.aborted'));
  await resolve(2, review('STALE_ERASED'));
  await delay(100);
  assert.equal(await evaluate(`(await wardrobeQA.repository.listGarments()).value.length`), 0);
  assert(!await evaluate(`!!document.querySelector('.preview-image')`));
  checks.push('Delete-all aborts pending analysis and late completion cannot restore erased data or draft');
  assert.equal(external.size, 0, 'No external requests attempted');
  assert.deepEqual(exceptions, [], 'No uncaught browser exceptions');
  const evidence = { scope: 'Actual product smoke + real WardrobeScreen/preparePhoto/IndexedDB; synthetic image and controlled MOCK AI callbacks. No live inference or offline restart.', checks, externalRequestHosts: [...external], uncaughtExceptions: exceptions };
  await writeFile('.local/wardrobe-browser/evidence.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  if (ws?.readyState === WebSocket.OPEN) {
    await send('Page.navigate', { url: 'about:blank' }).catch(() => {});
    ws.close();
  }
  chrome.kill();
  await delay(300);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
