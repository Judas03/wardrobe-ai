# Offline wardrobe support

The production app can reopen from its cached app files and read/edit its IndexedDB wardrobe after an initial online visit. It shows when offline setup completes. Cloud photo analysis requires connectivity and fresh per-image consent. The first [on-device outfit suggestion flow](OUTFIT-RECOMMENDATIONS.md) is implemented and has its own model preparation and acceptance checks.

## Local preview

With existing dependencies and Node >=24.12:

```sh
npm run build
npm run preview -- --port 5188 --strictPort
```

Open `http://127.0.0.1:5188`; installation status now lives under **Settings → Privacy & connection details**. Wait for **Saved for offline use**. Development port 5173 has a separate browser database and no development service worker. This preview does not transfer garments from another origin or deploy anything.

The first online visit downloads the built app, not a device AI model. The service worker precaches only packaged app files; wardrobe photos remain IndexedDB Blobs. No runtime API/photo cache is configured. Updates show a notice and wait for all app tabs to close, so an update does not automatically reload an unsaved form. Ordinary storage eviction can still remove local data or app caches; keep local exports when needed.

## Repeatable automated acceptance

```sh
npm run build
npm run check:offline:browser
```

Requires desktop Chrome. The script uses a disposable profile and owns a separate preview server on port 5188 (`WARDROBE_OFFLINE_PORT` can override it, except port 5173). `WARDROBE_CHROME` can select another Chrome binary. It blocks external page requests and uses only synthetic, manually approved images.

The check completes initial installation/save, stops the server, fully closes Chrome, reopens the same profile with networking disabled and HTTP caching disabled, verifies service-worker HTML/JS/CSS responses and decoded saved photos, edits records, adds a garment, restarts again, and deletes personal records. It checks caches contain only packaged app assets. It cleans up its server/profile and writes private evidence to ignored `.local/offline-browser/`.

This passed in headless desktop Chrome. It is separate from live photo AI, the controlled AI browser regression, physical-device testing and deployment.

## Manual acceptance

Use a synthetic or non-sensitive piece. Wait for offline readiness, stop the preview, disconnect, close/reopen the app, inspect its photo, edit status and manually add another piece. Verify persistence after another reopen. On-device inference additionally needs a successful model preparation and fresh disconnected request.

For updates, keep an unsaved review open in a second tab, serve a changed build and check that no automatic reload discards it. Save drafts, close all app tabs and reopen to apply the update. Multi-tab updates, real-camera orientation and physical-device/installed-PWA acceptance remain separate checks.

Offline wear confirmation, active-wear reload, finishing and feedback are exercised by `npm run check:wear:live`. Local data remains scoped to each browser profile and origin; different preview ports do not share a wardrobe.

## Update behavior reference

The PWA plugin's [official update guide](https://vite-pwa-org.netlify.app/guide/auto-update) describes the automatic-reload tradeoff for apps with forms. This implementation uses a waiting worker with an update notice; its multi-tab lifecycle needs the manual acceptance above.
