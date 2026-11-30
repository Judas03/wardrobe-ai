import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function browserSession({ origin, blockExternal = true, allowedExternal = [], width = 1280, height = 900, profilePath }) {
  assert(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname));
  const profile = profilePath ?? await mkdtemp(join(tmpdir(), 'wardrobe-chat-'));
  if (profilePath) {
    assert(profile.startsWith(join(tmpdir(), 'wardrobe-chat-')), 'Only reopen an owned disposable test profile');
    assert.equal(await readFile(join(profile, 'qa-profile'), 'utf8'), 'synthetic-test-owned');
  } else await writeFile(join(profile, 'qa-profile'), 'synthetic-test-owned');
  await rm(join(profile, 'DevToolsActivePort'), { force: true });
  const chrome = spawn(process.env.WARDROBE_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: 'ignore' });
  let launchError; chrome.on('error', error => { launchError = error; });
  let ws; let nextId = 0;
  const calls = new Map(); const external = new Set(); const exceptions = []; const workerResponses = new Set();
  const send = (method, params = {}, timeoutMs = 20_000) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { calls.delete(id); reject(new Error('Browser timeout: ' + method)); }, timeoutMs);
    calls.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
  async function close({ keepProfile = false } = {}) {
    if (ws?.readyState === WebSocket.OPEN) {
      const exited = once(chrome, 'exit');
      await send('Browser.close').catch(() => {});
      // Let Chrome flush its local storage/profile before considering a signal.
      await Promise.race([exited, delay(3000)]); ws.close();
    }
    if (chrome.exitCode === null && chrome.signalCode === null) { const exited = once(chrome, 'exit'); chrome.kill('SIGTERM'); await Promise.race([exited, delay(3000)]); }
    if (chrome.exitCode === null && chrome.signalCode === null) { const exited = once(chrome, 'exit'); chrome.kill('SIGKILL'); await exited; }
    if (!keepProfile) await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
  try {
    let port;
    for (let n = 0; n < 300; n++) {
      if (launchError) throw launchError;
      assert(chrome.exitCode === null && chrome.signalCode === null, 'Disposable Chrome remains running');
      try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(100); }
    }
    assert(port, 'Disposable Chrome ready');
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => {
      const data = JSON.parse(event.data);
      if (data.id) { const call = calls.get(data.id); calls.delete(data.id); if (call) data.error ? call.reject(new Error(data.error.message)) : call.resolve(data.result); }
      if (data.method === 'Fetch.requestPaused') {
        const url = new URL(data.params.request.url);
        const navigationRace = error => { if (!/Invalid InterceptionId/.test(error.message)) exceptions.push('Request interception failed'); };
        if (/^https?:$/.test(url.protocol) && url.origin !== origin) { external.add(url.hostname); void send(allowedExternal.includes(url.hostname) ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId: data.params.requestId, ...(allowedExternal.includes(url.hostname) ? {} : { errorReason: 'BlockedByClient' }) }).catch(navigationRace); }
        else void send('Fetch.continueRequest', { requestId: data.params.requestId }).catch(navigationRace);
      }
      if (data.method === 'Network.requestWillBeSent') { const url = new URL(data.params.request.url); if (/^https?:$/.test(url.protocol) && url.origin !== origin) external.add(url.hostname); }
      if (data.method === 'Runtime.exceptionThrown') exceptions.push(data.params.exceptionDetails.text);
      if (data.method === 'Network.responseReceived' && data.params.response.fromServiceWorker) workerResponses.add(new URL(data.params.response.url).pathname);
    };
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
    if (blockExternal) await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    async function evaluate(expression, timeoutMs = 20_000) {
      const result = await send('Runtime.evaluate', { expression: `(async()=>(${expression}))()`, awaitPromise: true, returnByValue: true }, timeoutMs);
      if (result.exceptionDetails) throw new Error('Browser evaluation failed: ' + (result.exceptionDetails.exception?.description ?? result.exceptionDetails.text));
      return result.result.value;
    }
    async function until(expression, attempts = 200) {
      for (let n = 0; n < attempts; n++) {
        try { if (await evaluate(expression)) return; }
        catch (error) {
          // A reload can destroy the old JS context between Page.reload and
          // the first readiness poll. Retry only this expected navigation race.
          if (!/Inspected target navigated or closed|Execution context was destroyed|Cannot find context/.test(error.message)) throw error;
        }
        await delay(50);
      }
      throw new Error('Timed out: ' + expression);
    }
    async function reload() {
      const marker = crypto.randomUUID();
      await evaluate(`globalThis.__wardrobeQaReload=${JSON.stringify(marker)}`);
      await send('Page.reload');
      // Readiness in the old document must not satisfy the next assertion.
      await until(`globalThis.__wardrobeQaReload!==${JSON.stringify(marker)}&&document.readyState==='complete'`);
    }
    async function click(label, real = false) {
      const point = await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>(b.textContent.trim()===${JSON.stringify(label)}||b.getAttribute('aria-label')===${JSON.stringify(label)})&&b.checkVisibility()&&!b.disabled&&(!document.querySelector('dialog[open]')||b.closest('dialog[open]')));if(!b||b.disabled)return null;b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();${real ? 'return {x:r.x+r.width/2,y:r.y+r.height/2}' : 'b.click();return true'};})()`);
      assert(point, 'Enabled button: ' + label);
      if (real) { await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point }); }
    }
    async function set(selector, value) {
      await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing field');const p=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
    }
    async function screenshot(path) { await mkdir(dirname(path), { recursive: true }); const shot = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(path, Buffer.from(shot.data, 'base64')); }
    return { send, evaluate, until, reload, click, set, screenshot, external, exceptions, workerResponses, profile, close };
  } catch (error) { await close(); throw error; }
}
