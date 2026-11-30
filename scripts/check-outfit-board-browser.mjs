// Actual UI, local swaps, explicit wear confirmation, Blob cleanup, invalidation and offline checks.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { browserSession, delay } from './browser-session.mjs';

const origin = process.env.WARDROBE_TEST_ORIGIN ?? 'http://127.0.0.1:5173';
const offlinePort = Number(process.env.WARDROBE_BOARD_OFFLINE_PORT ?? 5191);
assert(Number.isInteger(offlinePort) && offlinePort >= 1024 && offlinePort <= 65535 && offlinePort !== 5173);
const offlineOrigin = `http://127.0.0.1:${offlinePort}`;

const checks = [];

async function seedPiece(b, label, category, color) {
  return b.evaluate(`(async () => {
    const c = document.createElement('canvas');
    c.width = 300; c.height = 400;
    const x = c.getContext('2d');
    x.fillStyle = '#ece6e2'; x.fillRect(0, 0, 300, 400);
    x.fillStyle = ${JSON.stringify(color)};
    x.fillRect(65, 65, 170, 270);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const res = await chatQA.repository.addReviewedGarment({
      label: ${JSON.stringify(label)},
      tags: { category: ${JSON.stringify(category)}, colors: ['neutral'], pattern: 'solid', styles: ['casual'], occasionHints: [] },
      ownerApproved: true,
      availability: 'AVAILABLE',
      tagOrigin: 'MANUAL',
      photo: { blob, width: 300, height: 400, mimeType: 'image/png' },
    });
    if (!res.ok) throw new Error(res.error.code);
    return res.value;
  })()`);
}

async function resolve(b, queue, index, value) {
  await b.evaluate(`chatQA.${queue}[${index}].resolve({response:{inferenceSource:'on_device',text:()=>${JSON.stringify(JSON.stringify(value))}}})`);
}

async function createOutfit(b, index, ids) {
  await b.evaluate(`chatQA.route('OUTFIT')`);
  await b.set('.chat-composer textarea', 'Suggest an outfit for today; skip weather.');
  await b.click('Send message');
  await b.until(`chatQA.plans.length===${index + 1}`);
  await resolve(b, 'plans', index, { action: 'OUTFIT', occasion: 'Today', town: null, day: 'TODAY', preferences: null, skipWeather: true });
  await b.until(`chatQA.outfits.length===${index + 1}`);
  await resolve(b, 'outfits', index, { kind: 'OUTFITS', outfits: [{ garmentIds: ids, reason: 'Synthetic outfit board check.' }] });
  await b.until(`document.querySelectorAll('.chat-outfit-card').length >= ${index + 1}`);
}

