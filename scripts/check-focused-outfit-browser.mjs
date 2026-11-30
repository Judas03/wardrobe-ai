// Actual coordinator, selection grammar and IndexedDB. Controlled model/weather;
// disposable profile and synthetic pictures only. No personal photos or live AI.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';

const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin, width: 1440, height: 900 });
const checks = [];
const read = () => b.evaluate('(await chatQA.repository.listGarments()).value');
const payload = async index => JSON.parse((await b.evaluate(`chatQA.outfits[${index}].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
const resolve = (queue, index, value) => b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
async function send(text) { await b.set('.chat-composer textarea', text); await b.click('Send message'); }
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent==='2'`);
  await b.evaluate(`(async()=>{const base=(await chatQA.repository.listGarments()).value[0];const photo=(await chatQA.repository.getPhoto(base.photoId)).value;
    for(const [label,category] of [['White graphic t-shirt','TOP'],['swear pant','BOTTOM'],['White sneakers','SHOES'],['Flip flops','SHOES'],['Blue jeans','BOTTOM'],['Button-up shirt','TOP']]) {
      const added=await chatQA.repository.addReviewedGarment({label,tags:{category,colors:[],pattern:null,styles:[],occasionHints:[]},ownerApproved:true,availability:'AVAILABLE',tagOrigin:'MANUAL',photo:{blob:photo.blob,width:photo.width,height:photo.height,mimeType:photo.mimeType}});if(!added.ok)throw Error(added.error.code);
    } window.dispatchEvent(new Event('focus'));
  })()`);
  await b.until(`document.querySelector('.nav-count')?.textContent==='8'`);
  const before = await read();
  const tee = before.find(p => p.label === 'White graphic t-shirt'), other = before.find(p => p.label === 'Blue shirt');
  const pants = before.find(p => p.label === 'swear pant'), shoes = before.find(p => p.label === 'White sneakers');
  await b.click('Wardrobe');
  await b.evaluate(`([...document.querySelectorAll('.closet-tile')].find(el=>el.querySelector('.closet-name').textContent==='White graphic t-shirt')).click()`);
  await b.click('Ask about this piece');
  await b.until(`document.querySelector('.chat-composer textarea').value.includes('@"White graphic t-shirt"')`);
  await b.evaluate(`chatQA.route('REPLY')`);
  await send('About @"White graphic t-shirt": what kind of fashion i should try with that shirt');
  await b.until('chatQA.plans.length===1');
  await resolve('plans', 0, { action: 'REPLY', text: 'What is the occasion you’re dressing for?' });
  await b.until(`!document.querySelector('.chat-working')`);
  assert.deepEqual(await b.evaluate(`JSON.parse(localStorage.getItem('wardrobe-active-chat-v1')).messages.at(-1).outfitFollowup.requiredGarmentIds`), [tee.id]);
  await b.reload(); await b.until('!!window.chatQA && !!document.querySelector(".chat-composer textarea")');
  await send('working  out'); await b.until('chatQA.outfits.length===1');
  assert.equal(await b.evaluate('chatQA.plans.length'), 0, 'A short answer resumes the saved request without reclassification');
  const first = await payload(0);
  assert.equal(first.selectionRequirements.gym, true);
  assert.deepEqual(first.availableGarments.filter(p => p.tags.category === 'TOP').map(p => p.label), [tee.label]);
  assert(!first.availableGarments.some(p => /flip flops|jeans|button-up/i.test(p.label)));
  const selectedRef = first.availableGarments.find(p => p.label === tee.label).id;
  assert.deepEqual(first.request.requiredGarmentIds, [selectedRef]);
  const constraint = await b.evaluate('chatQA.outfits[0].constraint');
  assert(constraint.anyOf[0].properties.outfits.items.anyOf.every(body => JSON.stringify(body.properties.top).includes(selectedRef)));
  checks.push('Exact selected graphic tee survives an occasion question and reload; “working  out” resumes exercise styling and excludes jeans, flip-flops and other tops');

  await resolve('outfits', 0, { kind: 'OUTFITS', outfits: [{ garmentIds: [other.id, pants.id, shoes.id], reason: 'A casual look.' }] });
  await b.until(`!!document.querySelector('.chat-error') && !document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate('document.querySelectorAll(".chat-outfit-card").length'), 0);
  await b.click('Try again'); await b.until('chatQA.outfits.length===2');
  assert.deepEqual((await payload(1)).request.requiredGarmentIds, [selectedRef]);
  const valid = { garmentIds: [tee.id, pants.id, shoes.id], reason: 'Casual graphic tee with grey trousers and comfortable running shoes.' };
  await resolve('outfits', 1, { kind: 'OUTFITS', outfits: [valid, valid, valid] });
  await b.until(`document.querySelectorAll('.chat-outfit-card').length===1 && !document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate('document.querySelectorAll(".outfit-chosen-label").length'), 1);
  const reason = await b.evaluate('document.querySelector(".outfit-reason").textContent');
  assert(reason.includes('For your workout:') && reason.includes(tee.label) && reason.includes('move freely'));
  assert(!reason.includes('running shoes'));
  checks.push('Wrong-shirt response is rejected; retry preserves the focus; identical combinations collapse to one marked outfit with grounded workout advice');
  if (await b.evaluate(`document.documentElement.dataset.theme==='dark'`)) await b.click('Use light mode');
  await b.screenshot('.local/focused-outfit/desktop.png');
  await b.click('Use dark mode');
  await b.screenshot('.local/focused-outfit/desktop-dark.png');
  for (const width of [390, 320]) {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert(await b.evaluate('[...document.querySelectorAll(".outfit-photo-strip img")].every(img=>img.getBoundingClientRect().height<=171)'));
    await b.screenshot(`.local/focused-outfit/mobile-${width}.png`);
  }
  checks.push('Compact cards fit 320px and 390px phone widths without horizontal overflow');

  // A new request must release the old focus; a one-shot request must carry its
  // newly selected focus through geocoding, weather lookup and argument loss.
  await b.evaluate(`chatQA.route('OUTFIT')`);
  await send('Choose an outfit for lunch. Skip weather.'); await b.until('chatQA.plans.length===1');
  await resolve('plans', 0, { action: 'OUTFIT', occasion: 'Lunch', town: null, day: 'TODAY', preferences: null, skipWeather: true });
  await b.until('chatQA.outfits.length===3');
  assert(!(await payload(2)).request.requiredGarmentIds);
  await resolve('outfits', 2, { kind: 'OUTFITS', outfits: [{ garmentIds: [other.id, pants.id, shoes.id], reason: 'Lunch outfit.' }] });
  await b.until(`!document.querySelector('.chat-working')`);
  await b.evaluate(`chatQA.route('OUTFIT')`);
  await send('What should I wear with my White graphic t-shirt for working out?'); await b.until('chatQA.plans.length===2');
  await resolve('plans', 1, { action: 'OUTFIT', occasion: 'Casual outing', town: null, day: 'TOMORROW', preferences: null, skipWeather: false });
  await b.until(`!document.querySelector('.chat-working') && document.body.textContent.includes('Which town will you be in?')`);
  await b.evaluate(`chatQA.route('OUTFIT')`);
  await send('Bangkok'); await b.until('chatQA.plans.length===3');
  await resolve('plans', 2, { action: 'OUTFIT', occasion: 'Casual outing', town: 'Bangkok', day: 'TOMORROW', preferences: null, skipWeather: false });
  await b.until('chatQA.outfits.length===4');
  const weatherFocus = await payload(3);
  assert(weatherFocus.request.weather && weatherFocus.selectionRequirements.gym);
  assert.deepEqual(weatherFocus.availableGarments.filter(p => p.tags.category === 'TOP').map(p => p.label), [tee.label]);
  await resolve('outfits', 3, { kind: 'OUTFITS', outfits: [valid] });
  await b.until(`!document.querySelector('.chat-working')`);
  // Follow-up style adjustments keep the same required piece through planning.
  await send('Same but more sporty. Skip weather.'); await b.until('chatQA.plans.length===4');
  await resolve('plans', 3, { action: 'OUTFIT', occasion: 'Working out', town: null, day: 'TODAY', preferences: 'More sporty', skipWeather: true });
  await b.until('chatQA.outfits.length===5');
  assert.deepEqual((await payload(4)).availableGarments.filter(p => p.tags.category === 'TOP').map(p => p.label), [tee.label]);
  await resolve('outfits', 4, { kind: 'OUTFITS', outfits: [valid] });
  await b.until(`!document.querySelector('.chat-working')`);
  await b.reload();
  await b.until(`!!window.chatQA && document.querySelectorAll('.chat-outfit-card').length===4`);
  assert.equal(await b.evaluate(`document.querySelectorAll('.outfit-chosen-label').length`), 3);
  checks.push('A fresh unrelated outfit releases focus; a direct workout request preserves shirt/activity through vague model arguments and real coordinator weather steps');
  assert.deepEqual(await read(), before);
  assert.equal(b.external.size, 0); assert.deepEqual(b.exceptions, []);
  await mkdir('.local/focused-outfit', { recursive: true });
  await writeFile('.local/focused-outfit/evidence.json', JSON.stringify({ kind: 'CONTROLLED_MODEL_AND_WEATHER', checks }, null, 2));
  checks.forEach(check => console.log('PASS: ' + check));
} catch (error) {
  console.error(await b.evaluate('({error:document.querySelector(".chat-error")?.textContent,plans:chatQA.plans.length,outfits:chatQA.outfits.length,buttons:[...document.querySelectorAll("button")].filter(el=>el.checkVisibility()).map(el=>el.textContent.trim())})').catch(() => ({})));
  throw error;
} finally { await b.close(); }
