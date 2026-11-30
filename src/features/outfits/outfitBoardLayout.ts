import {
  validateOutfitProposal,
  type Garment,
  type OutfitProposal,
  type RepositoryErrorCode,
} from '../../domain/index.js';

export interface OutfitBoardLayout {
  readonly garments: readonly Garment[];
  readonly onePieces: readonly Garment[];
  readonly tops: readonly Garment[];
  readonly bottoms: readonly Garment[];
  readonly shoes: readonly Garment[];
  readonly layers: readonly Garment[];
  readonly accessories: readonly Garment[];
  readonly isOnePiece: boolean;
  readonly hasAside: boolean;
}

export interface OutfitBoardInvalid {
  readonly ok: false;
  readonly errorCode: RepositoryErrorCode;
  readonly message: string;
}

export type OutfitBoardResolution =
  | { readonly ok: true; readonly layout: OutfitBoardLayout }
  | OutfitBoardInvalid;

/** A local preview edit. Existing snapshot revisions are never refreshed. */
export function replaceOutfitBoardPiece(
  proposal: OutfitProposal,
  currentGarments: readonly Garment[],
  selectedId: string,
  replacementId: string,
): { ok: true; proposal: OutfitProposal } | { ok: false; message: string } {
  const original = buildOutfitBoardLayout(proposal, currentGarments);
  if (!original.ok) return original;
  const selected = original.layout.garments.find(item => item.id === selectedId);
  const replacement = currentGarments.find(item => item.id === replacementId);
  if (!selected || !replacement || replacement.availability !== 'AVAILABLE' ||
      selected.tags.category !== replacement.tags.category) {
    return { ok: false, message: 'Choose an available piece of the same clothing type.' };
  }
  if (selectedId === replacementId) return { ok: true, proposal };
  const next: OutfitProposal = {
    ...proposal,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    reason: 'Your own combination, adjusted from a stylist suggestion.',
    items: proposal.items.map(ref => ref.garmentId === selectedId
      ? { garmentId: replacement.id, revision: replacement.revision } : ref),
  };
  const validation = buildOutfitBoardLayout(next, currentGarments);
  return validation.ok ? { ok: true, proposal: next } : validation;
}

const INVALID_MESSAGES: Partial<Record<RepositoryErrorCode, string>> = {
  NOT_FOUND: 'A selected piece was removed from your wardrobe. Ask your stylist for a fresh outfit.',
  STALE_REVISION: 'Selected clothes changed since this suggestion. Ask your stylist for a fresh outfit.',
  NOT_AVAILABLE: 'One or more selected pieces are no longer ready to wear. Ask your stylist for a fresh outfit.',
  INCOMPLETE_OUTFIT: 'This suggestion no longer forms a complete outfit. Ask your stylist for a fresh outfit.',
};

/**
 * Validates an OutfitProposal against current garments and partitions ONLY the
 * exact selected garments into board slots (top/bottom or one-piece, shoes below,
 * and layers/accessories alongside).
 */
export function buildOutfitBoardLayout(
  proposal: OutfitProposal,
  currentGarments: readonly Garment[],
): OutfitBoardResolution {
  const validation = validateOutfitProposal(proposal, currentGarments);
  if (!validation.ok) {
    return {
      ok: false,
      errorCode: validation.error.code,
      message:
        INVALID_MESSAGES[validation.error.code] ??
        'This outfit selection is no longer valid. Ask your stylist for a fresh outfit.',
    };
  }

  const byId = new Map(currentGarments.map(item => [item.id, item]));
  const garments: Garment[] = [];
  const onePieces: Garment[] = [];
  const tops: Garment[] = [];
  const bottoms: Garment[] = [];
  const shoes: Garment[] = [];
  const layers: Garment[] = [];
  const accessories: Garment[] = [];

  for (const ref of validation.value.items) {
    const garment = byId.get(ref.garmentId);
    if (!garment) continue;
    garments.push(garment);
    switch (garment.tags.category) {
      case 'ONE_PIECE':
        onePieces.push(garment);
        break;
      case 'TOP':
        tops.push(garment);
        break;
      case 'BOTTOM':
        bottoms.push(garment);
        break;
      case 'SHOES':
        shoes.push(garment);
        break;
      case 'LAYER':
        layers.push(garment);
        break;
      case 'ACCESSORY':
      case 'OTHER':
        accessories.push(garment);
        break;
    }
  }

  return {
    ok: true,
    layout: {
      garments,
      onePieces,
      tops,
      bottoms,
      shoes,
      layers,
      accessories,
      isOnePiece: onePieces.length > 0,
      hasAside: layers.length > 0 || accessories.length > 0,
    },
  };
}
