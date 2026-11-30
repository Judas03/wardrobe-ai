// Disposable synthetic browser data only; no AI calls or external uploads.
import assert from 'node:assert/strict';
import { browserSession } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
async function choose(expression = 'window.qaBackup') {
  await b.evaluate(`(()=>{const input=document.querySelector('[aria-label="Choose wardrobe backup"]');const dt=new DataTransfer();dt.items.add(new File([${expression}],'wardrobe.json',{type:'application/json'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
}
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`);
  await b.click('Personalization'); await b.until(`!!document.querySelector('[name=nickname]') && !document.querySelector('.profile-fields').disabled`);
  await b.set('[name=nickname]', 'Sky'); await b.set('[name=heightCm]', '170'); await b.click('Blue'); await b.click('Minimal');
  await b.evaluate(`document.querySelector('.profile-weights').open=true`);
  await b.set('[aria-label="Favorite colors importance"]', '80');
  await b.click('Save profile'); await b.until(`document.querySelector('.profile-notice')?.textContent.includes('Profile saved')`);
  await b.click('Close personalization'); await b.click('Settings'); await b.click('Dark');
  // Set a known validated town without calling a weather service.
  await b.evaluate(`(()=>{localStorage.setItem('wardrobe-ui-settings-v1',JSON.stringify({schemaVersion:1,theme:'dark',town:{id:1,name:'Bangkok',country:'Thailand',admin1:'Bangkok',latitude:13.75,longitude:100.5,timezone:'Asia/Bangkok'}}));window.dispatchEvent(new StorageEvent('storage',{key:'wardrobe-ui-settings-v1'}))})()`);
  await b.until(`document.querySelector('.saved-town')?.textContent.includes('Bangkok') || document.querySelector('.stylist-settings').textContent.includes('Bangkok')`);
  // Capture the actual download Blob dispatched by the UI, inside the test page.
  await b.evaluate(`(()=>{window.originalAnchorClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download==='my-wardrobe.json')window.qaDownload=fetch(this.href).then(r=>r.text()).then(text=>{window.qaBackup=text;sessionStorage.setItem('qa-backup',text)});else window.originalAnchorClick.call(this)}})()`);
  await b.click('Download wardrobe backup'); await b.until(`!!window.qaBackup`);
  assert(await b.evaluate(`(()=>{const d=JSON.parse(window.qaBackup);return d.preferences.personalProfile.weights.favoriteColors===80&&d.uiSettings.town.name==='Bangkok'&&d.uiSettings.theme==='dark'&&d.photos.length===2})()`));
  console.log('PASS: Actual download includes profile, sliders, photos, town and theme');
  await choose(); await b.until(`!!document.querySelector('[aria-label="Backup review"]')`);
  assert(await b.evaluate(`document.querySelector('[aria-label="Backup review"]').textContent.includes('already has clothes')`));
  await b.click('Cancel restore');
  await b.click('Delete all my data'); await b.click('Delete everything');
  await b.until(`!document.querySelector('.stylist-settings').open && !!document.querySelector('.stylist-welcome')`);
  await b.click('Settings'); await choose(); await b.until(`!!document.querySelector('[aria-label="Backup review"]')`);
  assert.equal(await b.evaluate(`(await chatQA.repository.listGarments()).value.length`), 0);
  await b.click('Cancel restore'); assert.equal(await b.evaluate(`(await chatQA.repository.listGarments()).value.length`), 0);
  await choose(); await b.until(`!!document.querySelector('[aria-label="Backup review"]')`); await b.click('Restore this backup');
  await b.until(`document.querySelector('.stylist-settings').textContent.includes('have been restored')`);
  const original = await b.evaluate(`(()=>{const d=JSON.parse(window.qaBackup);return {preferences:d.preferences,photos:d.photos,garments:d.garments}})()`);
  const recovered = await b.evaluate(`(async()=>{const d=JSON.parse(await(await chatQA.repository.exportLocalData()).value.text());return {preferences:d.preferences,photos:d.photos,garments:d.garments}})()`);
  assert.deepEqual(recovered, original);
  assert.equal(await b.evaluate(`document.documentElement.dataset.theme`), 'dark');
  assert(await b.evaluate(`JSON.parse(localStorage.getItem('wardrobe-ui-settings-v1')).town.name==='Bangkok'`));
  console.log('PASS: Nonempty wardrobe protected; review/cancel writes nothing; delete and restore recovers original bytes and settings');
  await b.click('Close settings'); await b.reload();
  await b.until(`document.querySelector('.stylist-welcome h1')?.textContent.includes('Sky')`);
  await b.click('Wardrobe'); await b.until(`document.querySelectorAll('.closet-tile img').length===2 && Array.from(document.querySelectorAll('.closet-tile img')).every(img=>img.complete&&img.naturalWidth===300)`);
  await b.click('Settings');
  await b.evaluate(`window.qaBackup=sessionStorage.getItem('qa-backup')`);
  await choose(`'{"schemaVersion":99}'`);
  await b.until(`document.querySelector('.stylist-settings').textContent.includes('Nothing was changed')`);
  assert.equal(await b.evaluate(`(await chatQA.repository.listGarments()).value.length`), 2);
  await choose(`(()=>{const d=JSON.parse(window.qaBackup);d.photos[0].data=btoa('broken photo');return JSON.stringify(d)})()`);
  await b.until(`document.querySelector('.stylist-settings').textContent.includes('Nothing was changed') && !document.querySelector('[aria-label="Backup review"]')`);
  assert.equal(await b.evaluate(`(await chatQA.repository.listGarments()).value.length`), 2);
  console.log('PASS: Restored photos/profile survive reload; invalid files leave wardrobe unchanged');
  await b.click('Delete all my data'); await b.click('Delete everything');
  await b.until(`!document.querySelector('.stylist-settings').open`); await b.click('Settings'); await b.click('Light');
  await choose(`(()=>{const d=JSON.parse(window.qaBackup);delete d.uiSettings;delete d.preferences.personalProfile;return JSON.stringify(d)})()`);
  await b.until(`!!document.querySelector('[aria-label="Backup review"]')`);
  assert(await b.evaluate(`document.querySelector('[aria-label="Backup review"]').textContent.includes('No personalization profile')`));
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert(await b.evaluate(`document.querySelector('.stylist-settings').scrollWidth<=document.querySelector('.stylist-settings').clientWidth`));
  await b.screenshot('.local/backup-browser/review-mobile.png');
  await b.click('Restore this backup'); await b.until(`(async()=>(await chatQA.repository.listGarments()).value.length===2)()`);
  assert.equal(await b.evaluate(`document.documentElement.dataset.theme`), 'light');
  assert.equal(await b.evaluate(`(await chatQA.repository.getPreferences()).value.personalProfile`), undefined);
  assert.equal(b.external.size, 0); assert.deepEqual(b.exceptions, []);
  console.log('PASS: Older backups restore without inventing a profile or settings; no external requests or browser exceptions');
} finally { await b.close(); }
