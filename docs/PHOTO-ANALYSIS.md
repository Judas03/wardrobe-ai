# Cloud photo-analysis slice

The real service is now injected into the reviewed wardrobe through `src/App.tsx`, mounted from `src/main.tsx`. The former `PhotoTestPanel` remains as unmounted source. Owner review, save and reload are implemented; see [current integration evidence](WARDROBE-INTEGRATION.md). The existing domain signatures and dependency pins are unchanged. For local App Check troubleshooting, the private development debug flag has been enabled; credentials remain unchanged.

## Integration boundary

`src/ai/index.ts` exports `photoTagging`, a `PhotoTaggingService` instance injected into `WardrobeScreen` through its existing `photoTagging` prop. `createPhotoTaggingService` accepts a client factory for isolated tests. The public contract error codes are preserved; the concrete implementation adds static, sanitized error messages for this panel.

The actual wardrobe uses its reviewed `preparePhoto` implementation: JPEG/PNG/WebP input is decoded locally, bounded to 1600px and re-encoded as PNG or JPEG under 2 MiB before review. The displayed object URL refers to the exact Blob passed to analysis and, after approval, local storage. Real-camera orientation, unusual encodings and browser/device compatibility still need separate image acceptance testing. The unmounted temporary panel retains its earlier JPEG-only preview adapter and is not part of the product flow.

## Request behavior

- Page load and file selection do not initialize Firebase, attest or transmit an image. Preview generation is local.
- The wardrobe shows the exact prepared image, byte count, MIME type, model, fixed request text and response settings/schema. No original filename, wardrobe data, history or personal notes enter the inference payload.
- The checkbox and send button authorize one image/action. Consent resets on send, replacement, clear and cancellation. Retries require fresh consent.
- The adapter lazily initializes this project’s Firebase app, reCAPTCHA Enterprise App Check and the Gemini Developer API backend. It preflights App Check before encoding/sending and uses `InferenceMode.ONLY_IN_CLOUD` with the configured model. It does not change cloud resources or enforcement.
- A 60-second deadline covers initialization, attestation, encoding and inference. Cancellation/timeout aborts the SDK request when possible; already-sent requests may still complete at Google and consume quota. There is no automatic retry.
- Results must report SDK `InferenceSource.IN_CLOUD`. Missing/unrecognized sources return `UNVERIFIED_SOURCE`; unexpected on-device responses are also rejected in this explicit cloud-only slice. The UI mode never supplies source evidence.
- JSON is validated with strict Zod objects and the existing reviewed-tags schema. Extra fields, invented categories, overlong/excess tags and invalid clearer-photo responses are rejected. Ambiguous/multiple-garment photos are instructed to return a useful clearer-photo response. A user-demonstrated live request returned that response; broader model compliance remains unverified.
- Only category, colors, pattern, styles and occasion hints are allowed. No exact fabric, brand, fit, body measurements or hidden garments are accepted. Suggestions remain unapproved and unsaved.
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

Typecheck, test, build and SDK-import checks pass using `.local/npm.sh`. Agent browser QA used an isolated temporary profile and ignored local artifacts; that synthetic check did not establish live inference. Subsequent user screenshots demonstrate the two live cloud response paths after App Check preflight. This is not a Console configuration audit, broad model evaluation, physical-device or real-camera orientation acceptance, or proof of support for all image formats. The imported repository now passes the conformance suite; see the current integration document.

## Repeating live photo acceptance (in the integrated wardrobe)

1. Start `.local/npm.sh run dev -- --port 5173 --strictPort` and open http://127.0.0.1:5173 in your own browser.
2. Choose a single-garment image you intend to send. Confirm the prepared image is oriented correctly and inspect the disclosure.
3. Explicitly consent and send. If App Check fails, use the private registration steps in [setup](HACKATHON-SETUP.md); keep enforcement enabled.
4. Record only the outcome/code and SDK source, with no photos, request contents, credentials or debug tokens in public evidence. Confirm actual tag hints or a useful clearer-photo response. A successful cloud request proves only that request, browser and configuration.

Current review/save/reload acceptance is recorded in [wardrobe integration](WARDROBE-INTEGRATION.md). The integrated live flow and same-page reload are user-confirmed; the agent did not independently replay the live request or capture SDK source. The isolated test browser’s App Check rejection remains separate. [Disconnected wardrobe restart and editing](OFFLINE-SUPPORT.md) are now verified using synthetic manual garments in headless Chrome. Cloud photo analysis is disabled when the browser reports disconnection; this does not implement or prove on-device outfit reasoning.

## Official API references reviewed

- [Cloud-only mode and response inference source](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
- [Inline image analysis](https://firebase.google.com/docs/ai-logic/analyze-images)
- [Structured JSON output](https://firebase.google.com/docs/ai-logic/generate-structured-output)
- [App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)
- [Development debug provider and private token registration](https://firebase.google.com/docs/app-check/web/debug-provider)

Reviewed against pinned Firebase 13.4.0 declarations and implementation, including typed content parts and per-request AbortSignal support. Official docs and SDK inspection establish API usage, not successful live operation.
