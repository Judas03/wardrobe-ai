# Wardrobe AI

A web-first wardrobe assistant for the Firebase #BuildHybridAI 2026 hackathon.

Choose practical outfits for an occasion using reviewed clothes you own and mark as available. Planned AI features use Firebase AI Logic for consented photo tagging and on-device outfit reasoning. Wardrobe photos, history and ratings are intended to remain in browser storage by default.

## Current status

Shared contract v1.0.0, runtime validators and 24 synthetic unit tests are implemented. The app UI, storage repository and live AI flows are not implemented yet. Browser, real-model and offline operation have not been verified. Nothing is deployed.

## Setup

Requires Node.js >=24.12.

```sh
npm ci
npm run typecheck
npm test
npm run check:sdk
```

The dependency versions are pinned in package-lock.json. Contract tests need no Firebase credentials. Application entrypoints do not exist yet, so dev/build are not working application acceptance checks.

See [the shared technical contract](docs/CONTRACT-V1.md) and [Firebase setup requirements](docs/HACKATHON-SETUP.md). Environment configuration belongs in an untracked .env.local; .env.example contains placeholders only.

## Tasks

| Branch | Task |
| --- | --- |
| ai-outfits | AI outfit recommendations |
| wardrobe-storage | Wardrobe storage and offline support |

## Validation

The 24 unit tests use synthetic fixtures; they do not establish live inference, image decoding, IndexedDB reliability or disconnected browser restart. The reusable repository conformance suite is defined and type-checked, but awaits a storage implementation.

## License

[MIT](LICENSE).