async function openBoardForCard(b, cardIndex) {
  await b.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.chat-outfit-card')];
    const btn = [...cards[${cardIndex}].querySelectorAll('button')].find(el => el.textContent.trim() === 'View outfit board');
    if (!btn || btn.disabled) throw new Error('Disabled or missing View outfit board button');
    btn.focus();
    btn.click();
  })()`);
  await b.until(`!!document.querySelector('.outfit-board-dialog[open]')`);
}

function deletePhotoRecord(photoId) {
  return `new Promise((resolve, reject) => {
    const open = indexedDB.open('chat-browser-regression');
    open.onerror = () => reject(new Error('Open failed'));
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').delete(${JSON.stringify(photoId)});
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); reject(new Error('Delete failed')); };
    };
  })`;
}

// 1. Controlled harness verification
{
  const b = await browserSession({ origin });
  try {
    await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
    await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent === '2'`);

    const initial = await b.evaluate('(await chatQA.repository.listGarments()).value');
    const top = initial.find(g => g.tags.category === 'TOP');
    const bottom = initial.find(g => g.tags.category === 'BOTTOM');
    const shoes = await seedPiece(b, 'White sneakers', 'SHOES', '#d9d4ce');
    const layer = await seedPiece(b, 'Olive jacket', 'LAYER', '#5a6b54');
    const accessory = await seedPiece(b, 'Leather belt', 'ACCESSORY', '#6e4c36');
    const onePiece = await seedPiece(b, 'Navy dress', 'ONE_PIECE', '#2f3e5c');
    const unselected = await seedPiece(b, 'Red scarf', 'ACCESSORY', '#9b3d4a');

    await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await b.until(`document.querySelector('.nav-count')?.textContent === '7'`);

    await createOutfit(b, 0, [top.id, bottom.id, shoes.id, layer.id, accessory.id]);
    await createOutfit(b, 1, [onePiece.id, shoes.id]);

    const beforeExport = JSON.parse(await b.evaluate('(await chatQA.repository.exportLocalData()).value.text()'));
    const baseUrls = await b.evaluate('chatQA.liveObjectUrls.size');

    // Open Outfit 1 board and inspect exact items, placement, styling, themes, and responsive widths.
    await openBoardForCard(b, 0);
    await b.until(`document.querySelectorAll('.outfit-board-piece img').length === 5 && [...document.querySelectorAll('.outfit-board-piece img')].every(img => img.naturalWidth > 0)`);

    const board1 = await b.evaluate(`(() => {
      const dialog = document.querySelector('.outfit-board-dialog');
      const pieces = [...dialog.querySelectorAll('.outfit-board-piece')].map(el => ({
        slot: el.dataset.boardSlot,
        id: el.dataset.garmentId,
        label: el.querySelector('figcaption strong')?.textContent,
        top: el.getBoundingClientRect().top,
        fit: getComputedStyle(el.querySelector('img')).objectFit,
      }));
      const primary = dialog.querySelector('.outfit-board-primary').getBoundingClientRect();
      const aside = dialog.querySelector('.outfit-board-aside').getBoundingClientRect();
      return { text: dialog.innerText, pieces, primaryLeft: primary.left, asideLeft: aside.left };
    })()`);

    assert.equal(board1.pieces.length, 5);
    assert(!board1.text.includes(unselected.label), 'Unselected garments must not appear on board');
    assert(board1.pieces.every(p => p.fit === 'contain'), 'Full photos must remain visible with object-fit: contain');
    const posTop = board1.pieces.find(p => p.slot === 'top').top;
    const posBottom = board1.pieces.find(p => p.slot === 'bottom').top;
    const posShoes = board1.pieces.find(p => p.slot === 'shoes').top;
    assert(posTop < posBottom && posBottom < posShoes, 'Top must sit above Bottom and Shoes underneath');
    assert(board1.asideLeft > board1.primaryLeft, 'Layers/accessories sit alongside primary pieces on desktop');
    assert.equal(await b.evaluate('chatQA.stylingRequests.length + chatQA.tryOnRequests.length'), 0, 'No extra AI calls');
    await b.screenshot('.local/outfit-board-browser/board-light-desktop.png');

    await b.evaluate(`document.documentElement.dataset.theme = 'dark'`);
    await b.screenshot('.local/outfit-board-browser/board-dark-desktop.png');
    await b.evaluate(`document.documentElement.dataset.theme = 'light'`);

    for (const width of [390, 320]) {
      await b.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
      const geometry = await b.evaluate(`({
        viewport: innerWidth,
        pageScroll: document.documentElement.scrollWidth,
        dialogWidth: document.querySelector('.outfit-board-dialog').clientWidth,
        dialogScroll: document.querySelector('.outfit-board-dialog').scrollWidth,
      })`);
      assert(geometry.pageScroll <= geometry.viewport && geometry.dialogScroll <= geometry.dialogWidth, JSON.stringify(geometry));
      assert(await b.evaluate(`(() => {
        const d = document.querySelector('.outfit-board-dialog');
        const bounds = d.querySelector('.outfit-board-scroll').getBoundingClientRect();
        const footer = d.querySelector('.outfit-board-footer').getBoundingClientRect();
        return [...d.querySelectorAll('.outfit-board-piece')].every(piece => {
          const r = piece.getBoundingClientRect(); return r.top >= bounds.top && r.bottom <= bounds.bottom && r.height > 44;
        }) && footer.bottom <= innerHeight && d.querySelector('.outfit-board-wear').getBoundingClientRect().height >= 44;
      })()`), 'All five pieces and wear action must fit without scrolling at ' + width);
      await b.screenshot(`.local/outfit-board-browser/board-${width}.png`);
    }
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

    // Close via Close button -> verify focus returns to trigger and Blob URLs are cleaned up.
    await b.click('Close outfit board');
    await b.until(`!document.querySelector('.outfit-board-dialog')`);
    assert(await b.evaluate(`document.activeElement?.textContent.trim() === 'View outfit board' && document.activeElement?.closest('.chat-outfit-card') === document.querySelectorAll('.chat-outfit-card')[0]`), 'Focus must return to Outfit 1 View outfit board button');
    await b.until(`chatQA.liveObjectUrls.size === ${baseUrls}`);
    checks.push('Top+bottom+shoes+layer+accessory board shows exact photos/labels, passes desktop/390/320 & light/dark, returns focus on Close, and revokes Blob URLs');

    // Open Outfit 2 (One-piece + Shoes) and close with Escape.
    await openBoardForCard(b, 1);
    await b.until(`document.querySelectorAll('.outfit-board-piece img').length === 2 && [...document.querySelectorAll('.outfit-board-piece img')].every(img => img.naturalWidth > 0)`);
    const board2 = await b.evaluate(`(() => {
      const dialog = document.querySelector('.outfit-board-dialog');
      const one = dialog.querySelector('[data-board-slot="one-piece"]').getBoundingClientRect().top;
      const sho = dialog.querySelector('[data-board-slot="shoes"]').getBoundingClientRect().top;
      return { one, sho, hasAside: !!dialog.querySelector('.outfit-board-aside') };
    })()`);
    assert(board2.one < board2.sho && !board2.hasAside);
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await b.until(`!document.querySelector('.outfit-board-dialog')`);
    assert(await b.evaluate(`document.activeElement?.textContent.trim() === 'View outfit board' && document.activeElement?.closest('.chat-outfit-card') === document.querySelectorAll('.chat-outfit-card')[1]`), 'Escape must close board and return focus to Outfit 2 trigger');
    await b.until(`chatQA.liveObjectUrls.size === ${baseUrls}`);
    checks.push('One-piece + shoes board lays out correctly and closes cleanly via Escape with focus return');

    // Swaps are local previews; reset, styling and wear handoffs require no inference or writes.
    await openBoardForCard(b, 0);
    await b.until(`!document.querySelector('.outfit-board-wear').disabled`);
    await b.click('Change Leather belt', true);
    await b.click('Use Red scarf', true);
    await b.until(`!!document.querySelector('.outfit-board-piece[data-garment-id="${unselected.id}"]') && !document.querySelector('.outfit-board-wear').disabled`);
    assert(!await b.evaluate(`!!document.querySelector('.outfit-board-piece[data-garment-id="${accessory.id}"]')`));
    assert(await b.evaluate(`document.querySelector('.outfit-board-context').innerText.includes('Adjusted by you')`));
    await b.click('Reset changes');
    await b.until(`!!document.querySelector('.outfit-board-piece[data-garment-id="${accessory.id}"]') && !document.querySelector('.outfit-board-wear').disabled`);
    await b.click('Change Leather belt'); await b.click('Use Red scarf');
    await b.until(`!document.querySelector('.outfit-board-wear').disabled`);
    await b.click('Styling guide');
    await b.until(`!!document.querySelector('.outfit-visualization[open]') && !document.querySelector('.outfit-board-dialog')`);
    assert(await b.evaluate(`document.querySelector('.visualization-originals').innerText.includes('Red scarf') && !document.querySelector('.visualization-originals').innerText.includes('Leather belt')`));
    assert.equal(await b.evaluate('chatQA.stylingRequests.length + chatQA.tryOnRequests.length'), 0);
    await b.click('Close outfit visualization');
    await openBoardForCard(b, 0);
    await b.until(`!document.querySelector('.outfit-board-wear').disabled`);
    assert(await b.evaluate(`!!document.querySelector('.outfit-board-piece[data-garment-id="${accessory.id}"]')`), 'Reopening discards unsaved changes');
    await b.click('Wear this outfit');
    await b.until(`!!document.querySelector('.wear-confirmation') && !document.querySelector('.outfit-board-dialog')`);
    assert.equal(await b.evaluate(`(await chatQA.repository.listWearHistory()).value.length`), 0);
    await b.evaluate(`document.querySelector('.wear-confirmation .text-button').click()`);
    await b.until(`!document.querySelector('.wear-confirmation')`);
    await b.until(`chatQA.liveObjectUrls.size === ${baseUrls}`);

    // Confirm no writes: wardrobe export before and after local preview usage is unchanged.
    const afterExport = JSON.parse(await b.evaluate('(await chatQA.repository.exportLocalData()).value.text()'));
    for (const field of ['garments', 'photos', 'wearHistory', 'preferences']) {
      assert.deepEqual(afterExport[field], beforeExport[field]);
    }
    checks.push('Local swaps, reset, reopen, styling handoff and cancelled wear confirmation preserve IndexedDB and make no AI requests');

    // Missing photo handling: delete only Leather belt's photo record and reopen Outfit 1 board.
    await b.evaluate(deletePhotoRecord(accessory.photoId));
    await openBoardForCard(b, 0);
    await b.until(`document.querySelectorAll('.outfit-board-piece img').length === 4 && document.querySelectorAll('.outfit-board-missing').length === 1`);
    const missingState = await b.evaluate(`(() => {
      const dialog = document.querySelector('.outfit-board-dialog');
      const belt = dialog.querySelector('[data-garment-id="${accessory.id}"]');
      return {
        beltText: belt?.innerText ?? '',
        dialogText: dialog.innerText,
        loadedCount: [...dialog.querySelectorAll('.outfit-board-piece img')].filter(img => img.naturalWidth > 0).length,
      };
    })()`);
    assert(missingState.beltText.includes('Leather belt') && missingState.beltText.includes('Photo unavailable'));
    assert(missingState.dialogText.includes('Some photos could not be loaded') && missingState.loadedCount === 4);
    checks.push('Missing photo renders clear placeholder and garment label while remaining pieces stay visible');

    // Invalidate board when selected clothes change availability (useThumbnails holds 7 URLs; OutfitBoard holds 0).
    await b.evaluate(`chatQA.repository.setAvailability({ id: ${JSON.stringify(top.id)}, expectedRevision: ${top.revision}, availability: 'LAUNDRY' })`);
    await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await b.until(`!!document.querySelector('.outfit-board-alert') && document.querySelectorAll('.outfit-board-piece').length === 0`);
    await b.until(`chatQA.liveObjectUrls.size === 7`);
    await b.click('Close outfit board');
    await b.until(`!document.querySelector('.outfit-board-dialog')`);

    // Invalidate board when a selected garment is deleted (5 remaining garments have photos; OutfitBoard holds 0).
    await openBoardForCard(b, 1);
    await b.until(`document.querySelectorAll('.outfit-board-piece img').length === 2`);
    await b.evaluate(`chatQA.repository.deleteGarment({ id: ${JSON.stringify(onePiece.id)}, expectedRevision: ${onePiece.revision} })`);
    await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await b.until(`!!document.querySelector('.outfit-board-alert') && document.querySelectorAll('.outfit-board-piece').length === 0`);
    await b.until(`chatQA.liveObjectUrls.size === 5`);
    await b.click('Close outfit board');
    checks.push('Board invalidates immediately and revokes URLs when selected garments change status or are deleted');

    assert.equal(b.external.size, 0, 'No external requests in controlled suite');
    assert.deepEqual(b.exceptions, [], 'No uncaught exceptions in controlled suite');
  } finally {
    await b.close();
  }
}

