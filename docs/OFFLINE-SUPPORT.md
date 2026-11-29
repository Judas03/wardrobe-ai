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

## Collaborator next step

Start a new verification branch from the current `origin/ai-outfits` integration rather than replacing it with the older storage snapshot. Preserve its real AI wiring, exact disclosure, fresh per-send consent, edit/analysis approval resets, explicit initial availability, stale-read guards and save-during-analysis guard. The reviewed cancellation helper is optional; reconcile these behaviors if retaining it in a future refactor.

1. Run typecheck, the current tests, build, and the offline browser check. Use `npm` on a normal Node setup; the local wrapper is ignored and need not exist on another machine.
2. Independently repeat the production-preview flow in a regular Chrome profile at the separate origin. Use a synthetic or non-sensitive manually entered garment: wait for offline readiness, stop the preview, disconnect, close/reopen the app, inspect the photo, edit tags/status, manually add a garment, and close/reopen again. Record browser/version and results without personal records or tokens.
3. Verify the update notice with two app tabs: keep an unsaved review open, serve a changed build, and confirm no automatic reload discards it. Save work and close all app tabs, then reopen and verify the update and stored wardrobe. This multi-tab update case has not been accepted by the automated check.
4. Add focused component/browser regression coverage for approval invalidation after edits/failed or cancelled analysis, saving during an outstanding analysis, and concurrent rereads. Current helper-only tests do not exercise the form integration.

Return the verification commit, command results and any reproducible issue. Keep shared v1 contracts and dependency pins unchanged unless a concrete defect requires a reviewed change. Real-camera orientation and physical-device/installed-PWA acceptance remain separate checks.

The AI track now includes bounded on-device outfit suggestions and a separate actual `inferenceSource` acceptance command. See [outfit recommendations](OUTFIT-RECOMMENDATIONS.md). Offline wardrobe access alone does not establish offline AI.

## Update behavior reference

The PWA plugin's [official update guide](https://vite-pwa-org.netlify.app/guide/auto-update) describes the automatic-reload tradeoff for apps with forms. This implementation uses a waiting worker with an update notice; its multi-tab lifecycle still needs the collaborator acceptance above.
