import assert from 'node:assert/strict';
import { browserSession } from './browser-session.mjs';
const origin = 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const payload = async index => JSON.parse((await b.evaluate(`chatQA.outfits[${index}].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
const resolve = (queue,index,value) => b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
async function ask(text,index) {
  await b.evaluate(`chatQA.route('OUTFIT')`);
  await b.set('.chat-composer textarea',text); await b.click('Send message',true);
  await b.until(`chatQA.plans.length===${index+1}`);
  // Deliberately vague planner: the owner's original date intent must survive.
  await resolve('plans',index,{action:'OUTFIT',occasion:'Casual outing',town:null,day:'TODAY',preferences:null,skipWeather:true});
}
try {
  await b.send('Page.navigate',{url:origin+'/tests/browser/chat-harness.html'});
  await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent==='2'`);
  await b.click('Settings');await b.click('Delete all my data');await b.click('Delete everything');
  await b.until(`document.querySelector('.nav-count')?.textContent==='0' && !document.querySelector('.stylist-settings[open]')`);
  await b.click('Wardrobe');await b.click('Load 29 demo pieces');
  await b.until(`document.querySelector('.nav-count')?.textContent==='29'`,600);await b.click('Your stylist');
  const records=await b.evaluate(`(await chatQA.repository.listGarments()).value`);
  const item = fragment => records.find(piece=>piece.label.includes(fragment));
  const good=[item('Blue Oxford'),item('Beige Slim'),item('Penny Loafers')];
  const bad=[item('White Cotton'),item('Orange MT500'),item('Beach Flip')];
  await ask('Choose an outfit for a first date. Skip weather.',0);
  await b.until('chatQA.outfits.length===1');
  const sent = await payload(0);
  assert(sent.request.preferences.includes('first date'));
  assert(sent.availableGarments.every(piece=>!/hiking|cargo|running|flip-flops/i.test(piece.label)));
  await resolve('outfits',0,{kind:'OUTFITS',outfits:[{garmentIds:bad.map(p=>p.id),reason:'A date outfit.'}]});
  await b.until(`!!document.querySelector('.chat-error') && !document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`),0);
  await b.click('Try again');await b.until('chatQA.outfits.length===2');
  await resolve('outfits',1,{kind:'OUTFITS',outfits:[{garmentIds:good.map(p=>p.id),reason:'Wear orange hiking shorts and flip-flops.'}]});
  await b.until(`document.querySelectorAll('.chat-outfit-card').length===1 && !document.querySelector('.chat-working')`);
  const reason=await b.evaluate(`document.querySelector('.outfit-reason').textContent`);
  assert(reason.includes('Blue Oxford')&&!/hiking shorts|flip-flops/.test(reason));
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(good[2].id)},expectedRevision:1,availability:'LAUNDRY'})`);
  await ask('Give me another first date outfit. Skip weather.',1);await b.until('chatQA.outfits.length===3');
  const alternate=await payload(2);
  assert(!alternate.availableGarments.some(piece=>piece.label.includes('Penny Loafers')));
  await resolve('outfits',2,{kind:'OUTFITS',outfits:[{garmentIds:[good[0].id,good[1].id,item('Jack Purcell').id],reason:'An alternative.'}]});
  await b.until(`document.querySelectorAll('.chat-outfit-card').length===2 && !document.querySelector('.chat-working')`);
  assert(await b.evaluate(`document.querySelector('.chat-messages').textContent.includes('in the laundry')`));
  await b.reload();await b.until(`!!window.chatQA && document.querySelectorAll('.chat-outfit-card').length===2`);
  assert(await b.evaluate(`document.querySelector('.chat-messages').textContent.includes('in the laundry')`));
  await b.evaluate(`(async()=>{for(const piece of (await chatQA.repository.listGarments()).value.filter(piece=>piece.tags.category==='BOTTOM'))await chatQA.repository.setAvailability({id:piece.id,expectedRevision:piece.revision,availability:'LAUNDRY'})})()`);
  await ask('Choose an outfit for a first date. Skip weather.',0);
  await b.until(`!!document.querySelector('.chat-error') && !document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate('chatQA.outfits.length'),0,'No inference with missing bottoms');
  assert(await b.evaluate(`document.querySelector('.chat-error').textContent.includes('laundry')`));
  assert.equal(await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`),2);
  assert.equal(b.external.size,0);assert.deepEqual(b.exceptions,[]);
  console.log('PASS: first-date intent preserved; reported outfit blocked; explanation matches selected photos; laundry loafers replaced with available sneakers and explained; notices survive reload; missing bottoms stop inference with a clear message.');
} finally {await b.close();}
