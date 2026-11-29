// Two-tab service-worker update-waiting lifecycle verification in desktop Chrome.
// Owns a separate local static server and disposable Chrome profile. Never sends photos to AI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { resolveChromeExecutable } from './chrome-path.mjs';

const headed = process.env.WARDROBE_HEADED === '1';
const port = Number(process.env.WARDROBE_UPDATE_PORT ?? 5189);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173 && port !== 5188,
  'Use a separate update test port',
);
const origin = `http://127.0.0.1:${port}`;
const workDir = await mkdtemp(join(tmpdir(), 'wardrobe-update-'));
const profile = join(workDir, 'profile');
const v1Dir = join(workDir, 'v1');
const v2Dir = join(workDir, 'v2');
await mkdir(profile, { recursive: true });

const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

let activeDir = v1Dir;
let server;
let chrome;
let debuggingPort;
const external = new Set();
const exceptions = [];
const checks = [];

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  let timer;
  try {
    await Promise.race([
      exited,
      new Promise(resolveTimer => {
        timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolveTimer();
        }, 3000);
      }),
    ]);
    if (child.exitCode === null && child.signalCode === null) await exited;
  } finally {
    clearTimeout(timer);
  }
}

function createCdpClient(webSocketUrl) {
  const ws = new WebSocket(webSocketUrl);
  let nextId = 0;
  const calls = new Map();

  const ready = new Promise((resolveReady, rejectReady) => {
    ws.onopen = resolveReady;
    ws.onerror = rejectReady;
  });

  function send(method, params = {}) {
    return new Promise((resolveCall, rejectCall) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        calls.delete(id);
        rejectCall(new Error(`CDP timeout: ${method}`));
      }, 15_000);
      calls.set(id, {
        resolve: value => {
          clearTimeout(timer);
          resolveCall(value);
        },
        reject: error => {
          clearTimeout(timer);
          rejectCall(error);
        },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  ws.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.id) {
      const call = calls.get(data.id);
      if (call) {
        calls.delete(data.id);
        data.error ? call.reject(new Error(data.error.message)) : call.resolve(data.result);
      }
    }
    if (data.method === 'Fetch.requestPaused') {
      const url = new URL(data.params.request.url);
      if (/^https?:$/.test(url.protocol) && url.origin !== origin) {
        external.add(url.hostname);
        void send('Fetch.failRequest', {
          requestId: data.params.requestId,
          errorReason: 'BlockedByClient',
        });
      } else {
        void send('Fetch.continueRequest', { requestId: data.params.requestId });
      }
    }
    if (data.method === 'Runtime.exceptionThrown') {
      exceptions.push(data.params.exceptionDetails.text);
    }
  };

  async function init() {
    await ready;
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  }

  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', {
      expression: `(async () => (${expression}))()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error('Browser assertion expression failed: ' + result.exceptionDetails.text);
    }
    return result.result.value;
  }

  async function until(expression) {
    for (let n = 0; n < 240; n++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error('Timed out: ' + expression);
  }

  return { ws, send, init, evaluate, until };
}

async function launchChrome() {
  await rm(join(profile, 'DevToolsActivePort'), { force: true });
  const args = [
    ...(headed ? [] : ['--headless=new']),
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    'about:blank',
  ];
  chrome = spawn(resolveChromeExecutable(), args, { stdio: 'ignore' });
  let launchError;
  chrome.on('error', error => {
    launchError = error;
  });

  debuggingPort = undefined;
  for (let n = 0; n < 100; n++) {
    if (launchError) throw launchError;
    assert(chrome.exitCode === null && chrome.signalCode === null, 'Chrome remains running');
    try {
      debuggingPort = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0].trim();
      if (debuggingPort) break;
    } catch {
      await delay(100);
    }
  }
  assert(debuggingPort, 'Isolated Chrome debugging port ready');
  const tabs = await (await fetch(`http://127.0.0.1:${debuggingPort}/json/list`)).json();
  const pageTab = tabs.find(tab => tab.type === 'page');
  assert(pageTab, 'Initial page tab exists');
  const client = createCdpClient(pageTab.webSocketDebuggerUrl);
  await client.init();
  return client;
}

