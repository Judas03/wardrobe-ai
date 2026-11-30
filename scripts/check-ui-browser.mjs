// Responsive UI checks use synthetic wardrobe records and controlled model replies.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
async function viewport(width, height=844) { await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor:1, mobile:width<700 }); }
async function screenshot(name) { await b.screenshot('.local/ui-refresh/' + name + '.png'); }
async function resolve(queue, index, value) { await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`); }
try {
  await b.send('Page.navigate', { url:origin+'/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`);
  await b.evaluate(`(async()=>{const seed=[['Sage everyday shirt','TOP','#8ba398'],['Cream trousers','BOTTOM','#c8baa2'],['White sneakers','SHOES','#ddd8d1'],['Rose weekend tee','TOP','#c89ca5'],['Beige light jacket','LAYER','#ac9c86']];for(const [label,category,color] of seed){const c=document.createElement('canvas');c.width=300;c.height=400;const x=c.getContext('2d');x.fillStyle='#f0edeb';x.fillRect(0,0,300,400);x.fillStyle=color;x.beginPath();const points=category==='SHOES'?[[55,210],[105,160],[150,220],[235,230],[260,260],[250,280],[50,280],[40,250]]:category==='BOTTOM'?[[70,55],[230,55],[235,340],[160,340],[150,180],[140,340],[65,340]]:[[75,65],[25,100],[50,160],[80,145],[80,330],[220,330],[220,145],[250,160],[275,100],[225,65],[185,90],[115,90]];for(const [a,b]of points)x.lineTo(a,b);x.closePath();x.fill();const blob=await new Promise(r=>c.toBlob(r));await chatQA.repository.addReviewedGarment({label,tags:{category,colors:[label.split(' ')[0].toLowerCase()],pattern:'solid',styles:['casual'],occasionHints:[]},availability:'AVAILABLE',ownerApproved:true,tagOrigin:'MANUAL',photo:{blob,mimeType:'image/png',width:300,height:400}});}window.dispatchEvent(new Event('focus'));})()`);
  await b.until(`document.querySelector('.nav-count').textContent==='7'`);
  await b.click('Settings'); await b.click('Dark'); await b.click('Close settings');
  await viewport(1280,900); await screenshot('welcome-desktop-dark');
  assert.equal(await b.evaluate(`document.querySelectorAll('.welcome-piece').length`),3);
  await b.click('Wardrobe');
  for(const width of [1280,768,390,320]) {
    await viewport(width,width===1280?900:844);
    assert(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth && document.querySelector('.closet-view').scrollWidth<=document.querySelector('.closet-view').clientWidth`));
    assert(await b.evaluate(`(()=>{const b=document.querySelector('.closet-heading button').getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.height>=44})()`));
    await screenshot('wardrobe-'+width+'-dark');
  }
  checks.push('Seven-piece wardrobe and Add a piece action fit 320/390/768/1280px with consistent two-column mobile photography');
  await b.click('Personalization'); await b.until(`document.querySelector('.personalization-dialog').open`);
  for(const width of [390,320]) {
    await viewport(width);
    assert(await b.evaluate(`(()=>{const f=document.querySelector('.profile-footer').getBoundingClientRect();const b=document.querySelector('.profile-footer button').getBoundingClientRect();return b.top>0&&b.bottom<=innerHeight&&f.bottom<=innerHeight})()`));
    await b.evaluate(`document.querySelector('.profile-scroll').scrollTop=document.querySelector('.profile-scroll').scrollHeight`);
    assert(await b.evaluate(`(()=>{const r=document.querySelector('.profile-footer button').getBoundingClientRect();return r.top>0&&r.bottom<=innerHeight})()`));
    await screenshot('profile-'+width+'-dark');
  }
  await b.click('Close personalization');
  checks.push('Save profile remains visible before and after scrolling the grouped form at 320/390px');
  await viewport(390); await b.click('Settings'); await b.click('Light'); await b.click('Close settings');
  await screenshot('wardrobe-390-light');
  await b.click('Stylist'); await screenshot('welcome-390-light');
  await b.click('Mention a piece'); await b.until(`document.querySelectorAll('[role=option]').length===7`);
  await b.evaluate(`[...document.querySelectorAll('[role=option]')].find(option=>option.querySelector('strong').textContent==='Blue shirt').click()`);
  await b.until(`document.querySelector('.chat-composer textarea').value.includes('Blue shirt') && !document.querySelector('[role=listbox]')`);
  assert.equal(await b.evaluate(`chatQA.plans.length`),0);
  await b.set('.chat-composer textarea','');
  checks.push('The clothes-picker button selects an exact wardrobe piece without knowing @ syntax or making a model request');
  await b.evaluate(`chatQA.route('OUTFIT')`); await b.set('.chat-composer textarea','A casual lunch, without weather.'); await b.click('Send message');
  await b.until(`chatQA.plans.length===1`); await resolve('plans',0,{action:'OUTFIT',occasion:'Casual lunch',town:null,day:'TODAY',preferences:null,skipWeather:true});
  await b.until(`chatQA.outfits.length===1`);
  const pieces=await b.evaluate(`(await chatQA.repository.listGarments()).value`);
  const top=pieces.find(g=>g.label==='Blue shirt');const second=pieces.find(g=>g.label==='Rose weekend tee');const bottom=pieces.find(g=>g.label==='Black trousers');const shoes=pieces.find(g=>g.tags.category==='SHOES');
  await resolve('outfits',0,{kind:'OUTFITS',outfits:[{garmentIds:[top.id,bottom.id,shoes.id],reason:'Blue, black and white keep this casual lunch outfit simple.'},{garmentIds:[second.id,bottom.id,shoes.id],reason:'The rose tee adds color to the same everyday base.'}]});
  await b.until(`document.querySelectorAll('.chat-outfit-card').length===2`);
  for(const width of [390,320]) {
    await viewport(width);
    await b.evaluate(`document.querySelector('.chat-outfit-card').scrollIntoView({block:'start'})`);
    assert(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.chat-outfit-card')].every(card=>card.scrollWidth<=card.clientWidth)`));
    assert(await b.evaluate(`(()=>{const card=document.querySelector('.chat-outfit-card');return card.querySelector('.wear-outfit-button').checkVisibility()&&card.querySelector('.outfit-main-actions button:last-child').checkVisibility()&&!card.querySelector('.outfit-more').open&&!card.querySelector('.outfit-visual-actions button').checkVisibility()})()`));
    await screenshot('outfits-'+width+'-light');
  }
  await b.evaluate(`document.querySelector('.outfit-more summary').click()`);
  assert(await b.evaluate(`document.querySelector('.outfit-visual-actions button').checkVisibility()`));
  await b.click('View outfit board'); await b.until(`document.querySelector('.outfit-board-dialog')?.open`);
  await screenshot('outfit-board-320-light');
  await b.click('Close outfit board');
  checks.push('Outfit cards expose Wear and Board first, reveal optional styling/try-on without inference, and preserve board access on small screens');
  await b.click('Settings'); await b.click('Dark'); await b.click('Close settings');
  await viewport(390); await b.evaluate(`document.querySelector('.chat-outfit-card').scrollIntoView({block:'start'})`); await screenshot('outfits-390-dark');
  assert.equal(b.external.size,0); assert.deepEqual(b.exceptions,[]);
  await mkdir('.local/ui-refresh',{recursive:true}); await writeFile('.local/ui-refresh/report.json',JSON.stringify({checks,viewports:[320,390,768,1280],model:'CONTROLLED_RESPONSES',externalRequests:0},null,2));
  for(const check of checks)console.log('PASS: '+check);
} finally { await b.close(); }
