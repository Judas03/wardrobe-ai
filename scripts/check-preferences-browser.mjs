// Actual UI, settings storage and weather adapter; controlled model/HTTP responses.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const key = 'wardrobe-ui-settings-v1';
const checks = [];
const saved = () => b.evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}))`);
async function resolve(index, value) {
  await b.evaluate(`chatQA.plans[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
}
async function message(text, count, route = 'WEATHER') {
  await b.evaluate(`chatQA.route(${JSON.stringify(route)})`);
  await b.set('.chat-composer textarea', text); await b.click('Send message');
  await b.until(`chatQA.plans.length===${count}`);
}
async function idle() { await b.until(`!document.querySelector('.chat-working')`); }
async function openSettings() { await b.click('Settings'); await b.until(`document.querySelector('.stylist-settings').open`); }
async function assertTheme(theme) { await b.until(`document.documentElement.dataset.theme===${JSON.stringify(theme)}`); }
try {
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`);
  assert.equal(await b.evaluate('chatQA.weatherRequests.length'), 0);
  await b.click('Add a town');
  await b.until(`document.querySelector('.stylist-settings').open && !!document.querySelector('#weather-town')`);
  await b.set('#weather-town', 'Bangkok, Thailand'); await b.click('Search');
  await b.until(`document.querySelectorAll('.location-results button').length===1`);
  await b.click('Bangkok, Thailand');
  assert.equal(await b.evaluate('chatQA.plans.length'), 0);
  assert.equal(await b.evaluate(`chatQA.weatherRequests.filter(u=>u.includes('/forecast')).length`), 0);
  await b.click('Close settings');
  await b.until(`!document.querySelector('.stylist-settings').open`);
  await b.evaluate(`document.querySelector('.chat-composer textarea').focus()`);
  assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('.chat-composer textarea')).outlineStyle`), 'none');
  assert.notEqual(await b.evaluate(`getComputedStyle(document.querySelector('.chat-composer')).boxShadow`), 'none');
  await b.screenshot('.local/preferences-browser/exact-town-focus.png');
  assert.equal((await saved()).town.name, 'Bangkok');
  await b.click('New chat');
  assert(await b.evaluate(`!!document.querySelector('.stylist-welcome') && document.querySelector('.town-button').textContent==='Bangkok'`));
  assert.equal((await saved()).town.name, 'Bangkok');
  await b.reload(); await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`);
  assert.equal(await b.evaluate('chatQA.weatherRequests.length'), 0);
  await message('What is the weather today?', 1);
  const prompt = await b.evaluate('chatQA.plans[0].request.contents[0].parts[0].text');
  assert(prompt.includes('Bangkok'));
  await resolve(0, { action: 'WEATHER', town: null, day: 'TODAY' }); await idle();
  assert.equal(await b.evaluate(`chatQA.weatherRequests.filter(u=>u.includes('geocoding')).length`), 0);
  assert(await b.evaluate(`document.querySelector('.forecast-card').innerText.includes('Bangkok')`));
  checks.push('The top-bar shortcut opens town search without chat inference; the selected town persists and later weather requests reuse it');

  await message('Weather in Springfield?', 2);
  await resolve(1, { action: 'WEATHER', town: 'Springfield', day: 'TODAY' });
  await b.until(`document.querySelectorAll('.town-choices button').length===2`);
  await b.click('Springfield, Illinois, United States'); await idle();
  assert.equal((await saved()).town.name, 'Bangkok');
  await openSettings(); await b.click('Change town'); await b.set('#weather-town', 'Springfield'); await b.click('Search');
  await b.until(`document.querySelectorAll('.location-results button').length===2`);
  await b.click('Springfield, Missouri, United States');
  assert.equal((await saved()).town.admin1, 'Missouri');
  await b.click('Close settings'); await b.click('New chat');
  assert.equal(await b.evaluate(`document.querySelector('.town-button').textContent`), 'Springfield');
  await b.reload(); await b.until(`!!window.chatQA && document.querySelector('.town-button')?.textContent==='Springfield'`);
  checks.push('One-off destinations keep the default; Settings requires choosing the exact town and persists the replacement across new chat and reload');

  await openSettings(); await b.click('System'); await assertTheme('light');
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await assertTheme('dark');
  await b.click('Light'); await assertTheme('light');
  assert.equal((await saved()).theme, 'light');
  await b.click('Dark'); await assertTheme('dark');
  assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('.stylist-settings')).backgroundColor`), 'rgb(24, 22, 30)');
  await b.screenshot('.local/preferences-browser/settings-dark.png');
  await b.click('Close settings'); await b.click('New chat'); await assertTheme('dark');
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await assertTheme('dark');
  await b.reload(); await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`); await assertTheme('dark');
  assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('.chat-composer')).backgroundColor`), 'rgb(36, 33, 43)');
  await b.screenshot('.local/preferences-browser/chat-dark.png');
  await b.click('Wardrobe'); await b.until(`document.querySelectorAll('.closet-tile').length===2`); await b.screenshot('.local/preferences-browser/wardrobe-dark.png');
  await b.click('New chat'); await b.click('Use light mode'); await assertTheme('light');
  assert.equal((await saved()).theme, 'light'); await b.screenshot('.local/preferences-browser/chat-light.png');
  checks.push('System theme reacts to OS changes; explicit Light/Dark overrides persist across chats/reloads and theme native dialogs, composer and wardrobe');

  await message('Weather today?', 1); await b.click('New chat');
  await resolve(0, { action: 'WEATHER', town: 'Bangkok', day: 'TODAY' }); await delay(100);
  assert(await b.evaluate(`!!document.querySelector('.stylist-welcome') && !document.querySelector('.chat-working')`));
  assert.equal(await b.evaluate('chatQA.weatherRequests.length'), 0);
  assert.equal((await saved()).town.admin1, 'Missouri');
  assert.equal((await saved()).theme, 'light');
  checks.push('New chat cancels pending inference and ignores a late result while retaining wardrobe, town and appearance');

  await b.evaluate(`(async()=>{const c=document.createElement('canvas');c.width=100;c.height=100;const blob=await new Promise(r=>c.toBlob(r));const d=new DataTransfer();d.items.add(new File([blob],'synthetic.png',{type:'image/png'}));const el=document.querySelector('input[type=file]');el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await b.until(`!!document.querySelector('.chat-photo-card')&&!document.querySelector('.chat-working')`);
  await b.click('New chat'); await b.until(`document.querySelector('.new-chat-dialog').open`); await b.click('Keep chatting');
  assert(await b.evaluate(`!!document.querySelector('.chat-photo-card')`));
  await b.click('New chat'); await b.click('Start new chat'); await b.until(`!!document.querySelector('.stylist-welcome')`);
  assert(!await b.evaluate(`!!document.querySelector('.chat-photo-card')`));
  checks.push('Only an unsaved photo prompts before New chat; cancelling keeps the draft and accepting discards it');

  for (const width of [390, 320]) {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert(await b.evaluate(`[...document.querySelectorAll('.topbar-actions button')].filter(b=>b.checkVisibility()).every(b=>{const r=b.getBoundingClientRect();return r.width>=28&&r.right<=innerWidth&&r.left>=0})`));
    await openSettings(); await b.click('Dark'); await b.click('Close settings'); await assertTheme('dark');
    await b.screenshot(`.local/preferences-browser/chat-dark-${width}.png`);
    await openSettings(); assert(await b.evaluate(`document.querySelector('.stylist-settings').scrollWidth<=document.querySelector('.stylist-settings').clientWidth`));
    await b.screenshot(`.local/preferences-browser/settings-dark-${width}.png`);
    await b.click('Light'); await b.click('Close settings'); await assertTheme('light');
  }
  await openSettings(); await b.click('Forget town'); assert.equal((await saved()).town, null); assert.equal((await saved()).theme, 'light');
  await b.click('Close settings'); await b.reload(); await b.until(`!!window.chatQA && document.querySelector('.town-button')?.textContent==='Add a town'`);
  await openSettings(); await b.click('Dark'); await b.click('Delete all my data'); await b.click('Delete everything');
  await b.until(`!document.querySelector('.stylist-settings').open&&!document.querySelector('.chat-working')`);
  assert.equal(await saved(), null); await assertTheme('light');
  assert.equal((await b.evaluate('(await chatQA.repository.listGarments()).value')).length, 0);
  checks.push('390px and 320px controls fit; Forget town keeps appearance; confirmed Delete everything removes saved settings and resets to System');
  const plansBeforeEmpty = await b.evaluate('chatQA.plans.length');
  await b.click('Dress me for today');
  await b.until(`document.querySelector('.chat-error')?.textContent.includes('Add clothes to your wardrobe first')`);
  assert.equal(await b.evaluate('chatQA.plans.length'), plansBeforeEmpty);
  await b.click('Mention a piece');
  await b.until(`document.querySelector('.clothing-mentions [role=status]')?.textContent.includes('Add a piece to your wardrobe first')`);
  checks.push('An empty wardrobe shows guidance from both starter actions without invoking the chat model');
  assert.equal(b.external.size, 0); assert.deepEqual(b.exceptions, []);
  await mkdir('.local/preferences-browser', { recursive: true });
  await writeFile('.local/preferences-browser/evidence.json', JSON.stringify({ checkedAt: new Date().toISOString(), scope: 'Actual UI and persistence with controlled model/weather transports', checks, exceptions: b.exceptions }, null, 2));
  checks.forEach(check => console.log('PASS: ' + check));
} finally { await b.close(); }
