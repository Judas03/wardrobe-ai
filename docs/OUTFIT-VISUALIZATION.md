# Styling guides and optional personal previews

Both views open from an existing chat outfit card. Neither changes garment records, availability, wear history or the repository schema. They share a native, keyboard-dismissable modal with the app's light/dark tokens and responsive layouts.

## Local styling guide

Choose **Show styling guide → Show how to wear it** in supported desktop Chrome. Firebase's existing text-only client uses `InferenceMode.ONLY_ON_DEVICE`; there is no cloud fallback and no image-generation claim. Preparation, timeout and unavailable-model behavior use the existing local error boundary. Native model work may continue after cancellation; epoch/abort guards ignore late results.

The model sees only the existing outfit request and selected garments' reviewed names/tags, with an allowed technique list per garment. Photos, photo IDs, wardrobe history, rating comments and body information are excluded. The output is strict JSON containing 1–4 garment/technique pairs. The service verifies the SDK `on_device` source, membership, category compatibility, duplicates, contradictory hem choices and outfit revisions before accepting it. Extra fields and free-form model advice are rejected. It rereads the wardrobe after inference.

The application supplies garment-specific instruction text using the selected names and reviewed pattern cues. It names the supporting bottom and shoes where relevant; a graphic top gets a focal-point explanation. T-shirts, explicitly short sleeves and sleeveless pieces do not get rolling instructions; explicit closed-front layers do not get open-layer instructions. Unknown features remain conditional. A tuck is conditional on the hem comfortably reaching the selected bottom's waistband. Rolling is conditional on having suitable sleeves; an open layer requires a front opening. Those features are **unknown** in today's garment schema. Labels such as “shirt” do not establish sleeve length, fabric, fit, closure or body measurements. The instructions tell users to skip unsuitable techniques and check movement. This bounded catalog trades unlimited prose for claims the application can validate.

Larger before-and-after app-authored SVG garment schematics illustrate front/full tucks, untucked hems, rolled cuffs and an open front layer. Each step shows the selected garment's real photo alongside the matching schematic. Movement checks and accessory advice have text with no diagram. Future techniques must get corresponding artwork before `visual: true` is enabled. Reviewed color names can tint the generic diagrams, and explicitly named trousers/shorts/skirts choose a generic lower-garment shape. Highlighted hems and cuffs show the change. These are generic garment diagrams, not a depiction of the user's body or exact clothing shape, length, fit or drape. The UI states this above the guide. Nothing is uploaded for this view.

## Personal preview: disabled by default

Choose **Preview on me**, select a person photo, and review every prepared image. Selection and preparation stay local even when generation is disabled. The existing decoder applies orientation, resizes to at most 1600px per edge, strips metadata through re-encoding, and bounds each JPEG/PNG to 2 MiB. WebP inputs are converted. Garment images come from the existing normalized local photos. A missing image blocks generation; the app never silently omits a garment.

The review shows the exact person image followed by every selected garment image, their dimensions/type/bytes, the model/provider and fixed instruction text. If a guide was prepared before selecting the person photo, its conditional instructions are included and inspectable. A later guide does not silently change an existing photo review. The payload excludes names, original filenames, photo/garment IDs, chat, wardrobe history, location and unrelated clothing. Normal Firebase app identification and App Check accompany the request.

The user must approve **these exact photos for one potentially paid generation** and press **Generate this preview**. A review ID binds consent to the current prepared payload. Replacing/clearing a photo clears approval and any result. Starting a request consumes UI approval, including on failure/cancellation; every retry requires another approval and button press. Repeated clicks cannot duplicate an active request. There is no automatic upload, automatic retry, provider switch or model fallback.

Generation lazily initializes a separate Firebase app using the same project configuration and reCAPTCHA Enterprise App Check pattern as photo analysis. It preflights App Check, uses the Gemini Developer API with `ONLY_IN_CLOUD`, and requires SDK `in_cloud` evidence. The request runs through the pinned SDK's single `generateContent` fetch; inspection found no generation retry loop. A 90-second bound covers local validation, initialization, attestation, encoding and generation; the SDK signal is aborted on cancellation/timeout. Wardrobe revisions are checked before work, immediately before sending and after the response. No telemetry/logger is added, and photos, prompts, base64, credentials, raw SDK errors and raw responses are never logged by this feature.

The response must contain one non-thought inline PNG/JPEG, valid bounded base64 and a matching file signature, at most 8 MiB. The browser must decode it before Save becomes available; malformed, blocked, text-only, missing, multiple or unverified outputs fail safely. The UI distinguishes disabled configuration, App Check/access, billing, quota/capacity, unavailable model, timeout, cancellation and general failure. A request already sent can still be processed and charged; cancellation cannot recall photos from Google.

The result is labeled **AI-generated visualization**, with warnings that person identity, clothing details and fit may be inaccurate. This is reference-image editing, not a dedicated virtual-fitting API, a body measurement tool or an exact reproduction guarantee.

## Storage and discard

Personal photos and generated previews use transient React state and Blob URLs. They are never written to IndexedDB, localStorage, wardrobe backups, a cloud bucket or the app's service-worker caches. Close, reload, discard and stale-outfit invalidation release app references and revoke temporary URLs. Pending SDK/browser work can retain memory until it settles; no immediate secure memory erasure or provider deletion is promised.

