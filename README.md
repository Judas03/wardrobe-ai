# Wardrobe AI

A web-first wardrobe assistant for the Firebase #BuildHybridAI 2026 hackathon.

Choose practical outfits for an occasion using reviewed clothes you own and mark as available. Planned AI features use Firebase AI Logic for consented photo tagging and on-device outfit reasoning. Wardrobe photos, history and ratings are intended to remain in browser storage by default.

## Current status

The reviewed wardrobe feature and IndexedDB repository are connected to the real Firebase AI Logic photo-tagging service. Select a garment, inspect its exact prepared image and request disclosure, explicitly consent to cloud analysis, edit the suggested tags, choose initial availability, approve and save. Records and their photos stay in browser storage; saving and reloading make no cloud request.

The integration includes fixes for late AI results after replacement/cancellation, stale repository rereads, fresh consent on every send, explicit initial availability and approval reset after edits. The production build now caches app assets for disconnected restart and local wardrobe editing. Shared domain contracts and dependency pins are unchanged. Nothing is deployed; on-device outfit recommendations remain a later milestone.

The automated browser regression verifies analyze → review/edit → save → same-origin reload using controlled AI responses with real image preparation and IndexedDB. **The live integrated flow is user-confirmed:** the user demonstrated a saved AI-reviewed garment with a visible photo and availability, then explicitly confirmed it remained after refreshing the same page. The agent did not independently replay that live request or capture its SDK source. The separate isolated test browser still received App Check rejection; that does not block the user’s successful browser.

## Setup

Requires Node.js >=24.12.

```sh
.local/npm.sh run typecheck
.local/npm.sh test
.local/npm.sh run check:sdk
.local/npm.sh run check:wardrobe
.local/npm.sh run build
.local/npm.sh run dev -- --port 5173 --strictPort
```

On the configured Mac, `.local/npm.sh` uses the existing project-local Node runtime. Dependencies are pinned in package-lock.json; do not reinstall an existing working setup. On a fresh checkout, install Node >=24.12 and run `npm ci`, then use the equivalent npm commands. Tests need no Firebase credentials.

Open http://127.0.0.1:5173. Select one garment, inspect the prepared preview and disclosure, explicitly consent, then choose **Send this photo for AI tag hints**. Review/edit the suggestions, choose availability, check owner approval and save. Reload the same URL in the same browser profile to check restoration. File selection alone sends nothing. Each request, retry or replacement requires fresh consent. See [photo-analysis details](docs/PHOTO-ANALYSIS.md).

See [the shared technical contract](docs/CONTRACT-V1.md), [Firebase setup requirements](docs/HACKATHON-SETUP.md), and [integration and acceptance evidence](docs/WARDROBE-INTEGRATION.md). Environment configuration belongs in untracked `.env.local`; `.env.example` contains placeholders only.

## Tasks

| Branch | Task |
| --- | --- |
| ai-outfits | AI outfit recommendations |
| wardrobe-storage | Wardrobe storage and offline support |

The current integrated baseline is on `ai-outfits`. Start follow-up work from that baseline to preserve the real AI wiring, consent/review controls and stale-read guards. The earlier storage branch is an independently developed snapshot.

## Validation

96 tests pass across the current `tests/` tree, including repository conformance, transaction rollback and mocked Firebase adapter checks. `vitest.config.ts` excludes ignored review snapshots from test discovery. TypeScript, integration compatibility and production build pass.

With the localhost server running and desktop Chrome installed, run:

```sh
.local/npm.sh run check:wardrobe:browser
```

This opens its own temporary Chrome profile and blocks all external page requests. It checks the actual app entry, exact disclosure, real image decoding and IndexedDB persistence, controlled AI callback races, editable review, availability/approval gates, quota/read failures, overlapping rereads, delete-all and a 390px layout. Mocked AI responses are confined to `tests/browser/wardrobe-harness.tsx`; the application always imports the real service. Private evidence is written under ignored `.local/wardrobe-browser/`. Override `WARDROBE_CHROME` or `WARDROBE_TEST_ORIGIN` for another Chrome binary or localhost port.

For production offline acceptance, build first, then run:

```sh
.local/npm.sh run build
.local/npm.sh run check:offline:browser
```

This check owns and stops a separate production preview on port 5188 and uses a disposable Chrome profile. It warms the app, saves a synthetic manual garment, stops the server, closes Chrome completely, reopens with networking disabled and HTTP caching disabled, and verifies restored photos, local edits/addition, another full restart and deletion. Service-worker caches contain app assets only. No live AI request or user photo is used. Private evidence is under `.local/offline-browser/`; override `WARDROBE_CHROME` or `WARDROBE_OFFLINE_PORT` if needed. On a fresh checkout, use the equivalent `npm` commands.

See [offline setup and manual acceptance](docs/OFFLINE-SUPPORT.md). Offline wardrobe storage/editing is verified in headless desktop Chrome. Real-camera orientation, physical-device/installed-PWA acceptance and update waiting behavior across multiple tabs remain unverified. On-device AI inference and deployment are separate milestones. Live photo integration and reload acceptance remain separately user-confirmed.

## License

[MIT](LICENSE).
