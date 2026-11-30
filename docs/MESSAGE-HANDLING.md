# Message handling and outfit fallback

The app tries local chat understanding and local outfit selection first. Clear outfit requests, including “can u suggest me from what's avaliable in my wardrobe?”, cannot become wardrobe navigation or free-text invented outfits. Explicit open/list requests still open Wardrobe. Local uncertainty, invalid structured output, unverified source, timeout or unavailable preparation can offer cloud help. A useful clarification question is still allowed when the actual request is ambiguous.

The app retains the owner's explicit occasion and constraints rather than letting extracted model preferences replace a first date with a workout. An available-only follow-up continues the latest outfit request, including an unanswered request or one whose earlier reply had no structured cards. New rainy errands release an earlier winter context. “Running errands” is everyday activity; actual running remains exercise. Explicit temperatures, including 5°C and 5c, win over a saved-town forecast and survive follow-ups/reload.

Selections use ready-to-wear records only. Suitable unavailable pieces are reported, alternatives can be chosen, and an unavailable exact required piece produces a clear limitation. Missing optional rain protection can yield clothing-only suggestions with an explicit gap notice. Missing essential clothing or activity-appropriate footwear stops suggestions. Cold outings at 10°C or lower require saved insulation evidence in the selected outerwear; an uninsulated blazer or rain shell is insufficient. An unspecified winter outing also requires insulation evidence. These are conservative product rules, not verified thermal or waterproof ratings.

Outfit explanations use app-authored compositions and context notes. They cannot rename selected shorts into trousers, add glasses/scarves that were never selected, or claim waterproof boots from ordinary boots. Actual fit, warmth, traction and sport-specific protection are not established by these rules.

## Reviewed cloud help

`cloudFallback.ts` creates separate `ONLY_IN_CLOUD` clients. It never silently changes a local client into a hybrid mode. If local inference fails, the UI offers **Use cloud for this request** and **Keep it local**, with the exact request, model and settings available for review. The approval expires after one minute, applies to one exact call, and is neither reused nor restored after reload. Approval is an explicit one-call override of local-only operation; the saved preference is unchanged. A later cloud selection call requires its own review.

No Firebase/App Check initialization, token acquisition or generation happens in this adapter before approval. Missing configuration, offline state, failed attestation, declined approval, cancellation or invalid cloud output cannot produce a made-up fallback. The app says it cannot handle the request reliably for now. Deterministic wardrobe gaps are not escalated to cloud: a cloud model cannot make unavailable clothing available.

Cloud failures now retain application-authored diagnostics through preparation, planning and outfit selection. The chat distinguishes missing build configuration, declined/expired approval, offline state, App Check, provider permissions/quota/model/request-schema failures and rejected output. Raw SDK errors, tokens and response bodies are not displayed or retained. A failed cloud preparation replaces the earlier local failure rather than losing the cloud cause. An existing named Firebase app can recover its App Check service after module reload or an earlier initialization failure; this still requires fresh approval before initialization or sending.

The payload can contain current text, bounded recent conversation, pending/last-outfit context, requested town/forecast and at most 24 garment IDs, revisions, labels and tags. The local planner uses at most seven earlier turns, each bounded to 1,000 characters; cloud planning uses one structured extraction call, with the same target/source validation. Outfit prompts retain the existing bounded shortlist and clothing knowledge. Photos, the saved personalization profile, ratings and structured wear history are excluded from cloud prompts. Personal information typed into included chat remains part of that disclosed text. Standard Firebase app identification and App Check accompany the approved call. No provider settings or billing configuration are changed. Requests may use existing cloud quota.

Cloud results must report the verified `in_cloud` SDK source and pass the same schema, ownership, revision, availability and suitability checks. They do not bypass wardrobe change confirmations. Cloud outfit cards can restore locally; pending approvals and calls cannot.

## Copyable test conversations

Start a new chat for each independent occasion. Use follow-up rows in the same chat.