async function closeChrome(clients) {
  const openClient = clients.find(c => c?.ws?.readyState === WebSocket.OPEN);
  if (openClient && chrome) {
    const exited = once(chrome, 'exit');
    await openClient.send('Browser.close').catch(() => {});
    await Promise.race([exited, delay(3000)]);
  }
  for (const client of clients) {
    if (client?.ws?.readyState === WebSocket.OPEN) {
      client.ws.close();
    }
  }
  await stopChild(chrome);
  chrome = undefined;
}

async function openServer() {
  server = createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', origin);
      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath === '/') relPath = '/index.html';
      const resolved = resolve(activeDir, `.${relPath}`);
      if (!resolved.startsWith(resolve(activeDir))) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      const body = await readFile(resolved);
      const ext = extname(resolved);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end('Not Found');
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', resolveListen);
  });
}

const clients = [];
try {
  await readFile('dist/sw.js');
  assert(
    !(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false)),
    'Separate update test port is unused',
  );

  await cp('dist', v1Dir, { recursive: true });
  await cp('dist', v2Dir, { recursive: true });

  const v1Html = await readFile(join(v2Dir, 'index.html'), 'utf8');
  assert(v1Html.includes('<div id="root"></div>'), 'dist/index.html contains #root');
  await writeFile(
    join(v2Dir, 'index.html'),
    v1Html.replace('<div id="root"></div>', '<div id="root" data-wardrobe-build="v2"></div>'),
  );

  const v1Sw = await readFile(join(v2Dir, 'sw.js'), 'utf8');
  const v2Sw = v1Sw.replace(
    /(\{url:"index\.html",revision:")([^"]+)("\})/,
    '$1v2-update-verification$3',
  );
  assert.notEqual(v2Sw, v1Sw, 'v2/sw.js has updated index.html precache revision');
  await writeFile(join(v2Dir, 'sw.js'), v2Sw);

  await openServer();

  // Tab 1: load v1, wait for offline readiness, and keep an unsaved review open.
  const tab1 = await launchChrome();
  clients.push(tab1);
  await tab1.send('Page.navigate', { url: origin });
  await tab1.until(
    `document.body.textContent.includes('Saved for offline use') && !!navigator.serviceWorker.controller`,
  );
  assert.equal(await tab1.evaluate(`document.getElementById('root')?.dataset.wardrobeBuild ?? 'v1'`), 'v1');

  await tab1.evaluate(`(async () => {
    const c = document.createElement('canvas');
    c.width = 2000; c.height = 1200;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, 2000, 1200);
    ctx.fillStyle = '#3b6e5c'; ctx.fillRect(500, 200, 1000, 800);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'unsaved-update-draft.png', { type: 'image/png' }));
    const input = document.querySelector('input[type=file]');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await tab1.until(`document.querySelector('.preview-image')?.naturalWidth === 1600`);
  await tab1.evaluate(`(() => {
    const setVal = (el, val) => {
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
      el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    };
    setVal(document.querySelector('.garment-form input[type=text]'), 'Unsaved Update Draft');
    setVal(document.querySelector('.garment-form input[placeholder="e.g., navy, white"]'), 'sage');
    setVal(document.querySelector('.garment-form .field:last-child select'), 'AVAILABLE');
  })()`);
  checks.push('Tab 1 loaded v1 with active service worker and kept an unsaved garment review open');

  // Switch server to v2 and open Tab 2.
  activeDir = v2Dir;
  const { targetId } = await tab1.send('Target.createTarget', { url: 'about:blank' });
  const tabsAfterOpen = await (await fetch(`http://127.0.0.1:${debuggingPort}/json/list`)).json();
  const tab2Target = tabsAfterOpen.find(t => t.id === targetId);
  assert(tab2Target, 'Tab 2 target created');
  const tab2 = createCdpClient(tab2Target.webSocketDebuggerUrl);
  clients.push(tab2);
  await tab2.init();
  await tab2.send('Page.navigate', { url: origin });

  await tab1.until(
    `document.body.textContent.includes('An app update is ready. Save your work, close all Wardrobe AI tabs, then reopen this address.')`,
  );
  await tab2.until(
    `document.body.textContent.includes('An app update is ready. Save your work, close all Wardrobe AI tabs, then reopen this address.')`,
  );

  // Confirm Tab 1 kept v1 active and did not discard the unsaved review.
  assert.equal(await tab1.evaluate(`document.getElementById('root')?.dataset.wardrobeBuild ?? 'v1'`), 'v1');
  assert.equal(await tab2.evaluate(`document.getElementById('root')?.dataset.wardrobeBuild ?? 'v1'`), 'v1');
  assert.equal(await tab1.evaluate(`document.querySelector('.preview-image')?.naturalWidth`), 1600);
  assert.equal(
    await tab1.evaluate(`document.querySelector('.garment-form input[type=text]')?.value`),
    'Unsaved Update Draft',
  );
  assert.equal(
    await tab1.evaluate(`document.querySelector('.garment-form input[placeholder="e.g., navy, white"]')?.value`),
    'sage',
  );
  assert.equal(
    await tab1.evaluate(`document.querySelector('.garment-form .field:last-child select')?.value`),
    'AVAILABLE',
  );
  checks.push('Opening Tab 2 against v2 triggered waiting update notice in both tabs without discarding Tab 1 unsaved draft');

  // Save the reviewed garment in Tab 1 before closing all tabs.
  await tab1.evaluate(`document.querySelector('.approval-checkbox input').click()`);
  await tab1.evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find(btn => btn.textContent.trim() === 'Save reviewed garment');
    b.click();
  })()`);
  await tab1.until(
    `document.querySelector('.garment-title-row h3')?.textContent === 'Unsaved Update Draft' && document.querySelector('.garment-thumb')?.naturalWidth === 1600`,
  );
  checks.push('Tab 1 saved the reviewed garment while v2 remained waiting');

  // Close all app tabs, then reopen on the same profile.
  await closeChrome(clients);
  clients.length = 0;

  const reopened = await launchChrome();
  clients.push(reopened);
  await reopened.send('Page.navigate', { url: origin });
  await reopened.until(
    `document.getElementById('root')?.dataset.wardrobeBuild === 'v2' && document.querySelector('.garment-title-row h3')?.textContent === 'Unsaved Update Draft' && document.querySelector('.garment-thumb')?.naturalWidth === 1600`,
  );
  assert.equal(
    await reopened.evaluate(`document.body.textContent.includes('An app update is ready')`),
    false,
  );
  assert.equal(
    await reopened.evaluate(`(async () => !(await navigator.serviceWorker.getRegistration())?.waiting)()`),
    true,
  );
  checks.push('Closing all tabs and reopening activated v2 cleanly with the saved garment and 1600px photo intact');

  // Clean up test garment.
  await reopened.evaluate(`(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Delete all local data').click())()`);
  await reopened.evaluate(`(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Confirm delete all local data').click())()`);
  await reopened.until(`document.body.textContent.includes('All local garments, photos')`);

  assert.equal(external.size, 0, 'No external requests attempted');
  assert.deepEqual(exceptions, [], 'No uncaught browser exceptions');

  await mkdir('.local/update-browser', { recursive: true });
  const evidence = {
    scope: 'Two-tab service-worker update-waiting lifecycle against live v1 -> v2 static builds in desktop Chrome.',
    origin,
    mode: headed ? 'headed' : 'headless',
    checks,
    externalRequestHosts: [...external],
    uncaughtExceptions: exceptions,
  };
  await writeFile('.local/update-browser/evidence.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await closeChrome(clients);
  if (server) {
    await new Promise(resolveClose => server.close(() => resolveClose()));
  }
  await rm(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
