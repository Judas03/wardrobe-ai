// Actual profile UI + IndexedDB + outfit service, using controlled model replies.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';
const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const b = await browserSession({ origin });
const checks = [];
const stored = () => b.evaluate(`(await chatQA.repository.getPreferences()).value`);
async function open() { await b.click('Personalization'); await b.until(`document.querySelector('.personalization-dialog').open && !document.querySelector('.profile-fields').disabled`); }
async function resolve(pending, index, value) {
  await b.evaluate(`chatQA.${pending}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
}
try {
  await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
  await b.until(`!!window.chatQA && !!document.querySelector('.stylist-welcome')`);
  await open();
  await b.set('[name=nickname]', 'Sky'); await b.set('[name=gender]', 'Non-binary');
  await b.set('[name=weightKg]', '65.5'); await b.set('[name=heightCm]', '170');
  await b.evaluate(`document.querySelector('[name=skinTone][value=tan]').click()`);
  await b.click('Blue'); await b.click('Minimal');
  await b.evaluate(`document.querySelector('.profile-weights').open=true`);
  await b.set('[aria-label="Favorite colors importance"]', '80');
  await b.set('[aria-label="Weight importance"]', '0');
  await b.click('Save profile');
  await b.until(`document.querySelector('.profile-notice')?.textContent.includes('Profile saved')`);
  const first = await stored();
  assert.equal(first.personalProfile.nickname, 'Sky'); assert.equal(first.personalProfile.weightKg, 65.5);
  assert.equal(first.personalProfile.skinTone, 'tan'); assert.deepEqual(first.personalProfile.favoriteColors, ['Blue']);
  assert.equal(first.personalProfile.weights.favoriteColors, 80); assert.equal(first.personalProfile.weights.weight, 0);
  await b.evaluate(`document.querySelector('.personalization').scrollIntoView()`);
  await b.screenshot('.local/personalization-browser/profile-desktop.png');
  await b.click('Close personalization');
  assert((await b.evaluate(`document.querySelector('.stylist-welcome h1').textContent`)).includes('Sky'));
  await b.click('New chat');
  assert((await b.evaluate(`document.querySelector('.stylist-welcome h1').textContent`)).includes('Sky'));
  await b.reload(); await b.until(`document.querySelector('.stylist-welcome h1')?.textContent.includes('Sky')`);
  await open();
  assert.equal(await b.evaluate(`document.querySelector('[name=heightCm]').value`), '170');
  assert(await b.evaluate(`document.querySelector('[name=skinTone][value=tan]').checked`));
  checks.push('Profile fields, selected swatch and influence weights persist across New chat and reload; nickname appears in greeting');

  await b.click('Close personalization'); await b.evaluate(`chatQA.route('OUTFIT')`);
  await b.set('.chat-composer textarea', 'Choose a casual outfit without weather'); await b.click('Send message');
  await b.until(`chatQA.plans.length===1`);
  await resolve('plans', 0, { action: 'OUTFIT', occasion: 'Casual lunch', town: null, day: 'TODAY', preferences: null, skipWeather: true });
  await b.until(`chatQA.outfits.length===1`);
  const prompt = await b.evaluate(`chatQA.outfits[0].request.contents[0].parts[0].text`);
  const data = JSON.parse(prompt.split('\n\n').at(-1));
  assert.equal(data.personalization.height.value, 170); assert.equal(data.personalization.skinTone.value.id, 'tan');
  assert.equal(data.personalization.weight, undefined); assert(!prompt.includes('Sky'));
  assert(data.personalization.favoriteColors.importance > data.personalization.favoriteStyles.importance);
  const top = data.availableGarments.find(piece => piece.tags.category === 'TOP');
  const bottom = data.availableGarments.find(piece => piece.tags.category === 'BOTTOM');
  await resolve('outfits', 0, { kind: 'OUTFITS', outfits: [{ top: top.id, bottom: bottom.id, reason: 'A casual combination with your preferred blue.' }] });
  await b.until(`!!document.querySelector('.chat-outfit-card') && !document.querySelector('.chat-working')`);
  const chat = await b.evaluate(`localStorage.getItem('wardrobe-active-chat-v1')`);
  assert(chat && JSON.parse(chat).messages.length > 0);
  // Request/results must not carry the private body profile into saved chat.
  assert(!String(chat).includes('weightKg')); assert(!String(chat).includes('heightCm'));
  const backup = await b.evaluate(`JSON.parse(await (await chatQA.repository.exportLocalData()).value.text()).preferences.personalProfile`);
  assert.equal(backup.nickname, 'Sky');
  checks.push('Production outfit prompt includes normalized weighted context, omits zero-weight data and nickname; profile is backed up without adding it to proposals');

  await open(); await b.set('[name=nickname]', 'Unsaved');
  await b.evaluate(`(async()=>{const p=(await chatQA.repository.getPreferences()).value;await chatQA.repository.savePreferences({expectedRevision:p.revision,aiMode:p.aiMode,stylePreferences:p.stylePreferences,personalProfile:{...p.personalProfile,nickname:'Other tab'}});})()`);
  await b.click('Save profile'); await b.until(`document.querySelector('.personalization [role=alert]')?.textContent.includes('another tab')`);
  assert.equal((await stored()).personalProfile.nickname, 'Other tab');
  await b.click('Reload profile'); await b.until(`document.querySelector('[name=nickname]').value==='Other tab'`);
  checks.push('Stale profile save cannot overwrite another tab; explicit reload recovers the current profile');

  await b.click('Close personalization'); await b.click('Settings'); await b.click('Dark'); await b.click('Close settings'); await open();
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.evaluate(`document.querySelector('.personalization').scrollIntoView()`);
  assert(await b.evaluate(`document.querySelector('.personalization-dialog').scrollWidth <= document.querySelector('.personalization-dialog').clientWidth`));
  assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('.skin-tone-options')).gridTemplateColumns.split(' ').length`), 5);
  await b.screenshot('.local/personalization-browser/profile-mobile-dark.png');
  await b.click('Clear profile'); await b.click('Save profile');
  await b.until(`(async()=>!(await chatQA.repository.getPreferences()).value.personalProfile.nickname)()`);
  assert.equal((await stored()).personalProfile.skinTone, null);
  await b.click('Close personalization'); await b.click('New chat');
  assert.equal(await b.evaluate(`document.querySelector('.stylist-welcome h1').textContent`), 'What’s the plan today?');
  checks.push('Mobile dark settings have no horizontal overflow; clearing and saving removes the profile and personal greeting');

  await open(); await b.set('[name=nickname]', 'Delete me'); await b.click('Save profile');
  await b.until(`(async()=>(await chatQA.repository.getPreferences()).value.personalProfile.nickname==='Delete me')()`);
  await b.click('Close personalization'); await b.click('Settings');
  await b.click('Delete all my data'); await b.click('Delete everything');
  await b.until(`!document.querySelector('.stylist-settings').open && !!document.querySelector('.stylist-welcome')`);
  assert.equal(await stored(), null);
  assert.equal(await b.evaluate(`document.querySelector('.stylist-welcome h1').textContent`), 'Your clothes. Your next outfit.');
  assert.deepEqual(b.exceptions, []); assert.equal(b.external.size, 0);
  checks.push('Delete everything clears IndexedDB profile and in-memory greeting; no external requests or browser exceptions');
  await mkdir('.local/personalization-browser', { recursive: true });
  await writeFile('.local/personalization-browser/report.json', JSON.stringify({ checks, inference: 'CONTROLLED_MODEL_RESPONSES', liveModel: 'NOT_TESTED' }, null, 2));
  for (const check of checks) console.log('PASS: ' + check);
} finally { await b.close(); }
