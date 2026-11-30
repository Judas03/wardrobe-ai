// Real wardrobe UI/repository with synthetic clothes; no inference or external calls.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
const records = () => b.evaluate(`(await chatQA.repository.listGarments()).value`);
const idle = () => b.until(`!document.querySelector('.piece-dialog-hint[role=status]')`);
async function openPiece(label) {
  await b.evaluate(`(()=>{const tile=[...document.querySelectorAll('.closet-tile')].find(item=>item.querySelector('.closet-name').textContent===${JSON.stringify(label)});tile.scrollIntoView({block:'nearest'});tile.focus({preventScroll:true});tile.click();})()`);
  await b.until(`document.querySelector('.piece-dialog')?.open`);
}
async function escape() {
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
}
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`);
  assert.deepEqual(await b.evaluate(`[...document.querySelectorAll('.stylist-navigation button')].map(button=>button.querySelector('span').textContent)`), ['Your stylist', 'Wardrobe', 'Personalization']);
  await b.click('Personalization'); await b.until(`document.querySelector('.personalization-dialog').open`);
  assert(await b.evaluate(`!!document.querySelector('.personalization-dialog [name=nickname]') && !document.querySelector('.stylist-settings:not(.personalization-dialog) .personalization')`));
  await b.click('Close personalization');
  await b.click('Settings'); await b.click('Dark'); await b.click('Close settings');
  checks.push('Personalization is the third sidebar action and opens its own dialog, outside Settings');

  await b.evaluate(`(async()=>{const g=(await chatQA.repository.listGarments()).value[0];const p=(await chatQA.repository.getPhoto(g.photoId)).value;for(let i=0;i<42;i++)await chatQA.repository.addReviewedGarment({label:'Synthetic piece '+String(i+1).padStart(2,'0'),tags:{...g.tags,category:'TOP'},availability:'AVAILABLE',ownerApproved:true,tagOrigin:'MANUAL',photo:{blob:p.blob,mimeType:p.mimeType,width:p.width,height:p.height}});window.dispatchEvent(new Event('focus'));})()`);
  await b.click('Wardrobe'); await b.until(`document.querySelectorAll('.closet-tile').length===44`);
  await b.set('[aria-label="Search wardrobe"]', 'Synthetic piece 20');
  await b.until(`document.querySelectorAll('.closet-tile').length===1`);
  assert(await b.evaluate(`document.querySelector('.closet-results').textContent.includes('Showing 1 of 44')`));
  await b.set('[aria-label="Clothing type"]', 'BOTTOM');
  await b.until(`!!document.querySelector('.closet-no-results')`);
  await b.click('Show all pieces');
  await b.until(`document.querySelectorAll('.closet-tile').length===44`);
  await b.click('Laundry'); await b.until(`!!document.querySelector('.closet-no-results')`);
  await b.click('Reset filters'); await b.until(`document.querySelectorAll('.closet-tile').length===44`);
  checks.push('Search, type and availability filters combine correctly, show counts and recover from empty results without changing records');
  await b.evaluate(`document.querySelector('.closet-view').scrollTop=0`);
  const firstLabel = await b.evaluate(`document.querySelector('.closet-name').textContent`);
  await openPiece(firstLabel);
  assert.equal(await b.evaluate(`document.querySelector('.closet-view').scrollTop`), 0);
  assert(await b.evaluate(`(()=>{const r=document.querySelector('.piece-dialog').getBoundingClientRect();const a=document.querySelector('.piece-availability').getBoundingClientRect();return r.top>0&&r.bottom<=innerHeight&&a.top>=r.top&&a.bottom<=r.bottom})()`));
  assert(await b.evaluate(`document.activeElement.closest('.piece-dialog')!==null`));
  await b.screenshot('.local/wardrobe-popup-browser/desktop.png');
  await escape(); await b.until(`!document.querySelector('.piece-dialog')`);
  assert(await b.evaluate(`document.activeElement.classList.contains('closet-tile')`));
  assert.equal(await b.evaluate(`document.querySelector('.closet-view').scrollTop`), 0);
  checks.push('A first-row item opens a centered accessible dialog with immediate status controls; Escape restores tile focus and scroll position');

  const targetLabel = 'Synthetic piece 20';
  await openPiece(targetLabel);
  const scroll = await b.evaluate(`document.querySelector('.closet-view').scrollTop`);
  assert(scroll > 0);
  const target = (await records()).find(item => item.label === targetLabel);
  await b.click('In the laundry');
  await b.until(`!!document.querySelector('.piece-change-review')`);
  assert.equal((await records()).find(item => item.id === target.id).availability, 'AVAILABLE');
  await b.click('Cancel');
  assert.equal((await records()).find(item => item.id === target.id).availability, 'AVAILABLE');
  await b.click('In the laundry'); await b.click('Confirm'); await idle();
  await b.until(`document.querySelector('.piece-dialog-status')?.textContent==='In the laundry'`);
  assert.equal((await records()).find(item => item.id === target.id).availability, 'LAUNDRY');
  assert(await b.evaluate(`!!document.querySelector('.closet-view') && document.querySelector('.piece-dialog').open`));
  assert.equal(await b.evaluate(`document.querySelector('.closet-view').scrollTop`), scroll);
  await b.evaluate(`document.querySelector('.piece-rename').open=true`);
  await b.set('.piece-rename input', 'My renamed piece'); await b.click('Review change'); await b.click('Confirm'); await idle();
  await b.until(`document.querySelector('#piece-dialog-title')?.textContent==='My renamed piece'`);
  assert.equal((await records()).find(item => item.id === target.id).label, 'My renamed piece');
  await b.click('Close piece details');
  assert.equal(await b.evaluate(`document.querySelector('.closet-view').scrollTop`), scroll);
  checks.push('At a deep grid position, status review/cancel/confirm and rename stay inside the popup and preserve wardrobe scroll');

  await openPiece('My renamed piece'); await b.click('Ready to wear');
  const latest = (await records()).find(item => item.id === target.id);
  await b.evaluate(`chatQA.repository.setAvailability({id:${JSON.stringify(target.id)},expectedRevision:${latest.revision},availability:'UNAVAILABLE'})`);
  await b.click('Confirm'); await idle();
  await b.until(`!!document.querySelector('.piece-dialog-error')`);
  assert.equal((await records()).find(item => item.id === target.id).availability, 'UNAVAILABLE');
  assert(await b.evaluate(`document.querySelector('.piece-dialog').open`));
  await b.click('Close piece details');
  checks.push('Concurrent garment edits show an error inside the popup and cannot be overwritten by a stale confirmation');

  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await openPiece('My renamed piece');
  assert(await b.evaluate(`(()=>{const d=document.querySelector('.piece-dialog');const a=document.querySelector('.piece-availability').getBoundingClientRect();return d.scrollWidth<=d.clientWidth&&a.bottom<innerHeight&&a.top>0})()`));
  await b.screenshot('.local/wardrobe-popup-browser/mobile-dark.png');
  await b.click('Remove piece'); await b.click('Cancel');
  assert((await records()).some(item => item.id === target.id));
  await b.click('Remove piece'); await b.click('Confirm');
  await b.until(`!document.querySelector('.piece-dialog') && document.querySelectorAll('.closet-tile').length===43`);
  assert(!(await records()).some(item => item.id === target.id));
  await b.click('Personalization'); await b.until(`document.querySelector('.personalization-dialog').open`);
  assert(await b.evaluate(`document.querySelector('.personalization-dialog').scrollWidth<=document.querySelector('.personalization-dialog').clientWidth`));
  await b.click('Close personalization');
  checks.push('Mobile popup fits the viewport; removal requires confirmation and closes the deleted item; mobile Personalization remains directly accessible');

  const available = (await records()).filter(item => item.availability === 'AVAILABLE');
  const top = available.find(item => item.tags.category === 'TOP'); const bottom = available.find(item => item.tags.category === 'BOTTOM');
  await b.evaluate(`chatQA.repository.confirmWear({proposal:{schemaVersion:1,id:crypto.randomUUID(),requestId:crypto.randomUUID(),createdAt:new Date().toISOString(),request:{occasion:'Synthetic lunch'},items:${JSON.stringify([top,bottom].map(item=>({garmentId:item.id,revision:item.revision})))},reason:'Synthetic controlled outfit',inferenceSource:'on_device'}})`);
  await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
  await b.until(`!!document.querySelector('.active-wear')`);
  await openPiece(top.label);
  assert(await b.evaluate(`document.querySelector('.piece-availability').disabled && document.querySelector('.piece-remove').disabled && document.querySelector('.piece-dialog-hint').textContent.includes('Finish wearing')`));
  await b.click('Close piece details');
  checks.push('Items in an active outfit keep their wearing protections and explain how to unlock editing');
  assert.equal(await b.evaluate(`chatQA.plans.length+chatQA.outfits.length`), 0);
  assert.deepEqual(b.exceptions, []); assert.equal(b.external.size, 0);
  await mkdir('.local/wardrobe-popup-browser', { recursive: true });
  await writeFile('.local/wardrobe-popup-browser/report.json', JSON.stringify({ checks, wardrobeSize: 44, externalRequests: 0 }, null, 2));
  for (const check of checks) console.log('PASS: ' + check);
} finally { await b.close(); }
