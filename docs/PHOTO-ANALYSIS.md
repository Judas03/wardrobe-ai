# Cloud photo-analysis slice

The real service is injected into the [chat-first wardrobe](CHAT-EXPERIENCE.md) through `src/App.tsx`. The former `PhotoTestPanel` and form-based `WardrobeScreen` remain separate source/regression components. The service now supports an additive optional suggested garment name; dependency pins and repository methods are preserved. Private App Check configuration stays in `.env.local`.

## Integration boundary

`src/ai/index.ts` exports `photoTagging`, a `PhotoTaggingService` instance injected into `AssistantWorkspace`. `createPhotoTaggingService` accepts a client factory for isolated tests. The public error codes and sanitized messages are preserved.

The actual wardrobe uses its reviewed `preparePhoto` implementation: JPEG/PNG/WebP input is decoded locally, bounded to 1600px and re-encoded as PNG or JPEG under 2 MiB before review. The displayed object URL refers to the exact Blob passed to analysis and, after approval, local storage. Real-camera orientation, unusual encodings and browser/device compatibility still need separate image acceptance testing. The unmounted temporary panel retains its earlier JPEG-only preview adapter and is not part of the product flow.

## Request behavior

- Page load and file selection do not initialize Firebase, attest or transmit an image. Preview generation is local.
- The wardrobe shows the exact prepared image, byte count, MIME type, model, fixed request text and response settings/schema. No original filename, wardrobe data, history or personal notes enter the inference payload.
- The short disclosure and explicit **Analyze photo** action authorize one exact prepared image. Retries and replacements require another explicit action. Selection sends nothing. The old form's checkbox is not required by the chat UI.
- The adapter lazily initializes this project’s Firebase app, reCAPTCHA Enterprise App Check and the Gemini Developer API backend. It preflights App Check before encoding/sending and uses `InferenceMode.ONLY_IN_CLOUD` with the configured model. It does not change cloud resources or enforcement.
- A 60-second deadline covers initialization, attestation, encoding and inference. Cancellation/timeout aborts the SDK request when possible; already-sent requests may still complete at Google and consume quota. There is no automatic retry.
- Results must report SDK `InferenceSource.IN_CLOUD`. Missing/unrecognized sources return `UNVERIFIED_SOURCE`; unexpected on-device responses are also rejected in this explicit cloud-only slice. The UI mode never supplies source evidence.
- JSON is validated with strict Zod objects and the existing reviewed-tags schema. Extra fields, invented categories, overlong/excess tags and invalid clearer-photo responses are rejected. Ambiguous/multiple-garment photos are instructed to return a useful clearer-photo response. A user-demonstrated live request returned that response; broader model compliance remains unverified.
- Category, colors, pattern, styles, occasion hints and a visible garment name of at most 80 characters are allowed. No exact fabric, brand, fit, body measurements or hidden garments are accepted. The suggested name is filled automatically; older services use a conservative tag-derived fallback. All tags remain editable under Edit details. **Save to wardrobe** approves the current details and visibly selected availability; no name typing is required.
- AI request bytes/base64 remain transient. Object URLs are revoked on replacement, clear and unmount. Owner-approved garments and their normalized photo Blobs are stored in IndexedDB by the wardrobe repository; unsaved drafts are not persisted. The production service worker caches packaged app assets only, with no runtime photo/API caching. No request logger or photo upload endpoint is added. App Check may retain its own SDK token state locally.
- Static safe messages distinguish configuration, App Check/access, quota, unavailable model, connectivity, timeout, cancellation, malformed output and source failures. Raw SDK errors/model responses are not shown or logged as diagnostics. There is no successful fallback for inference failure.

## Historical photo-panel verification status (before wardrobe integration)

| Status | Evidence / limitation |
| --- | --- |
| Implemented | Responsive shell, temporary photo panel, real Firebase adapter, App Check, cloud-only request and strict result validation |
| Unit-tested | 63 passing tests: 24 prior contract validators plus 39 new service/configuration/adapter checks |
| Mocked | AI service tests mock transport; adapter tests mock Firebase initialization. Private panel QA resolves synthetic callbacks to test replacement/cancellation. No mocked result is wired into the application |
| Browser-tested | Isolated desktop Chrome, 1280 px and 390 px viewport: rendering, synthetic local PNG decode/downscale/JPEG preview, consent reset, clear, zero external requests before send, and stale callbacks through the private mocked harness |
| Live-model-tested | User-demonstrated in browser screenshots: one valid REVIEW/tag-hint response and one CLEARER_PHOTO response, both displaying SDK-reported IN_CLOUD. The agent did not independently replay these requests. No screenshots or request images are stored in the repository |
| Offline-tested | No; no service worker or on-device reasoning in this slice |
| Deployed | No; localhost preview only |

Typecheck, test, build and SDK-import checks pass. Agent browser QA used an isolated temporary profile and ignored local artifacts; that synthetic check did not establish live inference. Subsequent user screenshots demonstrate the two live cloud response paths after App Check preflight. This is not a Console configuration audit, broad model evaluation, physical-device or real-camera orientation acceptance, or proof of support for all image formats. The imported repository now passes the conformance suite; see the current integration document.

## Repeating live photo acceptance (in the integrated wardrobe)

1. Start `npm run dev -- --port 5173 --strictPort` and open http://127.0.0.1:5173 in your own browser.
2. Choose a single-garment image you intend to send. Confirm the prepared image is oriented correctly and inspect the disclosure.
3. Choose **Analyze photo**, then review the suggested name/details and choose **Save to wardrobe**. If App Check fails, use the private registration steps in [setup](HACKATHON-SETUP.md); keep enforcement enabled.
4. Record only the outcome/code and SDK source, with no photos, request contents, credentials or debug tokens in public evidence. Confirm actual tag hints or a useful clearer-photo response. A successful cloud request proves only that request, browser and configuration.

Earlier review/save/reload acceptance in [wardrobe integration](WARDROBE-INTEGRATION.md) was user-confirmed before this redesign. Fresh live suggested-name generation remains separate; the new auto-name/review/save path has controlled-browser coverage. The isolated browser's App Check rejection remains separate. [Offline wardrobe access](OFFLINE-SUPPORT.md) and [local chat/outfit inference](CHAT-EXPERIENCE.md) have independent checks. Photo analysis is disabled while disconnected.

## Official API references reviewed

- [Cloud-only mode and response inference source](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
- [Inline image analysis](https://firebase.google.com/docs/ai-logic/analyze-images)
- [Structured JSON output](https://firebase.google.com/docs/ai-logic/generate-structured-output)
- [App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)
- [Development debug provider and private token registration](https://firebase.google.com/docs/app-check/web/debug-provider)

Reviewed against pinned Firebase 13.4.0 declarations and implementation, including typed content parts and per-request AbortSignal support. Official docs and SDK inspection establish API usage, not successful live operation.
