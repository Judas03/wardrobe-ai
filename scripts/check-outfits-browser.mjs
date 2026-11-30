// Actual OutfitPanel + service + IndexedDB, controlled model transport. No live AI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
assert(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname));
const profile = await mkdtemp(join(tmpdir(), 'outfit-regression-'));
const chrome = spawn(process.env.WARDROBE_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore' });
let launchError; chrome.on('error', error => { launchError = error; });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws; let id = 0;
const calls = new Map(); const external = new Set(); const exceptions = []; const checks = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const next = ++id;
    const timer = setTimeout(() => { calls.delete(next); reject(new Error('CDP timeout: ' + method)); }, 15_000);
    calls.set(next, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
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
  assert(await evaluate(`(() => {const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!button||button.disabled)return false;button.click();return true;})()`), `Enabled button: ${label}`);
}
async function occasion(value) {
  await evaluate(`(() => {const el=document.querySelector('[name=occasion]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
async function resolve(index, output, source = 'on_device') {
  await evaluate(`outfitQA.pending[${index}].resolve({response:{inferenceSource:${JSON.stringify(source)},text:()=>${JSON.stringify(JSON.stringify(output))}}})`);
}
async function generate(count) {
  await click('Suggest outfits on this device');
  await until(`outfitQA.pending.length===${count}`);
}
try {
  let port;
  for (let n = 0; n < 100; n++) {
    if (launchError) throw launchError;
    assert(chrome.exitCode === null && chrome.signalCode === null, 'Chrome remains running');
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
      if (call) data.error ? call.reject(new Error(data.error.message)) : call.resolve(data.result);
    }
    if (data.method === 'Fetch.requestPaused') {
      const url = new URL(data.params.request.url);
      if (/^https?:$/.test(url.protocol) && url.origin !== origin) {
        external.add(url.hostname); void send('Fetch.failRequest', { requestId: data.params.requestId, errorReason: 'BlockedByClient' });
      } else void send('Fetch.continueRequest', { requestId: data.params.requestId });
    }
    if (data.method === 'Runtime.exceptionThrown') exceptions.push(data.params.exceptionDetails.text);
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: origin });
  await until(`!!document.querySelector('.stylist-app') && !!document.querySelector('input[type=file]')`);
  assert(!await evaluate(`document.body.textContent.includes('Verified on this device')`));
  assert.equal(external.size, 0);
  checks.push('Actual app mounts outfit panel lazily without model preparation or external page requests');

  await send('Page.navigate', { url: origin + '/tests/browser/outfit-harness.html' });
  await until(`!!window.outfitQA && !!document.querySelector('[name=occasion]')`);
  await occasion('Synthetic dinner');
  assert(await evaluate(`document.querySelector('.outfit-form button').disabled`));
  await click('Prepare browser model');
  await until(`document.body.textContent.includes('Model prepared for this page')`);
  assert(!await evaluate(`document.body.textContent.includes('Verified on this device')`));
  checks.push('Preparation gates generation and does not claim inference has occurred');
  const garments = await evaluate('(await outfitQA.repository.listGarments()).value');
  const output = { kind: 'OUTFITS', outfits: [{ garmentIds: garments.map(item => item.id), reason: 'Controlled synthetic outfit reason.' }] };
  await generate(1); await resolve(0, output);
  await until(`document.querySelectorAll('.outfit-suggestion').length===1`);
  assert(await evaluate(`document.body.textContent.includes('SDK source: on_device') && document.body.textContent.includes('Synthetic blue shirt') && document.body.textContent.includes('Synthetic dark trousers')`));
  assert.deepEqual(await evaluate('(await outfitQA.repository.listGarments()).value'), garments);
  assert.equal((await evaluate('(await outfitQA.repository.listWearHistory()).value')).length, 0);
  checks.push('Controlled verified suggestions show exact stored labels and leave all availability/history unchanged');

  await generate(2); await click('Cancel outfit request'); await resolve(1, output);
  await delay(100); assert.equal(await evaluate(`document.querySelectorAll('.outfit-suggestion').length`), 0);
  assert(await evaluate('outfitQA.pending[1].signal.aborted'));
  await generate(3); await occasion('Synthetic casual lunch'); await resolve(2, output);
  await delay(100); assert.equal(await evaluate(`document.querySelectorAll('.outfit-suggestion').length`), 0);
  checks.push('Cancel and request edits discard late transport callbacks');

  await generate(4); await evaluate('outfitQA.invalidate()'); await resolve(3, output);
  await delay(100); assert.equal(await evaluate(`document.querySelectorAll('.outfit-suggestion').length`), 0);
  await generate(5);
  await evaluate(`outfitQA.repository.setAvailability({id:${JSON.stringify(garments[0].id)},expectedRevision:1,availability:'LAUNDRY'})`);
  await resolve(4, output);
  await until(`document.body.textContent.includes('Your wardrobe changed')`);
  checks.push('Committed wardrobe notifications cancel pending work; a silent concurrent storage change rejects stale output');
  const changed = await evaluate('(await outfitQA.repository.listGarments()).value[0]');
  await evaluate(`outfitQA.repository.setAvailability({id:${JSON.stringify(changed.id)},expectedRevision:${changed.revision},availability:'AVAILABLE'})`);
  await generate(6); await resolve(5, output, 'in_cloud');
  await until(`document.body.textContent.includes('did not verify on-device inference')`);
  assert(!await evaluate(`document.body.textContent.includes('Verified on this device')`));
  checks.push('Cloud or missing source cannot be presented as local inference');

  await generate(7); await resolve(6, { kind: 'CLARIFICATION', question: 'Controlled question: is dinner casual?' });
  await until(`document.body.textContent.includes('Controlled question: is dinner casual?')`);
  await evaluate('outfitQA.invalidate()');
  await until(`!document.querySelector('.outfit-results')`);
  await evaluate('outfitQA.failRead(true)');
  await click('Suggest outfits on this device');
  await until(`document.body.textContent.includes('Could not read the local wardrobe')`);
  assert.equal(await evaluate('outfitQA.pending.length'), 7);
  await evaluate('outfitQA.failRead(false)');
  checks.push('Clarifications use the same source checks; storage failure stops before inference');

  await generate(8); await resolve(7, output);
  await until(`!!document.querySelector('.outfit-suggestion')`);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await mkdir('.local/outfit-browser', { recursive: true });
  const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile('.local/outfit-browser/mobile.png', Buffer.from(screenshot.data, 'base64'));
  checks.push('390px viewport has no horizontal overflow; screenshot saved for visual inspection');
  await generate(9); await click('Cancel outfit request'); await generate(10); await resolve(8, output);
  await delay(100);
  assert(await evaluate(`document.querySelector('.outfit-form button').textContent==='Choosing outfits…'`));
  await resolve(9, output); await until(`!!document.querySelector('.outfit-suggestion')`);
  checks.push('An old completion cannot clear the busy state or replace a newer request');
  await generate(11); await evaluate('outfitQA.repository.deleteAllLocalData()'); await evaluate('outfitQA.invalidate()'); await resolve(10, output);
  await delay(100); assert(!await evaluate(`document.querySelector('.outfit-results')`));
  await evaluate('outfitQA.unmount()');
  assert.equal(external.size, 0); assert.deepEqual(exceptions, []);
  checks.push('Delete-all clears pending/results; no external page requests or uncaught exceptions');
  await writeFile('.local/outfit-browser/evidence.json', JSON.stringify({ checkedAt: new Date().toISOString(), kind: 'CONTROLLED_TRANSPORT_NOT_LIVE_AI', checks }, null, 2));
  for (const check of checks) console.log('PASS: ' + check);
} finally {
  if (ws?.readyState === WebSocket.OPEN) { await send('Browser.close').catch(() => {}); ws.close(); }
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const exited = once(chrome, 'exit'); chrome.kill('SIGTERM'); await Promise.race([exited, delay(3000)]);
  }
  if (chrome.exitCode === null && chrome.signalCode === null) chrome.kill('SIGKILL');
  await rm(profile, { recursive: true, force: true });
}
