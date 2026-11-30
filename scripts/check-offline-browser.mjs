// Production chat/wardrobe, real decoder/IndexedDB/service worker. No model calls.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';
const port = Number(process.env.WARDROBE_OFFLINE_PORT ?? 5188);
assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173);
const origin = `http://127.0.0.1:${port}`;
let server; let b; let profile;
const checks = [];
async function stopServer() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, 'exit'); server.kill('SIGTERM'); await Promise.race([exited, delay(3000)]);
  if (server.exitCode === null && server.signalCode === null) { server.kill('SIGKILL'); await exited; }
  server = undefined;
}
async function records() {
  return b.evaluate(`new Promise((resolve,reject)=>{const o=indexedDB.open('wardrobe-ai-v1');o.onerror=()=>reject(new Error('Open failed'));o.onsuccess=()=>{const db=o.result;const tx=db.transaction(['garments','photos'],'readonly');let garments,photos;tx.objectStore('garments').getAll().onsuccess=e=>garments=e.target.result;tx.objectStore('photos').getAll().onsuccess=e=>photos=e.target.result.map(p=>({id:p.id,mimeType:p.mimeType,width:p.width,height:p.height,blobBytes:p.blob.size}));tx.oncomplete=()=>{db.close();resolve({garments,photos})};tx.onerror=()=>reject(new Error('Read failed'))}})`);
}
async function add(color) {
  await b.evaluate(`(async()=>{const c=document.createElement('canvas');c.width=2000;c.height=1200;const x=c.getContext('2d');x.fillStyle=${JSON.stringify(color)};x.fillRect(0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const d=new DataTransfer();d.items.add(new File([blob],'synthetic-offline.png',{type:'image/png'}));const el=document.querySelector('input[type=file]');el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await b.until(`document.querySelector('.chat-photo-preview')?.naturalWidth===1600&&!document.querySelector('.chat-working')`);
  await b.click('Add without AI'); await b.click('Save to wardrobe'); await b.until(`!document.querySelector('.chat-working')&&!document.querySelector('.chat-photo-card')`);
}
async function closet(count) {
  await b.click('Wardrobe'); await b.until(`document.querySelectorAll('.closet-tile').length===${count}`);
  await b.until(`document.querySelectorAll('.closet-image img').length===${count}&&[...document.querySelectorAll('.closet-image img')].every(i=>i.naturalWidth===1600)`);
}
async function caches() {
  const paths = await b.evaluate(`(async()=>{const paths=[];for(const name of await window.caches.keys())for(const request of await(await window.caches.open(name)).keys())paths.push(new URL(request.url).pathname);return paths})()`);
  assert(paths.length >= 4);
  paths.forEach(path => assert(/^\/(?:index\.html|appearance\.js|privacy\.html|icon\.svg|manifest\.webmanifest|assets\/[^/]+\.(?:js|css)|demo-wardrobe\/[^/]+\.(?:jpg|html|json))$/.test(path), 'Only packaged app assets in worker caches'));
  return paths;
}
async function reopenOffline() {
  assert.equal(b.external.size, 0); assert.deepEqual(b.exceptions, []);
  await b.close({ keepProfile: true }); b = undefined;
  b = await browserSession({ origin, profilePath: profile });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{window.chatStorageQA=[];for(const method of ['getItem','setItem','removeItem']){const original=Storage.prototype[method];Storage.prototype[method]=function(...args){const value=original.apply(this,args);if(args[0]==='wardrobe-active-chat-v1')window.chatStorageQA.push({method,present:method==='getItem'?value!==null:undefined});return value}}})()` });
  await b.send('Network.setCacheDisabled', { cacheDisabled: true });
  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await b.send('Page.navigate', { url: origin }); await b.until(`!!document.querySelector('.stylist-app')`);
  assert(b.workerResponses.has('/'));
}
try {
  let occupied = false; try { await fetch(origin); occupied = true; } catch { /* Free port. */ } assert(!occupied);
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'], { stdio: 'ignore' });
  for(let n=0;n<100;n++){assert(server.exitCode===null);try{if((await fetch(origin)).ok)break}catch{}await delay(100)}
  b = await browserSession({ origin }); profile = b.profile;
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await b.send('Page.navigate', { url: origin }); await b.until(`!!document.querySelector('.stylist-app')&&!!navigator.serviceWorker.controller`);
  await add('#435a7c'); await closet(1); const saved = await records(); await caches();
  await b.until(`!!localStorage.getItem('wardrobe-active-chat-v1')`);
  await b.click('Use dark mode');
  assert.equal(await b.evaluate('document.documentElement.dataset.theme'), 'dark');
  assert.equal(await b.evaluate(`JSON.parse(localStorage.getItem('wardrobe-ui-settings-v1')).theme`), 'dark');
  checks.push('Warm production install and manual owner-approved save with automatic name, real normalized photo and IndexedDB');
  await stopServer(); let unreachable=false;try{await fetch(origin)}catch{unreachable=true}assert(unreachable);
  await reopenOffline(); await closet(1); assert.deepEqual(await records(),saved);
  assert.equal(await b.evaluate('document.documentElement.dataset.theme'), 'dark');
  assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('.stylist-app')).backgroundColor`), 'rgb(23, 28, 25)');
  assert(await b.evaluate(`!!localStorage.getItem('wardrobe-active-chat-v1')`),JSON.stringify(await b.evaluate('window.chatStorageQA')));
  await b.evaluate(`document.querySelector('.stylist-navigation button').click()`); await b.until(`!!document.querySelector('.chat-messages .chat-message')`);
  await closet(1);
  checks.push('Full Chrome process restart, server stopped, networking and HTTP cache disabled restore the app, saved chat, dark theme and exact photo/garment');
  await b.evaluate(`document.querySelector('.closet-tile').click()`); await b.click('In the laundry'); await b.click('Confirm'); await b.until(`!document.querySelector('.chat-working')`);
  let updated = await records(); assert.equal(updated.garments[0].availability,'LAUNDRY');
  await b.reload(); await b.until(`!!document.querySelector('.stylist-app')`); assert.deepEqual(await records(),updated);
  await add('#b1a4bd'); updated = await records(); assert.equal(updated.garments.length,2);
  checks.push('Offline status changes survive reload; offline image preparation and manual save need no cloud or model');
  await reopenOffline(); await closet(2); assert.deepEqual(await records(),updated); const cachedPaths=await caches();
  checks.push('A second full offline process restart restores both edited and newly added pieces; worker caches contain app files only');
  await b.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth')); await b.screenshot('.local/offline-browser/offline.png');
  await b.click('Settings'); await b.click('Delete all my data'); await b.click('Delete everything'); await b.until(`!document.querySelector('.stylist-settings').open&&!document.querySelector('.chat-working')`);
  assert.deepEqual(await records(),{garments:[],photos:[]}); assert.equal(await b.evaluate(`localStorage.getItem('wardrobe-active-chat-v1')`),null); await caches();
  assert.equal(b.external.size,0);assert.deepEqual(b.exceptions,[]);
  checks.push('390px layout fits; confirmed offline delete-all clears all personal records/photos and chat while retaining only app assets');
  const evidence={checkedAt:new Date().toISOString(),scope:'Actual production chat/wardrobe; synthetic manual data; no AI inference',checks,cachedPaths,serviceWorkerResponsePaths:[...b.workerResponses],externalPageHosts:[...b.external],uncaughtExceptions:b.exceptions};
  await mkdir('.local/offline-browser',{recursive:true});await writeFile('.local/offline-browser/evidence.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));
}finally{await b?.close();if(profile)await rm(profile,{recursive:true,force:true});await stopServer()}
