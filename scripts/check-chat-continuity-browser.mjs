// Actual tab visibility, chat coordinator, weather adapter and DB; controlled AI.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
async function message(text, route = 'OUTFIT') {
  await b.evaluate(`chatQA.route(${JSON.stringify(route)})`);
  await b.set('.chat-composer textarea', text); await b.click('Send message');
}
async function resolve(queue, index, output) {
  await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(output))}}})`);
}
async function switchAway() {
  const own = (await b.send('Target.getTargetInfo')).targetInfo.targetId;
  const other = (await b.send('Target.createTarget', { url: 'about:blank' })).targetId;
  await b.send('Target.activateTarget', { targetId: other });
  await b.until(`document.visibilityState==='hidden'`);
  return async () => { await b.send('Target.activateTarget', { targetId: own }); await b.until(`document.visibilityState==='visible'`); await b.send('Target.closeTarget', { targetId: other }); };
}
const action = { action: 'OUTFIT', occasion: 'Casual lunch', town: 'Bangkok', day: 'TODAY', time: '17:00', preferences: null, skipWeather: false };
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA&&document.querySelector('.nav-count')?.textContent==='2'`);
  const garments = await b.evaluate('(await chatQA.repository.listGarments()).value');
  const output = { kind: 'OUTFITS', outfits: [{ garmentIds: garments.map(item => item.id), reason: 'Blue shirt with Black trousers for lunch.' }] };
  await message('Help me choose an outfit for lunch at 5pm.'); await b.until('chatQA.plans.length===1');
  let back = await switchAway();
  assert.equal(await b.evaluate('chatQA.plans[0].signal.aborted'), false);
  await resolve('plans', 0, action); await b.until('chatQA.outfits.length===1');
  assert.equal(await b.evaluate('chatQA.outfits[0].signal.aborted'), false);
  await resolve('outfits', 0, output);
  await back(); await b.until(`!!document.querySelector('.chat-outfit-card')&&!document.querySelector('.chat-working')`);
  assert(!await b.evaluate(`document.querySelector('.chat-messages').innerText.includes('G2')`));
  checks.push('Real tab switch during planning and reasoning preserves both local requests and returns an outfit without an optional question');

  // Current outfit requests return a direct answer. Seed the older saved format
  // in localStorage to test continuity for people who already have those chats.
  await b.evaluate(`(()=>{
    const key = 'wardrobe-active-chat-v1';
    const saved = JSON.parse(localStorage.getItem(key));
    const result = saved.messages.at(-1);
    saved.messages[saved.messages.length - 1] = { id: result.id, role: 'assistant',
      text: 'Any preferred pants styles besides Black trousers?',
      outfitFollowup: result.outfits.output.proposals[0].request };
    localStorage.setItem(key, JSON.stringify(saved));
  })()`);
  await b.reload(); await b.until(`!!window.chatQA&&!!document.querySelector('.chat-message')`);
  assert.equal(await b.evaluate('chatQA.plans.length+chatQA.outfits.length+chatQA.weatherRequests.length'), 0);
  await message('no', 'WEATHER'); // Deliberately wrong fallback route must not be used.
  await b.until('chatQA.outfits.length===1');
  assert.equal(await b.evaluate('chatQA.plans.length'), 0); assert.equal(await b.evaluate('chatQA.weatherRequests.length'), 0);
  const payload = JSON.parse((await b.evaluate('chatQA.outfits[0].request.contents[0].parts[0].text')).split('\n\n').at(-1));
  assert.equal(payload.request.occasion, 'Casual lunch'); assert.equal(payload.request.time, '17:00');
  assert.equal(payload.request.weather.source, 'OPEN_METEO'); assert(payload.request.preferences.includes('No additional clothing preferences'));
  back = await switchAway(); assert.equal(await b.evaluate('chatQA.outfits[0].signal.aborted'), false);
  await resolve('outfits', 0, output); await back();
  await b.until(`!!document.querySelector('.chat-outfit-card')&&!document.querySelector('.chat-working')`);
  checks.push('No after a saved outfit clarification resumes the original occasion/time/forecast directly, without a weather-only detour or a repeated forecast; result survives hidden-tab completion');
  await message('Choose another outfit. Skip weather.'); await b.until('chatQA.plans.length===1');
  back = await switchAway();
  await b.evaluate(`chatQA.plans[0].resolve({response:{inferenceSource:'on_device',text:()=>'{invalid'}})`);
  await back(); await b.until(`!!document.querySelector('.chat-error')&&!document.querySelector('.chat-working')`);
  const count = await b.evaluate(`document.querySelectorAll('.chat-message.user').length`);
  await b.click('Continue request'); await b.until('chatQA.plans.length===2');
  assert.equal(await b.evaluate(`document.querySelectorAll('.chat-message.user').length`), count);
  await resolve('plans', 1, { ...action, town: null, skipWeather: true }); await b.until('chatQA.outfits.length===2');
  await resolve('outfits', 1, output); await b.until(`document.querySelectorAll('.chat-outfit-card').length===2&&!document.querySelector('.chat-working')`);
  checks.push('A failed local plan exposes Continue request; a fresh gesture resumes it without duplicating the user message, losing old choices or automatically retrying');
  await message('Choose another outfit. Skip weather.'); await b.until('chatQA.plans.length===3');
  await b.click('New chat'); await resolve('plans', 2, action);
  await b.until(`!!document.querySelector('.stylist-welcome')`);
  assert.equal(await b.evaluate('chatQA.outfits.length'), 2);
  await message('Choose an outfit. Skip weather.'); await b.until('chatQA.plans.length===4');
  await b.reload(); await b.until(`!!window.chatQA&&!!document.querySelector('.chat-error')`);
  assert.equal(await b.evaluate('chatQA.plans.length+chatQA.outfits.length'), 0);
  await b.click('Continue request'); await b.until('chatQA.plans.length===1');
  assert.equal(await b.evaluate(`document.querySelectorAll('.chat-message.user').length`), 1);
  await resolve('plans', 0, { ...action, town: null, skipWeather: true }); await b.until('chatQA.outfits.length===1');
  await resolve('outfits', 0, output); await b.until(`!!document.querySelector('.chat-outfit-card')&&!document.querySelector('.chat-working')`);
  checks.push('A discarded/reloaded tab offers explicit continuation of its unanswered user message, without replaying pending work automatically or duplicating text');
  const beforeChoice = await b.evaluate('(await chatQA.repository.listGarments()).value');
  const questionSnapshot = await b.evaluate(`(()=>{
    const key = 'wardrobe-active-chat-v1';
    const saved = JSON.parse(localStorage.getItem(key));
    saved.messages.push(
      { id: crypto.randomUUID(), role: 'user', text: 'Help me choose an outfit for today.' },
      { id: crypto.randomUUID(), role: 'assistant', text: 'Could you clarify your pants preferences?',
        outfitFollowup: { occasion: 'Casual lunch', time: '17:00' } },
    );
    localStorage.setItem(key, JSON.stringify(saved));
    return saved;
  })()`);
  await b.reload();
  await b.until(`!!window.chatQA && document.querySelector('.chat-messages')?.innerText.includes('Could you clarify your pants preferences?')`);
  await message('just use the avaliable pant', 'AVAILABILITY');
  await b.until('chatQA.outfits.length===1');
  assert.equal(await b.evaluate('chatQA.plans.length'), 0);
  const choicePayload = JSON.parse((await b.evaluate('chatQA.outfits[0].request.contents[0].parts[0].text')).split('\n\n').at(-1));
  assert(choicePayload.request.preferences.includes('just use the avaliable pant'));
  assert(choicePayload.request.preferences.includes('not a wardrobe-status change'));
  assert(!await b.evaluate(`!!document.querySelector('.chat-confirmation')`));
  await resolve('outfits', 0, output); await b.until(`document.querySelectorAll('.chat-outfit-card').length===2&&!document.querySelector('.chat-working')`);
  assert.deepEqual(await b.evaluate('(await chatQA.repository.listGarments()).value'), beforeChoice);
  assert(!await b.evaluate(`[...document.querySelectorAll('.message-text')].at(-1).textContent.includes('ready to wear')`));
  checks.push('Reported available-pant reply, including the typo, bypasses a deliberately wrong AVAILABILITY route, produces an outfit and leaves all wardrobe records unchanged');
  await b.evaluate(`localStorage.setItem('wardrobe-active-chat-v1',JSON.stringify({...${JSON.stringify(questionSnapshot)},messages:[...${JSON.stringify(questionSnapshot.messages)},{id:crypto.randomUUID(),role:'user',text:'just use the available pant'},{id:crypto.randomUUID(),role:'assistant',text:'White and black sneakers: ready to wear.'}]}))`);
  await b.reload(); await b.until(`!!window.chatQA&&document.querySelector('.chat-messages')?.innerText.includes('White and black sneakers: ready to wear.')`);
  await message('just use the available pant', 'AVAILABILITY'); await b.until('chatQA.outfits.length===1');
  assert.equal(await b.evaluate('chatQA.plans.length'),0);
  await resolve('outfits',0,output); await b.until(`document.querySelectorAll('.chat-outfit-card').length===2&&!document.querySelector('.chat-working')`);
  assert.deepEqual(await b.evaluate('(await chatQA.repository.listGarments()).value'),beforeChoice);
  checks.push('Reloading the exact older broken conversation retains the outstanding outfit goal; repeating the pants answer recovers an outfit without New chat or record changes');
  assert.equal(b.external.size, 0); assert.deepEqual(b.exceptions, []);
  checks.push('Explicit New chat still cancels pending work and ignores late results; all tests use synthetic data and no external page requests');
  await mkdir('.local/chat-continuity-browser', { recursive: true });
  await writeFile('.local/chat-continuity-browser/evidence.json', JSON.stringify({ checkedAt: new Date().toISOString(), scope: 'ACTUAL_TAB_SWITCHES_CONTROLLED_AI', checks }, null, 2));
  checks.forEach(check => console.log('PASS: ' + check));
} finally { await b.close(); }
