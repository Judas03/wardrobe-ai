# Chat-first wardrobe

## Product direction

User-tested revision, November 29, 2026: a clean chat interface, soft colors with a fashion feel, automatically suggested clothing names, town-based weather without device location, and a small confirmation before wardrobe changes. The working IndexedDB repository, cloud photo adapter, source verification and outfit validators are retained.

The default screen has a chat composer, photo attachment and two example actions. A separate wardrobe shows clothing photos and short names. Optional edits, export, deletion, storage settings, SDK sources and exact request details are tucked behind details or Settings. First use prepares the local model from the user's send gesture and shows progress in the conversation; there is no separate model-setup form.

Design tokens: paper `#ffffff`, fog `#f7f6f8`, ink `#302b33`, rose `#f1e3e5`, plum `#765b72`, sage `#e6ede7`. Avenir Next/system sans carries conversational text; Georgia is reserved for the welcome and clothing headings. Desktop uses a quiet navigation rail and one conversation column; mobile uses the same conversation with bottom navigation. The main visual content is the user's clothing photography. There are no remote fonts or generated/sample clothes in the product.

## Photos and names

Attaching a photo prepares it locally and displays that exact image. It sends nothing. **Analyze photo** is the explicit per-image cloud action, beside the short disclosure “Only this photo is sent to Google for analysis.” Retries and replacements require another explicit action. The exact model, instruction, generation settings, normalized dimensions/type/bytes and scope remain inspectable under Photo & privacy details.

The cloud protocol now requests a short visible garment name in addition to reviewed tag hints. The optional `suggestedLabel` result is bounded to 80 characters. Older injected services remain compatible; when no name is returned, the app derives a conservative name from the reviewed color/pattern/category. It does not invent brand, fabric or hidden attributes. There is no required name entry.

The review card offers an automatically filled name, compact tags, visible initial availability and optional edits. **Save to wardrobe** approves the current details and makes one photo/garment transaction. No extra approval checkbox or mandatory typing is needed. The default Ready to wear state is visible and can be changed before saving. Offline, **Add without AI** uses a visible category and automatic category-based name; photo analysis is disabled while disconnected.

Quota/transaction failure keeps the draft and does not show success. New photos, cancellation, discard, chat reset, deletion and unmount invalidate pending work. The app says a photo already sent may still be processed by Google; cancellation does not recall it.

## The chat agent

`src/ai/chatAgent.ts` uses the Firebase on-device model to select one strict action: reply/clarify, outfit request, town weather, show wardrobe, add photo, availability change, rename or remove one piece. It first classifies only the current request into an action enum, then extracts that action's arguments with bounded historical context. This prevents an old outfit/skip-weather instruction from being replayed for a new weather question. SDK enum results accept exact allowlisted plain-text or JSON-string values; arbitrary text is rejected. The app executes a small allowlist of tools; model text never runs JavaScript or writes storage directly.

- At most eight recent conversational turns and 24 projected wardrobe records enter the planner. The selected piece is included first. Photos, photo IDs, raw rating comments and the rest of the Vite environment are excluded.
- Every accepted plan must report SDK source `on_device`, parse against the strict action schema and refer only to an originally supplied garment. For local structured output, both planning and outfit requests constrain garment IDs to the supplied set; runtime validation remains authoritative.
- Mutations bind the target's original revision. A compact confirmation is shown, and storage checks that revision when the user confirms. Cancelled, stale and invalid plans do not silently refresh revisions or apply changes. Ambiguous clothing references ask which piece. This slice changes one piece at a time.
- Outfit actions reread the current repository and use the existing bounded/validated on-device outfit service. Invalid IDs, duplicate items, incomplete outfits, stale snapshots and unverified sources are rejected. Suggestions do not change availability or create wear records.
- A location follow-up retains occasion, preferences and today/tomorrow intent. Users can say to skip weather or choose the visible skip option. When no town is available, the assistant asks rather than requesting device location.
- Stop/reset/delete clear pending actions and results. Native model computation/download may finish after cancellation; application guards discard its result. Reset also drops the services' retained model-client references. No immediate secure physical memory erasure is promised.

The chat and chosen town are session state and clear on reload. Garments/photos keep their existing IndexedDB format and origin/profile scope. The interface does not claim permanent conversation memory. Native local AI still requires supported desktop Chrome; mobile layout support does not establish mobile on-device inference.

## Weather

`src/weather/weather.ts` searches Open-Meteo's geocoding endpoint using only the supplied town query. It returns up to five named choices. Ambiguous results require selection before requesting a forecast. There is no geolocation, IP-location lookup, location permission prompt or automatic location request at startup.

The forecast request uses the selected town-center coordinates, explicit Celsius/kmh units, two daily forecasts and `timezone=auto`. Today/tomorrow are taken from the provider's local-day array, not from the browser's timezone. Responses are size/time bounded and runtime validated; missing/null/invalid conditions produce an unavailable result rather than invented weather. Requests omit credentials and referrer and use no-store caching. No wardrobe, photo or chat contents are sent to either weather endpoint.

The outfit request's additive optional `weather` field carries the attributed town, forecast date, timezone, temperature range, rain probability, wind, summary and retrieval time. The previous `temperatureC` field remains user-entered; a forecast is not silently represented as a manual temperature. Source/model instructions treat weather as a town-level forecast, not a personal observation. The visible forecast card includes a link to Open-Meteo.

Network failure offers an outfit without weather. The weather service isn't put into service-worker caches and is not advertised as available offline. The public endpoints are for this noncommercial hackathon prototype; check provider terms before a commercial deployment. No account, paid subscription, billing or hosting change was made.

