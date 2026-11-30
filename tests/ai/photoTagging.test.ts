import { afterEach, describe, expect, it, vi } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import { createPhotoTaggingService, type PhotoAIClient } from '../../src/ai/photoTagging.js';
import { PHOTO_INSTRUCTION } from '../../src/ai/photoProtocol.js';
import { PhotoAIError } from '../../src/ai/errors.js';
import type { PhotoInput, PhotoTaggingService } from '../../src/domain/index.js';

// Synthetic Blob envelope and mocked transport; not image/model acceptance.
const photo: PhotoInput = { blob: new Blob(['synthetic'], { type: 'image/jpeg' }), mimeType: 'image/jpeg', width: 20, height: 10 };
const input = { photo, consent: { kind: 'SEND_THIS_PHOTO', granted: true } } as const;
const hints = { category: 'TOP', colors: ['blue'], pattern: null, styles: [], occasionHints: [] };
const review = { kind: 'REVIEW', hints, message: null };
function setup(output: unknown = review, source: unknown = InferenceSource.IN_CLOUD) {
  const client = {
    verifyAppCheck: vi.fn(async () => {}),
    generate: vi.fn(async () => ({ response: { inferenceSource: source, text: () => JSON.stringify(output) } })),
  } satisfies PhotoAIClient;
  const getClient = vi.fn(() => client);
  return { client, getClient, service: createPhotoTaggingService(getClient) };
}
afterEach(() => vi.useRealTimers());

