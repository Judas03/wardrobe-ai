// Controlled callbacks exist only in this test entry, never in the product entry.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { PhotoTaggingService, WardrobeRepositoryV1 } from '../../src/domain/index.js';
import { WardrobeScreen } from '../../src/features/wardrobe/WardrobeScreen.js';
import { createWardrobeRepository } from '../../src/storage/index.js';
import '../../src/styles.css';

type Input = Parameters<PhotoTaggingService['analyzePhoto']>[0];
type Outcome = Awaited<ReturnType<PhotoTaggingService['analyzePhoto']>>;
const pending: { input: Input; resolve: (result: Outcome) => void; reject: () => void }[] = [];
const result = await createWardrobeRepository({ databaseName: 'wardrobe-browser-regression' });
if (!result.ok) throw new Error('Cannot open isolated test database');
const { repository } = result.value;
let saveFailure = false;
let listFailure = false;
let changes = 0;
const deferredReads: ((value: Awaited<ReturnType<WardrobeRepositoryV1['listGarments']>>) => void)[] = [];
let deferReads = false;
const deferredPhotoReads: ((value: Awaited<ReturnType<WardrobeRepositoryV1['getPhoto']>>) => void)[] = [];
let deferPhotoReads = false;
const controlled = new Proxy(repository, {
  get(target, key) {
    if (key === 'addReviewedGarment') return (...args: Parameters<typeof repository.addReviewedGarment>) =>
      saveFailure ? Promise.resolve({ ok: false, error: { code: 'QUOTA_EXCEEDED' } }) : target.addReviewedGarment(...args);
    if (key === 'listGarments') return () => listFailure
      ? Promise.resolve({ ok: false, error: { code: 'STORAGE_UNAVAILABLE' } })
      : deferReads ? new Promise(resolve => deferredReads.push(resolve)) : target.listGarments();
    if (key === 'getPhoto') return (photoId: string) => deferPhotoReads
      ? new Promise(resolve => deferredPhotoReads.push(resolve))
      : target.getPhoto(photoId);
    const value = Reflect.get(target, key);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
const root = createRoot(document.getElementById('root')!);
function mount() {
  root.render(<StrictMode><WardrobeScreen repository={controlled}
    photoTagging={{ analyzePhoto: input => new Promise((resolve, reject) => pending.push({ input, resolve, reject: () => reject(new Error('Synthetic transport failure')) })) }}
    onWardrobeChanged={() => { ++changes; }} /></StrictMode>);
}
Object.assign(window, { wardrobeQA: { pending, repository,
  failSave(value: boolean) { saveFailure = value; },
  failList(value: boolean) { listFailure = value; },
  deferReads(value: boolean) { deferReads = value; }, deferredReads,
  deferPhotoReads(value: boolean) { deferPhotoReads = value; }, deferredPhotoReads,
  changes: () => changes,
  mount, unmount: () => root.render(null),
} });
mount();
