import assert from 'node:assert/strict';
import { browserSession } from './browser-session.mjs';
const origin='http://127.0.0.1:5173';
const b=await browserSession({origin});
const send=async text=>{await b.set('.chat-composer textarea',text);await b.click('Send message',true);};
const waitIdle=()=>b.until(`!document.querySelector('.chat-working')`);
const resolve=async(queue,index,value,source='on_device')=>b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:${JSON.stringify(source)},text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
const payload=async(queue,index)=>JSON.parse((await b.evaluate(`chatQA.${queue}[${index}].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
async function select(queue,index,names,source='on_device'){
  const p=await payload(queue,index),refs=names.map(label=>p.availableGarments.find(g=>g.label===label)?.id);assert(refs.every(Boolean),JSON.stringify({names,refs}));
  const [top,bottom,shoes,layer]=refs;
  await resolve(queue,index,{kind:'OUTFITS',outfits:[{top,bottom,shoes,...(layer?{layer}:{}),reason:'Add glasses to make your profile better, with a scarf and waterproof boots.'}]},source);
}
try{
  await b.send('Page.navigate',{url:origin+'/tests/browser/chat-harness.html?cloud=1'});await b.until('!!window.chatQA');
  await b.evaluate(`(async()=>{await chatQA.repository.deleteAllLocalData();await (await import('/src/features/wardrobe/demoWardrobe.ts')).loadDemoWardrobe(chatQA.repository);localStorage.setItem('wardrobe-active-chat-v1',JSON.stringify({schemaVersion:1,messages:[{id:crypto.randomUUID(),role:'user',text:'Winter at 5°C. What should I wear?'},{id:crypto.randomUUID(),role:'assistant',text:'An earlier winter suggestion.'},{id:crypto.randomUUID(),role:'user',text:'It’s raining today. Suggest an outfit for running errands.'},{id:crypto.randomUUID(),role:'assistant',text:'A waterproof jacket, jeans, waterproof boots and a scarf. Do you want a different outfit?'}]}));})()`);
  await b.reload();await b.until(`!!window.chatQA&&document.querySelector('.nav-count')?.textContent==='29'`);
  await send("can u suggest me from what's avaliable in my wardrobe?");await b.until('chatQA.outfits.length===1');
  const rain=await payload('outfits',0);assert.match(rain.request.occasion,/errands/);assert.equal(rain.request.temperatureC,undefined);assert.equal(rain.selectionRequirements.gym,false);assert.equal(rain.selectionRequirements.rain,true);
  assert.equal(await b.evaluate('chatQA.plans.length'),0);
  await select('outfits',0,['UNIQLO White Linen Shirt','UNIQLO Beige Slim Chino Pants','Converse White Jack Purcell Sneakers','UNIQLO Black BLOCKTECH Hooded Parka']);await waitIdle();
  assert.equal(await b.evaluate('!!document.querySelector(".closet-view")'),false);
  const reason=await b.evaluate(`document.querySelector('.chat-outfit-card').textContent`);assert.doesNotMatch(reason,/glasses|profile better|scarf|waterproof boots/);
  // A locally rejected interpretation offers a review, rather than prose or navigation.
  await send('Suggest an outfit for a first date, skip weather');await b.until('chatQA.plans.length===1');
  await resolve('plans',0,{action:'REPLY',text:'Wear hiking shorts and flip-flops.'});await b.until('!!document.querySelector(".cloud-review")');
  assert.equal(await b.evaluate('chatQA.cloudPlans.length'),0);assert.equal(await b.evaluate('chatQA.photoRequests.length'),0);
  const review=await b.evaluate(`document.querySelector('.cloud-review pre').textContent`);assert.match(review,/first date/);assert.doesNotMatch(review,/photoId|inlineData|personalization|ratings/);
  await b.click('Keep it local',true);await waitIdle();assert.match(await b.evaluate(`document.querySelector('.chat-error').textContent`),/declined or its approval expired/);
  assert.equal(await b.evaluate('chatQA.cloudPlans.length'),0);
  await b.click('Continue request',true);await b.until('chatQA.plans.length===2');await resolve('plans',1,{action:'SHOW_WARDROBE'});await b.until('!!document.querySelector(".cloud-review")');
  await b.click('Use cloud for this request',true);await b.until('chatQA.cloudPlans.length===1');
  await resolve('cloudPlans',0,{action:'OUTFIT',occasion:'Gym workout',town:null,day:'TODAY',preferences:'gym training',skipWeather:true},'in_cloud');await b.until('chatQA.outfits.length===2');
  const dateRequest=await payload('outfits',1);assert.match(dateRequest.request.occasion,/first date/);assert.equal(dateRequest.selectionRequirements.gym,false);
  await resolve('outfits',1,{kind:'OUTFITS',outfits:[{garmentIds:['invented'],reason:'Made up.'}]});await b.until('!!document.querySelector(".cloud-review")');
  assert.equal(await b.evaluate('chatQA.cloudOutfits.length'),0);await b.click('Use cloud for this request',true);await b.until('chatQA.cloudOutfits.length===1');
  const cp=await payload('cloudOutfits',0);assert.equal(cp.personalization,undefined);assert.deepEqual(cp.recentWear,[]);assert.deepEqual(cp.ratings,[]);
  await select('cloudOutfits',0,['UNIQLO White Linen Shirt','UNIQLO Beige Slim Chino Pants','Black Leather Penny Loafers'],'in_cloud');await waitIdle();
  assert.equal(await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`),2);
  await b.reload();await b.until(`!!window.chatQA&&document.querySelectorAll('.chat-outfit-card').length===2`);
  assert.equal(await b.evaluate('chatQA.cloudPlans.length+chatQA.cloudOutfits.length'),0);assert.equal(await b.evaluate('!!document.querySelector(".cloud-review")'),false);
  // An uncertain route escalates; a cloud answer cannot invent a destructive command.
  await b.evaluate(`chatQA.route('UNCERTAIN')`);await send('Could you help me decide what I mean?');await b.until('!!document.querySelector(".cloud-review")');await b.click('Use cloud for this request',true);await b.until('chatQA.cloudPlans.length===1');
  const id=await b.evaluate('(await chatQA.repository.listGarments()).value[0].id');await resolve('cloudPlans',0,{action:'DELETE',garmentId:id},'in_cloud');await waitIdle();
  assert.equal(await b.evaluate(`!!document.querySelector('.chat-confirmation')`),false);assert.equal(await b.evaluate('(await chatQA.repository.listGarments()).value.length'),29);
  assert.match(await b.evaluate(`document.querySelector('.chat-error').textContent`),/Cloud returned an answer that did not pass/);
  await b.evaluate(`chatQA.route('UNCERTAIN')`);await send('Can you help with that uncertain thing?');await b.until('!!document.querySelector(".cloud-review")');await b.click('Stop',true);await waitIdle();assert.equal(await b.evaluate('chatQA.cloudPlans.length'),1);assert.equal(await b.evaluate('!!document.querySelector(".cloud-review")'),false);
  await b.evaluate(`(()=>{chatQA.cloudUnavailable(true);chatQA.route('UNCERTAIN')})()`);await send('Could you understand this new request?');await waitIdle();assert.equal(await b.evaluate('!!document.querySelector(".cloud-review")'),false);assert.match(await b.evaluate(`document.querySelector('.chat-error').textContent`),/Cloud help couldn’t complete/);
  // A cloud preparation failure must replace the earlier local error, even
  // when failure occurs before approval and therefore produces no network call.
  await b.evaluate(`(()=>{chatQA.cloudUnavailable(false);chatQA.cloudFailure('CLOUD_NOT_CONFIGURED',null)})()`);
  await send('Suggest an outfit for a summer evening, skip weather');await b.until('chatQA.plans.length===1');
  await resolve('plans',0,{action:'SHOW_WARDROBE'});await waitIdle();
  assert.match(await b.evaluate(`document.querySelector('.chat-error').textContent`),/not configured in this build/);
  assert.equal(await b.evaluate('!!document.querySelector(".cloud-review")'),false);
  // Actual outfit selection follows the same diagnostic path after approval.
  await b.evaluate(`chatQA.cloudFailure(null,'CLOUD_ATTESTATION_FAILED')`);
  await send("just use what's available");await b.until('chatQA.outfits.length===1');
  await resolve('outfits',0,{kind:'OUTFITS',outfits:[{garmentIds:['invented'],reason:'Invalid local selection'}]});
  await b.until('!!document.querySelector(".cloud-review")');await b.click('Use cloud for this request',true);await waitIdle();
  assert.match(await b.evaluate(`document.querySelector('.chat-error').textContent`),/stopped at Firebase App Check before outfit generation/);
  assert.equal(await b.evaluate('chatQA.cloudOutfits.length'),0);
  await b.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert.equal(await b.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.equal(b.external.size,0);assert.deepEqual(b.exceptions,[]);
  console.log('PASS: screenshot rainy-errands continuation stays local and in chat; decline/approval/cancellation/unavailable cloud; cloud interpretation and outfit selection use validated wardrobe data; invalid mutations refused; cloud cards restore without replay; mobile fits; no external requests.');
}finally{await b.close();}
