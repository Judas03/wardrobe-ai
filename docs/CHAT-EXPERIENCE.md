# Chat-first wardrobe

## Product direction

A conversational stylist, visual wardrobe, automatically suggested clothing names, town-based weather and confirmation before wardrobe changes. IndexedDB storage, source verification and outfit validators enforce the local-first data boundaries.

The default screen has a chat composer, photo attachment and two example actions. A separate wardrobe shows clothing photos and short names. Optional edits, export, deletion, storage settings, SDK sources and exact request details are tucked behind details or Settings. First use prepares the local model from the user's send gesture and shows progress in the conversation; there is no separate model-setup form.

Light tokens: paper `#fbfafc`, fog `#f1edf3`, ink `#302936`, rose `#efdde5`, berry `#76536e`, sage `#e4eee9`. Dark uses plum paper `#18161e`, surfaces `#24212b` and pale berry `#d2acc5`. Avenir Next/system sans carries conversational text; Georgia is reserved for the welcome and clothing headings. Desktop uses a quiet navigation rail and one conversation column; mobile uses the same conversation with bottom navigation. The main visual content is the user's clothing photography. There are no remote fonts or generated/sample clothes in the product.

## Photos and names

Attaching a photo prepares it locally and displays that exact image. It sends nothing. **Analyze photo** is the explicit per-image cloud action, beside the short disclosure “Only this photo is sent to Google for analysis.” Retries and replacements require another explicit action. The exact model, instruction, generation settings, normalized dimensions/type/bytes and scope remain inspectable under Photo & privacy details.

The cloud protocol now requests a short visible garment name in addition to reviewed tag hints. The optional `suggestedLabel` result is bounded to 80 characters. Older injected services remain compatible; when no name is returned, the app derives a conservative name from the reviewed color/pattern/category. It does not invent brand, fabric or hidden attributes. There is no required name entry.

The review card offers an automatically filled name, compact tags, visible initial availability and optional edits. **Save to wardrobe** approves the current details and makes one photo/garment transaction. No extra approval checkbox or mandatory typing is needed. The default Ready to wear state is visible and can be changed before saving. Offline, **Add without AI** uses a visible category and automatic category-based name; photo analysis is disabled while disconnected.

Quota/transaction failure keeps the draft and does not show success. New photos, cancellation, discard, chat reset, deletion and unmount invalidate pending work. The app says a photo already sent may still be processed by Google; cancellation does not recall it.

## The chat agent

`src/ai/chatAgent.ts` uses the Firebase on-device model to select one strict action: reply/clarify, outfit request, town weather, show wardrobe, add photo, availability change, rename/remove one piece, accept an outfit or finish wearing. It classifies the current request into an action enum with at most four preceding turns as reference data. Read-only follow-ups such as “same but more casual” and “and tomorrow?” also retain that bounded context during argument extraction; standalone requests and wardrobe mutations do not inherit earlier commands. This prevents an old outfit/skip-weather instruction from being replayed for a new weather question. SDK enum results accept exact allowlisted plain-text or JSON-string values; arbitrary text is rejected. The app executes a small allowlist of tools; model text never runs JavaScript or writes storage directly.

- At most eight recent conversational turns and 24 projected wardrobe records enter the planner. Pieces selected with @ are included first, followed by the selected wardrobe piece. Photos, photo IDs, raw rating comments and the rest of the Vite environment are excluded.
- Every accepted plan must report SDK source `on_device`, parse against the strict action schema and refer only to an originally supplied garment. For local structured output, both planning and outfit requests constrain garment IDs to the supplied set; runtime validation remains authoritative.
- Mutations bind the target's original revision. A compact confirmation is shown, and storage checks that revision when the user confirms. Cancelled, stale and invalid plans do not silently refresh revisions or apply changes. Ambiguous clothing references ask which piece. Manual availability/name/removal actions change one piece at a time; wear confirmation and finishing use existing atomic multi-piece transactions.
- Outfit actions reread the current repository and use the existing bounded/validated on-device outfit service. Invalid IDs, duplicate items, incomplete outfits, stale snapshots and unverified sources are rejected. Suggestions alone do not change availability or create wear records.
- A location follow-up retains occasion, preferences and today/tomorrow intent. Users can say to skip weather or choose the visible skip option. When no town is available, the assistant asks rather than requesting device location.
- Stop/reset/delete clear pending actions and results. Native model computation/download may finish after cancellation; application guards discard its result. Reset also drops the services' retained model-client references. No immediate secure physical memory erasure is promised.

