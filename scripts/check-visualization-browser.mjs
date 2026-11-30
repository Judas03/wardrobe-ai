// Actual chat/UI/decoder/storage/services, with synthetic responses only.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
async function resolve(queue, index, value, source = 'on_device') {
  await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:${JSON.stringify(source)},text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
}
async function choosePerson(color = '#bea7b4') {
  await b.until(`!!document.querySelector('[aria-label="Choose personal photo"]')`);
  await b.evaluate(`(async()=>{const c=document.createElement('canvas');c.width=240;c.height=360;const x=c.getContext('2d');x.fillStyle=${JSON.stringify(color)};x.fillRect(0,0,240,360);x.fillStyle='#595168';x.fillRect(60,110,120,220);x.beginPath();x.arc(120,65,35,0,Math.PI*2);x.fill();const blob=await new Promise(r=>c.toBlob(r,'image/png'));const d=new DataTransfer();d.items.add(new File([blob],'synthetic-person.png',{type:'image/png'}));const el=document.querySelector('[aria-label="Choose personal photo"]');el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await b.until(`document.querySelectorAll('.try-on-photos img').length===3&&[...document.querySelectorAll('.try-on-photos img')].every(img=>img.naturalWidth>0)`);
}
async function generate(index) {
  await b.evaluate(`document.querySelector('.try-on-consent input').click()`); await b.click('Generate this preview');
  await b.until(`chatQA.tryOnRequests.length===${index+1}`);
  assert.equal(await b.evaluate(`document.querySelector('.try-on-consent input').checked`),false);
}
async function image(index,source='in_cloud') {
  await b.evaluate(`(()=>{const c=document.createElement('canvas');c.width=240;c.height=360;const x=c.getContext('2d');x.fillStyle='#ddd2e0';x.fillRect(0,0,240,360);x.fillStyle='#47617a';x.fillRect(65,70,110,110);x.fillStyle='#42434b';x.fillRect(65,180,110,145);const data=c.toDataURL('image/png').split(',')[1];chatQA.tryOnRequests[${index}].resolve({response:{inferenceSource:${JSON.stringify(source)},inlineDataParts:()=>[{type:'inlineData',inlineData:{mimeType:'image/png',data}}]}})})()`);
}
async function close() { await b.click('Close outfit visualization'); await b.until(`!document.querySelector('.outfit-visualization')`); }
async function outfit(index,ids) {
  await b.evaluate(`chatQA.route('OUTFIT')`); await b.set('.chat-composer textarea','Dinner with friends; skip weather.'); await b.click('Send message');
  await b.until(`chatQA.plans.length===${index+1}`);
  await resolve('plans',index,{action:'OUTFIT',occasion:'Dinner',town:null,day:'TODAY',preferences:null,skipWeather:true});
  await b.until(`chatQA.outfits.length===${index+1}`);
  await resolve('outfits',index,{kind:'OUTFITS',outfits:[{garmentIds:ids,reason:'A synthetic outfit from your selected clothes.'}]});
  await b.until(`!!document.querySelector('.chat-outfit-card')`);
}
try {
  await b.send('Page.navigate',{url:origin}); await b.until(`!!document.querySelector('.stylist-welcome')`); assert.equal(b.external.size,0);
  await b.send('Page.navigate',{url:origin+'/tests/browser/chat-harness.html'});
  await b.until(`!!window.chatQA&&document.querySelector('.nav-count')?.textContent==='2'`);
  const garments=await b.evaluate('(await chatQA.repository.listGarments()).value'); const top=garments.find(g=>g.tags.category==='TOP'); const bottom=garments.find(g=>g.tags.category==='BOTTOM');
  const before=JSON.parse(await b.evaluate('(await chatQA.repository.exportLocalData()).value.text()'));
  await outfit(0,[top.id,bottom.id]);
  const beforeFocus=await b.evaluate(`document.querySelector('.chat-messages').innerText`);
  await b.evaluate(`window.dispatchEvent(new Event('focus'))`); await delay(100);
  assert.equal(await b.evaluate(`document.querySelector('.chat-messages').innerText`),beforeFocus);
  await b.reload(); await b.until(`!!window.chatQA&&!!document.querySelector('.chat-outfit-card[data-stale=false]')`);
  assert.equal(await b.evaluate(`document.querySelector('.chat-messages').innerText`),beforeFocus);
  assert.equal(await b.evaluate('chatQA.plans.length+chatQA.outfits.length+chatQA.tryOnRequests.length'),0);
  await b.until(`document.querySelectorAll('.outfit-photo-strip img').length===2&&[...document.querySelectorAll('.outfit-photo-strip img')].every(img=>img.naturalWidth>0)`);
  const baseUrls=await b.evaluate('chatQA.liveObjectUrls.size');
  await b.evaluate(`document.querySelectorAll('.outfit-more').forEach(panel=>panel.open=true)`); await b.click('Show styling guide'); await b.until(`document.querySelector('.outfit-visualization')?.open`);
  assert.equal(await b.evaluate('chatQA.stylingRequests.length'),0);
  await b.click('Show how to wear it'); await b.until('chatQA.stylingRequests.length===1');
  await resolve('stylingRequests',0,{steps:[{garmentId:top.id,choice:'FRONT_TUCK'},{garmentId:top.id,choice:'ROLL_SLEEVES'},{garmentId:bottom.id,choice:'CHECK_MOVEMENT'}]});
  await b.until(`document.querySelectorAll('.styling-steps li').length===3`);
  assert.deepEqual(await b.evaluate(`[...document.querySelectorAll('.styling-illustration')].map(svg=>svg.dataset.stylingChoice)`),['FRONT_TUCK','ROLL_SLEEVES']);
  assert(await b.evaluate(`document.querySelector('.outfit-visualization').innerText.includes('generic garment drawings')&&document.querySelectorAll('.styling-actual img').length===3`));
  await b.screenshot('.local/visualization-browser/guide-desktop.png');
  for(const width of [390,320]){await b.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});assert(await b.evaluate(`document.querySelector('.outfit-visualization').scrollWidth<=document.querySelector('.outfit-visualization').clientWidth`));await b.screenshot(`.local/visualization-browser/guide-${width}.png`)}
  await b.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  checks.push('Existing outfit opens a named local guide beside actual photos; before/after diagrams fit desktop, 390px and 320px');
  await b.evaluate(`[...document.querySelectorAll('.visualization-modes button')].find(b=>b.textContent==='Preview on me').click()`); await choosePerson();
  assert.equal(await b.evaluate('chatQA.tryOnRequests.length'),0); assert.deepEqual(await b.evaluate('chatQA.tryOnCounts()'),{initialized:0,attested:0});
  await b.evaluate(`document.querySelector('.try-on-consent input').click()`);
  assert.equal(await b.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Generate this preview').disabled`),true);
  await b.screenshot('.local/visualization-browser/unconfigured-review.png');
  await b.evaluate(`window.dispatchEvent(new Event('focus'))`); await delay(100);
  assert(await b.evaluate(`document.querySelector('.outfit-visualization').open&&!!document.querySelector('.try-on-review')`));
  await close(); await b.until(`chatQA.liveObjectUrls.size===${baseUrls}`);
  await outfit(0,[top.id,bottom.id]);
  checks.push('Selection/review initialize no cloud client; unavailable config stays disabled; file-picker focus preserves review; close revokes temporary URLs');
  await b.evaluate('chatQA.enableTryOn(true)'); await b.evaluate(`document.querySelectorAll('.outfit-more').forEach(panel=>panel.open=true)`); await b.click('Preview on me'); await choosePerson();
  const reviewed=await b.evaluate(`(async()=>Promise.all([...document.querySelectorAll('.try-on-photos img')].map(async img=>btoa(String.fromCharCode(...new Uint8Array(await (await fetch(img.src)).arrayBuffer()))))))()`);
  await generate(0); await b.evaluate(`document.querySelector('.try-on-review .primary').click()`); assert.equal(await b.evaluate('chatQA.tryOnRequests.length'),1);
  assert.deepEqual(await b.evaluate(`chatQA.tryOnRequests[0].request.contents[0].parts.slice(1).map(p=>p.inlineData.data)`),reviewed);
  assert.equal(await b.evaluate('chatQA.tryOnCounts().attested'),1);
  await b.click('Cancel generation'); assert.equal(await b.evaluate('chatQA.tryOnRequests[0].signal.aborted'),true);
  await image(0); await delay(100); assert(!await b.evaluate(`!!document.querySelector('.try-on-result')`));
  checks.push('One approval sends exactly reviewed bytes once after attestation; duplicate clicks and late cancelled images are ignored');
  for (const [index,message,expected] of [[1,'429 PRIVATE_DETAIL','quota'],[2,'billing required PRIVATE_DETAIL','billing setup'],[3,'404 model not found PRIVATE_DETAIL','unavailable'],[4,'network PRIVATE_DETAIL','failed']]) {
    await generate(index); await b.evaluate(`chatQA.tryOnRequests[${index}].reject(new Error(${JSON.stringify(message)}))`);
    await b.until(`document.querySelector('[role=alert]')?.textContent.includes(${JSON.stringify(expected)})`);
    assert(!await b.evaluate(`document.body.innerText.includes('PRIVATE_DETAIL')`));
  }
  await generate(5); await image(5,'on_device'); await b.until(`document.querySelector('[role=alert]')?.textContent.includes('did not verify cloud')`);
  await generate(6); await b.evaluate(`chatQA.tryOnRequests[6].resolve({response:{inferenceSource:'in_cloud',inlineDataParts:()=>[{type:'inlineData',inlineData:{mimeType:'image/png',data:'bad!'}}]}})`);
  await b.until(`document.querySelector('[role=alert]')?.textContent.includes('no usable image')`);
  checks.push('Billing, quota, unavailable model, failure, source and malformed-image states are sanitized; every retry requires fresh approval');
  await generate(7); await image(7);
  await b.until(`document.querySelector('.try-on-result img')?.naturalWidth>0&&![...document.querySelectorAll('button')].find(b=>b.textContent==='Save preview to device').disabled`);
  await b.evaluate(`(()=>{window.qaDownloads=0;HTMLAnchorElement.prototype.click=function(){if(this.download.startsWith('ai-outfit-preview.'))++window.qaDownloads}})()`);
  assert.equal(await b.evaluate('window.qaDownloads'),0); await b.click('Save preview to device'); assert.equal(await b.evaluate('window.qaDownloads'),1);
  await b.screenshot('.local/visualization-browser/preview-desktop.png');
  await b.click('Discard preview'); assert(!await b.evaluate(`!!document.querySelector('.try-on-result')`));
  await b.evaluate(`document.querySelector('.try-on-consent input').click()`); await choosePerson('#c4c0ad');
  assert.equal(await b.evaluate(`document.querySelector('.try-on-consent input').checked`),false); assert.equal(await b.evaluate('chatQA.tryOnRequests.length'),8);
  checks.push('Controlled decodable image renders; saving needs a separate download action; discard removes preview; replacement resets consent without sending');
  for (const width of [390,320]) {
    await b.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    await b.screenshot(`.local/visualization-browser/review-${width}.png`);
    const geometry=await b.evaluate(`({viewport:innerWidth,page:document.documentElement.scrollWidth,dialog:document.querySelector('.outfit-visualization').clientWidth,dialogScroll:document.querySelector('.outfit-visualization').scrollWidth,overflow:[...document.querySelector('.outfit-visualization').querySelectorAll('*')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>({tag:e.tagName,class:e.className,width:e.clientWidth,scroll:e.scrollWidth}))})`);
    assert(geometry.page<=geometry.viewport&&geometry.dialogScroll<=geometry.dialog,JSON.stringify(geometry));
    await b.screenshot(`.local/visualization-browser/review-${width}.png`);
  }
  await b.click('Discard personal photo & preview'); assert(!await b.evaluate(`!!document.querySelector('.try-on-review')`)); await b.until(`chatQA.liveObjectUrls.size===${baseUrls}`);
  await choosePerson(); await generate(8); await close(); await image(8); await delay(100);
  assert(!await b.evaluate(`!!document.querySelector('.outfit-visualization')`)); await b.until(`chatQA.liveObjectUrls.size===${baseUrls}`);
  const after=JSON.parse(await b.evaluate('(await chatQA.repository.exportLocalData()).value.text()'));
  for (const field of ['garments','photos','wearHistory','preferences']) assert.deepEqual(after[field],before[field]);
  await b.evaluate(`document.querySelectorAll('.outfit-more').forEach(panel=>panel.open=true)`); await b.click('Preview on me'); assert(!await b.evaluate(`!!document.querySelector('.try-on-review')||!!document.querySelector('.try-on-result')`));
  await b.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27}); await b.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
  await b.until(`!document.querySelector('.outfit-visualization')`);
  checks.push('320px/390px reviews fit; discard/close revoke URLs and cancel work; Escape closes modal; reopen is empty; wardrobe export is unchanged');
  await outfit(1,[top.id,bottom.id]);
  await b.evaluate(`document.querySelectorAll('.outfit-more').forEach(panel=>panel.open=true)`); await b.click('Preview on me'); await choosePerson();
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(top.id)},expectedRevision:${top.revision},availability:'LAUNDRY'})`);
  await b.evaluate(`document.querySelector('.try-on-consent input').click()`); await b.click('Generate this preview');
  await b.until(`document.querySelector('[role=alert]')?.textContent.includes('changed')`); assert.equal(await b.evaluate('chatQA.tryOnRequests.length'),9); await close();
  await b.reload(); await b.until(`!!window.chatQA&&!!document.querySelector('.chat-outfit-card')`);
  assert(!await b.evaluate(`!!document.querySelector('.try-on-review')||!!document.querySelector('.try-on-result')`));
  assert.equal(b.external.size,0); assert.deepEqual(b.exceptions,[]);
  assert(await b.evaluate(`document.querySelector('.chat-outfit-card').dataset.stale==='true'`));
  await b.click('New chat'); await b.until(`!!document.querySelector('.stylist-welcome')`);
  assert.equal(await b.evaluate(`localStorage.getItem('wardrobe-active-chat-v1')`),null);
  await b.reload(); await b.until(`!!window.chatQA&&!!document.querySelector('.stylist-welcome')`);
  assert(!await b.evaluate(`!!document.querySelector('.chat-outfit-card')`));
  checks.push('Focus changes and reload preserve chat/outfit choices without inference or uploads; stale cards remain visible but disabled; New chat removes saved conversation; no external requests/exceptions');
  await mkdir('.local/visualization-browser',{recursive:true});
  await writeFile('.local/visualization-browser/evidence.json',JSON.stringify({checkedAt:new Date().toISOString(),kind:'CONTROLLED_RESPONSES_NO_LIVE_MODELS',checks,externalPageHosts:[...b.external],uncaughtExceptions:b.exceptions},null,2));
  checks.forEach(check=>console.log('PASS: '+check));
} finally { await b.close(); }
