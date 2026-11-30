// Actual UI and transactional IndexedDB; controlled model responses, synthetic clothes.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
let planCount = 0; let outfitCount = 0; let ambiguityAccessoryId;
const garments = () => b.evaluate('(await chatQA.repository.listGarments()).value');
const history = () => b.evaluate('(await chatQA.repository.listWearHistory()).value');
async function idle() { await b.until(`!document.querySelector('.chat-working')`); }
async function resolve(queue, index, value) { await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`); }
async function intent(text, action) {
  await b.evaluate(`chatQA.route(${JSON.stringify(action.action)})`);
  await b.set('.chat-composer textarea', text); await b.click('Send message');
  await b.until(`chatQA.plans.length===${++planCount}`); await resolve('plans', planCount - 1, action);
  if (action.action !== 'OUTFIT') await idle();
}
async function suggest(count = 1) {
  if (count > 1) ambiguityAccessoryId = await b.evaluate(`(async()=>{const g=(await chatQA.repository.listGarments()).value[0];const p=(await chatQA.repository.getPhoto(g.photoId)).value;const saved=await chatQA.repository.addReviewedGarment({label:'Synthetic optional accessory',tags:{category:'ACCESSORY',colors:[],styles:['casual'],pattern:null,occasionHints:[]},availability:'AVAILABLE',ownerApproved:true,tagOrigin:'MANUAL',photo:{blob:p.blob,mimeType:p.mimeType,width:p.width,height:p.height}});if(!saved.ok)throw new Error('Cannot seed accessory');return saved.value.id})()`);
  await intent('Choose an outfit for lunch. Skip weather.', { action: 'OUTFIT', occasion: 'Lunch', town: null, day: 'TODAY', preferences: null, skipWeather: true });
  await b.until(`chatQA.outfits.length===${++outfitCount}`);
  const ready = (await garments()).filter(piece => piece.availability === 'AVAILABLE');
  await resolve('outfits', outfitCount - 1, { kind: 'OUTFITS', outfits: Array.from({ length: count }, (_, i) => ({ garmentIds: ready.filter(piece => count === 1 || i > 0 || piece.tags.category !== 'ACCESSORY').map(piece => piece.id), reason: `A relaxed lunch choice ${i + 1}.` })) });
  await idle(); await b.until(`document.querySelectorAll('.chat-outfit-card').length>=${count}`);
}
async function reload() { await b.reload(); await b.until(`!!window.chatQA && !!document.querySelector('.chat-composer')`); planCount = 0; outfitCount = 0; }
try {
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent==='2'`);
  const initial = await garments(); const top = initial.find(piece => piece.tags.category === 'TOP'); const bottom = initial.find(piece => piece.tags.category === 'BOTTOM');
  await intent("I'll wear this", { action: 'WEAR_OUTFIT', outfitNumber: null });
  assert(!await b.evaluate(`!!document.querySelector('.wear-confirmation')`)); assert.deepEqual(await history(), []);
  await suggest(2);
  const beforeSelection = await garments();
  await intent("I'll wear this", { action: 'WEAR_OUTFIT', outfitNumber: null });
  assert(!await b.evaluate(`!!document.querySelector('.wear-confirmation')`));
  await intent('Wear the second outfit', { action: 'WEAR_OUTFIT', outfitNumber: 2 });
  assert(await b.evaluate(`!!document.querySelector('.wear-confirmation')`));
  assert.deepEqual(await garments(), beforeSelection); await b.click('Cancel'); assert.deepEqual(await history(), []);
  checks.push('Chat resolves only existing suggestions, asks which when ambiguous, and cancellation leaves availability/history unchanged');

  await b.evaluate(`chatQA.repository.deleteGarment({id:${JSON.stringify(ambiguityAccessoryId)},expectedRevision:1})`);
  await b.evaluate(`window.dispatchEvent(new Event('focus'))`); await b.until(`document.querySelector('.nav-count').textContent==='2'`);
  assert.deepEqual(await garments(), initial);
  await b.click('Wear this');
  const changed = await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(top.id)},expectedRevision:${top.revision},availability:'LAUNDRY'})`); assert(changed.ok);
  await b.click('Confirm outfit'); await idle();
  assert.deepEqual(await history(), []); assert.equal((await garments()).find(piece => piece.id === top.id).availability, 'LAUNDRY');
  const staleTop = (await garments()).find(piece => piece.id === top.id);
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(top.id)},expectedRevision:${staleTop.revision},availability:'AVAILABLE'})`);
  await b.click('New chat'); await suggest(); await b.click('Wear this');
  await b.evaluate('chatQA.failWear(true)'); await b.click('Confirm outfit'); await idle();
  assert.deepEqual(await history(), []); assert((await garments()).every(piece => piece.availability === 'AVAILABLE'));
  await b.evaluate('chatQA.failWear(false)'); await b.click('Wear this');
  await b.evaluate('chatQA.holdWear(true)'); await b.click('Confirm outfit');
  await b.until(`!!document.querySelector('.chat-working')`);
  assert(await b.evaluate(`document.querySelector('[aria-label="New chat"]').disabled && !document.querySelector('.chat-working button') && document.querySelector('.wear-confirmation button').disabled`));
  assert.deepEqual(await history(), []); await b.evaluate('chatQA.releaseWear()'); await idle(); await b.evaluate('chatQA.holdWear(false)');
  assert.equal((await history()).length, 1); assert((await garments()).every(piece => piece.availability === 'WEARING'));
  assert(await b.evaluate(`!!document.querySelector('.chat-outfit-card[data-stale=true]')&&[...document.querySelectorAll('.chat-outfit-card button')].every(b=>b.disabled)`));
  await b.screenshot('.local/wear-browser/wearing-desktop.png');
  checks.push('Stale and failed confirmations cannot partially write; an in-progress commit cannot be duplicated/cancelled; success marks every chosen piece WEARING and invalidates suggestions');

  await b.click('New chat'); assert(await b.evaluate(`!!document.querySelector('.active-wear')`));
  await reload(); await b.until(`!!document.querySelector('.active-wear')`);
  assert.equal((await history()).length, 1);
  await b.click('Wardrobe'); await b.click('Wearing'); await b.until(`document.querySelectorAll('.closet-tile').length===2`);
  assert(await b.evaluate(`[...document.querySelectorAll('.closet-status')].every(node=>node.textContent==='Wearing')`));
  await b.click('New chat');
  await intent("I'm done wearing this", { action: 'FINISH_WEAR' });
  await b.until(`!!document.querySelector('.finish-review')`);
  assert(await b.evaluate(`[...document.querySelectorAll('button')].find(button=>button.textContent.startsWith('Finish wearing')).disabled`));
  await b.click('Needs washing');
  assert(await b.evaluate(`[...document.querySelectorAll('button')].find(button=>button.textContent.startsWith('Finish wearing')).disabled`));
  await b.click('Keep wearing'); assert((await garments()).every(piece => piece.availability === 'WEARING'));
  await b.click('Done wearing'); await b.click('All need washing');
  await b.evaluate(`document.querySelector('.finish-piece[data-garment-id="${bottom.id}"] .finish-options button').click()`);
  await b.evaluate('chatQA.failWear(true)'); await b.click('Finish wearing'); await idle();
  assert((await garments()).every(piece => piece.availability === 'WEARING'));
  assert.equal((await history())[0].wear.finishedAt, null);
  assert(await b.evaluate(`document.querySelectorAll('.finish-options button[aria-pressed="true"]').length===2`));
  await b.screenshot('.local/wear-browser/finish-desktop.png');
  checks.push('Active wear survives new chat/reload; chat and button open the same finish review; every piece needs a choice and failures preserve the review without changing storage');

  await b.evaluate('chatQA.failWear(false)');
  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await b.click('Finish wearing'); await idle();
  assert.equal((await garments()).find(piece => piece.id === top.id).availability, 'LAUNDRY');
  assert.equal((await garments()).find(piece => piece.id === bottom.id).availability, 'AVAILABLE');
  let finished = (await history())[0]; assert(finished.wear.finishedAt); assert.equal(finished.wear.finishChoices.length, 2);
  assert(!await b.evaluate(`!!document.querySelector('.active-wear')`));
  await b.click('Rate outfit 4 out of 5'); assert.equal((await history())[0].rating, null);
  assert(await b.evaluate(`!!document.querySelector('.feedback-prompt')`), 'Choosing a rating keeps the unsaved review visible');
  await b.evaluate('chatQA.failWear(true)'); await b.click('Save feedback'); await idle(); assert.equal((await history())[0].rating, null);
  assert(await b.evaluate(`!!document.querySelector('.feedback-prompt') && document.querySelector('[aria-label="Rate outfit 4 out of 5"]').getAttribute('aria-pressed')==='true'`), 'Failed save preserves the chosen rating and retry');
  await b.evaluate('chatQA.failWear(false)'); await b.click('Save feedback'); await idle();
  assert.equal((await history())[0].rating.score, 4);
  await b.until(`!document.querySelector('.feedback-prompt')`);
  await b.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await reload(); await b.click('Wardrobe'); await b.until(`!!document.querySelector('.wear-history')`); await b.evaluate(`document.querySelector('.wear-history').open=true`);
  await b.until(`document.querySelector('.wear-history').innerText.includes('Your rating: 4 out of 5')`);
  await b.click('Rate outfit 5 out of 5'); await b.click('Save feedback'); await idle();
  assert.equal((await history())[0].rating.score, 5);
  assert(await b.evaluate(`!!document.querySelector('.wear-history .wear-feedback') && document.querySelector('.wear-history').innerText.includes('Rating saved: 5 out of 5.')`));
  await b.screenshot('.local/wear-browser/history-desktop.png');
  checks.push('Feedback closes after a successful save, remains selected after a failed save, and stays editable in Recently worn after reload; finish and feedback work offline');

  await b.click('New chat');
  const laundry = (await garments()).find(piece => piece.id === top.id);
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(top.id)},expectedRevision:${laundry.revision},availability:'AVAILABLE'})`);
  await suggest();
  const payload = JSON.parse((await b.evaluate(`chatQA.outfits[${outfitCount - 1}].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
  assert.equal(payload.ratings[0].score, 5); assert.equal(payload.recentWear.length, 1); assert(!JSON.stringify(payload).includes('photoId'));
  assert.equal(payload.stylingKnowledge.version, 'fashion-foundations-v1');
  assert(payload.stylingKnowledge.principles.some(principle=>principle.id==='feedback-and-rotation'));
  assert(payload.stylingKnowledge.principles.some(principle=>principle.id==='color-relationships'));
  await b.click('Wear this'); await b.click('Confirm outfit'); await idle(); await b.click('Done wearing'); await b.click('All ready to wear');
  const active = (await history()).find(entry => !entry.wear.finishedAt).wear;
  const elsewhere = await b.evaluate(`chatQA.repository.finishWear({wearRecordId:${JSON.stringify(active.id)},expectedRevision:${active.revision},items:${JSON.stringify(active.items.map(item => ({garmentId:item.garmentId,availability:'LAUNDRY'})))}})`); assert(elsewhere.ok);
  await b.click('Finish wearing'); await idle(); assert((await garments()).every(piece => piece.availability === 'LAUNDRY'));
  assert((await history()).every(entry => entry.wear.finishedAt));
  checks.push('Saved ratings/recent wear reach future bounded outfit prompts; an outfit finished elsewhere cannot be overwritten by an old review');

  // Restore an active session for responsive and delete-all acceptance.
  for (const piece of await garments()) await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(piece.id)},expectedRevision:${piece.revision},availability:'AVAILABLE'})`);
  await b.click('New chat'); await suggest(); await b.click('Wear this'); await b.click('Confirm outfit'); await idle(); await b.click('Done wearing');
  for (const width of [390, 320]) {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert(await b.evaluate(`[...document.querySelectorAll('.active-wear,.finish-review,.finish-options')].every(node=>node.scrollWidth<=node.clientWidth)`));
    await b.click('Settings'); await b.click('Dark'); await b.click('Close settings'); await b.screenshot(`.local/wear-browser/finish-dark-${width}.png`); await b.click('Settings'); await b.click('Light'); await b.click('Close settings');
  }
  await b.click('Settings'); await b.click('Delete all my data'); await b.click('Delete everything'); await idle();
  assert.deepEqual(await garments(), []); assert.deepEqual(await history(), []);
  assert(!await b.evaluate(`!!document.querySelector('.active-wear') || !!document.querySelector('.wear-feedback') || !!document.querySelector('.wear-confirmation')`));
  checks.push('Finish review fits 390px/320px and dark mode; confirmed Delete everything removes active wears, history and ratings as well as clothes');
  assert.equal(b.external.size, 0); assert.deepEqual(b.exceptions, []);
  await mkdir('.local/wear-browser', { recursive: true });
  await writeFile('.local/wear-browser/evidence.json', JSON.stringify({ checkedAt: new Date().toISOString(), scope: 'Actual UI/storage with synthetic model responses; offline finishing tested', checks, exceptions: b.exceptions }, null, 2));
  checks.forEach(check => console.log('PASS: ' + check));
} finally { await b.close(); }