**Discard preview** removes the result while retaining the current photo review. **Discard personal photo & preview** clears both and cancels work. Closing clears both. **Save preview to device** is an explicit download of the generated image; it does not add an app record. Downloaded files remain until the user deletes them. There is no personal-photo persistence option. Wardrobe export tests compare every original garment/photo/history/preference field before and after this flow.

## Official research and SDK choice

Reviewed November 29, 2026 against Firebase **13.4.0** and installed `@firebase/ai` declarations/implementation. No dependency upgrade was needed. The installed SDK exposes typed `inlineData` parts, `ResponseModality.IMAGE`, `EnhancedGenerateContentResponse.inlineDataParts()`, cloud-only inference and request AbortSignal support. The local model generates text only; the image flow is separate.

- [Firebase image generation/editing](https://firebase.google.com/docs/ai-logic/generate-images-gemini): currently supports `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image` and `gemini-3-pro-image`. Image editing can take person and garment references. It is a Preview capability and can change. The first three list up to ten object references and four character references; Pro lists six object references and five character references. This app conservatively accepts **one person and at most six garments**, each at most 2 MiB. Larger outfits remain eligible for the local guide.
- [Supported models](https://firebase.google.com/docs/ai-logic/models): general text models cannot generate images. Actual availability in this project's account has **not** been established. The image-model allowlist is explicit; new model names require review and an update.
- [Pricing and billing](https://firebase.google.com/docs/ai-logic/pricing): image models require Blaze billing. Gemini Developer API usage becomes pay-as-you-go when billing is linked, and some projects also require prepayment. Review the linked current provider pricing before authorizing use; this feature does not estimate cost or enable billing.
- [Quotas](https://firebase.google.com/docs/ai-logic/quotas): project/model quotas and capacity vary. HTTP 429 may indicate a quota or capacity limit. Verify account limits before testing; a budget is not a per-generation permission boundary.

No Firebase resource, billing plan, quota or App Check enforcement was changed. No paid cloud generation was run for implementation or automated tests.

## Exact next step for a real personal-preview test

1. The project owner explicitly authorizes paid image generation and, if needed, billing changes. Until then leave `VITE_FIREBASE_TRY_ON_ENABLED=false` or unset. Do not infer authorization from installing the app or selecting a photo.
2. The owner checks the chosen Firebase project's Gemini Developer API onboarding, Blaze/prepayment status, current image-model access and quota, and existing App Check registration. Keep enforcement enabled. Any needed account changes require separate explicit authorization. Enabling billing can also affect existing cloud photo-analysis costs.
3. In private `.env.local`, set `VITE_FIREBASE_TRY_ON_MODEL` to one verified model from the allowlist (for example, `gemini-nano-banana-2.1`) and `VITE_FIREBASE_TRY_ON_ENABLED=true`. Keep the existing Firebase/App Check fields. Restart `npm run dev -- --port 5173 --strictPort`. These flags establish presence/opt-in only, not live account health. Never share tokens or credentials.
4. Obtain a fresh outfit with photos for every selected garment (at most six). Optionally prepare its local guide first. Choose **Preview on me**, select a synthetic or deliberately chosen non-sensitive person photo, inspect the exact prepared photos and instructions, approve one potentially paid generation, then choose **Generate this preview** once.
5. Check actual image decoding, identity/clothing differences, source acceptance, discard, opt-in download and unchanged wardrobe storage. Record only success/error code, accepted source and test scope, without photos, prompts, raw responses or credentials. If blocked, inspect the safe UI state and project setup; do not retry without fresh user approval.

## Verification and remaining acceptance

Run Node >=24.12 with the pinned dependencies:

```sh
npm run typecheck
npm test
npm run check:sdk
npm run check:wardrobe
npm run build
# Development server running on localhost:
npm run check:visualization:browser
npm run check:chat:browser
npm run check:preferences:browser
npm run check:wear:browser
# Opt-in real on-device guide, using synthetic garments and a separate preview:
npm run check:styling:live
```

The visualization browser test uses a disposable Chrome profile, actual UI/services/image decoder/IndexedDB and controlled local/cloud responses. External page requests are blocked. It covers exact reviewed byte equality, per-attempt approval, unavailable configuration, source rejection, sanitized failure states, cancellation/late results, replacement/discard/close/reload, opt-in download dispatch, unchanged wardrobe export, object-URL cleanup, keyboard dismissal and 320px/390px layouts. Its synthetic person/result images establish UI behavior, not live try-on quality. Evidence stays ignored under `.local/visualization-browser/`.

Real cloud generation remains **unverified**. Fresh checkouts default to disabled. Camera orientation across physical devices, screen-reader acceptance, installed-PWA behavior and broad fashion/identity/clothing fidelity remain manual acceptance work. Controlled response success does not establish real model, billing or account availability.

## Stable conversation revision

The active chat and its outfit-card metadata are saved locally until New chat/Delete everything (up to 100 recent messages, at most 1 MB of text). Focus changes and file-picker returns no longer remove choices. Clothing changes leave historical cards visible with stale actions disabled; services and writes revalidate current revisions. Reload restores text/cards without making inference calls or replaying pending approvals/mutations. Personal photos, previews, generation consent and pending work remain excluded from persistence. The local chat record is separate from wardrobe export/backup.