Chat and outfit cards now restore after reload from the runtime-validated `wardrobe-active-chat-v1` localStorage record (at most 100 recent messages and 1 MB of text). Returning focus only refreshes wardrobe records; it never erases conversations, outfit choices or reviews. New chat, Delete everything or a confirmed backup restore clears the active conversation. Personal photos, generated previews, consent and pending model/mutation operations are excluded; none are replayed on restore. Historical outfit cards stay visible with stale actions disabled against current revisions. A failed local write is reported. Chats are not included in wardrobe backups. The first confirmed weather town becomes the default in the versioned, runtime-validated `wardrobe-ui-settings-v1` localStorage record, alongside appearance (System/Light/Dark). It survives reloads and new chats. One-off destinations do not replace the default; Settings can search for, select or forget a town. No weather request runs just to restore preferences. Blocked writes report that settings apply only to this visit; invalid or unsupported records fall back safely. Deleting all data removes preferences as well as the existing IndexedDB records/photos. Garments/photos keep their existing IndexedDB format and origin/profile scope. The interface does not claim permanent conversation memory. Native local AI still requires supported desktop Chrome; mobile layout support does not establish mobile on-device inference.

## Clothing mentions and natural follow-ups

Type `@` in the composer to search existing clothes by name, category or color. The picker shows the saved photo, name and current status. Click a piece, or use Up/Down and Enter/Tab to choose; Escape dismisses the list. The inserted `@"Name"` text carries a separate validated garment ID. Duplicate names get numbered tokens, so selecting one does not select another with the same name. Editing/deleting the token removes its binding. At most eight distinct pieces can be referenced in one message.

For example, select a piece after typing `Put @`, then finish `in the laundry`. The local model proposes a change to that exact piece. Rename and remove requests use the same binding. A single-piece mutation's SDK ID allowlist and runtime validation both exclude all other pieces, even if the model returns a different valid wardrobe ID. More than one mentioned target requires choosing one before a change. Existing confirmation and revision checks still apply. Questions, uncertainty, hypothetical statements and style choices do not authorize availability changes. Mention IDs restore with user messages for an explicitly resumed request; no operation replays on reload.

Status interpretation normalizes common `available` spelling variants and contractions separately from the original displayed message and garment labels. A clear status statement with one @ target (or a singular reference to the selected piece) binds the routing grammar to AVAILABILITY and the argument grammar to its exact garment ID and canonical status. “Is avaliable now,” “is available now,” “is ready,” “is clean” and “is washed” all request AVAILABLE. Questions, mixed statuses and conditional or uncertain statements do not bind a change. Both model passes still require verified on-device source, and runtime validation rejects a different status or a generic thank-you response. Confirmation remains the only write. This corrects an earlier path that excluded the misspelling from allowed actions and allowed an acknowledgment instead of a review.

`npm run check:status-intent:browser` reproduces the screenshot's shirt and trousers statements with controlled model responses and real UI/storage. It checks original text retention, normalized meaning, exact-piece review and commit, and rejection of “Great! Thanks for letting me know.” The real-model `--mentions-only` study now also tests `is avaliable now`; add `--require-ready-model` to stop immediately when the isolated test browser is still downloading its model. This new live case remains unverified while that download is incomplete.

