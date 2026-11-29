import { describe, expect, it, vi } from 'vitest';
import { createStylingService, validateStylingGuide, allowedStylingChoices, stylingCopy, describeStylingStep } from '../../src/ai/stylingGuide.js';
import { OutfitError, type OutfitClient } from '../../src/ai/outfitRecommendations.js';
import type { Garment, WardrobeRepositoryV1 } from '../../src/domain/index.js';
import { garment, ids, proposal } from '../contracts/fixtures.js';

const selected = [garment(ids.top, 'TOP'), garment(ids.bottom, 'BOTTOM'), garment(ids.dress, 'LAYER')];
const output = { steps: [{ garmentId: ids.top, choice: 'FRONT_TUCK' }, { garmentId: ids.top, choice: 'ROLL_SLEEVES' }, { garmentId: ids.dress, choice: 'OPEN_LAYER' }] };
function setup(timeoutMs = 100) {
  let records: readonly Garment[] = selected;
  const repository = { listGarments: vi.fn(async () => ({ ok: true, value: records })) } as unknown as WardrobeRepositoryV1;
  const client: OutfitClient = { prepare: vi.fn(async () => {}), generate: vi.fn(async () => ({ response: { inferenceSource: 'on_device', text: () => JSON.stringify(output) } })) };
  const factory = vi.fn(() => client);
  const service = createStylingService(factory, timeoutMs);
  const controller = new AbortController();
  const run = () => service.guide({ proposal: proposal(selected), repository, signal: controller.signal });
  return { service, client, factory, repository, controller, run, replace(value: readonly Garment[]) { records = value; } };
}
describe('bounded local styling', () => {
  it('lazily selects useful techniques from metadata only, with verified local source', async () => {
    const t = setup(); expect(t.factory).not.toHaveBeenCalled();
    expect(await t.run()).toMatchObject({ ok: true, value: { ...output, inferenceSource: 'on_device' } });
    const call = vi.mocked(t.client.generate).mock.calls[0];
    const text = (call[0].contents[0].parts[0] as { text: string }).text;
    const data = JSON.parse(text.split('\n\n').at(-1)!);
    expect(data.garments).toHaveLength(3);
    expect(Object.keys(data.garments[0]).sort()).toEqual(['allowedChoices', 'garmentId', 'label', 'tags']);
    expect(text).not.toContain('photoId'); expect(text).not.toContain('blob'); expect(text).toContain('UNKNOWN');
    expect(call[2]).toBeUndefined();
    const constraint = call[3] as { properties: { steps: { items: { anyOf: { properties: { garmentId: { const: string }; choice: { enum: string[] } } }[] } } } };
    expect(constraint.properties.steps.items.anyOf.map(item => item.properties.garmentId.const)).toEqual(['G1','G2','G3']);
    expect(constraint.properties.steps.items.anyOf[1].properties.choice.enum).toEqual(['CHECK_MOVEMENT']);
    expect(text).not.toContain(ids.top);
    expect(vi.mocked(t.client.prepare).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(t.client.generate).mock.invocationCallOrder[0]);
  });
  it('decodes short references to the selected garments and rejects a mixed or invented reference', async () => {
    const t = setup();
    vi.mocked(t.client.generate).mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ steps: [{ garmentId: 'G1', choice: 'FRONT_TUCK' }, { garmentId: 'G3', choice: 'OPEN_LAYER' }] }) } });
    expect(await t.run()).toMatchObject({ ok: true, value: { steps: [{ garmentId: ids.top }, { garmentId: ids.dress }] } });
    for (const garmentId of ['G99', 'G1']) {
      vi.mocked(t.client.generate).mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ steps: [{ garmentId, choice: 'FRONT_TUCK' }, { garmentId: ids.dress, choice: 'OPEN_LAYER' }] }) } });
      expect(await t.run()).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    }
  });
  it.each([undefined, 'in_cloud', 'cloud', 'ONLY_ON_DEVICE'])('rejects unverifiable source %s', async source => {
    const t = setup(); vi.mocked(t.client.generate).mockResolvedValue({ response: { inferenceSource: source, text: () => JSON.stringify(output) } });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'UNVERIFIED_SOURCE' } });
  });
  it.each([
    { steps: [] }, { ...output, fabric: 'silk' },
    { steps: [{ garmentId: ids.top, choice: 'FRONT_TUCK', body: 'slim' }] },
    { steps: [{ garmentId: 'invented', choice: 'FRONT_TUCK' }] },
    { steps: [{ garmentId: ids.bottom, choice: 'ROLL_SLEEVES' }] },
    { steps: [{ garmentId: ids.top, choice: 'OPEN_LAYER' }] },
    { steps: [{ garmentId: ids.dress, choice: 'FULL_TUCK' }] },
    { steps: [{ garmentId: ids.top, choice: 'TAILOR_TO_BODY' }] },
    { steps: [output.steps[0], output.steps[0]] },
    { steps: [output.steps[0], { garmentId: ids.top, choice: 'UNTUCKED' }] },
    { steps: Array(5).fill(output.steps[0]) },
  ])('rejects unbounded, incompatible or contradictory guidance %#', value => {
    expect(() => validateStylingGuide(value, selected)).toThrow();
  });
  it('never tucks a one-piece and keeps unsupported techniques text-only', () => {
    expect(allowedStylingChoices(garment(ids.dress, 'ONE_PIECE'), [selected[0]])).toEqual(['CHECK_MOVEMENT']);
    expect(allowedStylingChoices(selected[0], [selected[0]])).not.toContain('FRONT_TUCK');
    expect(stylingCopy.CHECK_MOVEMENT.visual).toBe(false);
    expect(stylingCopy.SIMPLE_ACCESSORY.visual).toBe(false);
    expect(stylingCopy.OPEN_LAYER.instruction).toContain('Only if');
    expect(stylingCopy.ROLL_SLEEVES.instruction).toContain('Only if');
  });
  it('does not offer rolled sleeves for a named T-shirt, short sleeves or a sleeveless piece', () => {
    for (const label of ['White graphic t-shirt', 'Sleeveless top', 'Short-sleeved blouse']) {
      const tee = { ...selected[0], label };
      expect(allowedStylingChoices(tee, selected)).not.toContain('ROLL_SLEEVES');
      expect(() => validateStylingGuide({ steps: [{ garmentId: tee.id, choice: 'ROLL_SLEEVES' }] }, [tee, selected[1]])).toThrow();
    }
    expect(allowedStylingChoices({ ...selected[0], label: 'Long sleeve tee' }, selected)).toContain('ROLL_SLEEVES');
  });
  it('turns approved techniques into named outfit-specific instructions and preserves uncertainty', () => {
    const pieces = [{ ...selected[0], label: 'White graphic t-shirt' }, { ...selected[1], label: 'Black jeans' }, { ...selected[2], tags: { ...selected[2].tags, category: 'SHOES' as const }, label: 'White sneakers' }];
    const copy = describeStylingStep({ garmentId: ids.top, choice: 'UNTUCKED' }, pieces);
    expect(copy.instruction).toContain('White graphic t-shirt'); expect(copy.instruction).toContain('Black jeans');
    expect(copy.instruction).toContain('White sneakers'); expect(copy.instruction).toContain('front graphic');
    expect(copy.instruction).toContain('length is not known');
    expect(allowedStylingChoices({ ...selected[2], label: 'Closed-front pullover layer' }, selected)).not.toContain('OPEN_LAYER');
  });
  it('preserves local-model unavailability without a cloud request', async () => {
    const t = setup(); vi.mocked(t.client.prepare).mockRejectedValue(new OutfitError('DEVICE_UNAVAILABLE'));
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'DEVICE_UNAVAILABLE' } });
    expect(t.client.generate).not.toHaveBeenCalled();
  });
  it('rejects a stale outfit before inference and a change during inference', async () => {
    const t = setup(); t.replace([{ ...selected[0], revision: 2 }, ...selected.slice(1)]);
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'STALE_WARDROBE' } });
    expect(t.client.generate).not.toHaveBeenCalled();
    t.replace(selected);
    vi.mocked(t.client.generate).mockImplementation(async () => {
      t.replace([{ ...selected[0], availability: 'LAUNDRY' }, ...selected.slice(1)]);
      return { response: { inferenceSource: 'on_device', text: () => JSON.stringify(output) } };
    });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'STALE_WARDROBE' } });
  });
  it('discards cancellation and times out a pending native calculation', async () => {
    const t = setup(15); vi.mocked(t.client.generate).mockImplementation(() => new Promise(() => {}));
    const result = t.run(); t.controller.abort();
    expect(await result).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    const other = setup(15); vi.mocked(other.client.generate).mockImplementation(() => new Promise(() => {}));
    expect(await other.run()).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } });
  });
  it('rejects oversized/non-JSON responses without rendering them', async () => {
    const t = setup();
    for (const text of ['no JSON', 'x'.repeat(4097)]) {
      vi.mocked(t.client.generate).mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => text } });
      expect(await t.run()).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    }
  });
});
