import type { Garment, OutfitRequest } from '../domain/index.js';

type Piece = Pick<Garment, 'label' | 'tags'>;
const description = (piece: Piece) => [piece.label, ...piece.tags.styles, ...piece.tags.occasionHints].join(' ').toLowerCase()
  .replace(/\bswear pant(s)?\b/g, 'sweatpants').replace(/\bsweat pants\b/g, 'sweatpants');

// Product defaults, not physiological temperature ratings or universal dress rules.
// A daily high cannot describe a whole day: use the low unless an outing-hour
// forecast or user-entered temperature specifies the conditions more precisely.
export function outfitRequirements(request: OutfitRequest) {
  const intent = [request.occasion, request.preferences ?? '', request.dressCode ?? ''].join(' ').toLowerCase();
  const temperature = request.weather?.temperatureC ?? request.temperatureC ?? request.weather?.temperatureMinC;
  const winter = /\b(?:winter|snow|freezing|cold weather)\b/.test(intent);
  const business = /\b(?:business|office|client|professional|formal|black[ -]tie)\b/.test(intent);
  const gym = /\b(?:gym|workout|exercise|fitness|running|training)\b/.test(intent);
  return { temperature, winter, business, gym,
    needsLayer: winter || (temperature !== undefined && temperature <= 15),
    hot: !winter && (temperature !== undefined ? temperature >= 26 : /\b(?:beach|hot weather|summer)\b/.test(intent)),
    weatherConflict: winter && temperature !== undefined && temperature >= 26,
  };
}

export function practicalCandidates<T extends Piece>(garments: readonly T[], request?: OutfitRequest): readonly T[] {
  if (!request) return garments;
  const rules = outfitRequirements(request);
  const explicitLayer = /\b(?:hoodie|jacket|coat|layer|sweater)\b/.test(request.preferences ?? '');
  return garments.filter(piece => {
    const text = description(piece);
    if (piece.tags.category === 'SHOES') {
      const open = /\b(?:flip[ -]?flops?|sandals?|clogs?|slides?)\b/.test(text);
      if ((rules.gym || rules.needsLayer || rules.business) && open) return false;
      if (rules.gym && /\b(?:heels?|loafers?|dress shoes)\b/.test(text)) return false;
      if (rules.business && /\b(?:running|athletic|gym|sportswear)\b/.test(text)) return false;
    }
    if (piece.tags.category === 'BOTTOM') {
      if ((rules.needsLayer || rules.business) && /\bshorts\b/.test(text)) return false;
      if (rules.business && /\b(?:sweatpants|joggers?|track pants|tracksuit|sportswear|athletic|gym)\b/.test(text)) return false;
    }
    if (rules.business && piece.tags.category === 'TOP' && /\b(?:t[ -]?shirts?|tees?|tank|graphic|hoodie|sportswear|athletic)\b/.test(text)) return false;
    if (piece.tags.category === 'LAYER') {
      if (rules.hot && !explicitLayer) return false;
      if (rules.business && /\b(?:hoodie|tracksuit|sportswear|athletic)\b/.test(text)) return false;
    }
    return true;
  });
}

// Applied to both the grammar and legacy/injected model responses. Never add an
// unchosen garment afterward to make an unsuitable suggestion appear valid.
export function meetsOutfitRequirements(pieces: readonly Piece[], request: OutfitRequest): boolean {
  const rules = outfitRequirements(request);
  return !rules.weatherConflict && practicalCandidates(pieces, request).length === pieces.length
    && (!rules.needsLayer || pieces.some(piece => piece.tags.category === 'LAYER'));
}

export function outfitRequirementMessage(request: OutfitRequest): string {
  const rules = outfitRequirements(request);
  if (rules.weatherConflict) return `You asked for winter clothing, but the selected forecast in ${request.weather?.town ?? 'this location'} is warm. Which cold destination should I plan for? You can also ask for winter styling without weather.`;
  if (rules.needsLayer) return 'I cannot make a complete layered outfit from the ready-to-wear pieces with the saved details. Add or review a jacket or coat, full-length bottoms and closed footwear. I cannot verify insulation from these details.';
  return 'I cannot make a suitable business outfit from the ready-to-wear pieces with the saved details. I need a shirt or other dressier top, non-sports bottoms (or a suitable one-piece), and appropriate footwear. I will not present lounge shorts or track pants as business wear.';
}

// A text explanation must not rename the selected footwear. If it does, show a
// factual composition instead of presenting the contradictory prose as advice.
export function groundedOutfitReason(reason: string, pieces: readonly Garment[], request?: OutfitRequest): string {
  const shoes = pieces.filter(piece => piece.tags.category === 'SHOES');
  const footwear = shoes.map(piece => [piece.label, ...piece.tags.styles].join(' ')).join(' ').toLowerCase();
  const types = [/\b(?:sneakers?|trainers?)\b/i, /\bflip[ -]?flops?\b/i, /\bsandals?\b/i, /\bboots?\b/i, /\bheels?\b/i];
  const falseFormal = /\bformal trousers\b/i.test(reason) && pieces.some(piece => piece.tags.category === 'BOTTOM' && /\b(?:sweatpants|joggers?|track pants|shorts)\b/.test(description(piece)));
  if (types.some(type => type.test(reason) && !type.test(footwear)) || falseFormal) {
    return pieces.map(piece => piece.label).join(' + ').slice(0, 360) + '. Based on your saved clothing details.';
  }
  if (request && outfitRequirements(request).needsLayer) {
    const rules = outfitRequirements(request);
    const note = rules.temperature !== undefined ? ` Layer included for ${rules.temperature}°C${request.weather?.temperatureC === undefined && request.temperatureC === undefined ? ' daily low' : ''}; check its warmth before going out.` : ' Layer included for your winter request; insulation is not verified.';
    return reason.slice(0, 400 - note.length) + note;
  }
  return reason;
}