After an outfit clarification, “just use what's avaliable” (including that spelling) continues the stored outfit request with its occasion, outing time and forecast. It bypasses unrelated action classification and requests a complete outfit without another optional pants-preference question. It cannot change a sneaker's status. Mention labels are excluded from intent matching, so words such as “clean” inside a garment name do not become commands.

`npm run check:chat-mentions:browser` checks the exact reported reply, wrong-target rejection, selection/editing, explicit continuation after reload, confirmation and responsive picker layout with synthetic clothes and controlled model responses. `npm run check:chat-understanding:live` separately checks real on-device continuation from a seeded legacy clarification, a short style follow-up, and exact-piece @ availability/rename reviews. The seeded question itself is a fixture, not claimed as model-generated evidence. Evidence stays under ignored `.local/`.

Current verification: the automated suite, build and controlled chat/continuity/mention browser checks pass. The reported continuation passed once with real on-device inference. A broader style follow-up then asked an unnecessary question; the subsequent grammar restriction is covered by automated tests but has not passed a live recheck. Later fresh-profile preparation timed out while Chrome downloaded its model; a separate @-only attempt was stopped while still downloading. Real @ availability/rename therefore remains unverified. Use `npm run check:chat-understanding:live -- --mentions-only` to isolate those two checks once the test model is available.

## Direct outfit requests and wardrobe scale (November 30, 2026)

Clear outfit requests, including “can i get the outfit for gym tomorrow?”, “can i get beach outfit for tomorrow?” and “can i get a winter outfit?”, use one verified argument-extraction inference followed by one outfit-selection inference. The separate classifier is skipped for these unambiguous read-only requests and explicit style adjustments. Other questions and commands retain model routing, bounded context and confirmation for mutations. The planner does not need garment records to extract occasion/town/date; @ bindings remain available as reference data.

Chat outfit requests disable the clarification response branch. Optional pants/skirt/style preferences do not block an outfit. Missing town information can still require a location question for weather. Existing saved clarification continuations and the standalone test service remain compatible.

Candidate selection scans all available wardrobe metadata, scores explicit label/tag/occasion terms and related activity cues, and balances category alternatives within the existing 24-record inference budget. This is a shortlist, not exhaustive model comparison of every owned combination. Tests exercise relevant clothes at the end of 5,000 records. Photo reads are batched eight at a time. Suggestions remain capped at three, with repeated combinations collapsed.

Clearly labelled flip-flops/sandals are excluded for gym and winter requests. Gym also excludes labelled heels, loafers and dress shoes. If these leave no owned footwear candidate, the app explains that limitation before inference. Hot forecasts (26 °C or higher), or beach/summer requests without a forecast, omit layers unless explicitly requested. Optional accessories and layers require a purpose in the prompt. Unknown garment construction, warmth and footwear suitability are still unknown; these guards do not establish universal fashion quality. A footwear explanation contradicting saved labels/tags is replaced with an app-written list of the actual selected pieces, rather than displayed as model advice. Stored metadata is not changed. The text stylist does not inspect photos, so incorrect saved labels/tags still need owner review.

Verification: 442 unit tests, production build, controlled chat and status-intent browser checks pass. The real-model 500-record occasion check stopped before inference because its isolated Chrome model reported `downloading`. End-to-end response latency and revised real-model fashion quality remain unverified. Reproduce once the test model is ready with `WARDROBE_LIVE_RETRY=true node scripts/check-chat-live.mjs --occasions --require-ready-model` (optionally choose a free `WARDROBE_LIVE_PORT`). The check records timings and expects two inference calls and one to three suggestions for each reported request. It uses synthetic clothes and an owned test profile.

## Weather and occasion suitability correction

The November 30 screenshot review exposed a gap: hot-weather layers were filtered, but there was no cold-weather requirement, and the daily maximum was used to interpret a full-day forecast. The model could therefore return a T-shirt/shorts combination at a 7 °C daily low. A business-dinner request could also lose its business context during argument extraction.