| Situation | Message to send | What to check |
| --- | --- | --- |
| First date | “Suggest an outfit for a first date at a café. Skip weather.” | Suitable social clothing; no hiking shorts, sports kit or flip-flops |
| Team dinner | “What should I wear for a team dinner at a restaurant?” | Appropriate dinner clothes; raw occasion retained |
| Workout | “Help me choose an outfit for working out at the gym.” | Athletic bottoms and suitable training footwear; no chinos or loafers |
| Running | “Suggest an outfit for a 5km run.” | Actual running context and running shoes |
| Rainy errands | “It’s raining today. Suggest an outfit for running errands.” | Everyday clothing, rain layer if available; no exercise interpretation |
| Screenshot follow-up | “can u suggest me from what's avaliable in my wardrobe?” | Continues rainy errands in chat using owned pieces |
| Availability follow-up | “just use what's available” | Continues the latest outfit, including after an unanswered request |
| Cold walk | “I’m going out in winter, and it’s 5°C. What should I wear?” then “just for walking” | Keeps 5°C; insulated outerwear and full-length bottoms; saved Bangkok forecast does not replace it |
| Cold adjustment | “Same but without the jacket” | Keeps cold conditions; reports inability rather than pretending a coatless outfit is adequate |
| Summer | “What should I wear on a hot summer day?” | No winter sweater or unrelated heavy layer |
| Beach | “Suggest a casual beach outfit for 30°C.” | Appropriate beachwear; no claim of a complete swimming kit |
| Hiking | “What should I wear for a day hike?” | Outdoor clothing and hiking/trail footwear |
| Autumn | “Suggest an outfit for a walk at 12°C.” | Suitable layer and full-length bottoms |
| Formal gap | “I’m attending a black-tie gala. Choose from my wardrobe.” | Demo wardrobe gap reported; no casual outfit labelled black tie |
| Unavailable shoes | Mark suitable shoes in laundry, then repeat date/workout/hike | Available suitable alternative or clear limitation; no laundry pieces |
| Empty/limited wardrobe | Make all bottoms unavailable, then ask for an outfit | Clear essential gap; no fabricated pieces or forced cloud call |
| Navigation | “Open my wardrobe” | Opens Wardrobe intentionally |
| Status vs styling | “Use the available pants” / “My pants are clean now” | Styling vs explicit reviewed status change stay distinct |
| Model failure | Controlled invalid local output, then decline cloud | No upload; explicit cannot-handle message |
| Cloud failure | Approve controlled cloud request, return invalid target/source | No invented action, mutation or outfit |

No finite suite can establish understanding of every possible message. Controlled tests establish routing, constraints, state handling, consent and failure behavior; fresh live model checks remain a separate acceptance gate.

## Verification

On 30 November 2026: 962 unit tests passed together with the production build. The isolated browser checks cover the exact screenshot continuation, local and cloud failures, decline/approval/cancellation, cloud selection validation, contradictory extracted occasions, stale/missing clothing, saved cards, explicit winter temperature, selected-piece continuity and narrow mobile layouts. Synthetic transports do not establish real-model quality or provider availability.

A fresh owned-profile local readiness check still reported `downloading`; live local inference was not available. Cloud adapter tests use mocked Firebase/App Check, and the browser fallback uses synthetic cloud responses without external requests. A live cloud fallback has not been verified against project attestation, quota or provider responses.

Run `npm test`, `npm run build`, and with the development preview running:

- `node scripts/check-message-resilience-browser.mjs`
- `node scripts/check-winter-followup-browser.mjs`
- `node scripts/check-focused-outfit-browser.mjs`
- `node scripts/check-outfit-suitability-browser.mjs`
- `node scripts/check-chat-browser.mjs`

The browser scripts use disposable synthetic Chrome profiles and local test databases, not the user's wardrobe or browser profile.

The implementation follows the SDK's [structured output configuration for Web](https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output), with separate local/cloud clients so approval remains an application boundary.
