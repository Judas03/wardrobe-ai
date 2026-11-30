# Wardrobe AI

A local-first wardrobe assistant for the Firebase #BuildHybridAI 2026 hackathon.

Chat about what to wear, add a clothing photo, or ask to move a piece into the laundry. The assistant suggests clothing names and shows a small confirmation before saving or changing your wardrobe. The interface uses soft colors, a visual wardrobe and a single chat composer; technical details live in Settings.

Photo analysis uses Firebase AI Logic's cloud model only after **Analyze photo**. Chat planning and outfit reasoning try on-device Firebase AI Logic first, with SDK source checks and strict output validation. If local inference fails, optional cloud help requires review and approval for each request. Town weather uses Open-Meteo after the user supplies a place; no device-location permission is requested. Wardrobe photos and records stay in IndexedDB by default.

Live demo: [wardrobe-ai-cyan.vercel.app](https://wardrobe-ai-cyan.vercel.app).
The current local version was deployed on 30 November 2026; Git auto-deployment
is not connected. Cloud-domain registration and provider quota enforcement still
need verification. Local browser storage is separate from localhost.
See [Vercel deployment and Firebase rate-limit setup](docs/VERCEL-DEPLOYMENT.md)
and the [security review and remaining findings](docs/SECURITY-REVIEW.md).

## Run locally

Requires Node 24.x (at least 24.12). On a fresh checkout:

```sh
npm ci
# Copy .env.example to .env.local and fill in your own Firebase configuration.
npm run dev -- --port 5173 --strictPort
```

Open http://127.0.0.1:5173 in supported desktop Chrome. First chat use may download the browser model. Use the **+** button to add a photo, choose **Analyze photo** or **Add without AI**, review the name/details and choose **Save to wardrobe**. No name typing is required for AI suggestions. To get an outfit, have a ready-to-wear top and bottom or a one-piece, then chat naturally—for example, “Dinner with friends tomorrow.” The assistant can ask which town and check a forecast, or you can ask to skip weather.

Use the **hanger button** beside the message field, or type `@`, to select a saved clothing photo by name, category or color. Then ask, for example, `Put @"Black trousers" in the laundry` or `Rename @"Blue shirt" to Weekend shirt`. The picker binds the exact piece; changes still need confirmation. Short answers such as “just use what's available” continue an open outfit question, including common spelling mistakes.

The starting screen keeps two main actions: **Dress me for today** and **Add a new piece**, with **How it works** for guidance. The compact composer uses **+** for a photo and the hanger to choose saved clothes. The town button opens weather settings without AI. Wardrobe filters scroll with the clothes instead of covering image rows. When reading older messages, **Jump to latest** returns to the newest reply. On-device outfit chat requires supported desktop Chrome; phone layout support does not enable mobile on-device inference.


Choose **Wear this** on a suggestion, or say “I’ll wear the first outfit.” Review and confirm to mark those pieces as wearing. The active outfit stays visible across New chat and reload. Say “I’m done wearing this” or tap **Done wearing**, choose Ready to wear/Needs washing for every piece, then **Finish wearing**. Optional 1–5 feedback is saved locally and supplied as bounded context for future suggestions. **Wardrobe → Recently worn** shows the last six finished outfits and lets you review or update feedback.

The stylist also has a bundled [fashion study guide](docs/FASHION-KNOWLEDGE.md), based on reviewed university/museum design teaching and your outfit ratings. It adds relevant color, pattern, balance and proportion guidance to recommendations without extra forms or live research requests. Your current preferences take priority, and unknown fit/fabric details stay unknown.

Use **Personalization** below Wardrobe in the sidebar (or **Personalize** in mobile navigation) to save an optional nickname, gender, weight (kg), height (cm), closest skin-tone swatch, and up to five favorite colors and styles. **What matters most?** adjusts each styling influence from 0 to 100. Color/style matches influence the shortlist and ordering of suitable alternatives; all six active styling factors enter the local model as weighted context. Empty fields and zero-weight influences are excluded. Nickname personalizes the welcome, while measurements cannot confirm garment fit. Current requests, activity and weather take priority. Profiles stay in IndexedDB, appear in downloaded backups and are removed by Delete everything. See [personalization behavior](docs/PERSONALIZATION.md).

**Backup and recovery:** Settings → **Download wardrobe backup** includes clothes/photos, wear history/ratings, the saved personalization profile and all influence sliders, town and appearance. If your local wardrobe is lost, use **Settings → Restore wardrobe backup**, select the JSON file, review it and choose **Restore this backup**. Recovery requires an empty wardrobe and preserves populated wardrobes. Older backups work with whichever profile/settings they contain. Chat and try-on images are excluded. See [backup contents, limits and recovery](docs/BACKUP-RESTORE.md).

Outfit cards put **Wear this** and **View outfit board** first. The board fits the outfit together, including layers and accessories on mobile. Tap a piece to preview another available item of the same type; **Reset changes** restores the suggestion. Swaps are local, marked **Adjusted by you**, and discarded when the board closes. **Wear this outfit** opens the existing confirmation with exactly the displayed pieces; only confirming changes their status. **Styling guide** opens guidance for the current combination. Manual swaps do not rerun AI suitability checks.

Expand **Styling & virtual try-on** for **Show styling guide** for on-device technique choices with local diagrams beside your actual clothes, and **Preview on me** for an optional cloud image. Personal preview is disabled until the owner authorizes paid use and configures an image model. Selecting/reviewing a personal photo is local; every cloud generation needs explicit approval of the exact prepared photos. Personal photos/results are never saved in the app; an optional Save preview downloads a copy. Generic diagrams and generated previews cannot predict fit. See [setup, limitations and live-test steps](docs/OUTFIT-VISUALIZATION.md).

The Wardrobe tab shows photos and availability, with search, clothing-type and status filters. Filters combine, show matching counts and offer a reset when nothing matches. Click a piece to open its centered details popup; status changes, renaming and removal are reviewed and confirmed inside the popup while keeping your place in the grid. Escape, the close button or clicking the backdrop dismisses it without committing a pending change. Items in an active outfit remain protected until you finish wearing them. Tell the stylist your town once; it becomes the saved default across new chats and reloads. A one-off forecast elsewhere does not replace it. Change or forget it in **Settings → Weather location**. Use **New chat** in the top toolbar to start over immediately; only an unsaved photo asks before discarding. **Settings → Appearance** offers System, Light and Dark, with a quick theme toggle in the desktop toolbar. On mobile, change appearance in Settings. These preferences, clothes and the active chat restore in the same origin/browser profile. Returning to the tab or selecting a file keeps outfit choices stable. New chat clears the conversation; up to 100 recent messages are saved locally, excluding personal try-on photos, generated previews and pending approvals. Old outfit cards remain visible when clothes change, with stale actions disabled. Settings also contains backups, data deletion and storage persistence. Browser data can be evicted, so keep downloaded backups.

Private Firebase configuration belongs in ignored `.env.local`; `.env.example` has placeholders only. Do not share debug tokens. Dependencies are pinned in `package-lock.json`.

New visitors with an empty wardrobe get a short, skippable introduction to saving clothes and asking for outfits. Dismissal is remembered in this browser. **Quick guide** in the sidebar or Settings and **How it works** on the welcome screen replay it. Existing wardrobes open directly. The guide never sends photos or runs AI. Its final action opens the clothing photo picker for a new wardrobe, or opens your existing wardrobe.

## Demo wardrobe

Try 29 real-photo pieces covering spring, summer, autumn, winter, sport, dates, team dinners, beach days and hiking. Each photo shows one complete item without people or visible mannequins. Load the collection from the welcome screen or Wardrobe; existing wardrobes can use **Add demo pieces**. Sources and photo rights are linked in the app. See [the collection, outfit coverage and verification](docs/DEMO-WARDROBE.md).

## Verification

```sh
npm run typecheck
npm test
npm run check:sdk
npm run check:wardrobe
npm run build
npm run check:security
# With production Firebase configuration and App Check debug disabled:
npm run build:vercel
npm run check:security:browser
# After staging the intended public files:
npm run check:public
# With the development server running:
npm run check:chat:browser
npm run check:chat-continuity:browser
npm run check:visualization:browser
npm run check:preferences:browser
npm run check:personalization:browser
npm run check:wardrobe-popup:browser
npm run check:ui:browser
npm run check:experience:browser
node scripts/check-demo-browser.mjs
npm run check:onboarding:browser
npm run check:wear:browser
# Separate production previews, owned by the checks:
npm run check:offline:browser
npm run check:chat:live
npm run check:wear:live
npm run check:styling:live
```

Automated tests cover the storage/domain contracts, transactional rollback, photo adapter, bounded outfit inference, styling techniques/diagrams, personal-preview consent and response validation, chat planner and weather adapter. The controlled chat browser check covers the real UI, image decoder and IndexedDB with controlled model/weather responses, confirmation and stale-result guards, automatic names, restoration and a 390px layout. The preferences check verifies saved towns, one-off destinations, location editing, theme persistence, system appearance changes, new-chat cancellation and 320px/390px layouts. The wear check covers start/finish review, stale and failed writes, duplicate-submit guards, restoration, offline finishing/feedback, rating context and responsive layouts. Generated reports and browser profiles stay under ignored `.local/`.

The production offline check closes Chrome completely, stops the server, reopens the same isolated profile with networking and HTTP cache disabled, verifies the saved dark theme, photos and local editing, adds another piece offline, restarts again and confirms deletion. Only packaged app files enter service-worker caches. Weather and cloud photo analysis need a connection. Fresh local model inference is a separate live check; a saved page or model-ready state alone does not establish it.

The live chat check uses the actual production app, real local models, real Open-Meteo town weather and synthetic manual garments. It separately checks chat-routed outfit suggestions, confirmation before mutations and a new outfit request after disconnected app reload. It never uses the user's Chrome profile or photos. `check:outfits:live` aliases this current live check. The controlled wardrobe/outfit browser commands also check compatibility with the shared storage contract.

See [chat behavior and validation](docs/CHAT-EXPERIENCE.md), [shared contract](docs/CONTRACT-V1.md), [Firebase setup](docs/HACKATHON-SETUP.md), [photo analysis](docs/PHOTO-ANALYSIS.md), [outfit inference](docs/OUTFIT-RECOMMENDATIONS.md) and [offline support](docs/OFFLINE-SUPPORT.md).

Real personal cloud try-on remains unverified; generation is disabled by default. Physical-device/installed-PWA acceptance, broad recommendation quality, fresh live cloud naming and multi-tab update acceptance remain unverified. Real-model chat can occasionally omit a requested outing hour; check the displayed forecast time. Deployment remains separate.

## License

[MIT](LICENSE) for application code. Third-party demo photographs retain the rights and licenses listed in [photo credits](public/demo-wardrobe/credits.html).

If Chrome interrupts a local request or reloads an unfinished conversation, **Continue request** repeats only the unfinished request after a fresh click. It does not replay wardrobe writes or cloud photos automatically. A brief “no” after an outfit preference clarification continues that outfit instead of ending at a forecast.

Message handling, local-to-cloud fallback behavior and copyable test conversations are documented in [message handling](docs/MESSAGE-HANDLING.md).
