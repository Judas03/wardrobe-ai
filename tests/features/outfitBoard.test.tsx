import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Garment, WardrobeRepositoryV1 } from '../../src/domain/index.js';
import { OutfitBoard } from '../../src/features/outfits/OutfitBoard.js';
import { buildOutfitBoardLayout, replaceOutfitBoardPiece } from '../../src/features/outfits/outfitBoardLayout.js';
import { garment, proposal } from '../contracts/fixtures.js';

function namedGarment(id: string, category: Garment['tags']['category'], label: string): Garment {
  return { ...garment(id, category), label };
}

describe('buildOutfitBoardLayout', () => {
  const top = namedGarment('00000000-0000-4000-8000-000000000011', 'TOP', 'Cream Linen Shirt');
  const bottom = namedGarment('00000000-0000-4000-8000-000000000012', 'BOTTOM', 'Charcoal Trousers');
  const shoes = namedGarment('00000000-0000-4000-8000-000000000013', 'SHOES', 'White Sneakers');
  const layer = namedGarment('00000000-0000-4000-8000-000000000014', 'LAYER', 'Olive Overshirt');
  const accessory = namedGarment('00000000-0000-4000-8000-000000000015', 'ACCESSORY', 'Leather Belt');
  const onePiece = namedGarment('00000000-0000-4000-8000-000000000016', 'ONE_PIECE', 'Navy Midi Dress');
  const other = namedGarment('00000000-0000-4000-8000-000000000017', 'OTHER', 'Silk Scarf');
  const unselected = namedGarment('00000000-0000-4000-8000-000000000018', 'TOP', 'Unselected Red Tee');

  it('swaps only the chosen piece without mutating the suggestion or refreshing other revisions', () => {
    const original = proposal([top, bottom, shoes]);
    const replacement = { ...unselected, revision: 4 };
    const result = replaceOutfitBoardPiece(original, [top, bottom, shoes, replacement], top.id, replacement.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proposal.items).toEqual([
      { garmentId: replacement.id, revision: 4 }, original.items[1], original.items[2],
    ]);
    expect(original.items[0].garmentId).toBe(top.id);
    expect(result.proposal.id).not.toBe(original.id);
    expect(result.proposal.request).toEqual(original.request);
    expect(result.proposal.reason).toContain('Your own combination');
  });

  it('rejects missing, unavailable, different-type and already selected replacement pieces', () => {
    const original = proposal([top, bottom, shoes]);
    const all = [top, bottom, shoes, { ...unselected, availability: 'LAUNDRY' as const }];
    for (const id of [onePiece.id, bottom.id, unselected.id]) {
      expect(replaceOutfitBoardPiece(original, all, top.id, id).ok).toBe(false);
    }
    const twoTops = proposal([top, unselected, bottom]);
    expect(replaceOutfitBoardPiece(twoTops, [top, unselected, bottom], top.id, unselected.id).ok).toBe(false);
  });

  it('refuses to hide a stale selected revision by swapping it out', () => {
    const original = proposal([top, bottom]);
    const result = replaceOutfitBoardPiece(original, [{ ...top, revision: 2 }, bottom, unselected], top.id, unselected.id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('changed since this suggestion');
  });

  it('partitions exact selected top, bottom, shoes, layer, and accessory without including unselected clothes', () => {
    const selected = proposal([top, bottom, shoes, layer, accessory]);
    const resolution = buildOutfitBoardLayout(selected, [
      top,
      bottom,
      shoes,
      layer,
      accessory,
      unselected,
    ]);

    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;

    expect(resolution.layout.isOnePiece).toBe(false);
    expect(resolution.layout.hasAside).toBe(true);
    expect(resolution.layout.tops.map(item => item.label)).toEqual(['Cream Linen Shirt']);
    expect(resolution.layout.bottoms.map(item => item.label)).toEqual(['Charcoal Trousers']);
    expect(resolution.layout.shoes.map(item => item.label)).toEqual(['White Sneakers']);
    expect(resolution.layout.layers.map(item => item.label)).toEqual(['Olive Overshirt']);
    expect(resolution.layout.accessories.map(item => item.label)).toEqual(['Leather Belt']);
    expect(resolution.layout.garments.map(item => item.id)).not.toContain(unselected.id);
  });

  it('supports one-piece outfits with shoes and optional layers/other pieces', () => {
    const selected = proposal([onePiece, shoes, layer, other]);
    const resolution = buildOutfitBoardLayout(selected, [onePiece, shoes, layer, other]);

    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;

    expect(resolution.layout.isOnePiece).toBe(true);
    expect(resolution.layout.hasAside).toBe(true);
    expect(resolution.layout.onePieces.map(item => item.label)).toEqual(['Navy Midi Dress']);
    expect(resolution.layout.shoes.map(item => item.label)).toEqual(['White Sneakers']);
    expect(resolution.layout.layers.map(item => item.label)).toEqual(['Olive Overshirt']);
    expect(resolution.layout.accessories.map(item => item.label)).toEqual(['Silk Scarf']);
  });

  it('invalidates proposals when clothes have stale revisions, are missing, or are unavailable', () => {
    const selected = proposal([top, bottom]);

    const stale = buildOutfitBoardLayout(selected, [{ ...top, revision: 2 }, bottom]);
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.errorCode).toBe('STALE_REVISION');
    }

    const deleted = buildOutfitBoardLayout(selected, [bottom]);
    expect(deleted.ok).toBe(false);
    if (!deleted.ok) {
      expect(deleted.errorCode).toBe('NOT_FOUND');
    }

    const unavailable = buildOutfitBoardLayout(selected, [{ ...top, availability: 'LAUNDRY' }, bottom]);
    expect(unavailable.ok).toBe(false);
    if (!unavailable.ok) {
      expect(unavailable.errorCode).toBe('NOT_AVAILABLE');
    }
  });
});

