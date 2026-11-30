// Real local chat planner + outfits + Open-Meteo. Synthetic wardrobe only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';
import { checkUnderstanding } from './chat-understanding-live.mjs';
const port = Number(process.env.WARDROBE_LIVE_PORT ?? 5189);
assert(Number.isInteger(port) && port > 1024 && port < 65536 && port !== 5173);
const origin = `http://127.0.0.1:${port}`;
const allowedExternal = ['geocoding-api.open-meteo.com', 'api.open-meteo.com'];
let server; let b;
const reuse = process.env.WARDROBE_LIVE_RETRY === 'true';
const stylingStudy = process.argv.includes('--styling');
const understandingStudy = process.argv.includes('--understanding');
const wearOnly = process.argv.includes('--wear-only') || stylingStudy;
const evidence = { checkedAt: new Date().toISOString(), scope: understandingStudy ? 'REAL_LOCAL_CHAT_UNDERSTANDING_SYNTHETIC_CLOTHES_SEEDED_CLARIFICATION' : stylingStudy ? 'REAL_PRODUCTION_STYLING_SYNTHETIC_CLOTHES' : wearOnly ? 'REAL_PRODUCTION_WEAR_SYNTHETIC_CLOTHES' : 'REAL_PRODUCTION_CHAT_SYNTHETIC_CLOTHES', checks: [], status: 'INCOMPLETE' };
async function stopServer() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, 'exit'); server.kill('SIGTERM'); await Promise.race([exited, delay(3000)]);
  if (server.exitCode === null && server.signalCode === null) { server.kill('SIGKILL'); await exited; }
  server = undefined;
}
async function records() {
  return b.evaluate(`new Promise((resolve,reject)=>{const o=indexedDB.open('wardrobe-ai-v1');o.onerror=()=>reject(new Error('Read failed'));o.onsuccess=()=>{const db=o.result;const tx=db.transaction('garments','readonly');const r=tx.objectStore('garments').getAll();tx.oncomplete=()=>{db.close();resolve(r.result)};tx.onerror=()=>reject(new Error('Read transaction failed'))}})`);
}
async function add(category, color) {
  const before = (await records()).length;
  await b.evaluate(`(async()=>{const c=document.createElement('canvas');c.width=300;c.height=400;const x=c.getContext('2d');x.fillStyle=${JSON.stringify(color)};x.fillRect(0,0,300,400);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const d=new DataTransfer();d.items.add(new File([blob],'synthetic-local-piece.png',{type:'image/png'}));const el=document.querySelector('input[type=file]');el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await b.until(`!!document.querySelector('.chat-photo-preview')?.naturalWidth && !document.querySelector('.chat-working')`);
  await b.click('Add without AI');
  await b.evaluate(`document.querySelector('.photo-edit').open=true`);
  await b.set('.photo-edit select', category);
  if (stylingStudy) {
    const name = { '#435a7c': 'navy', '#45454b': 'black', '#a7b69e': 'sage', '#ddd7ce': 'white', '#b6a5be': 'plum' }[color];
    await b.set('.photo-edit label:nth-of-type(3) input', name);
    await b.evaluate(`document.querySelector('.photo-edit label:nth-of-type(3) input').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`);
    await b.set('.photo-edit label:nth-of-type(4) input', 'solid');
  }
  await b.click('Save to wardrobe'); await b.until(`!document.querySelector('.chat-photo-card') && !document.querySelector('.chat-working')`);
  assert.equal((await records()).length, before + 1);
}
async function ask(text) {
  if (text !== undefined) await b.set('.chat-composer textarea', text);
  await b.click('Send message', true);
  const started = Date.now(); let last = 0;
  for (let n = 0; n < 3400; n++) {
    const state = await b.evaluate(`({busy:document.querySelector('.chat-working')?.innerText,error:document.querySelector('.chat-error')?.innerText})`);
    if (!state.busy) return state;
    if (Date.now() - last > 20_000) { console.log(state.busy.replace('Stop','').trim()); last = Date.now(); }
    assert(Date.now() - started < 340_000, 'Live request finishes within preparation/inference deadlines');
    await delay(100);
  }
  throw new Error('Live request timed out');
}
function passed(text) { evidence.checks.push(text); console.log('PASS: ' + text); }
try {
  let occupied = false; try { await fetch(origin); occupied = true; } catch { /* Free port. */ }
  assert(!occupied, 'Use a separate free preview port');
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
  for (let n = 0; n < 100; n++) { assert(server.exitCode === null); try { if ((await fetch(origin)).ok) break; } catch { /* Starting. */ } await delay(100); }
  let profilePath;
  if (reuse) { try { profilePath = JSON.parse(await readFile('.local/chat-live/retry-profile.json', 'utf8')).profile; } catch { /* New test profile. */ } }
  b = await browserSession({ origin, allowedExternal, profilePath });
  await b.send('Page.navigate', { url: origin });
  await b.until(`!!document.querySelector('.stylist-app') && !!navigator.serviceWorker.controller`);
  if(process.argv.includes('--require-ready-model')) {
    evidence.modelAvailability=await b.evaluate(`globalThis.LanguageModel?.availability({expectedInputs:[{type:'text',languages:['en']}],expectedOutputs:[{type:'text',languages:['en']}]})`);
    assert.equal(evidence.modelAvailability,'available','Live check needs the test browser model downloaded; no inference is claimed from preparation');
  }
  if(profilePath) {
    await b.evaluate(`(async()=>{for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister();for(const key of await caches.keys())await caches.delete(key)})()`);
    await b.send('Page.navigate',{url:'about:blank'});await b.send('Network.setCacheDisabled',{cacheDisabled:true});
    await b.send('Page.navigate',{url:origin});await b.until(`!!document.querySelector('.stylist-app') && !!navigator.serviceWorker.controller`);
  }
  if((await records()).length) {await b.click('Settings');await b.click('Delete all my data');await b.click('Delete everything');await b.until(`!document.querySelector('.stylist-settings').open && !document.querySelector('.chat-working')`);}
  // Observe action kinds only; retain no model text, user photos or IDs.
  await b.evaluate(`(()=>{window.qaActions=[];if(!globalThis.LanguageModel)return;const create=LanguageModel.create.bind(LanguageModel);LanguageModel.create=async options=>{const s=await create(options);const prompt=s.prompt.bind(s);s.prompt=async(...args)=>{try{const text=await prompt(...args);let parsed;try{parsed=JSON.parse(text)}catch{}const route=typeof parsed==='string'?parsed:text.trim();window.qaActions.push({route:['REPLY','OUTFIT','WEATHER','AVAILABILITY','RENAME','DELETE','SHOW_WARDROBE','ADD_PHOTO','WEAR_OUTFIT','FINISH_WEAR'].includes(route)?route:undefined,action:parsed?.action,kind:parsed?.kind,town:parsed?.town,day:parsed?.day,skipWeather:parsed?.skipWeather,outfits:parsed?.outfits?.map(o=>({items:o.garmentIds?.length,unique:new Set(o.garmentIds).size,idLengths:o.garmentIds?.map(id=>id.length),reasonLength:o.reason?.trim().length,extraKeys:Object.keys(o).filter(k=>!['garmentIds','reason'].includes(k)).length}))});return text;}catch(error){window.qaActions.push({error:error.name});throw error;}};return s;};})()`);
  await add('TOP', '#435a7c'); await add('BOTTOM', '#45454b'); await add('LAYER','#a7b69e');await add('SHOES','#ddd7ce');await add('ACCESSORY','#b6a5be');
  if (process.argv.includes('--occasions')) {
    const { checkOccasions } = await import('./check-outfit-occasions-live.mjs');
    await checkOccasions({b, ask, records, passed, evidence});
  } else if (understandingStudy) { await checkUnderstanding({b,ask,records,passed,mentionsOnly:process.argv.includes('--mentions-only')}); } else {
  await ask(stylingStudy ? 'Choose a relaxed lunch outfit with a quiet color palette; explain why the pieces work together. Skip weather.' : 'Choose an outfit for a casual lunch today. Skip the weather.');
  if (await b.evaluate(`!!document.querySelector('.chat-error')`)) evidence.safeError = await b.evaluate(`document.querySelector('.chat-error').innerText`);
  assert(await b.evaluate(`!!document.querySelector('.chat-outfit-card')`), 'Real local chat action generates a validated outfit');
  assert(await b.evaluate(`document.querySelector('.stylist-settings').textContent.includes('source: on_device')`));
  const shoeNames = (await records()).filter(piece => piece.tags.category === 'SHOES').map(piece => piece.label);
  assert(await b.evaluate(`[...document.querySelectorAll('.chat-outfit-card')].every(card=>[...card.querySelectorAll('.outfit-photo-strip span')].some(node=>${JSON.stringify(shoeNames)}.includes(node.textContent)))`), 'Every real outfit includes an available pair of shoes');
  passed('Natural-language outfit request routes through real local planner and validated on-device outfit service');
  if (stylingStudy) {
    assert((await records()).every(piece=>piece.tags.colors.length===1&&piece.tags.pattern==='solid'));
    evidence.syntheticStyleReasons = await b.evaluate(`[...document.querySelectorAll('.chat-outfit-card > p')].map(node=>node.textContent)`);
    passed('Reviewed synthetic color/pattern metadata reaches real local recommendations with the bundled study guide');
    await b.click('Show styling guide', true);
    await b.until(`document.querySelector('.outfit-visualization')?.open`);
    await b.click('Show how to wear it', true);
    await b.until(`!!document.querySelector('.styling-steps')||!!document.querySelector('.outfit-visualization [role=alert]')`, 2000);
    if (!await b.evaluate(`document.querySelector('.styling-steps')?.dataset.inferenceSource==='on_device'`)) evidence.visualGuideFailure = await b.evaluate(`document.querySelector('.outfit-visualization [role=alert]')?.textContent`);
    assert(await b.evaluate(`document.querySelector('.styling-steps')?.dataset.inferenceSource==='on_device'`), 'New styling techniques pass the real local source and output validators');
    evidence.visualGuide = await b.evaluate(`({source:document.querySelector('.styling-steps').dataset.inferenceSource,steps:document.querySelectorAll('.styling-steps li').length,diagrams:document.querySelectorAll('.styling-illustration').length})`);
    await b.click('Close outfit visualization');
    passed('Real local model chooses bounded styling techniques and app-authored diagrams render without cloud image generation');
  }
  if (!wearOnly) {
    await ask('What is the weather in Bangkok, Thailand tomorrow?');
    evidence.weatherStep = await b.evaluate(`({error:document.querySelector('.chat-error')?.innerText,actions:window.qaActions})`);
    if (await b.evaluate(`!!document.querySelector('.town-choices')`)) {
      await b.evaluate(`[...document.querySelectorAll('.town-choices button')].find(b=>b.textContent.includes('Bangkok')&&b.textContent.includes('Thailand')).click()`);
      await b.until(`!!document.querySelector('.forecast-card') || !!document.querySelector('.chat-error')`, 600);
  }
  evidence.weatherStep = await b.evaluate(`({error:document.querySelector('.chat-error')?.innerText,actions:window.qaActions})`);
  if (!await b.evaluate(`!!document.querySelector('.forecast-card')`)) console.log('Weather diagnostics: '+JSON.stringify(evidence.weatherStep));
  assert(await b.evaluate(`!!document.querySelector('.forecast-card')`), 'Real town geocoding and forecast returns');
  assert([...b.external].every(host => allowedExternal.includes(host)), 'Only attributed weather endpoints contacted');
  passed('Real chat weather intent uses town geocoding and Open-Meteo forecast, with no device-location request');
  const oldOutfits=await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`);
  await ask('what do i wear for casual hangout with my friend later this evening around 5pm');
  assert(await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length>${oldOutfits} && [...document.querySelectorAll('.forecast-card')].at(-1)?.textContent.includes('17:00')`),'Reported evening request returns a complete outfit and hourly forecast');
  const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  assert(await b.evaluate(`[...document.querySelectorAll('.forecast-card')].at(-1)?.textContent.includes(${JSON.stringify(localDate)})`),'This evening uses today in Bangkok, not the prior tomorrow forecast');
  assert(!await b.evaluate(`!!document.querySelector('.town-choices') || !!document.querySelector('.skip-weather')`));
  passed('Five-piece wardrobe: reported casual-friend-hangout request reuses Bangkok and produces a validated outfit with 17:00 forecast');
  }
  const beforeWear = await records();
  await ask("I'll wear the first outfit.");
  assert(await b.evaluate(`!!document.querySelector('.wear-confirmation')`), 'Real chat acceptance opens a wear confirmation');
  assert.deepEqual(await records(), beforeWear);
  await b.click('Confirm outfit'); await b.until(`!!document.querySelector('.active-wear')&&!document.querySelector('.chat-working')`);
  assert((await records()).filter(piece=>piece.availability==='WEARING').length>=2);
  await ask("I'm done wearing this outfit.");
  assert(await b.evaluate(`!!document.querySelector('.finish-review')`), 'Real finish intent opens explicit per-piece choices');
  await b.click('All ready to wear'); await b.click('Finish wearing'); await b.until(`!document.querySelector('.active-wear')&&!document.querySelector('.chat-working')`);
  assert((await records()).every(piece=>piece.availability==='AVAILABLE'));
  await b.click('Rate outfit 5 out of 5'); await b.click('Save feedback'); await b.until(`!document.querySelector('.chat-working')`);
  assert(await b.evaluate(`document.querySelector('.wear-feedback')?.innerText.includes('Saved for future suggestions.')`));
  passed('Real local acceptance/finish intents open reviews; confirmation starts wearing, explicit finish choices restore readiness and optional feedback saves');
  if (!wearOnly) {
    const top = (await records()).find(g => g.tags.category === 'TOP');
    await ask('My top is in the laundry.');
    assert(await b.evaluate(`!!document.querySelector('.chat-confirmation')`), 'Natural-language mutation requests confirmation');
    assert.equal((await records()).find(g => g.id === top.id).availability, 'AVAILABLE');
    await b.click('Confirm'); await b.until(`!document.querySelector('.chat-working')`);
    assert.equal((await records()).find(g => g.id === top.id).availability, 'LAUNDRY');
    passed('Real local chat identifies an existing piece; no write occurs until owner confirmation');
    await ask('My top is clean and ready to wear again.'); await b.until(`!!document.querySelector('.chat-confirmation')`);
    assert(await b.evaluate(`document.querySelector('.chat-confirmation').textContent.includes('Mark top as ready to wear?')`),'Clean follow-up confirms the same top and requested availability');
    await b.click('Confirm'); await b.until(`!document.querySelector('.chat-working')`);
    assert.equal((await records()).find(g => g.id === top.id).availability, 'AVAILABLE');
  }
  await stopServer(); let unreachable = false; try { await fetch(origin); } catch { unreachable = true; } assert(unreachable);
  await b.send('Network.setCacheDisabled', { cacheDisabled: true });
  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await b.reload(); await b.until(`!!document.querySelector('.chat-messages .chat-message')`);
  await b.click('New chat');
  await ask('Choose an outfit for a casual lunch today. Skip weather.');
  assert(await b.evaluate(`!!document.querySelector('.chat-outfit-card') && document.querySelector('.stylist-settings').textContent.includes('source: on_device')`));
  assert(b.workerResponses.has('/'), 'Offline app is served by service worker');
  passed('Fresh chat planning and outfit inference work after disconnected production-app reload with server stopped');
  await b.click('Wear this'); await b.click('Confirm outfit'); await b.until(`!!document.querySelector('.active-wear')&&!document.querySelector('.chat-working')`);
  const offlineWearing = await records(); assert(offlineWearing.some(piece=>piece.availability==='WEARING'));
  await b.reload(); await b.until(`!!document.querySelector('.active-wear')`); assert.deepEqual(await records(),offlineWearing);
  await b.click('Done wearing'); await b.click('All ready to wear'); await b.click('Finish wearing'); await b.until(`!document.querySelector('.active-wear')&&!document.querySelector('.chat-working')`);
  assert((await records()).every(piece=>piece.availability==='AVAILABLE'));
  await b.click('Rate outfit 4 out of 5'); await b.click('Save feedback'); await b.until(`!document.querySelector('.chat-working')`);
  assert(await b.evaluate(`document.querySelector('.wear-feedback')?.innerText.includes('Saved for future suggestions.')`));
  passed('Production wear confirmation, active-wear reload, finishing and feedback work disconnected with the server stopped');
  }
  assert.deepEqual(b.exceptions, []);
  evidence.status = 'PASS'; evidence.externalPageHosts = [...b.external]; evidence.uncaughtExceptions = b.exceptions;
} finally {
  const reportDir = understandingStudy ? '.local/chat-understanding-live' : '.local/chat-live';
  await mkdir(reportDir, { recursive: true }); evidence.finishedAt = new Date().toISOString();
  if(b) evidence.externalPageHosts=[...b.external];
  if(b) evidence.lastStep=await b.evaluate(`({error:document.querySelector('.chat-error')?.innerText,actions:window.qaActions,assistantMessages:[...document.querySelectorAll('.chat-message.assistant .message-text')].map(n=>({length:n.textContent.length,clarification:n.textContent.includes('?')})),details:document.querySelector('.stylist-settings details > p:last-of-type')?.textContent})`).catch(()=>null);
  await writeFile(`${reportDir}/evidence.json`, JSON.stringify(evidence, null, 2));
  if(b && reuse && evidence.status!=='PASS') {
    await writeFile('.local/chat-live/retry-profile.json',JSON.stringify({profile:b.profile}));
    await b.close({keepProfile:true});
  } else {await b?.close();if(reuse)await rm('.local/chat-live/retry-profile.json',{force:true});}
  await stopServer();
}
