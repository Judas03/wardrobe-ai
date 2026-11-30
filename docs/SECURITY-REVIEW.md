# Security review — 30 November 2026

Scope: the current local Wardrobe AI checkout, its production Vite output,
dependency tree and Vercel deployment preparation. This is a source/dependency
review and bounded browser verification, not a penetration test or proof of
hosted configuration. Existing local feature changes were retained.

## Fixed and added

- Pinned the transitive `@grpc/grpc-js` dependency to 1.14.7. Before remediation,
  npm reported 20 affected package entries, including four high entries from
  the old Firebase/Firestore gRPC dependency chain. After remediation the full
  audit reports **0 critical, 0 high, 16 moderate**; the production-only audit
  reports **zero advisories**. The four high entries represented one dependency
  chain rather than four independent application vulnerabilities. Firestore's
  Node transport is not imported by this browser app, but the dependency is
  patched regardless. The override preserves the current Firebase SDK and its
  hybrid/on-device APIs instead of applying npm's suggested major downgrades.
- Added production CSP, clickjacking protection, MIME sniffing protection,
  HTTPS policy, referrer policy and disabled unused device permissions. Scripts
  allow the app and Google's documented reCAPTCHA sources without inline script
  execution or eval. React style attributes/static page styles require inline
  styles; this policy does not allow arbitrary network destinations.
- Moved pre-paint appearance logic to a packaged external script. Configured
  Zod's interpreter before app imports to avoid eval probes/runtime compilation.
  Appearance and the privacy page are included in the PWA cache.
- Added a Vercel build preflight rejecting incomplete Firebase configuration,
  App Check debug mode and secret-like public environment-variable names. It
  prints variable names, never values. This validates configuration presence;
  it cannot validate credentials, model access or provider enforcement.
- Restricted Vercel CLI uploads to build inputs. `.env.local`, internal notes,
  personal exports, Git metadata and test harnesses are excluded. `dist` is the
  only hosting output; unknown/source/API paths have no SPA fallback.
- Added shared browser cloud and weather throttles with persistent timestamp
  budgets and Web Locks coordination when supported. Image previews have an
  additional smaller budget. Admission errors display safe cooldowns. Existing
  consent, source validation and mutation confirmation remain in place.
- Extended the publication scanner to inspect current work without staging.
  Demo JPEGs must match their reviewed manifest hashes, have a recorded source
  and satisfy size/format checks. This does not establish redistribution rights.

## Remaining findings and release requirements

