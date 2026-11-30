// Disposable browser, synthetic clothes and controlled services; no cloud analysis.
import assert from 'node:assert/strict';
import { browserSession } from './browser-session.mjs';

const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const guideOpen = `!!document.querySelector('.welcome-guide[open]')`;
const checks = [];
async function viewport(width, height = 844) {
  await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
}
async function fits() {
  assert(await b.evaluate(`(()=>{const d=document.querySelector('.welcome-guide');const r=d.getBoundingClientRect();const f=d.querySelector('.guide-footer').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth&&f.bottom<=innerHeight&&d.querySelector('.primary').getBoundingClientRect().height>=44})()`));
}
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent==='2'`);
  assert.equal(await b.evaluate(guideOpen), false);
  checks.push('Existing wardrobe opens directly without an automatic tour');
  await b.click('Quick guide', true); await b.click('Show me how', true); await b.click('Next', true);
  await b.click('Open my wardrobe', true);
  await b.until(`!!document.querySelector('.closet-view') && !document.querySelector('.welcome-guide')`);
  await b.click('Settings'); await b.click('Delete all my data'); await b.click('Delete everything');
  await b.until(`document.querySelector('.nav-count').textContent==='0' && !document.querySelector('.stylist-settings[open]')`);
  assert.equal(await b.evaluate(`localStorage.getItem('wardrobe-welcome-v1')`), null);
  checks.push('Replayed guide opens existing clothes; Delete everything clears the welcome preference');
  await b.evaluate(`localStorage.setItem('wardrobe-ui-settings-v1',JSON.stringify({schemaVersion:1,town:null,theme:'light'}))`);
  await b.reload();
  await b.until(guideOpen);
  // StrictMode must not dismiss the dialog during its setup/cleanup replay.
  await b.until(`document.activeElement?.id==='welcome-guide-title'`);
  await fits();
  assert.equal(await b.evaluate(`document.querySelector('.stylist-welcome h1').textContent`), 'Your clothes. Your next outfit.');
  for (const width of [1280, 768, 390, 320]) {
    await viewport(width, width === 1280 ? 900 : 844);
    await fits();
    await b.screenshot(`.local/onboarding/welcome-${width}.png`);
  }
  await b.click('Show me how', true);
  assert(await b.evaluate(`document.querySelector('#welcome-guide-title').textContent==='Start with a few favourites.' && document.querySelector('.guide-privacy').textContent.includes('You choose')`));
  await fits(); await b.screenshot('.local/onboarding/add-320.png');
  await b.click('Back', true);
  await b.click('Show me how', true);
  await b.click('Next', true);
  await fits(); await b.screenshot('.local/onboarding/stylist-320.png');
  await viewport(568, 360); await fits();
  await b.screenshot('.local/onboarding/landscape.png');
  await viewport(390);
  await b.evaluate(`(()=>{window.qaPickerClicks=0;document.querySelector('input[type=file]').click=()=>{window.qaPickerClicks++}})()`);
  await b.click('Add your first piece', true);
  await b.until(`!document.querySelector('.welcome-guide')`);
  assert.equal(await b.evaluate('window.qaPickerClicks'), 1);
  assert.equal(await b.evaluate(`chatQA.photoRequests.length + chatQA.plans.length + chatQA.outfits.length`), 0);
  checks.push('Three steps, Back and first-piece action work without model calls or photo analysis');

  await b.reload();
  await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`);
  assert.equal(await b.evaluate(guideOpen), false);
  await b.click('Settings'); await b.click('Dark'); await b.click('Quick guide', true);
  await b.until(guideOpen);
  assert.equal(await b.evaluate(`document.querySelectorAll('dialog[open]').length`), 1);
  await fits(); await b.screenshot('.local/onboarding/welcome-dark-390.png');
  // Native modal keyboard navigation keeps the underlying workspace inert.
  for (let index = 0; index < 6; index++) {
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert(await b.evaluate(`document.activeElement===document.body || !!document.activeElement.closest('.welcome-guide')`));
  }
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await b.until(`!document.querySelector('.welcome-guide')`);
  await b.click('How it works', true); await b.click('Skip intro', true);
  await b.reload(); await b.until(`!!document.querySelector('.stylist-welcome')`);
  assert.equal(await b.evaluate(guideOpen), false);
  checks.push('Dismissal survives reload; mobile Settings and How it works reopen the guide; Escape and Skip dismiss it');
  checks.push('All steps fit mobile, desktop and short landscape; light and dark screenshots captured');

  // A blocked preference store must not make the welcome impossible to dismiss.
  await b.evaluate(`localStorage.removeItem('wardrobe-welcome-v1')`);
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `const qaGet=Storage.prototype.getItem,qaSet=Storage.prototype.setItem;Storage.prototype.getItem=function(k){if(k==='wardrobe-welcome-v1')throw new DOMException('Blocked','SecurityError');return qaGet.call(this,k)};Storage.prototype.setItem=function(k,v){if(k==='wardrobe-welcome-v1')throw new DOMException('Blocked','QuotaExceededError');return qaSet.call(this,k,v)};` });
  await b.reload(); await b.until(guideOpen);
  await b.click('Skip intro', true); await b.until(`!document.querySelector('.welcome-guide')`);
  assert.equal(await b.evaluate(`!!document.querySelector('.stylist-welcome')`), true);
  checks.push('Blocked preference storage still allows dismissal and use of the app');
  assert.equal(b.external.size, 0);
  assert.deepEqual(b.exceptions, []);
  for (const check of checks) console.log('PASS: ' + check);
} finally { await b.close(); }
