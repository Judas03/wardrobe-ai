# Wardrobe backup and recovery

In Settings, choose **Download wardrobe backup** and keep the downloaded `my-wardrobe.json` file privately. It includes clothing photos and reviewed details, availability, wear history and ratings, saved styling preferences, the complete saved personalization profile (nickname, gender, height, weight, selected skin tone, favorite colors/styles and every influence slider), default town and appearance. Unsaved form edits are not included.

If browser data is lost, open the app, dismiss the quick guide if necessary, and choose **Settings → Restore wardrobe backup**. Select the JSON file, review the date, counts and personalization/settings availability, then choose **Restore this backup**. Recovery is local and does not send photos to AI. Restored profiles and clothes are available immediately and persist after reload. Active wear records and ratings retain their original relationships.

Restore requires an empty wardrobe and wear history. A populated wardrobe is kept unchanged; a fresh browser profile lets you recover a backup separately. The app never automatically erases current clothes to restore an old file. Restore replaces any saved profile in the empty target and starts a new chat. Selecting a file or cancelling the review changes no saved data.

Older version-1 downloads still work. They restore only what they actually contain: files without a profile cannot recover one, and files without town/appearance leave those current settings unchanged. Download a new backup to include saved town/appearance. Data added after a backup was downloaded cannot be recovered from that older file.

Chat messages, personal try-on photos, generated previews, cached AI models, approval state and pending changes are excluded. Use **Save preview** separately for a generated preview you want to keep. Restoring a backup never grants approval for photo analysis or preview generation.

Files must be original supported Wardrobe JSON, no larger than 256 MiB. Invalid records, broken relationships, unsupported versions or unreadable photos are rejected before writing. A storage quota/transaction failure rolls back the wardrobe and profile together. Town/appearance use separate browser settings storage; if that write fails, recovery reports it and applies those settings for the current visit. Keep the original backup in that case.

Verification uses synthetic fixtures: `npm test` covers full profile/photo/history round trips, older downloads, corruption, duplicate/racing restores and transaction/quota rollback. With the local preview running, `npm run check:backup:browser` exercises the actual download, review/cancel, erase/recover, photo decoding, reload, invalid input and old-format recovery in disposable headless Chrome, with external requests blocked.
