# Personal outfit preferences

Choose Personalization below Wardrobe in the sidebar, or Personalize in mobile navigation, to open the dedicated profile dialog. All fields are optional. The form groups About you and Your preferences, with a scrollable body and a persistent Save profile footer. Save profile commits the form; closing the profile dialog discards unsaved edits. Clear profile resets the draft; Save profile then clears saved details. New chat preserves the profile. Delete everything clears it with the other local data.

Nickname is limited to 40 characters and appears in the welcome. Gender accepts a suggested value or up to 40 characters of self-description; Prefer not to say is omitted from inference. Weight is stored in kilograms (1–500) and height in centimeters (30–300), with decimals allowed. Ten approximate skin-tone swatches offer a closest match, with a clear option; they are chosen manually and do not establish undertone or ethnicity. Favorite colors/styles accept chips or comma-separated text, up to five values each, 40 characters per value.

## How the influences work

The six styling factors have independent integer importance values from 0 to 100. Defaults are gender 10, weight 5, height 5, skin tone 10, favorite colors 30, favorite styles 40. These are relative influences, not fit probabilities. Only populated, enabled fields count toward the total. Before inference, active values are normalized to sum to 1; empty and zero-weight fields are absent. A nickname has no garment score.

Reviewed color/style tags provide direct matching evidence. Their weighted match score adds a small bonus to the existing request-based shortlist, which still reserves space across clothing categories and caps the model input at 24 pieces. Common aliases such as grey/gray and minimal/minimalist match. After validated inference, proposed alternatives are ordered by these matches when no explicit request preferences or dress code were supplied. An explicit current preference keeps the model's ordering. Only model-selected, validated outfits can be reordered; personalization invents no garments and changes no availability.

All six active factors enter the on-device outfit prompt as weighted context. Gender does not establish clothing restrictions or taste. Height and weight cannot establish body shape or garment size/fit without reviewed garment measurements, so they have no fabricated numerical match score. Skin tone is an optional subjective color cue, never a clothing eligibility rule. These contextual factors may remain neutral where supporting evidence is absent. Real-model sensitivity and preference quality have not been evaluated by the controlled tests.

## Storage and request boundaries

`UserPreferences.personalProfile` and the corresponding `savePreferences` input are optional additions to the shared contract. Existing v1 records remain valid and need no IndexedDB index migration. Saves validate the full profile and use existing optimistic revision checks. Older callers omitting the new field preserve the saved profile. An empty profile explicitly clears the values.

Every outfit generation reads preferences from the repository, rather than relying on UI state. A changed profile at the final recheck rejects the late result with `STALE_PROFILE`. Profile read failures prevent inference. Nickname never enters the outfit prompt. Raw profile values are not attached to outfit requests, proposals or saved-chat metadata. The outfit instruction asks the model not to repeat body measurements in reasons; free-text model reasons are not a guaranteed redaction boundary.

Profiles stay in the local IndexedDB preferences table and are included in the existing local JSON backup. Photo analysis, weather and cloud personal previews receive no structured profile fields. Profile controls do not authorize a cloud request. Delete everything clears persisted profile data and refreshes the in-memory greeting.

## Verification

With Node >=24.12 and existing dependencies:

```sh
npm run typecheck
npm test
npm run build
# With localhost development preview running:
npm run check:personalization:browser
```

Unit/integration tests cover input validation, active weight normalization, disabled data omission, preference ranking, large wardrobe shortlisting, explicit-request priority, legacy storage compatibility, reopen/export/clear behavior and stale-profile rejection. The disposable headless Chrome check uses the real settings UI, IndexedDB and outfit service with controlled model responses; it checks persistence, prompt contents, stale-save recovery, mobile dark layout and deletion. Screenshots/report stay in ignored `.local/personalization-browser/`. This is not a live-model quality or mobile-inference claim.