// Confirm an edited outfit in a separate disposable wardrobe, including the actual transaction.
{
  const b = await browserSession({ origin, width: 390, height: 844 });
  try {
    await b.send('Page.navigate', { url: origin + '/tests/browser/chat-harness.html' });
    await b.until(`!!window.chatQA && document.querySelector('.nav-count')?.textContent === '2'`);
    const initial = await b.evaluate('(await chatQA.repository.listGarments()).value');
    const top = initial.find(g => g.tags.category === 'TOP');
    const bottom = initial.find(g => g.tags.category === 'BOTTOM');
    const replacement = await seedPiece(b, 'Cream tee', 'TOP', '#d6d0bd');
    await b.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await b.until(`document.querySelector('.nav-count')?.textContent === '3'`);
    await createOutfit(b, 0, [top.id, bottom.id]);
    await openBoardForCard(b, 0);
    await b.until(`!document.querySelector('.outfit-board-wear').disabled`);
    await b.click('Change Blue shirt', true);
    await b.until(`!!document.querySelector('.outfit-board-picker')`);
    await b.click('Use Cream tee', true);
    await b.until(`!!document.querySelector('.outfit-board-piece[data-garment-id="${replacement.id}"]')`);
    await b.until(`!document.querySelector('.outfit-board-wear').disabled`);
    await b.screenshot('.local/outfit-board-browser/edited-390.png');
    await b.click('Change Cream tee');
    await b.click('Use Blue shirt');
    await b.until(`!document.querySelector('.outfit-board-wear').disabled`);
    await b.click('Change Blue shirt'); await b.click('Use Cream tee');
    await b.until(`!document.querySelector('.outfit-board-wear').disabled`);
    await b.click('Wear this outfit', true);
    await b.until(`!!document.querySelector('.wear-confirmation')`);
    assert(await b.evaluate(`document.querySelector('.wear-confirmation').innerText.includes('Cream tee') && !document.querySelector('.wear-confirmation').innerText.includes('Blue shirt')`));
    assert((await b.evaluate('(await chatQA.repository.listGarments()).value')).every(g => g.availability === 'AVAILABLE'));
    await b.click('Confirm outfit', true);
    await b.until(`!!document.querySelector('.active-wear') && !document.querySelector('.wear-confirmation')`);
    const after = await b.evaluate('(await chatQA.repository.listGarments()).value');
    assert.equal(after.find(g => g.id === replacement.id).availability, 'WEARING');
    assert.equal(after.find(g => g.id === bottom.id).availability, 'WEARING');
    assert.equal(after.find(g => g.id === top.id).availability, 'AVAILABLE');
    assert.equal(b.external.size, 0);
    assert.deepEqual(b.exceptions, []);
    checks.push('Edited top+bottom preview confirms exactly the swapped items; original top stays available until and after explicit confirmation');
  } finally { await b.close(); }
}

