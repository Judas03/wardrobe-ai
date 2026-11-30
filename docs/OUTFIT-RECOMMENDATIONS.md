# On-device outfit suggestions

The outfit service reads the current IndexedDB wardrobe and uses Firebase AI Logic in `ONLY_ON_DEVICE` mode for up to three suggestions. The original standalone form is retained as a regression component; the product now uses the [chat-first interface](CHAT-EXPERIENCE.md), automatic model preparation from a send gesture and optional real town weather. There is no outfit cloud fallback or automatic clothing-availability mutation. The chat interface supports confirmed wearing, explicit finish choices and saved ratings.

## Use it

1. Save reviewed garments and mark them Available. Supply a top and bottom, or a one-piece. Other categories are optional.
2. In supported desktop Chrome, chat about the occasion. First use can download the local model; do this while connected. Readiness does not establish inference.
3. Supply a town when asked to include its forecast, or ask to skip weather. The assistant retains the pending occasion and date while asking about location.
4. A successful chat response shows clothing photos, names and reasons without optional preference questions; the standalone service retains its legacy clarification option. Verified SDK source lives in Settings; considered/total counts appear when using a subset. Invalid output or source is rejected.
5. For manual offline acceptance, use the production preview, wait for offline setup, obtain a real online suggestion, disconnect, reload the same address/profile and ask for a new outfit without weather. A new verified `on_device` response is required; a cached answer does not count.

Local model availability depends on the browser, device, free storage and model installation. Unsupported browsers receive actionable preparation guidance. Keep this distinct from cloud photo tagging, which still requires explicit per-image consent and App Check. No additional Firebase products, billing or account changes are needed for this slice.

## Request and response rules

Saved [personalization](PERSONALIZATION.md) is read before every generation and rechecked before accepting the result. Enabled, populated profile factors enter the on-device prompt with normalized importance; reviewed favorite-color/style matches also influence shortlisting and the ordering of otherwise suitable alternatives. Current request preferences and dress code keep the model's ordering. Nickname is excluded, unknown fit stays unknown, and profile data is not attached to the saved proposal request.

- Read storage immediately before inference and validate the reviewed garment envelopes. Rank the full available wardrobe by request metadata and related activity cues, then select at most 24 candidates with category-balanced alternatives and a complete basic outfit. Clearly unsuitable footwear and hot-weather layers are excluded using explicit metadata cues. Show considered/total counts so a subset is clear.
- Project only garment IDs, request-snapshot revisions, labels and reviewed tags. Include the current user-entered request, at most eight relevant wear entries and eight ratings as IDs/timestamps/scores. Exclude photos, photo references, raw rating comments and unselected/deleted garments. Treat labels/tags/preferences as data in the prompt.
- Configure text-only browser input/output and `onDeviceParams.promptOptions.responseConstraint`. Use a plain JSON Schema for Chrome; cloud `generationConfig` is not used for local structured output.
- Keep ID uniqueness in the application validator, outside Chrome's response grammar. Chrome structured output omits `uniqueItems`; duplicate IDs still fail the runtime validator and regression tests.
- Accept only an SDK `InferenceSource.ON_DEVICE` value. Strictly parse bounded JSON with the shared v1 schema. Generate proposal/request IDs, timestamps and revision bindings in application code. Reject unknown keys, invented/out-of-subset IDs, duplicates, incomplete outfits and malformed output. Never simulate a replacement recommendation.
- Reread storage after inference, including for clarifications. Reject the response if any supplied garment was deleted, edited or made unavailable. Keep the original request revisions; never attach new revisions to an old model answer.
- Cancellation and unmounting discard pending work. In the chat UI, returning to the tab refreshes wardrobe data while preserving the conversation and outfit cards; changes disable stale actions rather than deleting old suggestions. New chat explicitly clears the saved conversation. The standalone regression form retains its older request-edit invalidation behavior. Delete-all unmounts the outfit UI before clearing the database, cancelling its work and clearing request fields/results. Requests time out; no late callback may restore a discarded suggestion.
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

The opt-in live check loads the actual production app, prepares the real browser model through an input gesture, saves synthetic manual garments, asks for outfits, stops its preview server, disables networking/HTTP caching, reloads the service-worker app and requests a fresh outfit. It reports the verified source and number of accepted outfits separately for online and offline requests. A missing model produces an explicit unverified result. Test evidence remains ignored under `.local/outfit-browser/` and `.local/outfit-live/`; it contains no user photos, tokens or raw model responses.

Physical-device, installed-PWA, multi-tab update and deployment acceptance remain separate. Existing wardrobe persistence and full offline browser-process-restart checks remain independent regressions.

## Evaluation limits

Controlled transports establish parser, source and stale-state guards. Live checks establish tested requests with synthetic clothes, not universal recommendation quality or mobile inference support. Real-model chat can occasionally omit an outing time; check the displayed forecast hour. Physical-device and installed-PWA acceptance remain separate.

## SDK references

- [Firebase hybrid web setup](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
- [Inference modes and source verification](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
- [On-device structured output](https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output)

Implementation was also checked against the installed Firebase 13.4.0 declarations and local adapter source. The browser API readiness guard accounts for initialization resolving without an exposed `LanguageModel` API in this SDK version.

## Showing how to wear a suggestion

Each existing outfit card links to [a local visual styling guide and optional personal cloud preview](OUTFIT-VISUALIZATION.md). Guides use the same on-device-only client and verified source boundary, with strict technique/category validation and conditional copy for unknown garment features. The original outfit suggestion and wearing confirmation contracts are unchanged. Personal previews use separate per-generation photo consent, transient image state and disabled-by-default paid configuration.

## Shoes and style coherence revision

An available SHOES record is reserved in the bounded inference subset, even behind many accessories. Every resulting outfit must choose exactly one supplied pair; the category grammar requires the shoes field and runtime validation also rejects omissions in legacy UUID output. Without available shoes the stylist does not invent a pair.

Reviewed labels/tags provide explicit graphic, casual, sporty and formal cues. A graphic or sport top does not select known formal bottoms when a reviewed casual/sport alternative exists, unless the request explicitly asks for mixed styles, contrast or smart casual. This is a flexible application policy, not an objective rule of fashion. Unknown pant style remains unknown. The prompt compares all top/bottom options and asks for specific named-piece reasons, including shoes, rather than generic praise. Actual photos are still excluded from local text inference, so missing/wrong reviewed details continue to limit visual judgment.

For graphic/sport tops without an explicit contrast or formal brief, a reviewed casual/sport bottom takes priority over both known formal and under-described bottoms when that alternative exists. This prefers known supporting evidence; it does not classify an unlabelled pant as formal.