describe('OutfitBoard SSR render', () => {
  const top = namedGarment('00000000-0000-4000-8000-000000000021', 'TOP', 'Blue Oxford Shirt');
  const bottom = namedGarment('00000000-0000-4000-8000-000000000022', 'BOTTOM', 'Khaki Chinos');
  const shoes = namedGarment('00000000-0000-4000-8000-000000000023', 'SHOES', 'Brown Loafers');
  const layer = namedGarment('00000000-0000-4000-8000-000000000024', 'LAYER', 'Navy Blazer');
  const stubRepo = {} as WardrobeRepositoryV1;

  it('renders selected labels and layout slots for a valid proposal', () => {
    const selected = proposal([top, bottom, shoes, layer]);
    const html = renderToStaticMarkup(
      <OutfitBoard
        proposal={selected}
        garments={[top, bottom, shoes, layer]}
        repository={stubRepo}
        onClose={() => {}}
      />,
    );

    expect(html).toContain('Outfit board');
    expect(html).toContain('Close outfit board');
    expect(html).toContain('Blue Oxford Shirt');
    expect(html).toContain('Khaki Chinos');
    expect(html).toContain('Brown Loafers');
    expect(html).toContain('Navy Blazer');
    expect(html).toContain('data-board-slot="top"');
    expect(html).toContain('data-board-slot="bottom"');
    expect(html).toContain('data-board-slot="shoes"');
    expect(html).toContain('data-board-slot="layer"');
  });

  it('renders an invalidation alert without garment slots when proposal is stale', () => {
    const selected = proposal([top, bottom]);
    const html = renderToStaticMarkup(
      <OutfitBoard
        proposal={selected}
        garments={[{ ...top, revision: 2 }, bottom]}
        repository={stubRepo}
        onClose={() => {}}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).not.toContain('data-board-slot="top"');
    expect(html).not.toContain('Blue Oxford Shirt');
  });
});
