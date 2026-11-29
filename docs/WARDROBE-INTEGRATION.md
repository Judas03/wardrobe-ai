# Application architecture

`src/main.tsx` mounts `App`, which opens the IndexedDB repository and injects chat, outfit, photo and weather services into `AssistantWorkspace`. See [the shared contract](CONTRACT-V1.md) for data and transaction invariants.

## Local data

Garments, normalized photo Blobs, wear records and ratings live in IndexedDB. Versioned UI settings in localStorage contain the default town and appearance. Data is scoped to a browser profile and origin. There is no account, cross-device sync or automatic upload.

Photo selection decodes and re-encodes images locally. Thumbnails use object URLs that are revoked when obsolete. Repository handles and asynchronous reads support React StrictMode cleanup. Sequence guards prevent older reads from replacing newer state.

## Services

- `src/ai/chatAgent.ts`: bounded on-device intent planning, strict action schemas and verified SDK source. Explicit wear/finish phrases constrain routing; writes still require approval.
- `src/ai/outfitRecommendations.ts`: available clothing and bounded wear/feedback context, complete-outfit validation and snapshot revision rechecks.
- `src/ai/fashionKnowledge.ts`: relevant [sourced styling notes](FASHION-KNOWLEDGE.md) for recommendation prompts.
- `src/ai/photoTagging.ts`: optional cloud analysis with explicit consent, App Check, strict parsing and safe errors.
- `src/weather/weather.ts`: attributed town-level Open-Meteo forecasts without device location.

## Mutations and cancellation

Availability, rename and removal actions bind the original garment revision and require confirmation. Wear confirmation and finishing use atomic multi-piece transactions. Finishing requires a choice for every item; ratings require an explicit save. Suggestions alone do not change clothing status.

Model work uses abort signals and operation epochs. Cancelled or replaced work cannot restore discarded proposals or confirmations. Native computation may finish after cancellation, but its result is ignored. A database commit underway cannot be cancelled or submitted twice.

## Verification

```sh
npm run check:wardrobe
npm run typecheck
npm test
npm run build
```

Browser checks use disposable profiles and synthetic clothes. See [chat](CHAT-EXPERIENCE.md), [photo analysis](PHOTO-ANALYSIS.md), [outfit recommendations](OUTFIT-RECOMMENDATIONS.md) and [offline support](OFFLINE-SUPPORT.md) for feature-specific checks and limits.
