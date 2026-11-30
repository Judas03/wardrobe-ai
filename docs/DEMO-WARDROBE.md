# Real-photo demo wardrobe

The demo imports 29 actual photographed clothing pieces into the same local wardrobe used for personal clothes: nine tops, six bottoms, four layers, five pairs of shoes, and five accessories. Every final photo was visually reviewed for one complete item, without people or visible mannequins. Shoes and gloves count as one wardrobe item. There are no generated garment illustrations or drawing fallbacks.

Use **Try 29 demo pieces** on the empty chat welcome screen, **Load 29 demo pieces** in an empty wardrobe, or **Add demo pieces** below an existing wardrobe. The loader skips matching labels, preserves existing clothes, reports individual failures and can retry missing photos. Earlier illustrated samples are not automatically removed or rewritten; delete those samples individually if they were previously loaded.

Photos are packaged with the app, loaded from the same origin and decoded/re-encoded through the existing photo preparation pipeline before saving to IndexedDB. Importing the demo does not upload images or invoke photo AI. Production service-worker precaching includes the demo assets, so initial demo import can also work after offline setup completes. The photos total approximately 1.6 MiB.

## Outfit coverage

These are concrete combinations supported by the catalogue and the current shortlist/occasion checks. They are examples, not prewritten AI responses.

| Season or occasion | Example combination |
| --- | --- |
| Spring, everyday | White tee + straight jeans + grey cardigan + white sneakers |
| Summer, beach | White linen shirt + orange shorts + green flip-flops + sunglasses |
| Autumn, weekend | Green knit polo sweater + jeans + cardigan + sneakers |
| Winter | Charcoal turtleneck + black chinos + hooded down jacket + hiking boots + beanie |
| Sport, gym | Black DRY-EX tee + athletic shorts + running shoes |
| Running | Black DRY-EX tee + athletic shorts + running shoes |
| Hiking | Black DRY-EX tee + olive cargo trousers + hiking boots + hooded parka + backpack |
| Date | Blue Oxford shirt + beige chinos + black loafers |
| Team dinner | Navy polo + beige chinos + loafers + navy blazer |
| Business, office | Blue Oxford shirt + black chinos + loafers + blazer |
| Summer dinner | White linen shirt + beige chinos + loafers |
| Travel | Olive linen shirt + beige chinos + sneakers + backpack |
| Rainy spring day | White tee + jeans + hooded parka + sneakers |

Actual warmth, fit, traction, weather protection and suitability for a particular sport or hiking route are not verified by clothing tags. The beach example is for casual beachwear, not a complete swimming kit. Technical snow sports and black-tie events are outside this starter collection. Live AI recommendation quality remains a separate check.

## Sources and rights

[Photo credits](../public/demo-wardrobe/credits.html) show all selected images with their original source, creator/rightsholder and license or rights notice. The same gallery is linked from the app. [The asset manifest](../public/demo-wardrobe/manifest.json) records source image URLs, dimensions, SHA-256 checksums, review status and resizing/re-encoding changes. Images were not cropped, recolored, synthesized or edited to remove a person.

Sources include official UNIQLO and Decathlon product photography and individually credited Wikimedia Commons photographs. Retailer photographs retain their own rights; no open reuse license is asserted. The application's MIT license does not cover third-party photographs. The source links do not guarantee present stock or prices.

## Verification

`tests/features/demoWardrobe.test.ts` covers real asset integrity, source metadata, import/retry/idempotency, cancellation, failed-photo behavior and 13 complete example outfits remaining eligible in the bounded stylist shortlist. These checks use no live AI.

With the development server running, `node scripts/check-demo-browser.mjs` imports every bundled JPEG through the real UI/decoder/IndexedDB, checks duplicate loading and reload persistence, displays all saved images with the network disabled, checks desktop/mobile layouts, and verifies no external image requests or photo analysis. It uses a disposable Chrome profile and synthetic test database, never the user's browser profile.

With a production preview running on `127.0.0.1:5286`, `node scripts/check-demo-browser.mjs --production` also disables the HTTP cache and network after service-worker setup, reloads the app, imports all demo photos while offline, and reloads again. It checks that each bundled photo came through the service worker.

The original 30-piece collection was verified on 30 November 2026 with unit tests, the production build, development and offline browser checks. No live AI recommendation test was run for this collection.