References: [geocoding API](https://open-meteo.com/en/docs/geocoding-api), [forecast API](https://open-meteo.com/en/docs), [attribution](https://open-meteo.com/en/licence).

## Verification

```sh
npm run typecheck
npm test
npm run build
# Development server at http://127.0.0.1:5173:
npm run check:chat:browser
# Separate owned production preview, real model and public town weather:
npm run check:chat:live
# Separate full-process offline app/storage acceptance:
npm run check:offline:browser
```

Requires Node >=24.12 and the pinned dependencies. The current 151 tests cover existing domain/storage/AI behavior plus the strict action planner, source/target checks, cancellation, weather validation and automatic names. The controlled browser check covers real image preparation and IndexedDB, source rejection, conversation context, forecasts, ambiguous towns, confirmation/stale-write guards, quota failure, photo cancellation, same-origin restore, data clearing and mobile geometry. Its model and HTTP responses are controlled fixtures, not live inference.

Private evidence and inspected screenshots stay under ignored `.local/chat-browser/`, `.local/chat-live/` and `.local/offline-browser/`. Real-model tests use only synthetic manually approved garments in a disposable profile, never the user's profile or photos. The live script owns/stops its preview server; its default mode removes the profile. Optional `WARDROBE_LIVE_RETRY=true` retains only its marked synthetic profile on failure for diagnosis and removes it on success.

Earlier wardrobe/outfit regression harnesses remain separate compatibility checks. Their product smoke entry now targets the chat, while their controlled legacy components continue checking cancellation/storage contracts. `check:outfits:live` routes to the current chat live test. Fresh live cloud-label generation, broad intent/recommendation quality, physical-device/installed-PWA acceptance and multi-tab update acceptance remain separate from controlled tests and local synthetic model checks.

## Acceptance — November 29, 2026

- TypeScript, 151 tests, SDK/export checks and the production build pass. The 11-case controlled chat browser regression and the earlier wardrobe/outfit compatibility browser regressions pass. Desktop and 390px mobile screenshots were inspected.
- The actual production app passed real local-model chat routing and validated outfit generation with two synthetic manually approved pieces. A subsequent weather question correctly changed tools instead of repeating the earlier outfit request. Public Open-Meteo geocoding/forecast requests returned a Bangkok forecast for the requested day, with visible attribution.
- A real local-model laundry request identified the existing top and showed a confirmation. The item stayed Available before confirmation; confirming committed Laundry. A second explicit clean/ready request was confirmed to restore availability.
- After stopping the owned server and disabling networking and HTTP caching, the cached production app reloaded and completed fresh chat planning and outfit generation with verified SDK source `on_device`.
- The separate production wardrobe check passed two complete offline Chrome-process restarts, exact record/photo restoration, local edits/addition, app-only caches and confirmed deletion. It made no model call. The live AI check is an offline page reload, not a full-process offline model restart.
- Live test page requests contacted only `geocoding-api.open-meteo.com` and `api.open-meteo.com`; no cloud model/photo request or uncaught browser exception occurred. Controlled tests contacted no external page host. No user wardrobe/photo/browser profile or Firebase account setting was changed.

The native planner originally replayed an old outfit intent for a new weather question. Two-stage current-message routing, constrained arguments and exact SDK enum parsing address that observed case; a real regression replay passed. Request-specific ID enums improve ID copying, while runtime completeness/duplicate/revision checks still reject bad recommendations. These synthetic checks do not establish broad natural-language accuracy or recommendation quality across real wardrobes. Invalid/unsupported results produce an error or clarification and make no unconfirmed write.

## Evening-request regression

The reported sequence selected Bangkok, then asked for a casual hangout with a friend around 5pm, and received a generic invalid-outfit message. The original model response format allowed repeated/incomplete item arrays even though the application correctly rejected them.

Production outfit inference now uses short request-local references and category-specific slots: top plus bottom, or onePiece, with optional shoes/layer/accessory. The native grammar requires a complete body combination and restricts each slot to that category's supplied references. The application resolves references onto the original UUID/revision snapshot, checks categories and validates the final shared proposal as before. It does not invent or silently substitute clothing. An older injected adapter can still return the original UUID format, subject to the same strict validators. No database migration is required.

The chosen town is reused directly for later outfit requests when no new town is supplied or its name matches. Explicit HH:mm outing time is carried through chat arguments, location follow-ups, outfit requests and retries. Open-Meteo hourly values are fetched for that town-local date/hour; the weather card displays the actual forecast hour and temperature. Without a requested time, the daily range remains. Missing hourly data is reported as unavailable rather than presented as an hourly forecast. A manual retry retains the original request and forecast; it does not require rephrasing or reinterpreting the chat. The skip-weather action is hidden once weather was successfully obtained.

The controlled browser regression reproduces Bangkok → the exact 5pm request, verifies one geocoding search, 17:00 hourly weather, rejection of a bad selection, and a successful retry without another chat-plan call. Unit coverage includes missing/wrong-category/repeated reference selections and hourly weather validation. The live regression now uses five synthetic wardrobe pieces and the exact reported request.

Action-argument extraction also excludes old executable chat commands; it receives the latest message, active location follow-up, selected town/piece and a bounded last-outfit summary. An older tomorrow/skip-weather or laundry command therefore cannot be replayed solely because it appears in raw chat history. A proposed garment change focuses that piece for later references, while confirmation and revision checks still control every write.

The real-model replay passed with five synthetic pieces: ordinary outfit selection, a Bangkok tomorrow forecast, the exact new evening request using today's 17:00 forecast without another town selection, laundry/clean confirmations, and fresh disconnected chat/outfit inference. Controlled browser coverage independently passed the same 5pm/retry case. The test runner then hit a disposable-profile cleanup race after its application checks passed; cleanup now retries transient filesystem errors and was verified by removing that owned profile and opening/closing another isolated browser. These checks use no user garment/photo data.
