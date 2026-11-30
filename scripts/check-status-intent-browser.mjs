// Screenshot regression: real composer/planner/IndexedDB, controlled model.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';
const origin=process.env.WARDROBE_TEST_ORIGIN??'http://127.0.0.1:5173';
const b=await browserSession({origin});
const checks=[];
const records=()=>b.evaluate('(await chatQA.repository.listGarments()).value');
async function resolve(index, output) {
  await b.evaluate(`chatQA.plans[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(output))}}})`);
}
async function select(piece, suffix) {
  await b.set('.chat-composer textarea','@');
  await b.until(`document.querySelectorAll('.clothing-mentions [role=option]').length===2`);
  const list=await records(); const index=list.findIndex(item=>item.id===piece.id);
  await b.evaluate(`document.querySelectorAll('.clothing-mentions [role=option]')[${index}].click()`);
  const text=await b.evaluate(`document.querySelector('.chat-composer textarea').value`);
  await b.set('.chat-composer textarea',text+suffix);
  const count=await b.evaluate('chatQA.plans.length');
  await b.evaluate(`chatQA.route('AVAILABILITY')`); await b.click('Send message');
  await b.until(`chatQA.plans.length===${count+1}`);
  return count;
}
try {
  await b.send('Page.navigate',{url:origin+'/tests/browser/chat-harness.html'});
  await b.until(`!!window.chatQA&&document.querySelector('.nav-count')?.textContent==='2'`);
  await b.evaluate(`(async()=>{for(const g of (await chatQA.repository.listGarments()).value){const r=await chatQA.repository.updateGarment({id:g.id,expectedRevision:g.revision,label:g.tags.category==='TOP'?'White T-shirt':'sweat pant LV',tags:g.tags,ownerApproved:true});if(!r.ok)throw Error('Fixture rename failed');await chatQA.repository.setAvailability({id:g.id,expectedRevision:r.value.revision,availability:'LAUNDRY'})}window.dispatchEvent(new Event('focus'))})()`);
  await b.until(`document.querySelector('.nav-count')?.textContent==='2'`);
  let pieces=await records();
  for(const [index,suffix] of [[0,'is avaliable now'],[1,'is avialable now']]) {
    const target=pieces[index]; const before=await records();
    const plan=await select(target,suffix);
    const data=JSON.parse((await b.evaluate(`chatQA.plans[${plan}].request.contents[0].parts[0].text`)).split('\n\n').at(-1));
    assert.equal(data.mentions[0].garmentId,target.id);
    assert.equal(data.interpretedMessage,'the mentioned piece is available now');
    assert(data.currentMessage.includes(suffix));
    await resolve(plan,{action:'AVAILABILITY',garmentId:target.id,status:'AVAILABLE'});
    await b.until(`!!document.querySelector('.chat-confirmation')&&!document.querySelector('.chat-working')`);
    assert.deepEqual(await records(),before,'Statement itself must not write');
    await b.click('Confirm'); await b.until(`!document.querySelector('.chat-confirmation')&&!document.querySelector('.chat-working')`);
    const after=await records();
    assert.equal(after.find(item=>item.id===target.id).availability,'AVAILABLE');
    assert.deepEqual(after.filter(item=>item.id!==target.id),before.filter(item=>item.id!==target.id));
    assert(!await b.evaluate(`document.querySelector('.chat-messages').innerText.includes('Thanks for letting me know')`));
  }
  checks.push('Both screenshot statements with avaliable/avialable open exact-piece confirmation; only confirmation moves that record from laundry to available');

  // Return the shirt to laundry, then check correctly spelled available too.
  pieces=await records();const shirt=pieces.find(item=>item.tags.category==='TOP');
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(shirt.id)},expectedRevision:${shirt.revision},availability:'LAUNDRY'})`);
  const before=await records();
  const plan=await select(shirt,'is available now');
  await resolve(plan,{action:'REPLY',text:'Great! Thanks for letting me know.'});
  await b.until(`!!document.querySelector('.chat-error')&&!document.querySelector('.chat-working')`);
  assert.deepEqual(await records(),before);
  assert(!await b.evaluate(`document.querySelector('.chat-messages').innerText.includes('Great! Thanks')`));
  await b.evaluate(`chatQA.route('AVAILABILITY')`); await b.click('Continue request');
  await b.until(`chatQA.plans.length===${plan+2}`);
  await resolve(plan+1,{action:'AVAILABILITY',garmentId:shirt.id,status:'AVAILABLE'});
  await b.until(`!!document.querySelector('.chat-confirmation')&&!document.querySelector('.chat-working')`);
  await b.click('Confirm'); await b.until(`!document.querySelector('.chat-confirmation')&&!document.querySelector('.chat-working')`);
  assert.equal((await records()).find(item=>item.id===shirt.id).availability,'AVAILABLE');
  checks.push('Correctly spelled available follows the same review path; an injected thank-you response is rejected and never presented as a completed action');
  assert.deepEqual(b.exceptions,[]);assert.equal(b.external.size,0);
  await mkdir('.local/status-intent-browser',{recursive:true});
  await b.screenshot('.local/status-intent-browser/reported-statements.png');
  await writeFile('.local/status-intent-browser/evidence.json',JSON.stringify({checkedAt:new Date().toISOString(),scope:'CONTROLLED_AI_REAL_UI_AND_STORAGE',checks},null,2));
  checks.forEach(check=>console.log('PASS: '+check));
} finally { await b.close(); }
