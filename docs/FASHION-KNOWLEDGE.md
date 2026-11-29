# Fashion study behind the stylist

The recommendation prompt now includes `fashion-foundations-v1`, a compact local guide selected for the current wardrobe and request. This implements the choice to start with established design principles and the owner's feedback. It adds no visible forms or required labels, cloud provider, account, upload or runtime web search.

## Study sources

Reviewed November 29, 2026. Notes are original paraphrases; source articles, images and course content are not copied into the app.

- [Utah State University Extension: Design Principles for Clothing and Textiles](https://extension.usu.edu/research/principles-of-design). Background for visual balance, emphasis, relationships of scale and repetition.
- [Iowa State University Extension and Outreach: Exploring the Elements and Principles in Clothing](https://www.extension.iastate.edu/plymouth/files/documents/Design%20Elements%20and%20Principles%20Clothing.pdf). Background for connecting color, pattern and accessories with an intended overall style.
- [Minneapolis Institute of Art: Paris Couture education guide](https://new.artsmia.org/programs/teachers-and-students/teacher-resources/education-guide-paris-couture). Its design section distinguishes hue, value, intensity and garment silhouette.

These are foundational teaching sources, not a current-trend feed or proof of a universally correct outfit. Weather handling, inclusion, source verification, privacy and feedback use are application policies, not claims attributed to these institutions. The app does not apply body-correction prescriptions from older educational language.

## How it is used

`src/ai/fashionKnowledge.ts` keeps the reviewed notes, version and source links together. Each recommendation receives at most six short principles. General intent and practical context are always included; color and pattern notes depend on reviewed tags. Proportion guidance is selected for an explicitly described silhouette or related reviewed style tag. Combination feedback/rotation is included when the existing bounded snapshot has ratings or recent wear. Available space adds balance/emphasis guidance.

`src/ai/outfitProtocol.ts` injects that selection into both the production category-slot prompt and the compatible UUID prompt. It retains the same output grammar and validation: only available owned clothes, complete outfits, original revisions, verified on-device inference and stale-response rejection. No knowledge retrieval occurs during photo analysis or chat action classification.

Decision order is practical constraints and the explicit request first, supported styling relationships next, and relevant ratings/recent wear as soft context. Rules are flexible. A request for bold combinations, mixed patterns or repeating a favorite takes priority over generic defaults. Optional layers and accessories should serve the request rather than fill every slot.

The current tag contract contains category, colors, pattern, styles and occasion hints. It does not establish fabric, fit, garment measurements, waterproofing, insulation, body shape or skin tone. The guide cannot turn missing facts into claims. Proportion advice must be conditional when those details are unknown. Reasons should explain a concrete relationship between selected pieces in ordinary language, within the existing 400-character limit.

## Your feedback

The existing wear/finish flow supplies locally saved 1–5 combination ratings. Those scores and recent wear already enter the bounded recommendation snapshot; the new guide tells the model how to use them without assuming a permanent style profile. Raw comments, photos and unrelated history stay excluded. Explicit new preferences override an older score. This is guidance plus context, not model retraining or a guarantee of better taste.

## Verification

```sh
npm test
npm run build
npm run check:wear:browser
npm run check:styling:live
```

Unit/integration checks verify relevant retrieval, unknown-information handling, size bounds, source references, unchanged snapshots/output decoding, and the production prompt's combination feedback. The controlled browser test inspects the actual prompt reaching inference. The optional live styling smoke uses only synthetic manually reviewed pieces, checks real on-device generation, retains synthetic reasons for inspection, then exercises wearing/finishing and disconnected generation. Successful generation establishes wiring and compatibility; recommendation quality still needs user assessment across more wardrobes and occasions.

To extend the study guide, add a reviewed source and concise original note with a source ID, an applicability condition and an evidence limit. Keep application heuristics distinct from source-derived principles, and repeat the bounded-prompt checks. Do not ingest arbitrary websites or entire copyrighted books into runtime prompts.

## Style-coherence and footwear policy

The owner requested a complete shoe choice whenever an available pair exists. Selection and runtime validation now enforce that. Optional layers/accessories still need a reason. Explicit reviewed graphic/casual/sport/formal cues inform a bounded pairing guard: avoid known formal trousers with a graphic/sport top when a reviewed casual alternative exists, unless mixed styles/contrast/smart casual are requested. This is an application preference; style mixing remains valid when intentional. A record named only pant does not establish tailoring or shape. Prompt reasons must name and relate the selected pieces and shoes; color similarity alone is insufficient.

For graphic/sport tops without an explicit contrast or formal brief, a reviewed casual/sport bottom takes priority over both known formal and under-described bottoms when that alternative exists. This prefers known supporting evidence; it does not classify an unlabelled pant as formal.
