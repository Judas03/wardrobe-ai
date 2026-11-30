# Wardrobe AI shared contract v1.0.0

Contract version 1.0.0 defines shared data structures, repository behavior and component interfaces. Persisted records use schemaVersion: 1 independently of the source contract version. The cloud photo-tagging adapter and IndexedDB repository implement the existing interfaces under src/ai/ and src/storage/. The first on-device outfit suggestion service uses the existing request/output/proposal schemas and validators; see [outfit recommendations](OUTFIT-RECOMMENDATIONS.md). The optional profile extension to the source contract is documented below.

## Authoritative exports

Import shared types, limits, Zod schemas and pure validators from src/domain/index.ts. types.ts defines method arguments, success values and error unions; schemas.ts supplies runtime validation; limits.ts contains shared caps.

| File | Export | Contract |
| --- | --- | --- |
| src/storage/index.ts | createWardrobeRepository | CreateWardrobeRepository |
| src/features/wardrobe/WardrobeScreen.tsx | named WardrobeScreen | React component accepting WardrobeScreenProps |
| src/features/wardrobe/preparePhoto.ts | preparePhoto | PreparePhoto |

createWardrobeRepository() opens Dexie and resolves a typed Result with repository and close(), or an error. Default database: wardrobe-ai-v1; tests use isolated database names. Storage has no Firebase calls. WardrobeScreen receives an injected PhotoTaggingService. onWardrobeChanged() fires after a committed mutation, never after a failed save. Before inference or confirmation, reread the repository; cached component state is not authoritative across tabs.

## Data and input rules

Personalization adds optional `UserPreferences.personalProfile` and an optional matching `savePreferences` input, validated by `personalProfileSchema`. Existing records and callers remain compatible; omitting the field on update preserves it, while saving an empty profile clears its values. `OutfitInferenceSnapshot.personalization` contains only active weighted styling context and excludes nickname. This is an additive source-contract extension; persisted `schemaVersion: 1` and IndexedDB indexes are unchanged. See [personalization](PERSONALIZATION.md).

The chat/weather follow-up adds optional `PhotoTaggingResult.suggestedLabel` (reviewed name, at most 80 characters) and optional `OutfitRequest.weather` (validated, attributed town forecast with date/timezone/retrieval time). Existing repository methods and IndexedDB schema remain unchanged. The shared request schema validates the new forecast envelope; `temperatureC` remains user-entered. See [chat details](CHAT-EXPERIENCE.md).

- Code generates UUIDs with `crypto.randomUUID()` and UTC timestamps with `new Date().toISOString()`. Revisions start at 1. Callers provide expected revisions for edits; the model never supplies revisions, IDs for new records, or timestamps.
- All repository methods resolve `Result`; catch expected IndexedDB/quota/transaction failures and return `QUOTA_EXCEEDED`, `STORAGE_UNAVAILABLE` or `TRANSACTION_FAILED`. Never return raw exceptions, Blob data, model responses or private text in diagnostics. Returning success before a transaction commits violates the contract. Failed input validation is `INVALID_INPUT`.
- Runtime-validate inputs before writing. Use strict schemas and preserve their trimmed values. Unknown category is `OTHER`, unknown colors may be `[]`, unknown pattern is `null`; styles/occasion hints may be empty. Do not save hidden fabric/brand/fit/body fields.
- A normalized photo is a JPEG/PNG Blob, nonempty, at most 2 MiB and 1600 pixels on either edge. Original JPEG/PNG/WebP uploads are at most 20 MiB. Reject other formats with a useful manual/re-export instruction. `preparePhoto` decodes, applies orientation, resizes without upscaling, re-encodes without original EXIF, and returns a PhotoInput. Schema checks inspect the envelope, not decodability or stripped metadata; browser/image tests must verify those separately. Revoke preview object URLs on replacement/unmount/deletion.
- Every garment owns one unique photo record. Save photo + owner-approved garment in one transaction. Initial availability is explicitly chosen from AVAILABLE/LAUNDRY/UNAVAILABLE (UI may default visibly to AVAILABLE). No save or cloud analysis occurs just because a file was selected.
- `listGarments` sorts by createdAt ascending, then ID ascending; optional availability filter uses exact enum equality. `listWearHistory` sorts by startedAt descending, then ID ascending. Returned values are detached snapshots; mutating them cannot mutate persisted records.
- `updateGarment` replaces label/tags after review, sets reviewedAt/updatedAt, and increments revision. It does not replace the photo or alter availability. Existing wear snapshots do not change when tags are edited, including edits while WEARING.
- `setAvailability` checks expected revision and refuses to enter or leave WEARING (`ACTIVE_WEAR` for a currently worn garment). An unchanged manual status is a no-op after revision validation. Each actual change increments revision and updatedAt.
- Preference defaults in the UI are local-only and empty style text. `getPreferences` returns null until saved; save creates revision 1 only with expectedRevision null, then uses optimistic revisions. A saved cloud-permitted preference never authorizes a particular upload.