`outfitRequirements` now derives one shared set of rules for preflight, candidate filtering, schema constraints and runtime acceptance. Without an outing-hour forecast or user-entered temperature, the daily minimum is used. A low at or below 15 °C, or an explicit winter request, requires an owned LAYER, excludes shorts and open footwear (including labelled clogs), and makes `layer` mandatory and non-null in every selection branch. This 15 °C threshold is a conservative application default, not a verified insulation or comfort rating. A winter request combined with a warm selected forecast asks for the intended cold destination instead of silently switching to summer clothes. Unknown warmth remains unknown; explanations identify the forecast low and advise checking the selected layer's warmth.

Business/office/formal context excludes labelled T-shirts, graphic tops, athletic tops, lounge shorts, sweatpants (including the reported `swear pant` spelling), joggers, track pants, hoodies, open footwear and explicitly athletic/running shoes. It does not infer a formal cut from generic trousers. The current owner's request is retained alongside extracted preferences so a vague planner response cannot erase the activity. Missing eligible clothes produce a specific gap message before outfit inference, with no invented substitute. A top plus trousers is no longer enough to satisfy a cold-weather request without its layer. Wardrobe records and photos are unchanged.

`npm run check:outfit-context:browser` exercises both reported daily ranges, rejects a light-only injected response, accepts a layered response with the actual low in its explanation, checks business dinner despite deliberately vague planner output, and checks the warm-forecast/winter conflict. These are controlled model and weather responses with actual UI, coordinator, grammar and IndexedDB. Unit tests also enforce the rules for legacy UUID responses so structured grammar is not the sole guard. These checks establish baseline request suitability, not independently judged real-model fashion quality.

## Weather

