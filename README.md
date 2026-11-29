# Wardrobe AI

A local-first wardrobe assistant for the Firebase #BuildHybridAI 2026 hackathon.

Chat about what to wear, add a clothing photo, or ask to move a piece into the laundry. The assistant suggests clothing names and shows a small confirmation before saving or changing your wardrobe. The interface uses soft colors, a visual wardrobe and a single chat composer; technical details live in Settings.

Photo analysis uses Firebase AI Logic's cloud model only after **Analyze photo**. Chat planning and outfit reasoning use **on-device-only** Firebase AI Logic, with actual SDK source checks and strict output validation. Town weather uses Open-Meteo after the user supplies a place; no device-location permission is requested. Wardrobe photos and records stay in IndexedDB by default.

This is a local prototype; nothing is deployed.

## Run locally

Requires Node >=24.12. On a fresh checkout:

```sh
npm ci
# Copy .env.example to .env.local and fill in your own Firebase configuration.
npm run dev -- --port 5173 --strictPort
```

Open http://127.0.0.1:5173 in supported desktop Chrome. First chat use may download the browser model. Add a photo with **+**, choose **Analyze photo**, review the suggested name/details and choose **Save to wardrobe**. No name typing is required. To get an outfit, have a ready-to-wear top and bottom or a one-piece, then chat naturally—for example, “Dinner with friends tomorrow.” The assistant can ask which town and check a forecast, or you can ask to skip weather.

The Wardrobe tab shows photos and availability. Settings contains backup, data deletion, storage persistence and connection details. Clothes restore in the same origin/browser profile. Chat and selected town currently clear on reload. Local browser data can be evicted, so keep downloaded backups.

Private Firebase configuration belongs in ignored `.env.local`; `.env.example` has placeholders only. Do not share debug tokens. Dependencies are pinned in `package-lock.json`.

## Verification

```sh
npm run typecheck
npm test
npm run check:sdk
npm run check:wardrobe
npm run build
# With the development server running:
npm run check:chat:browser
# Separate production previews, owned by the checks:
npm run check:offline:browser
npm run check:chat:live
```

151 tests cover the storage/domain contracts, transactional rollback, photo adapter, bounded outfit inference, chat planner and weather adapter. The controlled chat browser check covers the real UI, image decoder and IndexedDB with controlled model/weather responses, confirmation and stale-result guards, automatic names, restoration and a 390px layout. Private evidence stays under ignored `.local/`.

The production offline check closes Chrome completely, stops the server, reopens the same isolated profile with networking and HTTP cache disabled, verifies photos and local editing, adds another piece offline, restarts again and confirms deletion. Only packaged app files enter service-worker caches. Weather and cloud photo analysis need a connection. Fresh local model inference is a separate live check; a saved page or model-ready state alone does not establish it.

The live chat check uses the actual production app, real local models, real Open-Meteo town weather and synthetic manual garments. It separately checks chat-routed outfit suggestions, confirmation before mutations and a new outfit request after disconnected app reload. It never uses the user's Chrome profile or photos. `check:outfits:live` aliases this current live check. The earlier controlled `check:wardrobe:browser` and `check:outfits:browser` remain compatibility regressions.

See [chat experience and evidence boundaries](docs/CHAT-EXPERIENCE.md), [shared contract](docs/CONTRACT-V1.md), [Firebase setup](docs/HACKATHON-SETUP.md), [photo analysis](docs/PHOTO-ANALYSIS.md), [outfit inference](docs/OUTFIT-RECOMMENDATIONS.md) and [offline support](docs/OFFLINE-SUPPORT.md).

Physical-device/installed-PWA acceptance, broad recommendation quality, fresh live cloud naming and multi-tab update acceptance remain unverified. Earlier cloud photo save/reload was user-confirmed before the chat redesign. Wear-confirmation/finish-wear/rating UI and deployment are separate follow-ups.

## License

[MIT](LICENSE).
