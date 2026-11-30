import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';

const manifest = JSON.parse(await readFile(new URL('../public/demo-wardrobe/manifest.json', import.meta.url), 'utf8'));
const count = manifest.items.length;
const production = process.argv.includes('--production');
const origin = process.env.WARDROBE_DEMO_ORIGIN ?? (production ? 'http://127.0.0.1:5286' : 'http://127.0.0.1:5173');
const b = await browserSession({ origin });
try {
  await b.send('Page.navigate', { url: production ? origin : `${origin}/tests/browser/chat-harness.html` });
  if (production) {
    await b.until(`!!document.querySelector('.welcome-guide[open]')`);
    await b.click('Skip intro');
    await b.until(`!!navigator.serviceWorker.controller && document.querySelector('.offline-status')?.textContent.includes('Saved for offline use')`, 600);
    await b.send('Network.setCacheDisabled', { cacheDisabled: true });
    await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await b.reload();
    await b.until(`document.querySelector('.nav-count')?.textContent==='0'`);
  } else {
    await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent==='2'`);
    await b.click('Settings'); await b.click('Delete all my data'); await b.click('Delete everything');
    await b.until(`document.querySelector('.nav-count')?.textContent==='0' && !document.querySelector('.stylist-settings[open]')`);
  }
  await b.click('Wardrobe');
  await b.click(`Load ${count} demo pieces`, true);
  await b.until(`document.querySelector('.nav-count')?.textContent==='${count}'`, 600);
  await b.until(`document.querySelectorAll('.closet-tile img').length===${count} && [...document.querySelectorAll('.closet-tile img')].every(img => img.complete && img.naturalWidth > 0)`, 600);
  assert.deepEqual(await b.evaluate(`[...document.querySelectorAll('.closet-name')].map(el=>el.title).sort()`), manifest.items.map(p=>p.label).sort());
  if (!production) {
    const saved = await b.evaluate(`(async()=>{ const garments = (await chatQA.repository.listGarments()).value; return await Promise.all(garments.map(async g => { const p=(await chatQA.repository.getPhoto(g.photoId)).value; return {mime:p.mimeType, size:p.blob.size, width:p.width}; })); })()`);
    assert(saved.every(p => p.mime === 'image/jpeg' && p.size > 1000 && p.width >= 450));
  }
  await b.click('Add demo pieces', true);
  await b.until(`document.querySelector('.nav-count')?.textContent==='${count}' && ![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Add demo pieces')?.disabled`, 600);
  await b.reload();
  await b.until(`document.querySelector('.nav-count')?.textContent==='${count}'`);
  await b.click('Wardrobe');
  await b.until(`document.querySelectorAll('.closet-tile img').length===${count}`);
  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await b.until(`[...document.querySelectorAll('.closet-tile img')].every(img => img.complete && img.naturalWidth > 0)`);
  if (!production) assert.equal(await b.evaluate('chatQA.photoRequests.length'), 0);
  else for (const item of manifest.items) assert(b.workerResponses.has(`/demo-wardrobe/${item.file}`), `Photo imported offline through service worker: ${item.file}`);
  if (!production) assert.equal(b.external.size, 0, 'Demo import must use bundled assets only');
  assert.deepEqual(b.exceptions, []);
  await b.screenshot(`.local/demo-research/wardrobe-${production ? 'production-' : ''}desktop.png`);
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.screenshot(`.local/demo-research/wardrobe-${production ? 'production-' : ''}mobile.png`);
  assert(await b.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Wardrobe fits mobile width');
  console.log(`PASS: ${count} real JPEG photos imported, decoded, preserved without duplicates, restored after reload, and displayed offline on desktop/mobile. ${production ? 'Production app reloaded and initially imported all photos offline with HTTP cache disabled.' : 'No external image requests or photo analysis.'}`);
} finally { await b.close(); }
