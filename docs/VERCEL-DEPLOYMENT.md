# Vercel deployment

This checkout is prepared for a static Vite deployment. No Vercel API function,
database, authentication service or server secret is needed by the current app.
Hosting readiness does not establish production Firebase configuration.

## Current deployment

Deployed on 30 November 2026 to the FusionLab team's `wardrobe-ai` project:
[public app](https://wardrobe-ai-cyan.vercel.app) and
[Vercel project](https://vercel.com/fusion-lab1/wardrobe-ai).
The deployment uses Node 24.x, the production preflight/build and eight public
Firebase build settings. Debug mode and paid personal previews are disabled in
production. Local development values were retained; the CLI added an ignored
development OIDC token during linking.

This deployment includes the current uncommitted local changes. Nothing was
committed or pushed, and Git auto-deployment is not connected. The native CLI
upload manifest was checked: 130 approved build inputs, no environment files,
internal folders or test harnesses. Directory allowlist exceptions omit trailing
slashes so the native Vercel CLI includes their contents.

Hosted HTTP checks and disposable Chrome verified public access, CSP/security
headers, private-path 404s, all 29 demo photos, a confirmed status edit surviving
reload, offline wardrobe/photo restoration and a 390px layout. No cloud AI calls
were made. Firebase production-domain registration, effective App Check/quotas,
cloud inference and fresh local-model inference remain unverified.

Cloud fallback diagnostic on 30 November: the deployed bundle uses
`https://content-firebaseappcheck.googleapis.com` for App Check, while the
deployed `connect-src` policy only allowed `firebaseappcheck.googleapis.com`.
The corrected `vercel.json` allows the SDK’s exact additional hostname. The
dependency-based security test checks the installed SDK endpoint, and
`node scripts/check-app-check-csp-browser.mjs` reproduces the old policy block
and verifies the correction using an intercepted synthetic request.

The fix and safe cloud diagnostics were deployed with explicit owner approval
on 30 November 2026 at 22:43 Bangkok time. Production deployment
`dpl_Dcw6EF59dS7Nq4Et17qUrKrRUAtK` is READY and serves the existing public app.
Live HTTP checks confirm the exact App Check hostname is allowed and the new
diagnostics are bundled. A disposable hosted Chrome check passed demo import,
confirmed edit/reload, offline restoration, privacy-page access and mobile layout
without uncaught JS or CSP errors. No cloud generation or personal photos were
sent. Provider registration, quotas and live cloud inference remain unverified.
Close all existing app tabs and reopen the public URL to accept the PWA update.

The Vercel CLI is installed globally and authenticated. The global Vercel plugin
is installed. Codex's shared MCP entry points to `https://mcp.vercel.com`, and its
browser OAuth login succeeded. This existing chat cannot load the newly added
server's tools; after restarting Codex or starting a new session, verify
`search_vercel_documentation` and authenticated `list_teams` as required by
[Vercel's setup guide](https://vercel.com/get-started.md). The other MCP entries
were preserved. Tool-level MCP verification is still pending.

## Deploy this version

1. Review and commit the intended current files before deploying through Git.
   A Git import builds the pushed commit, not uncommitted local work. Keep
   `.env.local`, `.local/`, personal photos and internal notes private.
2. In Vercel, import the repository and choose the branch containing that version.
   Use the repository root, framework **Vite**, Node **24.x**, install **npm ci**,
   build **npm run build:vercel**, output **dist**. `vercel.json` supplies these
   build settings; do not override the build command with `vite build`.
3. In Project Settings → Environment Variables, set the six required values from
   your own Firebase web app configuration. See `.env.example`:

   ```text
   VITE_FIREBASE_API_KEY
   VITE_FIREBASE_AUTH_DOMAIN
   VITE_FIREBASE_PROJECT_ID
   VITE_FIREBASE_APP_ID
   VITE_FIREBASE_APPCHECK_SITE_KEY
   VITE_FIREBASE_TEXT_MODEL
   ```

   Set `VITE_FIREBASE_APPCHECK_DEBUG=false` and
   `VITE_FIREBASE_TRY_ON_ENABLED=false`. Keep personal generation disabled unless
   you separately authorize its paid use and verify its model and quota. Every
   `VITE_` value is included in public browser code. Never enter service account
   credentials, Gemini server keys, OpenAI keys or App Check debug tokens here.
   Use separate Firebase projects/configuration for preview and production when
   available. Changes to these build-time variables require a new deployment.
4. Use a stable project domain or custom domain for production. Register that
   exact hostname on the reCAPTCHA Enterprise web key used by Firebase App Check.
   Keep domain verification enabled; avoid allowing all `vercel.app` sites just
   to accommodate temporary preview URLs. Preview deployments need their own
   registered hostname/configuration, or should be used for local features only.
5. Complete the Firebase enforcement steps below before making cloud features
   publicly available, then deploy and perform the hosted acceptance checks.

For a CLI deployment of uncommitted local work, `.vercelignore` allows only the
build inputs. Configure the Vercel project environment first. Do not use
`vercel --prebuilt` on a `dist` directory made with private development settings.
The app uses `/` and static pages; there is no catch-all rewrite. Unknown paths,
source paths and nonexistent API endpoints should return 404.

## Enforce cloud rate limits in Firebase

All cloud generation goes directly from the browser to Firebase AI Logic. A
Vercel Firewall rule on this website cannot limit those Google requests.
Browser throttles below improve ordinary usage, but are bypassable and are not
the abuse-protection boundary.

1. Firebase Console → App Check: verify the web app uses the intended reCAPTCHA
   Enterprise key and **enforce App Check for Firebase AI Logic**. Merely
   initializing App Check in JavaScript does not verify hosted enforcement.
   Do not register a production browser as a debug client or disable enforcement
   to resolve a domain failure. Keep existing local development tokens private.
2. Google Cloud Console → APIs & Services → Firebase AI Logic API
   (`firebasevertexai.googleapis.com`) → Manage → Quotas & System Limits.
   Filter for **Generate content requests** and the applicable region dimension.
   Edit the per-user-per-minute quota to **6 RPM** as an initial small-demo limit.
   Verify the saved effective limit in the region actually receiving requests;
   Firebase documents that the `(default)` quota row is not applicable. This is
   shared across models/apps in the Firebase project and may affect another app
   using the same project. Review that impact before changing a shared project.
3. Inspect the Gemini provider's project/model RPM, RPD and token quotas as well.
   Set a small total project allowance that fits your expected demo traffic and
   budget; a per-user limit alone does not cap aggregate traffic or total spend.
   Configure usage/billing alerts if billing is enabled. Alerts are notifications,
   not spending caps. No billing or quota changes were made by this repository.
4. Google Cloud Console → Credentials → the Firebase browser API key: restrict
   websites to the exact approved hosting origins, and restrict APIs to those
   required by this app, including Firebase AI Logic. Follow Firebase's current
   production checklist; do not add a server Gemini credential to the browser.
   The site's `strict-origin-when-cross-origin` referrer policy supplies the
   origin for website-key restrictions without sending full cross-origin paths.
   Weather requests separately suppress referrers.
5. Verify an unattested request is rejected and, in a controlled project with
   synthetic data, that exceeding the configured provider limit returns 429.
   These are hosted checks; mocked tests cannot prove enforcement. Cloud photos
   still need fresh approval for every analysis/retry, including security tests.

The app's courtesy budgets are rolling windows shared across cloud photo tagging,
approved text fallback and personal previews:

| Request | Per minute | Per hour |
| --- | ---: | ---: |
| All cloud generation combined | 6 | 60 |
| Personal image previews (also count above) | 2 | 10 |
| Weather/geocoding combined | 30 | 300 |

The browser stores only attempt timestamps. Reloads preserve the budget when
localStorage works; Web Locks serialize updates across supported tabs. If storage
is blocked, limits fall back to that tab's memory. Missing Web Locks can permit
cross-tab races. Clearing storage, another browser or modified code bypasses
these limits. Failed/cancelled attempts after admission still consume a slot;
blocked attempts never call the model. There are no queued retries or scheduled
sends. Local inference and local wardrobe editing are not throttled.

The image-specific hourly/minute caps are currently client controls. Firebase's
per-user gateway quota covers generation across models. Enforcing separate
image/hourly/account limits would require an authenticated backend with a shared
limiter; this static deployment does not supply one.

## Verify the deployed app

Run `npm test`, `npm run check:security`, `npm run build:vercel` with production
configuration, and `npm run check:security:browser` locally. The browser check
serves `dist` with the repository headers and uses an isolated Chrome profile,
synthetic probes and no AI calls. It does not verify Vercel's live routing.

After deployment, check in supported desktop Chrome:

- `/`, `/privacy.html`, `/manifest.webmanifest`, `/sw.js` and a demo image load.
  Missing JS, `/.env.local`, `/src/main.tsx`, `/tests/` and `/api/unknown` return
  404. Response headers include CSP, nosniff and frame protections. Hashed assets
  have immutable caching; the service worker must revalidate rather than remain
  cached for a year. Deployment logs/source visibility remains private.
- No startup CSP violations. Add a synthetic manual piece, reload, and verify
  the same record/photo. Go offline and reload; appearance, manual wardrobe
  editing and the privacy page should remain available after the first install.
- Local inference still reports `on_device`. Cloud attestation works on the
  registered production domain. Test cloud analysis only after reviewing and
  approving a synthetic photo. Confirm rate errors are safe and do not retry.
- Close all app tabs and reopen to accept a PWA update. Older open/offline tabs
  may keep their previous app version until then.

The Vercel origin has separate browser storage from localhost and preview URLs.
Use Download wardrobe backup and Restore wardrobe backup to transfer your local
wardrobe intentionally. Hosting the app does not upload its IndexedDB records.

Before public release, finalize the draft privacy page with the operator/contact
and hosting practices, and review rights for the bundled retailer demo photos.
Recorded source attribution is not evidence of permission to redistribute.
See [security findings](SECURITY-REVIEW.md) for remaining audit items.

## References

- [Vercel Vite hosting](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel configuration](https://vercel.com/docs/project-configuration)
- [Vercel supported Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
- [Firebase AI Logic quotas](https://firebase.google.com/docs/ai-logic/quotas)
- [Firebase AI Logic App Check](https://firebase.google.com/docs/ai-logic/app-check)
- [Firebase production checklist](https://firebase.google.com/docs/ai-logic/production-checklist)
- [reCAPTCHA CSP requirements](https://docs.cloud.google.com/recaptcha/docs/faq)
