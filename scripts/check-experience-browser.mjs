// Actual UI and local repository; disposable profile, synthetic photo, no live AI.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';

const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
async function viewport(width, height) {
  await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 700 });
  await b.until(`Math.abs(document.querySelector('.stylist-app').getBoundingClientRect().height-innerHeight)<2`);
}
async function resolve(index, text) {
  await b.evaluate(`chatQA.plans[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify({ action: 'REPLY', text }))}}})`);
  await b.until(`!document.querySelector('.chat-working')`);
}
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent==='2' && !!document.querySelector('.stylist-welcome')`);
  assert.equal(await b.evaluate(`document.querySelectorAll('.starter-prompts button').length`), 2);
  assert.equal(await b.evaluate(`document.querySelectorAll('.occasion-shortcuts,.welcome-tools,.mobile-compatibility,.composer-hint').length`), 0);
  assert.equal(await b.evaluate(`chatQA.plans.length+chatQA.outfits.length+chatQA.photoRequests.length`), 0);
  await b.set('.chat-composer textarea', 'One line\nTwo lines\nThree lines\nFour lines');
  await b.until(`document.querySelector('.chat-composer textarea').clientHeight>70`);
  await b.set('.chat-composer textarea', '');
  checks.push('The welcome has only two main actions and a guide; the compact composer still grows for multi-line messages');

  for (const [width, height] of [[320,740], [360,800], [390,844], [412,915], [768,1024], [1280,720], [1440,900], [568,360], [390,430]]) {
    await viewport(width, height);
    assert(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth && document.querySelector('.chat-scroll').scrollWidth<=document.querySelector('.chat-scroll').clientWidth`));
    assert(await b.evaluate(`(()=>{const c=document.querySelector('.chat-composer').getBoundingClientRect();const s=document.querySelector('.composer-send').getBoundingClientRect();return c.top>=0&&c.bottom<=innerHeight&&s.right<=innerWidth&&s.height>=44})()`));
    if (width <= 700) assert(await b.evaluate(`(()=>{const n=document.querySelector('.mobile-navigation').getBoundingClientRect();return n.bottom<=innerHeight&&[...document.querySelectorAll('.mobile-navigation button')].every(b=>b.getBoundingClientRect().height>=44)})()`));
    if (width <= 412 && height >= 740) assert(await b.evaluate(`(()=>{const e=document.querySelector('.chat-scroll');return e.scrollHeight<=e.clientHeight+2})()`), 'The phone welcome fits without scrolling');
    await b.screenshot(`.local/experience/welcome-${width}x${height}.png`);
  }
  checks.push('Phone, tablet, laptop, landscape and short viewport keep navigation and Send visible without horizontal overflow');

  await viewport(390, 844);
  await b.click('Choose your weather location', true);
  await b.click('Choose a town', true); await b.set('#weather-town', 'Bangkok'); await b.click('Search', true);
  await b.until(`document.querySelectorAll('.location-results button').length===1`);
  await b.evaluate(`document.querySelectorAll('.location-results button')[0].click()`);
  await b.click('Close settings', true);
  assert.equal(await b.evaluate(`chatQA.plans.length`), 0);
  await b.reload(); await b.until(`document.querySelector('.town-button')?.textContent==='Bangkok'`);
  checks.push('Weather location can be selected and restored without asking the AI, including on a phone');

  await b.click('Personalization');
  await b.until(`document.querySelector('.personalization-dialog').open && !document.querySelector('.profile-fields').disabled`);
  for (const color of ['Black', 'White', 'Blue', 'Green', 'Red']) {
    await b.click(color);
    await b.until(`[...document.querySelectorAll('[aria-label="Suggested colors"] button')].some(b=>b.textContent===${JSON.stringify(color)}&&b.getAttribute('aria-pressed')==='true')`);
  }
  assert(await b.evaluate(`[...document.querySelectorAll('[aria-label="Suggested colors"] button')].filter(b=>b.disabled).length===5`));
  await b.click('Black'); await b.click('Pink');
  await b.click('Save profile'); await b.until(`!!document.querySelector('.profile-notice')`);
  await b.click('Close personalization');
  checks.push('Color choices stop at five and removing a selection enables another; the saved profile is valid');

  await b.evaluate(`(async()=>{const g=(await chatQA.repository.listGarments()).value[0];const p=(await chatQA.repository.getPhoto(g.photoId)).value;for(let i=0;i<42;i++)await chatQA.repository.addReviewedGarment({label:'Scroll-test piece '+(i+1),tags:g.tags,availability:'AVAILABLE',ownerApproved:true,tagOrigin:'MANUAL',photo:{blob:p.blob,mimeType:p.mimeType,width:p.width,height:p.height}});window.dispatchEvent(new Event('focus'));})()`);
  await b.until(`document.querySelector('.nav-count').textContent==='44'`);
  await b.click('Wardrobe');
  for (const [width, height] of [[1280,900], [390,844]]) {
    await viewport(width, height);
    await b.evaluate(`document.querySelector('.closet-view').scrollTop=0`);
    const initialTop = await b.evaluate(`document.querySelector('.closet-tools').getBoundingClientRect().top`);
    const point = await b.evaluate(`(()=>{const r=document.querySelector('.closet-view').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height*.75}})()`);
    let previous = 0;
    for (let step = 0; step < 4; step++) {
      await b.send('Input.dispatchMouseEvent', { type:'mouseWheel', deltaX:0, deltaY:180, ...point });
      await b.until(`document.querySelector('.closet-view').scrollTop>${previous+50}`);
      await delay(100);
      const position = await b.evaluate(`document.querySelector('.closet-view').scrollTop`);
      assert(position>previous);
      assert(Math.abs(await b.evaluate(`document.querySelector('.closet-tools').getBoundingClientRect().top`) - (initialTop-position)) < 2, 'Filters move with the clothes, without an overlay');
      previous=position;
    }
    await delay(200);
    assert.equal(await b.evaluate(`document.querySelector('.closet-view').scrollTop`), previous, 'The grid does not snap back after wheel input');
    assert.equal(await b.evaluate(`document.scrollingElement.scrollTop`), 0);
    await b.screenshot(`.local/experience/wardrobe-scrolled-${width}.png`);
  }
  await b.click('Personalization');
  await b.until(`document.querySelector('.personalization-dialog').open`);
  const profilePoint = await b.evaluate(`(()=>{const r=document.querySelector('.profile-scroll').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await b.send('Input.dispatchMouseEvent', {type:'mouseWheel',deltaX:0,deltaY:250,...profilePoint});
  await b.until(`document.querySelector('.profile-scroll').scrollTop>100`);
  assert(await b.evaluate(`(()=>{const s=document.querySelector('.profile-scroll').getBoundingClientRect();const f=document.querySelector('.profile-footer').getBoundingClientRect();return s.bottom<=f.top+2&&f.bottom<=innerHeight})()`));
  await b.screenshot('.local/experience/profile-scrolled-phone.png');
  await b.click('Close personalization');
  checks.push('A 44-piece wardrobe scrolls forward without snapping; filters never cover the clothes; profile scroll stays above Save');
  const garment = await b.evaluate(`(await chatQA.repository.listGarments()).value[0]`);
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(garment.id)},expectedRevision:${garment.revision},availability:'UNAVAILABLE'})`);
  await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
  await b.evaluate(`document.querySelector('.closet-view').scrollTop=0`);
  await b.click('Not available');
  await b.until(`document.querySelectorAll('.closet-tile').length===1`);
  assert.equal(await b.evaluate(`document.querySelector('.closet-name').textContent`), garment.label);
  await b.screenshot('.local/experience/unavailable-phone.png');
  await b.click('Stylist');
  await b.evaluate(`(async()=>{const c=document.createElement('canvas');c.width=300;c.height=400;const ctx=c.getContext('2d');ctx.fillStyle='#869d8e';ctx.fillRect(0,0,300,400);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'synthetic.png',{type:'image/png'}));const input=document.querySelector('input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await b.until(`!!document.querySelector('.chat-photo-card') && !document.querySelector('.chat-working')`);
  assert.equal(await b.evaluate(`chatQA.photoRequests.length`), 0);
  await b.click('Add without AI', true);
  await b.until(`!!document.querySelector('.photo-edit[open]')`);
  assert(await b.evaluate(`document.querySelector('.photo-edit input').checkVisibility()`));
  await b.screenshot('.local/experience/review-phone.png');
  await b.set('.photo-edit input', 'My sage shirt');
  await b.click('Save to wardrobe', true);
  await b.until(`!document.querySelector('.chat-photo-card') && !document.querySelector('.chat-working')`);
  assert(await b.evaluate(`(await chatQA.repository.listGarments()).value.some(g=>g.label==='My sage shirt')`));
  assert.equal(await b.evaluate(`chatQA.photoRequests.length`), 0);
  checks.push('Unavailable filter recovers hidden clothes; manual photo review exposes editable details and saves locally without analysis');

  // Make enough controlled conversation to read older messages while a reply arrives.
  await viewport(390, 600);
  for (let index = 0; index < 3; index++) {
    await b.evaluate(`chatQA.route('REPLY')`);
    await b.set('.chat-composer textarea', 'A question about colors'); await b.click('Send message');
    await b.until(`chatQA.plans.length===${index + 1}`);
    if (index < 2) await resolve(index, 'A synthetic styling explanation. '.repeat(10));
  }
  await b.evaluate(`document.querySelector('.chat-scroll').scrollTop=0`);
  await b.until(`!!document.querySelector('.jump-to-latest')`);
  await resolve(2, 'The latest answer, after reading earlier messages.');
  await delay(100);
  assert.equal(await b.evaluate(`document.querySelector('.chat-scroll').scrollTop`), 0);
  await b.click('Jump to latest', true);
  await b.until(`!document.querySelector('.jump-to-latest')`);
  assert(await b.evaluate(`(()=>{const e=document.querySelector('.chat-scroll');return e.scrollHeight-e.scrollTop-e.clientHeight<5})()`));
  checks.push('Incoming replies preserve the reading position; Jump to latest explicitly returns to the end');

  assert.deepEqual(b.exceptions, []); assert.equal(b.external.size, 0);
  await mkdir('.local/experience', { recursive: true });
  await writeFile('.local/experience/report.json', JSON.stringify({ checks, inference: 'CONTROLLED_RESPONSES', photoAnalysis: 'NOT_CALLED', externalRequests: 0, physicalAndroid: 'NOT_TESTED' }, null, 2));
  for (const check of checks) console.log('PASS: ' + check);
} finally { await b.close(); }
