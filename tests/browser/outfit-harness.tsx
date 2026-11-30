// Controlled model transport only in this test entry. Product always uses Firebase.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createOutfitService, type OutfitClient } from '../../src/ai/outfitRecommendations.js';
import { OutfitPanel } from '../../src/features/outfits/OutfitPanel.js';
import { createWardrobeRepository } from '../../src/storage/index.js';
import type { WardrobeRepositoryV1 } from '../../src/domain/index.js';
import { reviewedInput } from '../contracts/fixtures.js';
import '../../src/styles.css';

const opened = await createWardrobeRepository({ databaseName: 'outfit-browser-regression' });
if (!opened.ok) throw new Error('Cannot open synthetic outfit database');
const repository = opened.value.repository;
const seeded = await repository.listGarments();
if (!seeded.ok) throw new Error('Cannot read synthetic wardrobe');
if (!seeded.value.length) {
  await repository.addReviewedGarment({ ...reviewedInput('TOP'), label: 'Synthetic blue shirt' });
  await repository.addReviewedGarment({ ...reviewedInput('BOTTOM'), label: 'Synthetic dark trousers' });
}
const pending: { request: Parameters<OutfitClient['generate']>[0]; signal?: AbortSignal;
  resolve: (result: Awaited<ReturnType<OutfitClient['generate']>>) => void }[] = [];
const service = createOutfitService(() => ({
  prepare: async progress => { progress?.(1); },
  generate: (request, options) => new Promise(resolve => pending.push({ request, signal: options.signal, resolve })),
}));
let failRead = false;
const controlled = new Proxy(repository, { get(target, key) {
  if (key === 'listGarments' && failRead) return async () => ({ ok: false, error: { code: 'STORAGE_UNAVAILABLE' } });
  const value = Reflect.get(target, key);
  return typeof value === 'function' ? value.bind(target) : value;
} });
let invalidate: () => void = () => {};
function Harness() {
  const [version, setVersion] = useState(0);
  invalidate = () => setVersion(value => value + 1);
  return <main className="app-shell"><OutfitPanel repository={controlled as WardrobeRepositoryV1}
    service={service} wardrobeVersion={version} /></main>;
}
const root = createRoot(document.getElementById('root')!);
Object.assign(window, { outfitQA: { pending, repository, invalidate: () => invalidate(),
  failRead(value: boolean) { failRead = value; }, unmount: () => root.render(null),
} });
root.render(<StrictMode><Harness /></StrictMode>);