| Priority | Finding | Required follow-up |
| --- | --- | --- |
| High before public cloud use | Hosted App Check enforcement, allowed production domain, browser-key restrictions and effective AI quotas have not been verified in this review. A local limiter is bypassable. | Complete [Firebase enforcement and quota setup](VERCEL-DEPLOYMENT.md#enforce-cloud-rate-limits-in-firebase), then verify denial of unattested requests and controlled 429 behavior. |
| Moderate | Full audit still has 16 affected tooling package entries: `firebase-tools`, `vite-plugin-pwa` and transitive chains involving `glob`, `minimatch`, `@opentelemetry/core`, `uuid`, `gaxios`, Pub/Sub, archiving and Workbox build dependencies. | Follow upstream compatible releases; review archive/glob/telemetry handling before processing untrusted build inputs. Do not treat development dependencies as harmless or apply untested major overrides. Production dependency audit is clean. |
| Before public distribution | The bundled demo includes retailer photographs. Source attribution alone does not establish redistribution permission. | Confirm permission or replace the affected images with suitably licensed originals. |
| Before public release | `/privacy.html` remains a draft without operator/contact details. | Supply the operator/contact and confirm hosting/provider disclosures. Vercel will receive ordinary hosting connection information. |
| Limitation | No authenticated accounts, server-enforced per-image/hourly quotas or total-spend cap. | Firebase per-user/project quotas protect the current architecture. Add an authenticated shared backend if stronger account/model-specific limits are needed. |
| Unverified | Actual Vercel deployment, production reCAPTCHA/cloud flow, provider quota rejection, physical-device PWA behavior and fresh live local inference under these headers. | Run hosted acceptance steps with synthetic data. Cloud-photo tests still require action-specific consent. |

`npm audit` counts affected dependency entries, including parents of a vulnerable
package. Its total is not a count of independently exploitable app defects. The
remaining moderate advisories include glob cancellation/resource exhaustion,
minimatch amplification, OpenTelemetry baggage allocation and UUID buffer-bound
handling. Avoid exposing local development/preview servers to the internet.

## Verification

- `npm test`: 972 Vitest tests and 2 deployment/security tests passed. Includes
  rolling minute/hour budgets, reload persistence, blocked/malformed storage,
  independent weather budget, atomic image/shared admission, cancellation and
  assertions that exhausted photo/text/image/weather clients make no send.
- `npm run build` and `npm run build:vercel` with production debug disabled:
  TypeScript and production/PWA builds pass. An existing large-chunk warning
  remains; it is a performance warning, not an audit result.
- `npm run check:sdk` and `npm run check:wardrobe`: SDK imports and storage/AI
  signatures pass; these do not prove live AI behavior.
- `npm run check:security`: current tracked and untracked public candidates
  scanned without staging; no matched private values/restricted paths and demo
  binaries match manifest hashes. Pattern scanning is not an exhaustive secret
  detector or review of every historic Git object.
- `npm run check:security:browser`: production files served locally with Vercel
  headers; Chrome checks startup/CSP, demo import/photos, theme restoration,
  blocked inline scripts/unapproved connections and offline reload/privacy.
  No cloud calls or personal browser profile are used. This emulates the header
  configuration and does not prove live Vercel behavior.
- `.vercelignore` inclusion/exclusion checked for app assets/build script and
  private/local/test paths. An isolated copy of all 129 allowed upload inputs
  also passed `build:vercel` with synthetic configuration and the existing
  installed dependencies. This did not repeat dependency installation or send
  anything to Vercel during that initial check. Subsequent deployment is recorded
  below; no files were committed or pushed.

## Hosted deployment follow-up

On 30 November 2026 the current local version was deployed and promoted to
[wardrobe-ai-cyan.vercel.app](https://wardrobe-ai-cyan.vercel.app). The native
Vercel upload dry run caught different directory-ignore semantics; `.vercelignore`
was corrected and the exact 129-file manifest was verified before upload.
Vercel's clean install, TypeScript/PWA build and production preflight passed.
The remote audit also reported the same 16 moderate tooling advisories.

Public HTTP checks confirm app/assets load, CSP and security headers apply,
source/environment/nonexistent API paths return 404 and the service worker is
not cached indefinitely. Disposable Chrome confirms all demo photos import and
decode, a confirmed edit persists, offline reload restores the wardrobe/photos,
the privacy page works offline and mobile width fits, with no uncaught JS or CSP
errors. No user photos or AI calls were involved. The temporary automation bypass
created by `vercel curl` for staging checks was revoked after verification;
deployment protection remains enabled.

These hosted checks supersede only the earlier unverified hosting/routing/PWA
items. Firebase App Check/domain configuration, provider quotas, fresh real
inference, image rights and the privacy draft still need their stated follow-up.

Raw audit, scan/build/test logs and local browser evidence are under ignored
`.local/`. They are not publication artifacts. Re-run the live registry audit
before release; dependency advisories and provider settings can change.

## Sources

- [gRPC certificate authorization advisory](https://github.com/advisories/GHSA-m9gg-hp2v-232j)
- [gRPC error disclosure advisory](https://github.com/advisories/GHSA-f596-whhp-79r4)
- [Firebase production checklist](https://firebase.google.com/docs/ai-logic/production-checklist)
- [Firebase AI Logic quotas](https://firebase.google.com/docs/ai-logic/quotas)
- [reCAPTCHA content policy requirements](https://docs.cloud.google.com/recaptcha/docs/faq)
