# Firebase setup requirements

The selected MVP targets responsive web, with prepared desktop Chrome for local inference. Installation of the SDK alone does not provision Firebase or prove model/device support.

## Project configuration

1. Select a Firebase project and register a web app.
2. Complete Firebase AI Logic onboarding for the Gemini Developer API.
3. Configure App Check and keep AI Logic enforcement enabled. Development debug tokens must stay private; production uses an appropriate attestation provider.
4. Fill an untracked .env.local using .env.example. Verify the selected cloud model and quota in that project before live requests.
5. Prepare the desktop browser model through a user gesture. Check actual availability and compare returned inferenceSource values with SDK constants.

The integrated wardrobe uses **cloud-only photo tagging**. The first **on-device outfit suggestion** slice implements step 5 from the first chat send gesture and verifies the SDK source on each accepted response; see [outfit recommendations](OUTFIT-RECOMMENDATIONS.md). Firebase/App Check for photos initializes only after the explicit send action. The local outfit client initializes only after preparation and makes no App Check token request. Nonempty environment fields establish configuration presence only, not validity, quota, App Check registration or successful inference. No provisioning or enforcement changes are made by the app.

For localhost development, if needed, set `VITE_FIREBASE_APPCHECK_DEBUG=true` only in the private `.env.local` and restart the dev server. After the first send, privately register the token shown by the SDK in your own browser console: Firebase Console → App Check → Apps → app overflow menu → Manage debug tokens. Do not paste it into chat, screenshots, recordings or source. This app accepts a boolean debug flag, never a token string. Debug activation is removed from production app code; production uses reCAPTCHA Enterprise. Keep AI Logic enforcement enabled. See the [official debug-provider guide](https://firebase.google.com/docs/app-check/web/debug-provider).

Use ONLY_ON_DEVICE for local-only requests. Cloud-permitted inference requires disclosure and consent for the exact selected payload. Photo capture is separate from permission to transmit a photo. Do not automatically upload photos, raw rating comments or personal notes.

## Runtime acceptance

Run a real photo-tagging request with explicit image consent, and a separate real local outfit request using confirmed available garment metadata. Test persistent records, cached app restart and a new local request while disconnected before claiming offline support. Keep unit, browser, model and offline results distinct.

No Firestore, Cloud Storage, account system or cross-device synchronization is required for the selected local-first MVP. Optional image-generation code is implemented but disabled by default; billing, live image-model access, native clients and deployment are not configured or verified. See [personal preview setup and exact live-test steps](OUTFIT-VISUALIZATION.md). Keep VITE_FIREBASE_TRY_ON_ENABLED=false or unset until the owner explicitly authorizes paid use. No billing/resource change or paid test is performed automatically.

## Official references

- https://firebase.google.com/docs/ai-logic/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options
- https://firebase.google.com/docs/app-check/web/debug-provider
- https://developer.chrome.com/docs/ai/prompt-api
- https://firebasehybridaihackathon.devpost.com/

The hackathon overview was checked November 29, 2026. Full-rule review remains outstanding because automated access returned HTTP 403.
