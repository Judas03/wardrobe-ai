import { afterEach, expect, it, vi } from 'vitest';
import { createRequestLimiter, limitRequest, RequestLimitError } from '../../src/security/requestLimits.js';
import { safePhotoError } from '../../src/ai/errors.js';
import { safeTryOnError } from '../../src/ai/tryOn.js';

const store = () => {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
};
afterEach(() => vi.unstubAllGlobals());
it('shares the cloud budget across reloads/clients and opens one slot at the rolling boundary', () => {
  const storage = store(); let time = 10_000;
  const first = createRequestLimiter(() => storage, () => time);
  const reloaded = createRequestLimiter(() => storage, () => time);
  first(['cloud']); time += 10_000;
  for (let n = 0; n < 5; n++) reloaded(['cloud']);
  expect(() => first(['cloud'])).toThrow('50 seconds');
  time = 70_000; first(['cloud']);
  expect(() => reloaded(['cloud'])).toThrow('10 seconds');
});
it('applies the hourly cloud cap even when no minute limit is exceeded', () => {
  let time = 1_000;
  // Use ten batches of six, spread over ten minutes, to exhaust the hour.
  const fresh = createRequestLimiter(() => undefined, () => time);
  for (let batch = 0; batch < 10; batch++) { for (let n = 0; n < 6; n++) fresh(['cloud']); time += 60_001; }
  expect(() => fresh(['cloud'])).toThrow(RequestLimitError);
  time = 3_601_000; expect(() => fresh(['cloud'])).not.toThrow();
});
it('checks image and shared limits atomically; a blocked image does not spend a cloud slot', () => {
  const consume = createRequestLimiter(() => store());
  consume(['cloud', 'image']); consume(['cloud', 'image']);
  expect(() => consume(['cloud', 'image'])).toThrow(RequestLimitError);
  for (let n = 0; n < 4; n++) consume(['cloud']);
  expect(() => consume(['cloud'])).toThrow(RequestLimitError);
});
it('retains a memory budget when storage is blocked or malformed and keeps weather independent', () => {
  for (const storage of [() => { throw new Error('blocked'); }, () => ({ getItem: () => '{bad', setItem: () => { throw new Error('full'); } })]) {
    const consume = createRequestLimiter(storage);
    for (let n = 0; n < 6; n++) consume(['cloud']);
    expect(() => consume(['cloud'])).toThrow(RequestLimitError);
    for (let n = 0; n < 30; n++) consume(['weather']);
    expect(() => consume(['weather'])).toThrow(RequestLimitError);
  }
});
it('does not consume a request after cancellation while acquiring the shared lock', async () => {
  const controller = new AbortController();
  const request = vi.fn(async (_key, _options, callback) => { controller.abort(); return callback(); });
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', { locks: { request } });
  const storage = store(); const set = vi.spyOn(storage, 'setItem'); vi.stubGlobal('localStorage', storage);
  await expect(limitRequest(['cloud'], controller.signal)).rejects.toThrow();
  expect(set).not.toHaveBeenCalled();
});
it('shows a safe cooldown in both photo flows without exposing provider details', () => {
  const error = new RequestLimitError(12);
  expect(safePhotoError(error)).toMatchObject({ message: expect.stringContaining('12 seconds') });
  expect(safeTryOnError(error)).toMatchObject({ code: 'QUOTA', message: expect.stringContaining('12 seconds') });
});
