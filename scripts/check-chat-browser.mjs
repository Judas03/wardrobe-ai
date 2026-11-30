// Synthetic transports, actual planner/UI/weather adapter/photo decoder/IndexedDB.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
async function resolve(queue, index, value, source = 'on_device') {
  await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:${JSON.stringify(source)},text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
}
async function message(text, count) {
  await b.set('.chat-composer textarea', text);
  await b.evaluate(`document.querySelector('[aria-label="Send message"]').click()`);
  await b.until(`chatQA.plans.length===${count}`);
}
async function idle() { await b.until(`!document.querySelector('.chat-working')`); }
async function choosePhoto(color = '#aab9a1') {
  await b.evaluate(`(async()=>{const c=document.createElement('canvas');c.width=500;c.height=600;const x=c.getContext('2d');x.fillStyle=${JSON.stringify(color)};x.fillRect(0,0,500,600);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const d=new DataTransfer();d.items.add(new File([blob],'synthetic-piece.png',{type:'image/png'}));const el=document.querySelector('input[type=file]');el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await b.until(`!!document.querySelector('.chat-photo-preview')?.naturalWidth && !document.querySelector('.chat-working')`);
}
try {
  await b.send('Page.navigate', { url: origin });
  await b.until(`!!document.querySelector('.stylist-welcome') && !!document.querySelector('.chat-composer')`);
  assert(!await b.evaluate(`document.body.innerText.includes('App Check') || document.body.innerText.includes('SDK source') || document.body.innerText.includes('Normalized:')`));
  assert.equal(b.external.size, 0); await b.screenshot('.local/chat-browser/welcome-desktop.png');
  checks.push('Actual product starts with a clean chat; no external calls, model setup controls or technical disclosure wall');
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent==='2'`);
  const initial = await b.evaluate('(await chatQA.repository.listGarments()).value');
  const shirt = initial.find(g => g.tags.category === 'TOP');
  const output = { kind: 'OUTFITS', outfits: [{ garmentIds: initial.map(g => g.id), reason: 'A relaxed combination from your own wardrobe.' }] };
  await message('Dinner with friends tomorrow', 1);
  await resolve('plans', 0, { action: 'OUTFIT', occasion: 'Dinner with friends', town: null, day: 'TOMORROW', preferences: null, skipWeather: false });
  await idle(); assert(await b.evaluate(`document.body.innerText.includes('Which town')`));
  await message('Bangkok', 2);
  await resolve('plans', 1, { action: 'OUTFIT', occasion: 'Dinner with friends', town: 'Bangkok', day: 'TOMORROW', preferences: null, skipWeather: false });
  await b.until('chatQA.outfits.length===1');
  const prompt = await b.evaluate('chatQA.outfits[0].request.contents[0].parts[0].text');
  const payload = JSON.parse(prompt.split('\n\n').at(-1));
  assert.equal(payload.request.weather.date, '2026-11-30'); assert.equal(payload.request.weather.source, 'OPEN_METEO');
  assert.equal(payload.request.temperatureC, undefined);
  await resolve('outfits', 0, output); await b.until(`!!document.querySelector('.chat-outfit-card')`);
  assert(await b.evaluate(`document.querySelector('.forecast-card').innerText.includes('Bangkok') && document.querySelector('.forecast-card a').href==='https://open-meteo.com/'`));
  assert.deepEqual(await b.evaluate('(await chatQA.repository.listGarments()).value'), initial);
  await b.screenshot('.local/chat-browser/outfit-desktop.png');
  checks.push('Conversation asks for town, preserves tomorrow/occasion, uses a validated attributed forecast and renders outfit photos without changing availability');

  await message('My blue shirt is in the laundry', 3);
  await resolve('plans', 2, { action: 'AVAILABILITY', garmentId: shirt.id, status: 'LAUNDRY' });
  await b.until(`!!document.querySelector('.chat-confirmation')`);
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).find(g => g.id === shirt.id).availability, 'AVAILABLE');
  await b.click('Confirm'); await idle();
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).find(g => g.id === shirt.id).availability, 'LAUNDRY');
  assert(await b.evaluate(`!!document.querySelector('.chat-outfit-card[data-stale=true]')&&[...document.querySelectorAll('.chat-outfit-card button')].every(b=>b.disabled)`));
  checks.push('A natural-language availability action proposes one change; only confirmation commits it and invalidates old outfits');

  await message('Rename my blue shirt to Favourite shirt', 4);
  await resolve('plans', 3, { action: 'RENAME', garmentId: shirt.id, label: 'Favourite shirt' });
  await b.until(`!!document.querySelector('.chat-confirmation')`); await b.click('Cancel');
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).find(g => g.id === shirt.id).label, 'Blue shirt');
  await message('That shirt is clean now', 5);
  await resolve('plans', 4, { action: 'AVAILABILITY', garmentId: shirt.id, status: 'AVAILABLE' });
  await b.until(`!!document.querySelector('.chat-confirmation')`);
  const changed = (await b.evaluate('(await chatQA.repository.listGarments()).value')).find(g => g.id === shirt.id);
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(shirt.id)},expectedRevision:${changed.revision},availability:'UNAVAILABLE'})`);
  await b.click('Confirm'); await idle();
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).find(g => g.id === shirt.id).availability, 'UNAVAILABLE');
  checks.push('Cancelled changes leave storage unchanged; a concurrent edit makes a confirmation stale and cannot be overwritten');

  await message('Show my wardrobe', 6); await b.click('Stop');
  await resolve('plans', 5, { action: 'DELETE', garmentId: shirt.id }); await delay(100);
  assert(!await b.evaluate(`!!document.querySelector('.chat-confirmation')`));
  await message('Hi', 7); await resolve('plans', 6, { action: 'REPLY', text: 'Hi there.' }, 'in_cloud'); await idle();
  assert(!await b.evaluate(`document.querySelector('.chat-messages').innerText.includes('Hi there.')`));
  checks.push('Stopped/late plans cannot restore a confirmation; an unverified cloud-source plan is rejected');

  await message('What is the weather in Springfield?', 8); await resolve('plans', 7, { action: 'WEATHER', town: 'Springfield', day: 'TODAY' });
  await b.until(`document.querySelectorAll('.town-choices button').length===2`);
  const before = await b.evaluate('chatQA.weatherRequests.length');
  assert.equal(before, 3); // Bangkok geocoding + forecast + Springfield geocoding.
  await b.click('Springfield, Illinois, United States'); await idle();
  assert.equal(await b.evaluate('chatQA.weatherRequests.length'), before + 1);
  checks.push('Ambiguous towns require selection before a forecast is requested; no device location is used');

  await choosePhoto(); assert.equal(await b.evaluate('chatQA.photoRequests.length'), 0);
  assert(!await b.evaluate(`document.querySelector('.photo-edit')`));
  await b.click('Analyze photo'); await b.until('chatQA.photoRequests.length===1');
  assert(await b.evaluate(`chatQA.photoRequests[0].input.consent.kind==='SEND_THIS_PHOTO'`));
  await b.evaluate(`chatQA.photoRequests[0].resolve({ok:true,value:{kind:'REVIEW',suggestedLabel:'Sage overshirt',hints:{category:'LAYER',colors:['sage'],pattern:'solid',styles:['casual'],occasionHints:[]},inferenceSource:'in_cloud'}})`);
  await b.until(`document.querySelector('.chat-photo-copy h2')?.textContent==='Sage overshirt'`);
  assert(!await b.evaluate(`document.querySelector('.photo-edit input').checkVisibility()`));
  await b.evaluate('chatQA.failSave(true)'); await b.click('Save to wardrobe'); await idle();
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).length, 2);
  await b.evaluate('chatQA.failSave(false)'); await b.click('Save to wardrobe'); await idle();
  const saved = (await b.evaluate('(await chatQA.repository.listGarments()).value')).find(g => g.label === 'Sage overshirt');
  assert(saved); assert.equal(saved.availability, 'AVAILABLE');
  checks.push('Photo selection sends nothing; an explicit analysis action suggests a name; save needs no typing and quota failure retains the draft without a false save');
  await choosePhoto('#bbb1c7'); await b.click('Analyze photo'); await b.until('chatQA.photoRequests.length===2'); await b.click('Stop');
  await b.click('Discard photo');
  await b.evaluate(`chatQA.photoRequests[1].resolve({ok:true,value:{kind:'REVIEW',suggestedLabel:'Late photo',hints:{category:'TOP',colors:[],pattern:null,styles:[],occasionHints:[]},inferenceSource:'in_cloud'}})`);
  await delay(100); assert(!await b.evaluate(`!!document.querySelector('.chat-photo-card')`));
  checks.push('Cancelled/replaced photo analysis cannot recreate a discarded review');

  await choosePhoto(); await b.click('Analyze photo'); await b.until('chatQA.photoRequests.length===3');
  await b.evaluate(`chatQA.photoRequests[2].resolve({ok:false,error:{code:'NOT_CONFIGURED'}})`);
  await b.until(`document.querySelector('.chat-error')?.textContent.includes('Cloud photo analysis isn’t set up correctly')`);
  await b.click('Add without AI');
  await b.until(`document.querySelector('.photo-edit')?.open && document.querySelector('.photo-edit input').checkVisibility()`);
  assert.equal(await b.evaluate('chatQA.photoRequests.length'), 3);
  await b.click('Discard photo');
  checks.push('A cloud setup error offers manual entry, with editable details open and no further cloud request');

  await b.click('Wardrobe');
  await b.until(`document.querySelectorAll('.closet-tile').length===3`);
  await b.until(`document.querySelectorAll('.closet-image img').length===3 && [...document.querySelectorAll('.closet-image img')].every(i=>i.naturalWidth>0)`);
  await b.screenshot('.local/chat-browser/wardrobe-desktop.png');
  await b.reload(); await b.until(`!!window.chatQA && !!document.querySelector('.chat-messages .chat-message')`);
  await b.click('Wardrobe'); await b.until(`document.querySelectorAll('.closet-tile').length===3`);
  assert((await b.evaluate('(await chatQA.repository.listGarments()).value')).some(g => g.label === 'Sage overshirt'));
  checks.push('Visual wardrobe restores stored records and decoded photos after same-origin reload');
  // Reload retains the default town; the one-off Springfield trip did not replace it.
  await b.evaluate(`document.querySelector('.stylist-navigation button').click()`);
  const freshShirt=(await b.evaluate('(await chatQA.repository.listGarments()).value')).find(g=>g.tags.category==='TOP');
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(freshShirt.id)},expectedRevision:${freshShirt.revision},availability:'AVAILABLE'})`);
  assert.equal(await b.evaluate(`document.querySelector('.town-button').textContent`), 'Bangkok');
  assert.equal(await b.evaluate('chatQA.weatherRequests.length'),0);
  await b.click('New chat');
  await b.evaluate(`chatQA.route('OUTFIT')`);
  await message('what do i wear for casual hangout with my friend later this evening around 5pm',1);
  await resolve('plans',0,{action:'OUTFIT',occasion:'Casual hangout with a friend',town:null,day:'TODAY',time:'17:00',preferences:null,skipWeather:false});
  await b.until('chatQA.outfits.length===1');
  const timedPayload=JSON.parse((await b.evaluate('chatQA.outfits[0].request.contents[0].parts[0].text')).split('\n\n').at(-1));
  assert.equal(timedPayload.request.time,'17:00');assert.equal(timedPayload.request.weather.localTime,'17:00');assert.equal(timedPayload.request.weather.temperatureC,29);
  assert.equal(await b.evaluate(`chatQA.weatherRequests.filter(url=>url.includes('geocoding')).length`),0);
  await resolve('outfits',0,{kind:'OUTFITS',outfits:[{top:'G1',bottom:'G1',reason:'Rejected duplicate fixture.'}]});await idle();
  assert(await b.evaluate(`!!document.querySelector('.chat-error')&&!document.querySelector('.skip-weather')&&!document.body.innerText.includes('simpler request')`));
  await b.click('Try again');await b.until('chatQA.outfits.length===2');
  assert.equal(await b.evaluate('chatQA.plans.length'),1);
  await resolve('outfits',1,{kind:'OUTFITS',outfits:[{top:'G1',bottom:'G2',reason:'A complete casual outfit for the evening.'}]});
  await b.until(`!!document.querySelector('.chat-outfit-card')&&!document.querySelector('.chat-working')`);
  assert(await b.evaluate(`[...document.querySelectorAll('.forecast-card')].at(-1).innerText.includes('17:00')`));
  await b.screenshot('.local/chat-browser/issue-evening.png');
  checks.push('Reported Bangkok → casual hangout at 5pm sequence reuses the selected town, requests hourly weather and retries a rejected selection without retyping');
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.click('Wardrobe');await b.until(`document.querySelectorAll('.closet-tile').length===3`);
  assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await b.screenshot('.local/chat-browser/wardrobe-mobile.png');
  await b.click('Stylist'); await b.screenshot('.local/chat-browser/welcome-mobile.png');
  await b.evaluate(`document.querySelector('.mobile-settings').click()`);
  await b.until(`document.querySelector('.stylist-settings').open`); await b.click('Delete all my data');
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).length, 3);
  await b.click('Delete everything'); await b.until(`!document.querySelector('.stylist-settings').open && !!document.querySelector('.stylist-welcome')`);
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).length, 0);
  assert(!await b.evaluate(`!!document.querySelector('.forecast-card') || !!document.querySelector('.chat-confirmation')`));
  checks.push('390px layouts fit; settings stay tucked away; confirmed delete-all clears photos, chat, town and proposals');
  assert.equal(b.external.size, 0); assert.deepEqual(b.exceptions, []);
  await mkdir('.local/chat-browser', { recursive: true });
  await writeFile('.local/chat-browser/evidence.json', JSON.stringify({ checkedAt: new Date().toISOString(), kind: 'CONTROLLED_MODEL_AND_WEATHER_TRANSPORTS', checks, externalPageHosts: [...b.external], uncaughtExceptions: b.exceptions }, null, 2));
  checks.forEach(check => console.log('PASS: ' + check));
} finally { await b.close(); }
