# Wardrobe integration and acceptance

## Integrated slice — November 29, 2026

Imported the reviewed storage/wardrobe modules and tests from GitHub `Judas03/wardrobe-ai`, `wardrobe-storage` commit `8e91098766950ad980702affedb4ad8d6b7c7f03`, after verifying each imported file against its reviewed Git blob hash. This supersedes the earlier dependency-missing snapshot. The separate uncommitted AI service/configuration/tests were preserved. No branch merge, commit, push or deployment was performed.

`src/main.tsx` mounts `App`, which opens the actual IndexedDB repository, injects the existing real `photoTagging` service, and rereads records initially and after committed notifications. Opening/read errors are visible. Repository handles close on unmount, including late opens, with React StrictMode cleanup supported. Both shell and feature reject stale rereads; thumbnail reads also reject obsolete snapshots. The wardrobe owns photo preparation, review UI, thumbnail restoration and object URL revocation.

The wardrobe stylesheet is used with small disclosure styles. Existing `index.html`, Firebase configuration, dependency pins and Vite configuration are preserved. The friend's service-worker configuration/registration was not imported. The small browser storage persistence utility supports the existing local-storage controls and does not implement cached offline restart.

## Review fixes and consent

- Replacement, clear, cancel, save, delete-all and unmount abort/invalidate AI work. Results must match the active controller and epoch, and the signal must remain un-aborted. Old completions cannot clear a newer request's busy state. Preparation callbacks also check controller identity.
- Inference failure and cancellation acknowledge that an image already sent may be processed at Google. They do not falsely promise that a sent image stayed local. Rejected service promises produce a safe visible error.
- Before sending, show the exact wardrobe-prepared PNG/JPEG, pixel dimensions, MIME type and byte count. The disclosure renders the actual configured model, `PHOTO_INSTRUCTION` and `PHOTO_GENERATION_CONFIG` from the same modules used by the Firebase request.
- A fresh checkbox plus explicit send action authorizes each analysis. Consent resets on send, retry, replacement, clear and cancellation. File selection, manual editing, saving and reload do not initialize Firebase or send images.
- Hints remain editable and unapproved. Each edit resets approval, and AI analysis resets approval. Save is unavailable during analysis. Initial availability starts unselected and requires an explicit AVAILABLE, LAUNDRY or UNAVAILABLE choice. `addReviewedGarment` receives `ownerApproved: true` only after owner review.
- Success appears only after the real photo/garment transaction commits. Failed saves keep the draft for correction/retry and never claim success or invoke the committed-change callback.

## Repeatable verification

```sh
npm run check:wardrobe
npm run typecheck
npm test
npm run build
npm run dev -- --port 5173 --strictPort
# In a second terminal, with desktop Chrome available:
npm run check:wardrobe:browser
```

The compatibility probe checks actual exports against shared v1 signatures. The 96 tests in eight files include real repository conformance and rollback fault injection using fake-indexeddb; AI transports are mocked. Vitest is restricted to the current tests tree so ignored historical review copies do not inflate results.

The repeatable browser regression launches a disposable isolated Chrome profile, uses a synthetic shirt illustration, blocks all external page requests, mounts the actual app for a real-service configuration smoke check, then mounts the actual wardrobe with a test-only controlled AI service and real IndexedDB. No credentials or real photos are copied to the test profile. Private evidence and mobile screenshot are under `.local/wardrobe-browser/` and are not committed.

| Check | Current evidence |
| --- | --- |
| Real product wiring | Actual App loads repository, real service, local decoder and exact request disclosure; selection makes no external request |
| Analyze → edit → save → reload | Controlled REVIEW hints edited across all tag fields, explicit availability/approval, committed real IndexedDB record and photo; same-origin reload restores exact record and decoded 1600px image |
| Consent and owner review | Selection sends nothing; retries/replacements require fresh consent; edits reset approval; availability begins unselected |
| Request races | Late controlled results rejected after replacement, cancel, clear, unmount and delete-all; older completion cannot change newer request's busy state |
| Storage failure and reread | Simulated quota failure leaves no record/success/callback; list error shown; older overlapping reread cannot overwrite newer committed state |
| Layout | Desktop workflow and 390px mobile viewport without horizontal overflow; mobile screenshot inspected |
| Live model in integrated wardrobe | User-confirmed in their browser: screenshot shows a committed save, AI-reviewed tags, visible photo and Available status; the user then explicitly confirmed persistence after refreshing the same page. The agent did not independently replay the request or capture SDK source. Separate isolated synthetic attempts remained rejected at App Check preflight before any photo transmission; outgoing token/app/project/API key matched local configuration |
| Offline restart / outfit recommendations | Offline wardrobe restart/editing now verified in the follow-up below; outfit recommendations remain unimplemented |
| Deployment | None; localhost preview only |

## User acceptance update — November 29, 2026

After opening the integrated wardrobe in their working browser, the user reported success and provided a screenshot showing the committed-save banner, an AI-reviewed garment card, its photo, reviewed tags and Available status. In a separate follow-up they explicitly confirmed that the garment remained after refreshing the same page. This closes this slice’s user-confirmed analyze → review/edit → save → reload acceptance. The screenshot does not show the pre-save review controls or SDK source, and the agent did not independently replay the live request. No user photo, screenshot, debug token or raw model response was saved as an acceptance artifact.

