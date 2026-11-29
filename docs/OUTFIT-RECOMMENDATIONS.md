# On-device outfit suggestions

The outfit service reads the current IndexedDB wardrobe and uses Firebase AI Logic in `ONLY_ON_DEVICE` mode for up to three suggestions. The original standalone form is retained as a regression component; the product now uses the [chat-first interface](CHAT-EXPERIENCE.md), automatic model preparation from a send gesture and optional real town weather. There is no outfit cloud fallback or automatic clothing-availability mutation. Wear confirmation, finish-wear and rating controls are separate follow-ups.

## Use it

1. Save reviewed garments and mark them Available. Supply a top and bottom, or a one-piece. Other categories are optional.
2. In supported desktop Chrome, chat about the occasion. First use can download the local model; do this while connected. Readiness does not establish inference.
3. Supply a town when asked to include its forecast, or ask to skip weather. The assistant retains the pending occasion and date while asking about location.
4. A successful response shows clothing photos, names and reasons, or one useful clarification. Verified SDK source lives in Settings; considered/total counts appear when using a subset. Invalid output or source is rejected.
5. For manual offline acceptance, use the production preview, wait for offline setup, obtain a real online suggestion, disconnect, reload the same address/profile and ask for a new outfit without weather. A new verified `on_device` response is required; a cached answer does not count.

Local model availability depends on the browser, device, free storage and model installation. Unsupported browsers receive actionable preparation guidance. Keep this distinct from cloud photo tagging, which still requires explicit per-image consent and App Check. No additional Firebase products, billing or account changes are needed for this slice.

## Request and response rules

- Read storage immediately before inference and validate the reviewed garment envelopes. Deterministically select at most 24 available garments, preserving a complete basic outfit even when older accessories precede it. Show considered/total counts so a subset is clear.
- Project only garment IDs, request-snapshot revisions, labels and reviewed tags. Include the current user-entered request, at most eight relevant wear entries and eight ratings as IDs/timestamps/scores. Exclude photos, photo references, raw rating comments and unselected/deleted garments. Treat labels/tags/preferences as data in the prompt.
- Configure text-only browser input/output and `onDeviceParams.promptOptions.responseConstraint`. Use a plain JSON Schema for Chrome; cloud `generationConfig` is not used for local structured output.
- Keep ID uniqueness in the application validator, outside Chrome's response grammar. The initial live test rejected a schema containing `uniqueItems` with a native `NotSupportedError`; removing that keyword allowed the same structured outfit flow to complete. Duplicate IDs still fail the runtime validator and its regression tests.
- Accept only an SDK `InferenceSource.ON_DEVICE` value. Strictly parse bounded JSON with the shared v1 schema. Generate proposal/request IDs, timestamps and revision bindings in application code. Reject unknown keys, invented/out-of-subset IDs, duplicates, incomplete outfits and malformed output. Never simulate a replacement recommendation.
- Reread storage after inference, including for clarifications. Reject the response if any supplied garment was deleted, edited or made unavailable. Keep the original request revisions; never attach new revisions to an old model answer.
- Request edits, cancellation, same-tab wardrobe mutations, returning to the tab and unmounting discard pending/results. Delete-all unmounts the outfit UI before clearing the database, cancelling its work and clearing request fields/results. Requests time out; no late callback may restore a discarded suggestion.
- This SDK version does not forward the request abort signal into its native local prompt. Cancellation/timeouts discard results; they do not promise immediate interruption of Chrome's computation or model download. The UI explains this limitation.

## Repeatable checks

```sh
npm run typecheck
npm test
npm run build
# With the development server running on 127.0.0.1:5173:
npm run check:outfits:browser
# Opt-in real model test, using its own production preview and disposable Chrome:
npm run check:outfits:live
```

Browser checks require desktop Chrome; `WARDROBE_CHROME` selects another binary. `WARDROBE_TEST_ORIGIN` changes the controlled test's localhost origin; `WARDROBE_LIVE_PORT` changes the real test's separate preview port (default 5189). The live check may download the browser model. It does not use or alter the user's existing Chrome profile.

The unit tests use controlled transports and the adapter test checks actual SDK configuration. The controlled browser regression mounts the actual app for a lazy-wiring smoke check, then the real outfit UI/service with controlled model responses and real isolated IndexedDB. It checks source verification, unchanged availability, cancellation/late callbacks, request edits, wardrobe-change invalidation, concurrent storage edits, clarifications, read failures, delete-all and 390px layout. External page requests are blocked. This establishes application behavior, not real AI inference.

The opt-in live check loads the actual production app, prepares the real browser model through an input gesture, saves two synthetic manual garments, asks for outfits, stops its preview server, disables networking/HTTP caching, reloads the service-worker app and requests a fresh outfit. It reports the verified source and number of accepted outfits separately for online and offline requests. A missing model produces an explicit unverified result. Test evidence remains ignored under `.local/outfit-browser/` and `.local/outfit-live/`; it contains no user photos, tokens or raw model responses.

Physical-device, installed-PWA, multi-tab update and deployment acceptance remain separate. Existing wardrobe persistence and full offline browser-process-restart checks remain independent regressions.

## Acceptance — November 29, 2026

- TypeScript, 121 tests, shared-export compatibility, SDK imports and the production build pass. Controlled wardrobe and outfit browser regressions pass; the outfit mobile screenshot was inspected at 390px.
- The real-model acceptance passed against the actual production app in disposable headless desktop Chrome with a synthetic, manually approved top and bottom. One complete outfit was accepted online, with SDK source `on_device`.
- The test then stopped its preview server and verified it was unreachable, disabled networking and HTTP caching, reloaded the cached production app, prepared the cached browser model again, and made a fresh request. One new complete outfit was accepted with SDK source `on_device`. This is new inference after disconnected reload, not a cached model answer.
- No external page request or uncaught browser exception was observed. No user photo, existing browser profile, cloud inference, billing change or deployment was involved. The existing full Chrome-process-restart/offline-wardrobe test is a separate check.

This establishes the real path for one synthetic pair in headless desktop Chrome. It does not establish recommendation quality across a real wardrobe, capacity for every 24-garment prompt, physical-device/installed-PWA support, or fresh model inference after a full disconnected browser-process restart. App logic rejects invalid output and reports unsupported/device/capacity errors instead of fabricating results.

## SDK references

- [Firebase hybrid web setup](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
- [Inference modes and source verification](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
- [On-device structured output](https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output)

Implementation was also checked against the installed Firebase 13.4.0 declarations and local adapter source. The browser API readiness guard accounts for initialization resolving without an exposed `LanguageModel` API in this SDK version.
