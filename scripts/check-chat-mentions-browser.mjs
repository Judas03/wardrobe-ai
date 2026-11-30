// Real chat UI/coordinator/storage with controlled local-model responses.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
async function resolve(queue, index, output) {
  await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(output))}}})`);
}
async function send(text, route) {
  await b.evaluate(`chatQA.route(${JSON.stringify(route)})`);
  await b.set('.chat-composer textarea', text); await b.click('Send message');
}
async function pick(prefix, query, option = 0) {
  await b.set('.chat-composer textarea', prefix + '@' + query);
  await b.until(`document.querySelectorAll('.clothing-mentions [role=option]').length>${option}`);
  await b.evaluate(`document.querySelectorAll('.clothing-mentions [role=option]')[${option}].click()`);
  await b.until(`document.querySelector('.chat-composer textarea').value.includes('@"')&&!document.querySelector('.clothing-mentions')`);
  return b.evaluate(`document.querySelector('.chat-composer textarea').value`);
}
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA&&document.querySelector('.nav-count')?.textContent==='2'`);
  await b.evaluate(`(async()=>{const g=(await chatQA.repository.listGarments()).value[0];const p=(await chatQA.repository.getPhoto(g.photoId)).value;await chatQA.repository.addReviewedGarment({label:'White sneakers',tags:{category:'SHOES',colors:['white'],pattern:'solid',styles:[],occasionHints:[]},ownerApproved:true,availability:'AVAILABLE',tagOrigin:'MANUAL',photo:{blob:p.blob,width:p.width,height:p.height,mimeType:p.mimeType}})})()`);
  await b.send('Page.bringToFront'); await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
  await b.until(`document.querySelector('.nav-count')?.textContent==='3'`);
  const pieces = await b.evaluate('(await chatQA.repository.listGarments()).value');
  const pants = pieces.find(item => item.tags.category === 'BOTTOM');
  const shoes = pieces.find(item => item.tags.category === 'SHOES');
  const outfit = {kind:'OUTFITS',outfits:[{garmentIds:pieces.map(item=>item.id),reason:'Your owned shirt, trousers and sneakers for lunch.'}]};
  const request = {action:'OUTFIT',occasion:'Lunch',town:null,day:'TODAY',preferences:null,skipWeather:true};
  await send('Help me choose an outfit for lunch. Skip weather.', 'OUTFIT'); await b.until('chatQA.plans.length===1');
  await resolve('plans',0,request); await b.until('chatQA.outfits.length===1');
  const before = await b.evaluate('(await chatQA.repository.listGarments()).value');
  await resolve('outfits',0,outfit); await b.until(`!!document.querySelector('.chat-outfit-card')&&!document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate('chatQA.plans.length'),1);
  assert.equal(await b.evaluate('chatQA.weatherRequests.length'),0);
  assert.equal(await b.evaluate(`document.querySelectorAll('.chat-outfit-card .outfit-photo-strip img').length`),3);
  assert.deepEqual(await b.evaluate('(await chatQA.repository.listGarments()).value'),before);
  assert(!await b.evaluate(`!!document.querySelector('.chat-confirmation')`));
  checks.push('Direct outfit request renders a complete three-piece outfit without an optional preference question and never changes sneakers or wardrobe status');

  let text = await pick('Put ', 'trous');
  assert(text.includes('@"Black trousers"'));
  await b.click('Wardrobe'); await b.until(`!!document.querySelector('.closet-view')`);
  await b.click('Your stylist'); await b.until(`!!document.querySelector('.chat-composer')`);
  assert.equal(await b.evaluate(`document.querySelector('.chat-composer textarea').value`),text);
  await b.set('.chat-composer textarea',text+'in the laundry'); await b.evaluate(`chatQA.route('AVAILABILITY')`); await b.click('Send message'); await b.until('chatQA.plans.length===2');
  const data=JSON.parse((await b.evaluate('chatQA.plans[1].request.contents[0].parts[0].text')).split('\n\n').at(-1));
  assert.deepEqual(data.mentions,[{garmentId:pants.id,token:'@"Black trousers"'}]);
  await resolve('plans',1,{action:'AVAILABILITY',garmentId:shoes.id,status:'LAUNDRY'});
  await b.until(`!!document.querySelector('.chat-error')&&!document.querySelector('.chat-working')`);
  assert(!await b.evaluate(`!!document.querySelector('.chat-confirmation')`)); assert.deepEqual(await b.evaluate('(await chatQA.repository.listGarments()).value'),before);
  // Restore pending user text/mention, then explicitly continue it. No auto replay.
  await b.reload(); await b.until(`!!window.chatQA&&!!document.querySelector('.chat-error')`);
  assert.equal(await b.evaluate('chatQA.plans.length'),0);
  await b.evaluate(`chatQA.route('AVAILABILITY')`); await b.click('Continue request'); await b.until('chatQA.plans.length===1');
  const restored=JSON.parse((await b.evaluate('chatQA.plans[0].request.contents[0].parts[0].text')).split('\n\n').at(-1));
  assert.equal(restored.mentions[0].garmentId,pants.id);
  await resolve('plans',0,{action:'AVAILABILITY',garmentId:pants.id,status:'LAUNDRY'});
  await b.until(`!!document.querySelector('.chat-confirmation')&&!document.querySelector('.chat-working')`);
  assert((await b.evaluate(`document.querySelector('.chat-confirmation').innerText`)).includes('black trousers'));
  assert.deepEqual(await b.evaluate('(await chatQA.repository.listGarments()).value'),before);
  await b.click('Confirm'); await b.until(`!document.querySelector('.chat-confirmation')&&!document.querySelector('.chat-working')`);
  const after=await b.evaluate('(await chatQA.repository.listGarments()).value');
  assert.equal(after.find(item=>item.id===pants.id).availability,'LAUNDRY'); assert.deepEqual(after.find(item=>item.id===shoes.id),shoes);
  checks.push('Photo/name picker binds the exact trousers; a wrong sneaker response is rejected; reload preserves the binding and requires Continue request and Confirm before only the trousers change');

  // A status question about a mentioned garment cannot become a status change.
  text=await pick('Is ', 'trous'); await b.set('.chat-composer textarea',text+'clean?'); await b.evaluate(`chatQA.route('AVAILABILITY')`); await b.click('Send message');
  await b.until(`!!document.querySelector('.chat-error')&&!document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate('chatQA.plans.length'),1); assert(!await b.evaluate(`!!document.querySelector('.chat-confirmation')`));
  checks.push('A mentioned status question is rejected as a write even when the controlled classifier deliberately chooses AVAILABILITY');

  // Keyboard selection and editing out a mention must not retain its target.
  const userCount = await b.evaluate(`document.querySelectorAll('.chat-message.user').length`);
  await b.set('.chat-composer textarea','Rename @shirt'); await b.until(`document.querySelectorAll('.clothing-mentions [role=option]').length===1`);
  await b.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13}); await b.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await b.until(`document.querySelector('.chat-composer textarea').value.includes('@"Blue shirt"')`);
  assert.equal(await b.evaluate(`document.querySelectorAll('.chat-message.user').length`),userCount);
  await b.set('.chat-composer textarea','Hello'); await b.evaluate(`chatQA.route('REPLY')`); await b.click('Send message'); await b.until('chatQA.plans.length===2');
  const edited=JSON.parse((await b.evaluate('chatQA.plans[1].request.contents[0].parts[0].text')).split('\n\n').at(-1)); assert.deepEqual(edited.mentions,[]);
  await resolve('plans',1,{action:'REPLY',text:'Hello!'}); await b.until(`!document.querySelector('.chat-working')`);
  checks.push('Enter selects a mention without sending; editing out its token removes the bound target');

  // Two pieces with identical names still have distinct selected targets.
  await b.evaluate(`(async()=>{const p=(await chatQA.repository.getPhoto(${JSON.stringify(pants.photoId)})).value;await chatQA.repository.addReviewedGarment({label:'Black trousers',tags:${JSON.stringify(pants.tags)},ownerApproved:true,availability:'AVAILABLE',tagOrigin:'MANUAL',photo:{blob:p.blob,width:p.width,height:p.height,mimeType:p.mimeType}});window.dispatchEvent(new Event('focus'))})()`);
  await b.until(`document.querySelector('.nav-count')?.textContent==='4'`);
  const duplicate=(await b.evaluate('(await chatQA.repository.listGarments()).value')).find(item=>item.tags.category==='BOTTOM'&&item.id!==pants.id);
  text=await pick('Rename ','trous',1);
  assert(text.includes('@"Black trousers (2)"'));
  await b.set('.chat-composer textarea',text+'to Weekend trousers'); await b.evaluate(`chatQA.route('RENAME')`); await b.click('Send message'); await b.until('chatQA.plans.length===3');
  const duplicatePlan=JSON.parse((await b.evaluate('chatQA.plans[2].request.contents[0].parts[0].text')).split('\n\n').at(-1));
  assert.equal(duplicatePlan.mentions[0].garmentId,duplicate.id);
  await resolve('plans',2,{action:'RENAME',garmentId:duplicate.id,label:'Weekend trousers'}); await b.until(`!!document.querySelector('.chat-confirmation')&&!document.querySelector('.chat-working')`);
  await b.click('Cancel');
  assert((await b.evaluate('(await chatQA.repository.listGarments()).value')).filter(item=>item.label==='Black trousers').length===2);
  checks.push('Duplicate names show distinct numbered tokens; selecting the second pair binds its ID and cancel leaves both records untouched');

  await b.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.set('.chat-composer textarea','@'); await b.until(`document.querySelectorAll('.clothing-mentions [role=option]').length===4`);
  assert.equal(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth`),true);
  await b.screenshot('.local/chat-mentions-browser/mobile-picker.png');
  await b.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await b.screenshot('.local/chat-mentions-browser/desktop-picker.png');
  assert.deepEqual(b.exceptions,[]); assert.equal(b.external.size,0);
  checks.push('390px and desktop mention picker fit the viewport; controlled checks use synthetic photos and no external requests');
  await mkdir('.local/chat-mentions-browser',{recursive:true});
  await writeFile('.local/chat-mentions-browser/evidence.json',JSON.stringify({checkedAt:new Date().toISOString(),scope:'CONTROLLED_AI_REAL_UI_AND_STORAGE',checks},null,2));
  checks.forEach(check=>console.log('PASS: '+check));
} finally { await b.close(); }