// 2. Production offline viewing check on separate preview port
{
  let server;
  let b;
  let profile;
  async function stopServer() {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const exited = once(server, 'exit');
    server.kill('SIGTERM');
    await Promise.race([exited, delay(3000)]);
    if (server.exitCode === null && server.signalCode === null) {
      server.kill('SIGKILL');
      await exited;
    }
    server = undefined;
  }
  async function addOfflinePiece(category, color) {
    await b.evaluate(`(async () => {
      const c = document.createElement('canvas');
      c.width = 2000; c.height = 1200;
      const x = c.getContext('2d');
      x.fillStyle = ${JSON.stringify(color)}; x.fillRect(0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const d = new DataTransfer();
      d.items.add(new File([blob], 'synthetic-offline-board.png', { type: 'image/png' }));
      const el = document.querySelector('input[type=file]');
      el.files = d.files;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await b.until(`document.querySelector('.chat-photo-preview')?.naturalWidth === 1600 && !document.querySelector('.chat-working')`);
    await b.click('Add without AI');
    await b.evaluate(`document.querySelector('.photo-edit').open = true`);
    await b.set('.photo-edit select', category);
    await b.click('Save to wardrobe');
    await b.until(`!document.querySelector('.chat-working') && !document.querySelector('.chat-photo-card')`);
  }

  try {
    let occupied = false;
    try { await fetch(offlineOrigin); occupied = true; } catch { /* free */ }
    assert(!occupied, `Port ${offlinePort} must be free`);
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(offlinePort), '--strictPort'], { stdio: 'ignore' });
    for (let n = 0; n < 100; n++) {
      assert(server.exitCode === null, 'Preview server running');
      try { if ((await fetch(offlineOrigin)).ok) break; } catch { /* waiting */ }
      await delay(100);
    }

    b = await browserSession({ origin: offlineOrigin });
    profile = b.profile;
    await b.send('Page.navigate', { url: offlineOrigin });
    await b.until(`!!document.querySelector('.stylist-app') && !!navigator.serviceWorker.controller`);
    await addOfflinePiece('TOP', '#3c5a78');
    await addOfflinePiece('BOTTOM', '#2f2f35');

    const stored = await b.evaluate(`new Promise((resolve, reject) => {
      const open = indexedDB.open('wardrobe-ai-v1');
      open.onerror = () => reject(new Error('Open failed'));
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('garments', 'readonly');
        const req = tx.objectStore('garments').getAll();
        tx.oncomplete = () => { db.close(); resolve(req.result); };
        tx.onerror = () => { db.close(); reject(new Error('Read failed')); };
      };
    })`);
    const top = stored.find(g => g.tags.category === 'TOP');
    const bottom = stored.find(g => g.tags.category === 'BOTTOM');
    assert(top && bottom, 'Seeded top and bottom exist in production IndexedDB');

    await b.evaluate(`(() => {
      const msg = {
        schemaVersion: 1,
        messages: [{
          id: crypto.randomUUID(),
          role: 'assistant',
          text: 'Here is a saved suggestion.',
          outfits: {
            output: {
              kind: 'OUTFITS',
              proposals: [{
                schemaVersion: 1,
                id: crypto.randomUUID(),
                requestId: crypto.randomUUID(),
                createdAt: new Date().toISOString(),
                request: { occasion: 'Offline board test' },
                items: [{ garmentId: ${JSON.stringify(top.id)}, revision: ${top.revision} }, { garmentId: ${JSON.stringify(bottom.id)}, revision: ${bottom.revision} }],
                reason: 'Offline outfit board verification.',
                inferenceSource: 'on_device',
              }],
            },
            garments: [
              { id: ${JSON.stringify(top.id)}, revision: ${top.revision}, label: ${JSON.stringify(top.label)}, tags: ${JSON.stringify(top.tags)} },
              { id: ${JSON.stringify(bottom.id)}, revision: ${bottom.revision}, label: ${JSON.stringify(bottom.label)}, tags: ${JSON.stringify(bottom.tags)} },
            ],
            considered: 2,
            totalAvailable: 2,
            inferenceSource: 'on_device',
          },
        }],
      };
      localStorage.setItem('wardrobe-active-chat-v1', JSON.stringify(msg));
    })()`);

    await stopServer();
    await b.close({ keepProfile: true });
    b = undefined;

    b = await browserSession({ origin: offlineOrigin, profilePath: profile });
    await b.send('Network.setCacheDisabled', { cacheDisabled: true });
    await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await b.send('Page.navigate', { url: offlineOrigin });
    await b.until(`!!document.querySelector('.chat-outfit-card[data-stale="false"]')`);

    await b.click('View outfit board', true);
    await b.until(`document.querySelectorAll('.outfit-board-piece img').length === 2 && [...document.querySelectorAll('.outfit-board-piece img')].every(img => img.naturalWidth === 1600)`);
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await b.until(`!document.querySelector('.outfit-board-dialog')`);
    assert(await b.evaluate(`document.activeElement?.textContent.trim() === 'View outfit board'`));
    assert.equal(b.external.size, 0, 'No external requests while offline');
    assert.deepEqual(b.exceptions, [], 'No uncaught exceptions while offline');
    checks.push('Production offline restart renders full 1600px saved photos in Outfit board and closes cleanly via Escape');
  } finally {
    await b?.close();
    if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    await stopServer();
  }
}

await mkdir('.local/outfit-board-browser', { recursive: true });
await writeFile(
  '.local/outfit-board-browser/evidence.json',
  JSON.stringify({ checkedAt: new Date().toISOString(), scope: 'Controlled harness + production offline preview; synthetic photos only.', checks }, null, 2),
);
checks.forEach(check => console.log('PASS: ' + check));