That earlier slice did not include service-worker registration or a cached app shell. The follow-up below adds and verifies them independently; the ordinary development-page reload remains separate from offline acceptance.

## Offline follow-up — November 29, 2026

Reviewed storage follow-up `7ad4905d3b9fda2392d6d367de7104d29b7f283d`: its cancellation/session guards and corrected inference-failure wording address the earlier findings. Its 63 tests, TypeScript and production build pass in isolation. The current integrated implementation retains equivalent cancellation protection alongside its real Firebase service, exact request disclosure, fresh consent, approval/availability gates and per-read sequence guards. The alternative `addPhotoWorkflow` refactor was not substituted for the integrated screen.

Adapted the friend's `vite-plugin-pwa` configuration and icon. The production worker precaches packaged HTML, JS, CSS, icon and manifest files; no runtime cache rules, wardrobe/photo caching or API fallback are configured. Added visible offline-installation status and disabled cloud send/consent while disconnected. Local photo preparation, review and save stay available. Worker updates wait for all app tabs to close, with an update notice instead of an automatic page reload. Development mode does not register the worker.

Verification against the actual production entry, with synthetic manually approved garments and no model calls:

- Warm installation completes, and an actual 1600px decoded image and garment are committed to IndexedDB.
- Stop the production server, verify it is unreachable, close the entire Chrome process, reopen the same isolated profile, disable networking and HTTP cache, then navigate to the same origin. The app HTML/JS/CSS are served by the worker, and exact garment records/photo metadata and the decoded thumbnail return.
- Change availability and reviewed tags offline. Revisions commit, and an offline reload retains the edits and unchanged photo.
- Prepare/add a second photo manually offline. Another full browser-process restart retains both the edits and newly added garment.
- Delete-all clears garments/photos while disconnected. CacheStorage still contains only app assets; API requests do not receive app HTML. The 390px screenshot has no horizontal overflow and was visually inspected.
- No external page requests or uncaught browser exceptions. The 96 unit tests, TypeScript, compatibility/SDK checks, build and the existing 10-check consent/race/storage browser regression pass.

Repeat with `npm run build` followed by `npm run check:offline:browser`. The check owns a temporary profile and a separate preview port; it stops its server and deletes the profile. Private evidence and screenshots remain under ignored `.local/offline-browser/` and `.local/wardrobe-browser/`.

Headless desktop Chrome establishes offline wardrobe access/editing for this test, not physical-device, installed-PWA, real-camera or on-device-AI acceptance. Multi-tab update waiting remains an independent acceptance task. See [offline support](OFFLINE-SUPPORT.md) for the manual check and collaborator scope. No deployment or cloud configuration change is included.

## Live end-to-end acceptance

Use the registered browser at the existing origin, or explicitly authorize a synthetic image in an isolated browser and privately register its App Check debug token if necessary. Never share the token in chat or logs. Keep App Check enforcement enabled.

1. Select one garment intended for cloud transmission and inspect the exact normalized image, model and request disclosure.
2. Explicitly consent and send. Record only the result kind and SDK source. A REVIEW result must show the adapter-verified `in_cloud` source; CLEARER_PHOTO is useful live evidence but does not complete save acceptance.
3. Edit the suggested tags and label, choose availability, check owner approval and save. Confirm the committed-save message and restored wardrobe card.
4. Reload the exact same origin/profile. Verify label, edited tags, availability and decoded photo. Confirm reload causes no new analysis.

Do not turn a controlled browser response, successful build or saved manual garment into a live-model claim. A reload is separate from a disconnected restart. On-device outfit reasoning, physical-device/installed-PWA acceptance and deployment follow independently.

## Outfit suggestion follow-up — November 29, 2026

The first on-device outfit suggestion flow is implemented on top of this baseline, using the unchanged v1 schemas and validators. It includes explicit browser-model preparation, bounded available-clothing metadata, strict response/source checks, request-snapshot revisions, concurrent-storage revalidation and cancellation guards. Suggestions do not write wear history or alter availability. Delete-all immediately clears/unmounts the outfit flow as well as clearing the local records. The earlier unimplemented-outfit notes above describe the wardrobe slice's historical checkpoint. See [outfit recommendations](OUTFIT-RECOMMENDATIONS.md) for usage, test commands and the separate live-model acceptance status.

## Chat-first follow-up — November 29, 2026

User feedback replaces the default form-based screen with a soft-color chat and photo wardrobe. The real services/repository are retained. Clothing names are suggested automatically; explicit Analyze photo and Save to wardrobe gestures replace the old checkbox-heavy flow. A bounded on-device action planner handles conversation and proposes confirmations for wardrobe changes. Optional town weather uses Open-Meteo without device location. These are additive optional domain fields, not a database migration. Earlier UI instructions and checkbox counts above are historical. Current workflows and verification boundaries are in [chat experience](CHAT-EXPERIENCE.md).
