// Synthetic model/forecast responses; actual chat coordinator, selection grammar and IndexedDB.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';
const origin=process.env.WARDROBE_TEST_ORIGIN??'http://127.0.0.1:5173';
const b=await browserSession({origin}); const checks=[];
const read=()=>b.evaluate('(await chatQA.repository.listGarments()).value');
async function resolve(queue,index,value){await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`);}
async function send(message,index,occasion){
  await b.evaluate(`chatQA.route('OUTFIT')`);await b.set('.chat-composer textarea',message);await b.click('Send message');await b.until(`chatQA.plans.length===${index+1}`);
  await resolve('plans',index,{action:'OUTFIT',occasion,town:'Bangkok',day:'TOMORROW',preferences:null,skipWeather:false});
}
try {
  await b.send('Page.navigate',{url:origin+'/tests/browser/chat-harness.html'});await b.until(`!!window.chatQA&&document.querySelector('.nav-count')?.textContent==='2'`);
  await b.evaluate(`(async()=>{const first=(await chatQA.repository.listGarments()).value[0];const photo=(await chatQA.repository.getPhoto(first.photoId)).value;
    for(const [label,category] of [['Black hoodie','LAYER'],['Blue button-up shirt','TOP'],['Tailored trousers','BOTTOM'],['White sneakers','SHOES'],['Grey shorts','BOTTOM'],['White clogs','SHOES'],['Black track pants','BOTTOM']]){
      const result=await chatQA.repository.addReviewedGarment({label,tags:{category,colors:[],pattern:'solid',styles:[],occasionHints:[]},ownerApproved:true,availability:'AVAILABLE',tagOrigin:'MANUAL',photo:{blob:photo.blob,width:photo.width,height:photo.height,mimeType:photo.mimeType}});if(!result.ok)throw Error(result.error.code);
    }window.dispatchEvent(new Event('focus'));
  })()`);
  await b.until(`document.querySelector('.nav-count')?.textContent==='9'`);const before=await read();
  const top=before.find(p=>p.label==='Blue shirt'),bottom=before.find(p=>p.label==='Black trousers'),layer=before.find(p=>p.tags.category==='LAYER'),shoe=before.find(p=>p.label==='White sneakers');
  for(const [index,min,max] of [[0,7,17],[1,12,21]]){
    await b.evaluate(`chatQA.forecast(${min},${max})`);
    await send('can i get outfit for tomorrow?',index,'Everyday outing');
    const count=index===0?1:3;await b.until(`chatQA.outfits.length===${count}`);
    const payload=JSON.parse((await b.evaluate(`chatQA.outfits[${count-1}].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
    assert.equal(payload.request.weather.temperatureMinC,min);assert.equal(payload.selectionRequirements.needsLayer,true);
    assert(!payload.availableGarments.some(p=>/shorts|clogs/i.test(p.label)));
    const constraint=await b.evaluate(`chatQA.outfits[${count-1}].constraint`);
    assert(constraint.anyOf[0].properties.outfits.items.anyOf.every(body=>body.required.includes('layer')));
    if(index===0){
      await resolve('outfits',0,{kind:'OUTFITS',outfits:[{garmentIds:[top.id,bottom.id,shoe.id],reason:'Light clothes.'}]});
      await b.until(`!!document.querySelector('.chat-error')&&!document.querySelector('.chat-working')`);
      assert.equal(await b.evaluate(`document.querySelectorAll('.chat-outfit-card').length`),0);
      await b.click('Try again');await b.until(`chatQA.outfits.length===2`);
    }
    await resolve('outfits',index===0?1:2,{kind:'OUTFITS',outfits:[{garmentIds:[top.id,bottom.id,shoe.id,layer.id],reason:'Layered outfit using the saved hoodie.'}]});
    await b.until(`document.querySelectorAll('.chat-outfit-card').length===${index+1}&&!document.querySelector('.chat-working')`);
    assert((await b.evaluate(`[...document.querySelectorAll('.chat-outfit-card > p')].at(-1).textContent`)).includes(min+'°C daily low'));
    checks.push(`${min}–${max} °C daily forecast requires a layer in the grammar and rendered result; excludes shorts/clogs; light-only response rejected`);
  }
  await b.evaluate(`chatQA.forecast(26,33)`);
  // Deliberately vague planner output must not erase the owner's business context.
  await send('i want outfit for diner with my business partner',2,'Dinner');await b.until(`chatQA.outfits.length===4`);
  const payload=JSON.parse((await b.evaluate(`chatQA.outfits[3].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
  assert.equal(payload.selectionRequirements.business,true);assert(payload.request.preferences.includes('business partner'));
  assert(!payload.availableGarments.some(p=>/shorts|track pants|hoodie|clogs/i.test(p.label)));
  const shirt=before.find(p=>p.label==='Blue button-up shirt'),trousers=before.find(p=>p.label==='Tailored trousers');
  await resolve('outfits',3,{kind:'OUTFITS',outfits:[{garmentIds:[shirt.id,trousers.id,shoe.id],reason:'Button-up shirt and tailored trousers for the business dinner.'}]});
  await b.until(`document.querySelectorAll('.chat-outfit-card').length===3&&!document.querySelector('.chat-working')`);
  checks.push('Business dinner keeps original activity despite vague planner output and excludes lounge shorts, track pants, hoodies and clogs');
  await send('prepare a winter outfit',3,'Winter outfit');
  await b.until(`!!document.querySelector('.chat-error')&&!document.querySelector('.chat-working')`);
  assert((await b.evaluate(`document.querySelector('.chat-error').textContent`)).includes('Which cold destination'));
  assert.equal(await b.evaluate(`chatQA.outfits.length`),4);
  checks.push('Winter request with a hot forecast asks for the destination before outfit inference instead of silently producing light clothing');
  assert.deepEqual(await read(),before);assert.equal(b.external.size,0);assert.deepEqual(b.exceptions,[]);
  await b.screenshot('.local/outfit-context-browser/result.png');await mkdir('.local/outfit-context-browser',{recursive:true});
  await writeFile('.local/outfit-context-browser/evidence.json',JSON.stringify({kind:'CONTROLLED_MODEL_AND_WEATHER',checks},null,2));checks.forEach(check=>console.log('PASS: '+check));
}finally{await b.close();}