describe('photo service (mocked; no live Firebase calls)', () => {
  it('is lazy and implements the existing service interface', () => {
    const { service, getClient } = setup();
    const contract: PhotoTaggingService = service;
    expect(contract.analyzePhoto).toBeTypeOf('function');
    expect(getClient).not.toHaveBeenCalled();
  });
  it('refuses missing or false consent before obtaining a client', async () => {
    const { service, getClient } = setup();
    for (const consent of [undefined, { kind: 'SEND_THIS_PHOTO', granted: false }, { kind: 'CLOUD_PERMITTED', granted: true }]) {
      expect(await service.analyzePhoto({ photo, consent } as never)).toMatchObject({ ok: false });
    }
    expect(getClient).not.toHaveBeenCalled();
  });
  it('rejects invalid photo envelopes before any Firebase work', async () => {
    const { service, getClient } = setup();
    expect(await service.analyzePhoto({ ...input, photo: { ...photo, width: 1601 } })).toMatchObject({ ok: false });
    expect(getClient).not.toHaveBeenCalled();
  });
  it('sends only the disclosed text and exact Blob bytes after App Check', async () => {
    const { service, client } = setup();
    expect(await service.analyzePhoto(input)).toEqual({ ok: true, value: {
      kind: 'REVIEW', hints, inferenceSource: InferenceSource.IN_CLOUD,
    } });
    expect(client.verifyAppCheck.mock.invocationCallOrder[0]).toBeLessThan(client.generate.mock.invocationCallOrder[0]);
    const call = client.generate.mock.calls[0] as unknown as Parameters<PhotoAIClient['generate']>;
    expect(call[0]).toEqual({ contents: [{ role: 'user', parts: [
      { type: 'text', text: PHOTO_INSTRUCTION },
      { type: 'inlineData', inlineData: { data: btoa('synthetic'), mimeType: 'image/jpeg' } },
    ] }] });
    expect(call[1].signal).toBeInstanceOf(AbortSignal);
  });
  it('returns the actual useful clearer-photo response', async () => {
    const { service } = setup({ kind: 'CLEARER_PHOTO', hints: null, message: 'Please show only one garment.' });
    expect(await service.analyzePhoto(input)).toEqual({ ok: true, value: {
      kind: 'CLEARER_PHOTO', message: 'Please show only one garment.', inferenceSource: InferenceSource.IN_CLOUD,
    } });
  });
  it('allows unknown tags rather than inventing details', async () => {
    const unknown = { category: 'OTHER', colors: [], pattern: null, styles: [], occasionHints: [] };
    const { service } = setup({ ...review, hints: unknown });
    expect(await service.analyzePhoto(input)).toMatchObject({ ok: true, value: { hints: unknown } });
  });
  it('returns a bounded suggested name without requiring manual entry', async () => {
    expect(await setup({ ...review, label: 'Blue shirt' }).service.analyzePhoto(input)).toMatchObject({ ok: true, value: { suggestedLabel: 'Blue shirt' } });
    expect(await setup({ ...review, label: 'x'.repeat(81) }).service.analyzePhoto(input)).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });
  it.each([undefined, 'cloud', 'only_in_cloud', InferenceSource.ON_DEVICE])('rejects missing/unexpected source %s', async source => {
    const { service, client } = setup();
    client.generate.mockResolvedValue({ response: { inferenceSource: source, text: () => JSON.stringify(review) } });
    expect(await service.analyzePhoto(input)).toMatchObject({ ok: false, error: { code: 'UNVERIFIED_SOURCE' } });
  });
  it.each([
    { ...review, hints: { ...hints, fabric: 'silk' } },
    { ...review, hints: { ...hints, category: 'shirt' } },
    { ...review, hints: { ...hints, colors: ['a', 'b', 'c', 'd'] } },
    { ...review, hints: { ...hints, styles: ['x'.repeat(41)] } },
    { kind: 'CLEARER_PHOTO', hints: null, message: ' ' },
    { kind: 'CLEARER_PHOTO', hints, message: 'Show one garment' },
    { ...review, hidden: 'unsupported' },
  ])('rejects malformed or unsupported metadata %#', async output => {
    expect(await setup(output).service.analyzePhoto(input)).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });
  it.each(['not JSON', '', '{', 'x'.repeat(16_385)])('rejects invalid response text %#', async text => {
    const { service, client } = setup();
    client.generate.mockResolvedValue({ response: { inferenceSource: InferenceSource.IN_CLOUD, text: () => text } });
    expect(await service.analyzePhoto(input)).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });
  it('returns safe configuration failure without raw exceptions', async () => {
    const service = createPhotoTaggingService(() => { throw new PhotoAIError('NOT_CONFIGURED', 'Configuration is incomplete.'); });
    expect(await service.analyzePhoto(input)).toEqual({ ok: false, error: { code: 'NOT_CONFIGURED', message: 'Configuration is incomplete.' } });
  });
  it.each([
    ['app-check/token-error SECRET', 'App Check'], ['429 quota SECRET', 'quota'],
    ['403 permission SECRET', 'denied'], ['404 model not found SECRET', 'model'],
    ['fetch-error SECRET', 'connection'], ['api-key-invalid SECRET', 'configuration'],
  ])('classifies errors without disclosing provider text %#', async (detail, expected) => {
    const { service, client } = setup();
    client.generate.mockRejectedValue(new Error(detail));
    const result = await service.analyzePhoto(input);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain(expected);
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });
  it('does not upload when App Check fails', async () => {
    const { service, client } = setup();
    client.verifyAppCheck.mockRejectedValue(new Error('app-check/token-error'));
    expect(await service.analyzePhoto(input)).toMatchObject({ ok: false });
    expect(client.generate).not.toHaveBeenCalled();
  });
  it('does not initialize Firebase for a pre-cancelled request', async () => {
    const { service, getClient } = setup();
    const controller = new AbortController(); controller.abort();
    expect(await service.analyzePhoto({ ...input, signal: controller.signal })).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    expect(getClient).not.toHaveBeenCalled();
  });
  it('cancels during App Check and never sends after the token resolves', async () => {
    const { service, client } = setup();
    let finish!: () => void;
    client.verifyAppCheck.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const controller = new AbortController();
    const pending = service.analyzePhoto({ ...input, signal: controller.signal });
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    finish();
    await Promise.resolve();
    expect(client.generate).not.toHaveBeenCalled();
  });
  it('aborts a running SDK request and discards its later success', async () => {
    const { service, client } = setup();
    let finish!: (value: Awaited<ReturnType<PhotoAIClient['generate']>>) => void;
    client.generate.mockImplementation(() => new Promise(resolve => { finish = resolve as typeof finish; }));
    const controller = new AbortController();
    const pending = service.analyzePhoto({ ...input, signal: controller.signal });
    await vi.waitFor(() => expect(client.generate).toHaveBeenCalled());
    const call = client.generate.mock.calls[0] as unknown as Parameters<PhotoAIClient['generate']>;
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    expect(call[1].signal?.aborted).toBe(true);
    finish({ response: { inferenceSource: InferenceSource.IN_CLOUD, text: () => JSON.stringify(review) } });
  });
  it('times out even when App Check hangs and suppresses a later upload', async () => {
    vi.useFakeTimers();
    const { client, getClient } = setup();
    let finish!: () => void;
    client.verifyAppCheck.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const pending = createPhotoTaggingService(getClient, 100).analyzePhoto(input);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(101);
    expect(await pending).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } });
    finish(); await Promise.resolve();
    expect(client.generate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
