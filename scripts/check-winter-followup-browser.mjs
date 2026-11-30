import assert from 'node:assert/strict';
import { browserSession } from './browser-session.mjs';
const origin='http://127.0.0.1:5173';
const b=await browserSession({origin});
const payload=async i=>JSON.parse((await b.evaluate(`chatQA.outfits[${i}].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
async function send(text){await b.set('.chat-composer textarea',text);await b.click('Send message',true);}
async function finish(index){
  const p=await payload(index);
  assert.equal(p.request.temperatureC,5);assert.equal(p.request.weather,undefined);assert(p.selectionRequirements.needsLayer);
  const refs=['Charcoal Long-Sleeve Turtleneck','UNIQLO Black Slim Chino Pants','Brown Lace-Up Hiking Boots','Simond Black MT500 Hooded Down Jacket'].map(label=>p.availableGarments.find(g=>g.label===label)?.id);
  assert(refs.every(Boolean));
  const output={kind:'OUTFITS',outfits:[{top:refs[0],bottom:refs[1],shoes:refs[2],layer:refs[3],reason:'A layered winter combination.'}]};
  await b.evaluate(`chatQA.outfits[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(output))}}})`);
  await b.until(`!document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate('chatQA.weatherRequests.length'),0,'No forecast replaces the entered temperature');
  assert.equal(await b.evaluate('chatQA.photoRequests.length'),0);
}
try{
  await b.send('Page.navigate',{url:origin+'/tests/browser/chat-harness.html'});
  await b.until('!!window.chatQA');
  await b.evaluate(`(async()=>{await chatQA.repository.deleteAllLocalData();await (await import('/src/features/wardrobe/demoWardrobe.ts')).loadDemoWardrobe(chatQA.repository);localStorage.setItem('wardrobe-ui-settings-v1',JSON.stringify({schemaVersion:1,theme:'light',town:{id:1,name:'Bangkok',country:'Thailand',admin1:'Bangkok',latitude:13.75,longitude:100.5,timezone:'Asia/Bangkok'}}));})()`);
  await b.reload();await b.until(`!!window.chatQA&&document.querySelector('.nav-count')?.textContent==='29'`);
  await send('I’m going out in winter, and it’s 5°C. What should I wear?');
  await b.until('chatQA.outfits.length===1');assert.equal(await b.evaluate('chatQA.plans.length'),0);
  await finish(0);
  await b.reload();await b.until(`!!window.chatQA&&document.querySelectorAll('.chat-outfit-card').length===1`);
  await send('Same but more casual');await b.until('chatQA.outfits.length===1');await finish(0);
  // Recreate the screenshot's old unannotated clarification, then reload it.
  await b.evaluate(`localStorage.setItem('wardrobe-active-chat-v1',JSON.stringify({schemaVersion:1,messages:[{id:crypto.randomUUID(),role:'user',text:'I’m going out in winter, and it’s 5°C. What should I wear?'},{id:crypto.randomUUID(),role:'assistant',text:'What are you planning to do?'}]}))`);
  await b.reload();await b.until(`!!window.chatQA&&document.querySelector('.chat-messages').textContent.includes('planning')`);
  await send('just for walking');await b.until('chatQA.outfits.length===1');
  assert((await payload(0)).request.preferences.includes('walking'));
  assert.equal(await b.evaluate('chatQA.plans.length'),0,'Clarification resumes the original outfit directly');
  await finish(0);
  assert(await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length===1&&!document.querySelector('.forecast-card')`));
  // A new standalone weather question must still take the weather route.
  await b.evaluate(`chatQA.route('WEATHER')`);await send('What is the weather in Bangkok?');await b.until('chatQA.plans.length===1');
  await b.evaluate(`chatQA.plans[0].resolve({response:{inferenceSource:'on_device',text:()=>JSON.stringify({action:'WEATHER',town:'Bangkok',day:'TODAY'})}})`);
  await b.until(`!document.querySelector('.chat-working')&&chatQA.weatherRequests.length>0`);
  assert.equal(b.external.size,0);assert.deepEqual(b.exceptions,[]);
  console.log('PASS: entered 5°C bypasses the saved Bangkok forecast; context survives reload and style adjustments; the exact winter → walking clarification resumes outfit selection at 5°C; explicit new weather questions still work.');
}finally{await b.close();}
