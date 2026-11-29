import { describe, expect, it, vi } from 'vitest';
import { createTryOnService, prepareTryOnReview, readTryOnImage, safeTryOnError, type TryOnClient, type TryOnReview, type TryOnService } from '../../src/ai/tryOn.js';
import type { Garment, PhotoInput, WardrobeRepositoryV1 } from '../../src/domain/index.js';
import { garment, ids, proposal } from '../contracts/fixtures.js';

const imageData = btoa(String.fromCharCode(137, 80, 78, 71, 13, 10, 26, 10, 0)); // Signature envelope only; browser test uses decodable PNG.
const imageResponse = () => ({ inferenceSource: 'in_cloud', inlineDataParts: () => [{ type: 'inlineData' as const, inlineData: { mimeType: 'image/png', data: imageData } }] });
function setup(timeoutMs = 100) {
  const garments = [garment(ids.top, 'TOP'), { ...garment(ids.bottom, 'BOTTOM'), photoId: ids.dress }];
  let records: readonly Garment[] = garments;
  const person: PhotoInput = { blob: new Blob(['prepared person'], { type: 'image/png' }), width: 20, height: 30, mimeType: 'image/png' };
  const photos = garments.map((item, index) => ({ ...person, blob: new Blob([`prepared garment ${index}`], { type: 'image/png' }), id: item.photoId, createdAt: item.createdAt }));
  const repository = { listGarments: vi.fn(async () => ({ ok: true, value: records })),
    getPhoto: vi.fn(async (id: string) => ({ ok: true, value: photos.find(item => item.id === id)! })),
  } as unknown as WardrobeRepositoryV1;
  const client = { verifyAppCheck: vi.fn<TryOnClient['verifyAppCheck']>(async () => {}), generate: vi.fn<TryOnClient['generate']>(async () => ({ response: imageResponse() })) };
  const factory = vi.fn(() => client);
  const configuration = vi.fn(() => ({ enabled: true, model: 'gemini-nano-banana-2.1' }));
  const service = createTryOnService(factory, configuration, timeoutMs);
  const controller = new AbortController();
  const prepare = () => prepareTryOnReview(repository, proposal(garments), person);
  const run = (review: TryOnReview, consent: unknown = { kind: 'SEND_THIS_REVIEW', reviewId: review.id, granted: true }) => service.generate({ review, repository, signal: controller.signal, consent } as Parameters<TryOnService['generate']>[0]);
  return { service, client, factory, configuration, controller, repository, garments, person, photos, prepare, run, replace(value: readonly Garment[]) { records = value; } };
}
describe('personal preview with controlled transports, never live generation', () => {
  it('prepares an exact local review without initializing a client or persisting personal data', async () => {
    const t = setup(); const review = await t.prepare();
    expect(review.person.blob).toBe(t.person.blob); expect(review.garments.map(item => item.photo.blob)).toEqual(t.photos.map(item => item.blob));
    expect(t.factory).not.toHaveBeenCalled(); expect(Object.keys(t.repository).sort()).toEqual(['getPhoto', 'listGarments']);
  });
  it.each([undefined, false, { kind: 'SEND_THIS_PHOTO', granted: true }, { kind: 'SEND_THIS_REVIEW', reviewId: 'another-review', granted: true }])('refuses absent/wrong consent before Firebase work %#', async consent => {
    const t = setup(); const review = await t.prepare();
    const result = await t.service.generate({ review, repository: t.repository, signal: t.controller.signal, consent } as never);
    expect(result).toMatchObject({ ok: false, error: { code: 'CONSENT_REQUIRED' } }); expect(t.factory).not.toHaveBeenCalled();
  });
  it('stays disabled without authorization/configuration, including after local preparation', async () => {
    const t = setup(); t.configuration.mockReturnValue({ enabled: false, model: '' });
    expect(await t.run(await t.prepare())).toMatchObject({ ok: false, error: { code: 'NOT_CONFIGURED' } });
    expect(t.factory).not.toHaveBeenCalled();
  });
  it('sends exact reviewed Blob bytes, in order, once after App Check; no filenames/chat/labels', async () => {
    const t = setup(); const review = await t.prepare();
    expect(await t.run(review)).toMatchObject({ ok: true, value: expect.any(Blob) });
    expect(t.client.generate).toHaveBeenCalledTimes(1);
    expect(t.client.verifyAppCheck.mock.invocationCallOrder[0]).toBeLessThan(t.client.generate.mock.invocationCallOrder[0]);
    const request = t.client.generate.mock.calls[0][0];
    const parts = request.contents[0].parts;
    expect(parts.slice(1).map(part => atob((part as { inlineData: { data: string } }).inlineData.data))).toEqual(['prepared person', 'prepared garment 0', 'prepared garment 1']);
    const text = JSON.stringify(request); expect(text).not.toContain('Test TOP'); expect(text).not.toContain('photoId'); expect(text).not.toContain(ids.top);
    expect(t.client.generate.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
  it('stops before encoding/generation when App Check fails', async () => {
    const t = setup(); t.client.verifyAppCheck.mockRejectedValue(new Error('private App Check detail'));
    expect(await t.run(await t.prepare())).toMatchObject({ ok: false, error: { code: 'APP_CHECK' } }); expect(t.client.generate).not.toHaveBeenCalled();
  });
  it('rejects stale outfits, changed attestation-time revisions and replaced photo references before send', async () => {
    const t = setup(); const review = await t.prepare();
    t.replace([{ ...t.garments[0], revision: 2 }, t.garments[1]]);
    expect(await t.run(review)).toMatchObject({ ok: false, error: { code: 'STALE_WARDROBE' } }); expect(t.factory).not.toHaveBeenCalled();
    t.replace(t.garments);
    t.client.verifyAppCheck.mockImplementation(async () => { t.replace([{ ...t.garments[0], revision: 2 }, t.garments[1]]); });
    expect(await t.run(review)).toMatchObject({ ok: false, error: { code: 'STALE_WARDROBE' } }); expect(t.client.generate).not.toHaveBeenCalled();
    t.replace(t.garments);
    expect(await t.run({ ...review, garments: [{ ...review.garments[0], photoId: 'another-photo' }, review.garments[1]] })).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
  });
  it('rejects changed garments even after a successful cloud response', async () => {
    const t = setup(); const review = await t.prepare();
    t.client.generate.mockImplementation(async () => { t.replace(t.garments.slice(1)); return { response: imageResponse() }; });
    expect(await t.run(review)).toMatchObject({ ok: false, error: { code: 'STALE_WARDROBE' } });
  });
  it('rejects invalid input bounds and missing garment photos locally', async () => {
    const t = setup(); const review = await t.prepare();
    await expect(prepareTryOnReview(t.repository, review.proposal, { ...t.person, width: 1601 })).rejects.toThrow();
    expect(await t.run({ ...review, garments: Array(7).fill(review.garments[0]) })).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    vi.mocked(t.repository.getPhoto).mockResolvedValue({ ok: false, error: { code: 'NOT_FOUND' } });
    await expect(t.prepare()).rejects.toThrow('could not be read'); expect(t.factory).not.toHaveBeenCalled();
  });
  it.each([
    ['billing is required PRIVATE_DETAIL', 'BILLING'], ['429 free_tier_requests limit 0 PRIVATE_DETAIL', 'BILLING'], ['429 PRIVATE_DETAIL', 'QUOTA'], ['404 model not found PRIVATE_DETAIL', 'MODEL_UNAVAILABLE'],
    ['403 forbidden PRIVATE_DETAIL', 'ACCESS_DENIED'], ['offline PRIVATE_DETAIL', 'GENERATION_FAILED'],
  ])('sanitizes %s with useful state %s and no retry', async (message, code) => {
    const t = setup(); t.client.generate.mockRejectedValue(new Error(message));
    const result = await t.run(await t.prepare()); expect(result).toMatchObject({ ok: false, error: { code } });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_DETAIL'); expect(t.client.generate).toHaveBeenCalledTimes(1);
  });
  it('handles SDK customData quota status without returning raw data', () => {
    expect(safeTryOnError({ customData: { status: 429, response: 'PRIVATE_RESPONSE' } })).toMatchObject({ code: 'QUOTA' });
  });
  it('cancels during attestation before upload and ignores late generation results', async () => {
    const t = setup(); const review = await t.prepare();
    let release!: () => void;
    t.client.verifyAppCheck.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const result = t.run(review); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    t.controller.abort(); release(); expect(await result).toMatchObject({ ok: false, error: { code: 'CANCELLED' } }); expect(t.client.generate).not.toHaveBeenCalled();
    const other = setup(); let finish!: (value: Awaited<ReturnType<TryOnClient['generate']>>) => void;
    other.client.generate.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const pending = other.run(await other.prepare()); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    other.controller.abort(); finish({ response: imageResponse() });
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
  });
  it('bounds attestation time and aborts without uploading or retrying', async () => {
    const t = setup(15); t.client.verifyAppCheck.mockImplementation(() => new Promise(() => {}));
    expect(await t.run(await t.prepare())).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } }); expect(t.client.generate).not.toHaveBeenCalled();
  });
  it('aborts the SDK request on timeout without a retry', async () => {
    const t = setup(15); t.client.generate.mockImplementation(() => new Promise(() => {}));
    expect(await t.run(await t.prepare())).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } });
    expect(t.client.generate).toHaveBeenCalledTimes(1); expect(t.client.generate.mock.calls[0][1].signal?.aborted).toBe(true);
  });
});
describe('cloud image validation', () => {
  it.each([undefined, 'on_device', 'cloud'])('rejects unverifiable source %s', source => {
    expect(() => readTryOnImage({ ...imageResponse(), inferenceSource: source })).toThrow('did not verify cloud');
  });
  it.each([
    undefined, [], [{ type: 'inlineData', inlineData: { mimeType: 'image/svg+xml', data: imageData } }],
    [{ type: 'inlineData', inlineData: { mimeType: 'image/png', data: 'abcd' } }],
    [{ type: 'inlineData', inlineData: { mimeType: 'image/png', data: '<script>' } }],
    [{ type: 'inlineData', thought: true, inlineData: { mimeType: 'image/png', data: imageData } }],
    [imageResponse().inlineDataParts()[0], imageResponse().inlineDataParts()[0]],
    [{ type: 'inlineData', inlineData: { mimeType: 'image/png', data: 'a'.repeat(11_184_816) } }],
  ])('rejects absent/unsupported/malformed/thought/multiple/oversized images %#', parts => {
    expect(() => readTryOnImage({ inferenceSource: 'in_cloud', inlineDataParts: () => parts } as never)).toThrow('no usable image');
  });
  it('handles a blocked response helper safely', () => {
    expect(() => readTryOnImage({ inferenceSource: 'in_cloud', inlineDataParts() { throw new Error('PRIVATE_RAW_RESPONSE'); } })).toThrow('no usable image');
  });
});