## Outfit and wear invariants

Before inference, read confirmed AVAILABLE records and bound the selected payload to at most 24 garments, 8 recent wear entries and 8 ratings. Exclude Blobs, photo IDs and raw comments from outfit inference by default. User-edited preference text is at most 600 characters. Explain when only a subset is considered; a subset cannot prove the entire wardrobe lacks an item. These are payload bounds, not a guarantee of any model's token capacity.

Parse `OutfitModelOutput`: 1–3 outfits, each with 1–8 existing garment IDs and a short reason, or one useful clarification. Bind each returned ID to its revision in the original request snapshot. Never attach fresh revisions to an old model result. Reject missing/duplicate IDs, then validate proposals against current storage. Do not repair invalid output by inventing clothes or switching to simulated results. A valid basic outfit requires TOP + BOTTOM or ONE_PIECE; shoes, layers and accessories are optional. All garment IDs must belong to the original supplied subset.

The production model wire protocol selects short request-local references in category-specific slots. Its decoder resolves those references to original snapshot IDs before validating the shared `OutfitModelOutput`/proposal. It requires top+bottom or onePiece and requires exactly one supplied shoes selection when an available pair exists; layer and accessory selections remain optional. This prevents an incomplete or repeated base selection by grammar rather than repairing one afterward. `OutfitRequest.time` optionally carries user-requested local HH:mm; hourly provider weather adds `weather.localTime` and `weather.temperatureC`. Stored garment/transaction contracts are unchanged.

`OutfitRequest.requiredGarmentIds` optionally binds an owner's styling request to exact saved pieces. The application carries these IDs through clarification, location/weather, retry and saved proposals. Candidate selection reserves these pieces and excludes substitutes in their category; the selection grammar and final validation require every suggested outfit to include them. Missing, unavailable or incompatible required pieces stop selection with an explanation. The text model sees request-local references rather than choosing the required IDs. This optional request field does not change repository methods or the IndexedDB schema.

Use `readInferenceSource(response.inferenceSource)` and SDK constants. Missing/unrecognized source is unverified, not local. Synthetic fixtures in source tests are not evidence of AI. `LOCAL_ONLY` uses ONLY_ON_DEVICE with no unapproved cloud fallback. The explicit **Use cloud for this request** action approves only the exact reviewed text payload as a one-call override; it does not change the saved preference or authorize another call. Cloud-permitted actions still require payload consent before any PREFER_ON_DEVICE/ONLY_IN_CLOUD call. Preparation requires a user gesture. Firebase/App Check/model configuration is separate from storage.

`confirmWear` is the sole entry into WEARING. Inside one write transaction spanning garments and wears, call `validateOutfitProposal` on records read in that transaction, verify no conflicting active wear owns an item, generate a wear ID/start time, snapshot the selected pre-wear revisions/labels/tags, set every selected garment to WEARING and increment its revision, and insert the active wear. No partial writes are allowed. Selection alone writes nothing. Duplicate or racing confirmations must not both succeed. No asynchronous model call/image processing/network request belongs inside this transaction.

Validation error precedence is malformed shape, duplicate IDs, then each item in supplied order: missing ID, stale revision, unavailable status; finally incomplete outfit. This makes error behavior reproducible. A stale proposal is never silently refreshed. Repeated proposals after finishing still carry stale garment revisions and must fail.

