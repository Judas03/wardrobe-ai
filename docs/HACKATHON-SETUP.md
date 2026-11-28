# Firebase setup requirements

The selected MVP targets responsive web, with prepared desktop Chrome for local inference. Installation of the SDK alone does not provision Firebase or prove model/device support.

## Project configuration

1. Select a Firebase project and register a web app.
2. Complete Firebase AI Logic onboarding for the Gemini Developer API.
3. Configure App Check and keep AI Logic enforcement enabled. Development debug tokens must stay private; production uses an appropriate attestation provider.
4. Fill an untracked .env.local using .env.example. Verify the selected cloud model and quota in that project before live requests.
5. Prepare the desktop browser model through a user gesture. Check actual availability and compare returned inferenceSource values with SDK constants.

Use ONLY_ON_DEVICE for local-only requests. Cloud-permitted inference requires disclosure and consent for the exact selected payload. Photo capture is separate from permission to transmit a photo. Do not automatically upload photos, raw rating comments or personal notes.

## Runtime acceptance

Run a real photo-tagging request with explicit image consent, and a separate real local outfit request using confirmed available garment metadata. Test persistent records, cached app restart and a new local request while disconnected before claiming offline support. Keep unit, browser, model and offline results distinct.

No Firestore, Cloud Storage, account system or cross-device synchronization is required for the selected local-first MVP. Billing, image generation, native clients and deployment are not configured by this starter.

## Official references

- https://firebase.google.com/docs/ai-logic/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options
- https://firebase.google.com/docs/app-check/web/debug-provider
- https://developer.chrome.com/docs/ai/prompt-api
- https://firebasehybridaihackathon.devpost.com/

The hackathon overview was checked November 29, 2026. Full-rule review remains outstanding because automated access returned HTTP 403.