`src/weather/weather.ts` searches Open-Meteo's geocoding endpoint using only the supplied town query. It validates up to five named results. A unique exact match to the supplied city name or city/country selects automatically even when nearby districts are returned. Case, comma spacing and repeated spaces are normalized. Partial matches and multiple exact matches still require selection before requesting a forecast. There is no geolocation, IP-location lookup, location permission prompt or automatic location request at startup.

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
npm run check:preferences:browser
npm run check:wear:browser
# Separate owned production preview, real model and public town weather:
npm run check:chat:live
npm run check:wear:live
# Separate full-process offline app/storage acceptance:
npm run check:offline:browser
```

Requires Node >=24.12 and the pinned dependencies. The automated tests cover existing domain/storage/AI behavior plus the strict action planner, source/target checks, cancellation, weather validation and automatic names. The controlled browser check covers real image preparation and IndexedDB, source rejection, conversation context, forecasts, ambiguous towns, confirmation/stale-write guards, quota failure, photo cancellation, same-origin restore, data clearing and mobile geometry. Its model and HTTP responses are controlled fixtures, not live inference.

Generated reports, screenshots and disposable profiles stay under ignored `.local/`. Real-model tests use only synthetic manually approved garments in a disposable profile, never the user's profile or photos. The live script owns/stops its preview server; its default mode removes the profile. Optional `WARDROBE_LIVE_RETRY=true` retains only its marked synthetic profile on failure for diagnosis and removes it on success.

Earlier wardrobe/outfit regression harnesses remain separate compatibility checks. Their product smoke entry now targets the chat, while their controlled legacy components continue checking cancellation/storage contracts. `check:outfits:live` routes to the current chat live test. Fresh live cloud-label generation, broad intent/recommendation quality, physical-device/installed-PWA acceptance and multi-tab update acceptance remain separate from controlled tests and local synthetic model checks.

## Saved preferences and appearance revision

The main toolbar exposes New chat on desktop and mobile. It cancels pending inference with the existing epoch/abort guards and retains wardrobe/default town/appearance. An unsaved photo gets a compact discard confirmation. Light mode uses berry, rose and sage; dark mode uses plum surfaces and pale berry accents. Shared CSS tokens cover chat, wardrobe, weather cards, forms, errors and native dialogs. System follows OS changes; an explicit choice overrides it. The early HTML theme resolver avoids a light first paint on dark reloads; theme-color and native control color-scheme follow the resolved theme. Browser storage events synchronize preferences across tabs.

`check:preferences:browser` uses the actual UI, weather adapter and storage with controlled model/weather responses. It checks first-town persistence, a reload without startup weather requests, saved-town context, one-off destinations, explicit Settings changes, forgetting, theme overrides/OS changes, cancellation/late results, draft discard, delete-all and 320px/390px geometry. `check:offline:browser` additionally verifies the saved dark appearance after a full production Chrome restart with the server stopped.

## Wearing, finishing and feedback

Suggested outfits offer Wear this. Chat also supports WEAR_OUTFIT (a bounded 1–3 outfit number, or null) and FINISH_WEAR (no target arguments). The application resolves only existing proposals and active wear records; the model cannot invent proposal/wear IDs, revisions, finish choices or commits. An unspecified choice is accepted only for one proposal/active wear; otherwise the user selects a visible outfit. Every planner response still requires verified on-device source. Narrow explicit acceptance/finish phrases bind the SDK routing grammar and ordinal to the user’s words, preventing wear/weather confusion. Negations, questions, hypothetical requests and broader phrasing stay with the general planner. Even a phrase match still requires verified SDK output and an application review; it never writes directly. Once wear/finish intent is classified, its second-pass schema cannot fall back to REPLY: application state handles missing/ambiguous suggestions or active outfits. This prevents a correct finish route from becoming a generic question.

A small photo confirmation calls the existing repository confirmWear transaction with the original proposal/revisions. Success marks all chosen pieces WEARING, stores the wear, keeps historical suggestions with stale actions disabled and shows Wearing now. There is no new storage schema. In-flight commits cannot be cancelled or resubmitted. Stale/quota/transaction errors show no success. Active outfits restore from listWearHistory on initial load, refresh and new chat, and are visible in chat and wardrobe. Wearing items are excluded by the existing suggestion service and cannot be manually moved out of wearing, renamed or deleted through the piece controls.

Done wearing and the natural finish phrase open the same review. Every piece starts without a choice; Ready to wear and Needs washing are explicit options, with optional bulk shortcuts. Finish wearing is the final approval. The original wear revision and exactly one choice per piece enter the existing finishWear transaction; an already-finished/stale session cannot be overwritten. Failure retains the choices where the session is still active. Button-based finishing works without model preparation or network access.

Optional 1–5 feedback requires Save feedback. Selecting a score alone sends/writes nothing. Finished outfits and ratings restore under Wardrobe → Recently worn (last six shown). Ratings remain local and enter the existing bounded on-device inference snapshot when relevant; this is context, not model training or a guarantee of preference learning. Deleted garment snapshots remain redacted. Delete everything includes wear records and ratings through the existing repository transaction.

The controlled wear browser check exercises ambiguous/no suggestions, cancellation, stale proposals, failed commits, duplicate-submit prevention, restored active wear, all-piece finish choices, failed finish/feedback, disconnected finishing/feedback, history restoration, future rating context, concurrent finish rejection, mobile nested overflow and delete-all. Model output is controlled in that check; real intent routing is a separate live check.

Real-model chat can occasionally omit a requested outing hour. Check the displayed forecast time. Controlled hourly-weather checks do not establish perfect language interpretation. The focused `check:wear:live` isolates actual local-model acceptance/finish routing and production offline wearing/finishing; it does not certify general weather interpretation.

## Fashion study context

Outfit recommendations now receive the bounded, locally bundled `fashion-foundations-v1` guide alongside the unchanged reviewed wardrobe, request and feedback snapshot. Guidance is selected by known tags and explicit requests; user intent and practical constraints take precedence. No extra cloud call or online content retrieval occurs. See [fashion sources, application policies and verification limits](FASHION-KNOWLEDGE.md). The guide is not added to the chat action router or cloud photo request.

## Outfit visualization

Existing outfit cards open a local styling guide or an optional personal preview in one modal. Guides use validated on-device technique choices and app-authored SVGs beside selected photos; unknown sleeve length, tuckability and front openings stay conditional. Personal previews locally prepare and show every exact photo, require fresh approval for each potentially paid cloud generation, and keep personal images/results transient. Configuration defaults off; no automatic upload, retry or provider switch occurs. See [visualization behavior, setup and acceptance](OUTFIT-VISUALIZATION.md). The existing single-photo Analyze photo consent remains separate.

## Pending outfit answers and interrupted requests

An accepted outfit clarification stores its bounded original request alongside the question (`Message.outfitFollowup`). The outstanding outfit question remains active until a real outfit is returned or the owner explicitly changes tasks. Preference answers such as no, the blue ones, or just use the available pant continue that read-only task with its original occasion, hour and forecast. A stray unrelated assistant reply from an older version does not discard the goal. Explicit new weather, wardrobe, wear or status requests still use the planner. After an answer, both the local response grammar and runtime validator require an outfit instead of another optional clarification; a failed retry preserves that mode. Availability plans additionally require an explicit owner status statement or change command, and an explicit pants reference cannot target shoes. Available as a clothing adjective does not authorize a status write. Clear initial outfit requests are bound to the OUTFIT route rather than letting the classifier turn them into a general reply. Request-local G references are converted to names or removed from visible explanations.

Returning focus only refreshes records; it does not cancel pending inference. If Chrome/model preparation or planning fails, a user-initiated Continue request (or Try again for outfit inference) offers recovery. Restoring a chat whose final message is an unanswered user request also exposes Continue request. No pending model work, cloud photo request, generation consent or wardrobe mutation executes automatically on reload. A retry reuses the user message without duplicating it, and New chat still cancels/clears recovery. Native processing can continue after cancellation; existing epoch/source/revision validation discards late output.

`npm run check:chat-continuity:browser` uses actual Chrome tab activation/visibility transitions with controlled model responses. It holds work through planning and outfit reasoning while hidden, checks clarification → no after reload, interrupted-plan recovery, discarded-tab recovery, no duplicated user messages and explicit New chat cancellation. This proves application coordination, not every physical device’s background model behavior.

## Direct profile access and wardrobe item dialogs

Personalization is a separate sidebar action below Wardrobe, with Personalize in mobile navigation. It opens a dedicated profile dialog; Settings contains appearance, location, backups and data deletion. Existing profile persistence and weighted outfit behavior are unchanged.

Selecting a wardrobe tile opens a centered native modal with the photo, name, current status and availability controls. Changes, renaming and removal receive an in-dialog confirmation and keep the wardrobe open at the same scroll position. Closing, Escape or the backdrop discards a pending review. Confirmed writes retain repository revision/availability checks; failures appear in the popup. A piece in an active wear remains protected, and Ask about this piece returns to the chat composer. The dialog fits mobile screens and restores focus to its tile on dismissal.

`npm run check:wardrobe-popup:browser` checks a 44-piece synthetic wardrobe, scroll preservation, modal focus/Escape, status and rename review, stale writes, mobile deletion and active-wear protection without calling a model or external service.

## Interface refresh

The wardrobe uses a short title, a clear Add a piece action and search/type/status controls that scroll with the clothes. Search matches every entered word against reviewed names, colors, types and styles; all filters combine without changing stored records. All pieces/Ready to wear/Laundry/Wearing/Not available filters show counts. Empty results explain how to recover and offer Show all pieces or Reset filters. Photos stay contained, titles wrap to at most two lines, and complete labels are available in item dialogs.

Outfit cards show an alternative number and piece count, a photo grid, the reason and two main actions: Wear this and View outfit board. Styling & virtual try-on reveals the optional guide and personal preview actions. This keeps the consent-based preview service separate from outfit selection. The hanger button opens the existing exact-piece mention picker; typing @ remains supported.

The welcome collage uses up to three actual local wardrobe thumbnails. No remote stock images or fonts are loaded. Shared typography, spacing and controls retain the established light/dark plum-and-sage palette. Mobile navigation stays labeled; the quick theme control lives in Settings on mobile. Profile and item-review footers remain visible while their form/content scrolls.

`npm run check:ui:browser` exercises 320, 390, 768 and 1280px layouts, both themes, the profile footer, clothes-picker and progressive outfit actions with synthetic clothing and controlled model responses. Its screenshots and report remain under ignored `.local/ui-refresh/`; it does not establish real-model recommendation quality or physical-device behavior.

### Simplification and scroll correction

The home screen keeps a centered clothing collage, a greeting, one short description, two main actions and How it works. Occasion shortcuts, readiness links, extra preferences links and the phone information panel were removed after user feedback that the screen felt confusing. Compatibility information remains in the guide and Settings. The phone welcome fits without scrolling at the tested standard portrait sizes.

The composer is one compact row: add a photo, message, choose a saved piece, send. Multi-line expansion, keyboard sending, IME handling and exact-piece mentions remain. Wardrobe filters now scroll in the normal document flow; the previous sticky block could leave clothing fragments above and below the controls inside the padded scroll area.

Chat follows actual messages and review changes with a container-local scroll before paint, only while near the bottom. Busy-label changes no longer trigger scrolling. The scroll listener updates React state only when the Jump to latest visibility changes. Focus uses preventScroll; the previous per-viewport-resize JavaScript height override was removed in favor of native viewport sizing. Images use asynchronous decoding and lazy loading within fixed image frames. Photo Save no longer floats over review fields. Profile dialogs keep a separate form scroll area and footer, with the expensive background blur removed.

`npm run check:experience:browser` checks the simple welcome, a compact expanding composer, viewport geometry from 320px phones to 1440px laptops, town selection without AI, profile choice limits, unavailable clothes and local manual photo save. It seeds 44 synthetic clothes, sends native browser wheel events at desktop and phone sizes, checks that the filters move with the grid, and verifies that the grid does not snap back or scroll the outer page. It also checks profile scrolling above Save and preserves the chat reading position while a controlled reply arrives. Screenshots/report stay under ignored `.local/experience/`. These checks do not establish physical Android scrolling performance or live-model quality.

### Styling a chosen piece

Ask about this piece inserts an exact wardrobe mention, including disambiguation when labels repeat. Styling requests also recognize an unambiguous full saved label. The application keeps those IDs in `OutfitRequest.requiredGarmentIds` across occasion questions, town answers, weather lookup, retry, saved suggestions and related style adjustments. A new unrelated outfit request releases the focus. Required pieces are reserved before the 24-piece shortlist; other pieces in their category cannot replace them. Both the model grammar and final result checks enforce their inclusion. An unavailable or incompatible chosen piece produces an explanation before inference.

“Working out,” “work out” and related exercise phrases activate workout filtering. Clearly described jeans, formal bottoms, button-up shirts and unsuitable footwear are excluded. Saved sweatpants labels, including “swear pant,” are recognized for pairing without renaming the owner's record. Workout advice uses the actual selected names and asks the wearer to check movement and activity-appropriate footwear rather than asserting unreviewed fabric or sports performance.

Outfit cards use shorter photo frames and mark required pieces as Your pick. Duplicate combinations still collapse; three is a maximum, not a quota. `npm run check:focused-outfit:browser` covers the screenshot conversation, reload, deliberately wrong-shirt output, retry, duplicates, independent requests, vague planner arguments, a separate town-answer turn, style adjustment and 320/390px layouts. It uses controlled model/weather responses and synthetic photos; screenshots and evidence remain under ignored `.local/focused-outfit/`.


## Message understanding and reviewed text fallback

See [message handling](MESSAGE-HANDLING.md) for local intent guards, owner-authoritative occasion context, rainy-errand and 5°C regressions, cloud consent scope, source validation and remaining live-model limits. Unlike photo analysis and try-on, this fallback is text-only and never sends images.