`finishWear` takes the active wear ID, its expected revision, and exactly one explicit AVAILABLE/LAUNDRY choice for each item. Call `validateFinishWear` and check active-wear ownership inside one transaction. All selected items must still be WEARING. Set finishedAt, persist choices, increment wear revision, update all garment statuses/revisions/updatedAt together. A missing choice, extra choice, duplicated ID or failed transaction leaves everything unchanged. Never infer cleanliness. Unknown wear => NOT_FOUND; stale revision => STALE_REVISION; finished record => WEAR_ALREADY_FINISHED; inconsistent ownership/state => INVALID_WEAR_STATE.

`saveRating` requires an existing confirmed wear, active or finished. Upsert one rating per wear; retain its ID/createdAt while updating score/comment/updatedAt. Scores are integers 1–5. Omitted/blank comments become null (replaces previous comment). Ratings do not change availability or train a model. Future inference builds preference context from local history/ratings and explicit user preferences.

## Deletion and export

`deleteGarment` requires the current revision and refuses active-wear deletion (ACTIVE_WEAR). In one transaction, remove garment + its photo and redact matching historical WearItem snapshots to `{ garmentId, revision, deleted: true }`. History retains event times, record IDs and ratings; the UI shows 'Deleted garment'. Independently entered rating comments remain until edited or delete-all. Never copy photos into historical records, caches or logs.

`exportLocalData(uiSettings?)` returns an application/json Blob matching `LocalDataExportV1`: schemaVersion, exportedAt, garments, photos, wearHistory, preferences, and optional validated uiSettings (saved town/appearance). Each photo contains its metadata plus encoding:'base64' and data (standard base64 without a data-URL prefix). Capture a consistent read transaction first, serialize outside the transaction, and initiate a local download only from a user action. IndexedDB stores Blobs. Downloaded files include the complete saved personalization profile and importance weights. Chat, try-on images/results, approvals and pending operations are excluded. Export contains personal data; offer it locally and never upload it automatically.

`importLocalData(unknown)` is an additive recovery method. Validate all record shapes, versions, canonical base64, unique IDs, photo/history/rating references and active-wear ownership before writing. In one transaction spanning all five tables, recheck that garments/photos/wears/ratings are empty, then insert photos/records and replace preferences. Reject a populated target with `RESTORE_REQUIRES_EMPTY`; do not merge, overwrite existing clothing/history or duplicate a restore. Storage failures roll back the whole transaction. The Settings UI locally decodes every photo and verifies dimensions before showing a review; selecting/cancelling writes nothing. Explicit restore invalidates pending session actions and starts a new chat. The optional UI settings are saved separately after the IndexedDB transaction; blocked localStorage is reported without undoing a successful wardrobe recovery. Legacy v1 files without UI settings keep current town/appearance, and missing profiles are not invented. Import/download files are limited to 256 MiB. No network request, model inference or photo consent is replayed. See [backup and recovery](BACKUP-RESTORE.md).

`deleteAllLocalData()` clears all personal DB tables, including photos, preferences, wear records and ratings, in one transaction even during active wear. The integration UI first cancels/invalidates pending actions, disables new writes, waits for existing writes, then deletes and clears previews/object URLs/proposals/history summaries from memory. No later stale AI callback may save data. Success means cleared DB, not guaranteed secure physical erasure or deletion of an export the user already downloaded. Keep wardrobe data out of service-worker caches; cache app assets only.

Local storage is origin/browser-profile scoped and may be evicted. Surface failures and offer export/delete controls. Persistence permission is best effort. A local reload/unit test is not offline restart proof; actual disconnected restart and new on-device inference remain separate acceptance checks.

## Verification

```sh
npm run typecheck
npm test
```

The current synthetic validator tests do not require Firebase credentials. Storage can integrate the reusable conformance suite:

```ts
import 'fake-indexeddb/auto';
import { defineRepositoryContractTests } from '../contracts/repository-suite.js';
import { createWardrobeRepository } from '../../src/storage/index.js';
defineRepositoryContractTests(createWardrobeRepository);
```

The suite specifies reopen/Blob persistence, reviewed-only saves, invalid/stale/unavailable selections, racing confirmations, explicit completion, ratings, deletion/redaction and export/delete-all. It now passes against the IndexedDB repository with fake-indexeddb, including implementation-specific rollback fault injection. Separate browser regressions cover actual image decoding, persistence and disconnected production-app restart; see [offline support](OFFLINE-SUPPORT.md). These checks do not establish live outfit inference.
